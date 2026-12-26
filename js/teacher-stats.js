/* Teacher reports for individual authenticated student accounts. */
(function () {
  'use strict';
  const labels = {overview:'Обзор', profiles:'Профили', modules:'Модули', tasks:'Задания',
    writings:'Письменные работы', audio:'Аудиозаписи', errors:'Ошибки', common:'Общие ошибки', events:'Активность'};
  function element(tag, text, cls) {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function button(text, fn) {
    const b = element('button', text, 'sp5-btn');
    b.type = 'button'; b.addEventListener('click', fn); return b;
  }
  function plain(s) { return window.SP5_CLASS_DRILLS ? SP5_CLASS_DRILLS.plain(s) : String(s == null ? '' : s).replace(/<[^>]*>/g,''); }
  function normalize(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[’']/g, "'")
      .replace(/[.,!?;:()"]/g, '').replace(/\s+/g, ' ').trim();
  }
  function moduleFor(id) {
    if (id === 'final') return 'Итоговый тест';
    const n = window.SP5 && SP5.NODES.get(id);
    const mod = n && (n.type === 'module' ? n : n.moduleNode);
    return mod ? [mod.label, mod.title].filter(Boolean).join(' · ') : id || 'Без модуля';
  }
  function decode(row) {
    const key = String(row.task_key || ''), d = row.payload && row.payload.data;
    const parts = key.split(':');
    const result = {kind:parts[0], module:moduleFor(parts[1] === 'leaf' ? parts[2] : parts[parts[0] === 'practice' ? 2 : 1]),
      title:'', answers:[], updated:row.updated_at, key, deleted:!!(d && d.deleted)};
    if (result.deleted) return result;
    if (parts[0] === 'vpr' && d && d.version === 1) {
      result.module = 'ВПР по английскому';
      const names = {listening:'Аудирование',reading:'Чтение',grammar_vocabulary:'Грамматика и лексика',writing:'Письмо'};
      result.title = 'ВПР · ' + (names[d.category] || 'Тренировка');
      result.complete = true;
      result.text = d.category === 'writing' ? String(d.writingText || '') : '';
      result.context = d.category === 'writing' ? String(d.context || '').slice(0,16000) : '';
      for (const a of (Array.isArray(d.items) ? d.items : [])) {
        if (!a || typeof a.ok !== 'boolean') continue;
        result.answers.push({question:plain(a.question), given:plain(a.given), right:plain(a.right),
          ok:a.ok, category:names[d.category] || 'ВПР', passage:String(d.context || '').slice(0,16000),
          explanation:String(a.explanation || ''), transcript:String(d.transcript || '')});
      }
    } else if (parts[0] === 'state') {
      result.title = 'Изученные темы'; result.progress = Array.isArray(d) ? d : []; result.count = result.progress.length;
    } else if (parts[0] === 'writing') {
      result.title = d && d.title || 'Письменная работа'; result.text = d && d.text || '';
    } else if (parts[0] === 'test') {
      result.title = 'Тест'; result.complete = !!(d && d.status === 'complete');
      for (const a of (d && Array.isArray(d.answers) ? d.answers : [])) {
        const q = a && a.q;
        if (!q || !Array.isArray(q.options) || !Number.isInteger(q.correct) || !Number.isInteger(a.chosen)) continue;
        result.answers.push({question:plain(q.q), given:plain(q.options[a.chosen] ?? '—'),
          right:plain(q.options[q.correct] ?? '—'), passage:String(q.passage || '').slice(0,4000), ok:a.chosen === q.correct, category:q.cat || ''});
      }
    } else if (parts[0] === 'practice') {
      const node=parts[1]==='leaf' && window.SP5 && SP5.NODES.get(parts[2]);
      const lesson=parts[1]==='lesson' && window.SP5 && SP5.LESSONS && SP5.LESSONS.get(parts[2]);
      const entry=lesson && lesson.find(l=>l.code.toLowerCase()===String(parts[3]).toLowerCase());
      result.title='Практика'+(node?' · '+node.title:entry?' · '+entry.title:parts[3]?' · '+parts[3]:'');
      if (d && typeof d === 'object') for (const [raw, v] of Object.entries(d)) {
        if (!v || typeof v !== 'object') continue;
        try {
          const split = raw.lastIndexOf(':');
          if (split < 0) continue;
          const q = JSON.parse(raw.slice(0, split));
          if (!Array.isArray(q)) continue;
          if (q[0] === 'choice' && Array.isArray(q[2]) && Number.isInteger(v.chosen)) {
            result.answers.push({question:plain(q[1]), given:plain(q[2][v.chosen] ?? '—'),
              right:plain(q[2][q[3]] ?? '—'), ok:v.chosen === q[3]});
          } else if (q[0] === 'gap' && v.checked && typeof v.value === 'string') {
            const accepted = [q[2]].concat(Array.isArray(q[3]) ? q[3] : []);
            result.answers.push({question:plain(q[1]), given:v.value, right:plain(q[2]),
              ok:accepted.some(x => normalize(x) === normalize(v.value))});
          }
        } catch (_) { /* Ignore unknown question formats. */ }
      }
    }
    return result;
  }
  function aggregate(accounts, rows, audio) {
    const students = new Map(accounts.map(a => [a.user_id, {id:a.user_id, name:a.display_name, disabled:!!a.disabled_at, tasks:[], audio:[], total:0, correct:0, errors:0, last:null}]));
    const modules = new Map(), questions = new Map(), skills = new Map(), weeks = new Map(), tests = [], activity = [];
    let lessons = 0; const uniqueLessons = new Set();
    function mod(name) {
      if (!modules.has(name)) modules.set(name,{name,total:0,correct:0,students:new Set(),lessons:0,lessonKeys:new Set(),tests:0,testPoints:0});
      return modules.get(name);
    }
    for (const row of rows) {
      const st = students.get(row.owner_id);
      if (!st) continue;
      const task = decode(row);
      if (task.deleted) continue;
      st.tasks.push(task);
      if (!st.last || row.updated_at > st.last) st.last = row.updated_at;
      activity.push({name:st.name, title:task.title, date:row.updated_at});
      if (task.kind === 'state') {
        for (const key of task.progress || []) {
          if (!key.startsWith('lesson:')) continue;
          const title = key.slice(7).split('|')[0];
          const node = window.SP5 && SP5.MODULES.find(m => m.title === title);
          const m = mod(node ? moduleFor(node.id) : title); m.lessonKeys.add(key); m.lessons=m.lessonKeys.size; m.students.add(st.id); uniqueLessons.add(key); lessons=uniqueLessons.size;
        }
        continue;
      }
      const m = mod(task.module); m.students.add(st.id);
      if (['test','vpr'].includes(task.kind) && task.complete && task.answers.length) {
        const score = task.answers.filter(a=>a.ok).length, pct = score/task.answers.length*100;
        m.tests++; m.testPoints += pct;
        tests.push({name:st.name, module:task.module, score, total:task.answers.length, date:task.updated});
        const dt = new Date(task.updated);
        if (!isNaN(dt.getTime())) {
          const week = new Date(Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth(),dt.getUTCDate()));
          week.setUTCDate(week.getUTCDate() - (week.getUTCDay()+6)%7);
          const k = week.toISOString().slice(0,10);
          if (!weeks.has(k)) weeks.set(k,{sum:0,count:0});
          weeks.get(k).sum += pct; weeks.get(k).count++;
        }
      }
      for (const a of task.answers) {
        st.total++; m.total++;
        if (a.ok) { st.correct++; m.correct++; } else st.errors++;
        if (a.category) {
          if (!skills.has(a.category)) skills.set(a.category,{total:0,correct:0});
          const sk=skills.get(a.category); sk.total++; if(a.ok) sk.correct++;
        }
        const key = JSON.stringify([task.module,a.question,a.right]);
        if (!questions.has(key)) questions.set(key,{key,module:task.module,question:a.question,right:a.right,
          passage:a.passage || '',count:0,attempts:0,students:new Set(),allStudents:new Set(),wrongValues:new Map()});
        const q=questions.get(key); q.attempts++; q.allStudents.add(st.id);
        if (!a.ok) {
          q.count++; q.students.add(st.id);
          q.wrongValues.set(a.given,(q.wrongValues.get(a.given)||0)+1);
        }
      }
    }
    for (const a of audio) {
      const st = students.get(a.owner_id); if (!st) continue;
      st.audio.push(a); if (!st.last || a.created_at > st.last) st.last = a.created_at;
      activity.push({name:st.name, title:'Аудиозапись', date:a.created_at});
    }
    return {students:[...students.values()], modules:[...modules.values()].sort((a,b)=>a.name.localeCompare(b.name,'ru',{numeric:true})),
      common:[...questions.values()].filter(q=>q.count).sort((a,b)=>b.count-a.count || b.count/b.attempts-a.count/a.attempts),
      skills:[...skills.entries()], weeks:[...weeks.entries()].sort((a,b)=>a[0].localeCompare(b[0])),
      lessons, lessonTotal:window.SP5 && SP5.LESSONS ? [...SP5.LESSONS.values()].reduce((n,a)=>n+a.length,0) : null, tests:tests.sort((a,b)=>String(b.date).localeCompare(String(a.date))),
      activity:activity.sort((a,b) => String(b.date).localeCompare(String(a.date)))};
  }
  async function pages(client, table, fields, cls, order) {
    const all = [], size = 100;
    for (let from = 0; ; from += size) {
      let query = client.from(table).select(fields).eq('class_id', cls);
      for (const col of order) query = query.order(col);
      const {data, error} = await query.range(from, from + size - 1);
      if (error) throw error;
      all.push(...(data || []));
      if (!data || data.length < size) return all;
    }
  }
  const date = x => x && !isNaN(new Date(x).getTime()) ? new Date(x).toLocaleString('ru-RU') : 'Нет данных';
  const rate = (ok,total) => total ? Math.round(ok / total * 100) + '%' : 'Нет ответов';
  function mount(client, cls, host) {
    if (!host) return;
    let data = null, tab = 'overview', selected = null, generation = 0, drills = [], results = [], drillError = false, notice = '';
    let profileModule = null, profileFilter = 'all';
    host.replaceChildren();
    const top = element('div', null, 'teacher-archive-head');
    const title = element('div'); title.append(element('h3','Статистика класса'),
      element('p','Результаты учеников, которые входят по логину и паролю.'));
    const actions = element('div', null, 'teacher-action-group');
    actions.append(button('Обновить статистику', reload)); top.append(title, actions);
    const nav = element('div', null, 'teacher-tabs');
    nav.setAttribute('aria-label','Разделы статистики');
    const warning = element('p', '', 'teacher-incorrect');
    const body = element('div', null, 'teacher-stats-body');
    host.append(top, warning, nav, body);
    function drawNav() {
      nav.replaceChildren();
      for (const [key, label] of Object.entries(labels)) {
        const b = button(label, () => { tab = key; selected = null; render(); });
        b.className = 'teacher-tab' + (tab === key ? ' is-active' : '');
        b.setAttribute('aria-pressed', String(tab === key)); nav.append(b);
      }
    }
    function line(parent, title, detail) {
      const row = element('div', null, 'teacher-stat-row');
      row.append(element('b',title), element('span',detail)); parent.append(row); return row;
    }
    function empty() { body.append(element('p','Пока нет сохранённых данных для этого раздела.')); }
    function details(parent, title, text) {
      const d = element('details', null, 'sp5-admin-attempt');
      d.append(element('summary',title)); if (text) d.append(element('p',text)); parent.append(d); return d;
    }
    function answerList(parent, answers) {
      for (const a of answers) {
        const p = element('p', (a.ok ? 'Верно. ' : 'Ошибка. ') + a.question +
          ' · Ответ: ' + a.given + (a.ok ? '' : ' · Правильно: ' + a.right), a.ok ? 'teacher-correct' : 'teacher-incorrect');
        parent.append(p);
      }
    }
    function paged(items, draw) {
      const container = element('div');
      body.append(container);
      let index = 0;
      const more = button('Показать ещё', append);
      function append() {
        more.remove();
        for (const item of items.slice(index, index + 40)) draw(item, container);
        index += 40;
        if (index < items.length) container.append(more);
      }
      append();
    }
    function audioList(items) {
      if (!items.length) return empty();
      paged(items, (a, container) => {
        const st = data.students.find(s => s.id === a.owner_id);
        const row = details(container, (st ? st.name + ' · ' : '') + a.phrase + ' · ' + date(a.created_at));
        const play = button('Прослушать', async () => {
          play.disabled = true;
          try {
            const {data:signed,error} = await client.storage.from('sp5-student-audio').createSignedUrl(a.storage_path,120);
            if (error || !signed || !signed.signedUrl) throw error || new Error();
            const audio = element('audio'); audio.controls = true; audio.src = signed.signedUrl;
            row.append(audio); play.remove();
          } catch (_) { play.disabled = false; play.textContent = 'Повторить загрузку'; }
        }); row.append(play);
      });
    }
    function render() {
      drawNav(); body.replaceChildren();
      if (!data) return;
      if (tab === 'overview') {
        const avg = data.tests.length ? Math.round(data.tests.reduce((n,t)=>n+t.score/t.total*100,0)/data.tests.length)+'%' : '—';
        const cards = element('div',null,'teacher-stat-cards');
        for (const [label,value] of [['Учеников',data.students.length],['Уроков завершено',data.lessons+(data.lessonTotal?' / '+data.lessonTotal:'')],
          ['Тестов пройдено',data.tests.length],['Средний результат',avg]]) {
          const c=element('div'); c.append(element('strong',value),element('span',label)); cards.append(c);
        }
        body.append(cards);
        if (data.common.length) {
          const q=data.common[0], hero=element('div',null,'teacher-common-highlight');
          const copy=element('div'); copy.append(element('small','Общие ошибки'),element('b',q.module+' · '+q.question),
            element('span',q.count+' ошибок из '+q.attempts+' ответов · '+Math.round(q.count/q.attempts*100)+'%'));
          hero.append(copy,button('Все общие ошибки →',()=>{tab='common';render();})); body.append(hero);
        }
        const grid=element('div',null,'teacher-overview-grid');
        const skills=element('section',null,'teacher-chart-panel'); skills.append(element('h3','Навыки класса'));
        const names={vocab:'Лексика',grammar:'Грамматика',reading:'Чтение',word:'Слова'};
        for (const [key,v] of data.skills) {
          const pct=v.total?Math.round(v.correct/v.total*100):0;
          const row=element('div',null,'teacher-skill-row'); const bar=element('i',null,'teacher-meter');
          const fill=element('i');fill.style.width=pct+'%';bar.append(fill);
          row.append(element('span',names[key]||key),bar,element('b',pct+'%'));skills.append(row);
        }
        if (!data.skills.length) skills.append(element('p','Пока нет ответов по навыкам.'));
        const trend=element('section',null,'teacher-chart-panel');trend.append(element('h3','Динамика'),
          element('small','Средний балл сохранённых тестов по неделям'));
        const chart=element('div',null,'teacher-trend');
        const now=new Date();const monday=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));
        monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
        const weeks=new Map(data.weeks);
        for(let i=5;i>=0;i--){
          const d=new Date(monday);d.setUTCDate(d.getUTCDate()-7*i);
          const v=weeks.get(d.toISOString().slice(0,10)), pct=v?Math.round(v.sum/v.count):null;
          const col=element('div');const track=element('i',null,'teacher-trend-track');const fill=element('i');
          fill.style.height=(pct||0)+'%';track.append(fill);
          col.append(track,element('small',i?'-'+i+' нед.':'сейчас'),element('b',pct==null?'—':pct+'%'));chart.append(col);
        }
        trend.append(chart);grid.append(skills,trend);body.append(grid);
        const lower=element('div',null,'teacher-overview-lower');
        const mods=element('section',null,'teacher-chart-panel');mods.append(element('h3','Модули'));
        const table=element('table',null,'teacher-overview-table'), head=element('tr');
        for(const label of ['Модуль','Уч.','Уроки','Тесты','Средний'])head.append(element('th',label));
        const thead=element('thead');thead.append(head);table.append(thead);const tbody=element('tbody');
        for(const m of data.modules){
          const tr=element('tr');for(const v of [m.name,m.students.size,m.lessons,m.tests,m.tests?Math.round(m.testPoints/m.tests)+'%':'—'])tr.append(element('td',v));
          tbody.append(tr);
        }
        table.append(tbody);const wrap=element('div',null,'teacher-table-wrap');wrap.append(table);mods.append(wrap);
        const recent=element('section',null,'teacher-chart-panel');recent.append(element('h3','Последние тесты'));
        for(const t of data.tests.slice(0,8))line(recent,t.name,t.module+' · '+t.score+'/'+t.total);
        if(!data.tests.length)recent.append(element('p','Завершённых тестов пока нет.'));
        lower.append(mods,recent);body.append(lower);
      } else if (tab === 'profiles') {
        const st = data.students.find(s => s.id === selected);
        if (!st) {
          for (const s of data.students) {
            const row = line(body,s.name,rate(s.correct,s.total) + ' · ошибок: ' + s.errors);
            if (s.disabled) row.append(element('span','Доступ отозван'));
            row.append(button('Открыть профиль',() => { selected=s.id; profileModule=null; profileFilter='all'; render(); }));
          }
          if (!data.students.length) empty();
        } else {
          renderProfile(st);
        }
      } else if (tab === 'modules') {
        if (!data.modules.length) return empty();
        for (const m of data.modules) line(body,m.name,'Учеников: ' + m.students.size + ' · Ответов: ' + m.total + ' · ' + rate(m.correct,m.total));
      } else if (tab === 'tasks' || tab === 'writings') {
        const entries = data.students.flatMap(st => st.tasks
          .filter(t => tab === 'writings' ? t.kind === 'writing' || (t.kind === 'vpr' && !!t.text) : ['practice','test','vpr'].includes(t.kind))
          .map(t => ({st,t})));
        if (!entries.length) return empty();
        paged(entries, ({st,t}, container) => {
          const d = details(container,st.name + ' · ' + t.module + ' · ' + t.title + ' · ' + date(t.updated),t.text || '');
          answerList(d,t.answers);
        });
      } else if (tab === 'audio') {
        audioList(data.students.flatMap(s => s.audio));
      } else if (tab === 'errors') {
        const entries = data.students.flatMap(st => st.tasks.map(t => ({st,t,wrong:t.answers.filter(a => !a.ok)})))
          .filter(e => e.wrong.length);
        if (!entries.length) return empty();
        paged(entries, ({st,t,wrong}, container) => {
          const d = details(container,st.name + ' · ' + t.module + ' · ' + t.title);
          answerList(d,wrong);
        });
      } else if (tab === 'common') {
        renderCommon();
      } else if (tab === 'events') {
        body.append(element('p','Последние сохранённые результаты и записи. Полная история действий не записывается.'));
        if (!data.activity.length) return empty();
        for (const a of data.activity.slice(0,200)) line(body,a.name + ' · ' + a.title,date(a.date));
        if (data.activity.length > 200) body.append(element('p','Показаны последние 200 записей.'));
      }
    }
    function renderProfile(st) {
      const back=button('← Все профили',()=>{selected=null;profileModule=null;profileFilter='all';render();});
      body.append(back,element('h3',st.name,'teacher-profile-name'));
      const metrics=element('div',null,'teacher-stat-cards teacher-profile-metrics');
      for(const [label,value] of [['Ответов',st.total],['Верно',rate(st.correct,st.total)],['Ошибок',st.errors]]) {
        const card=element('div');card.append(element('strong',value),element('span',label));metrics.append(card);
      }
      body.append(metrics,element('h3','Результаты по модулям'));
      const groups=new Map();
      function group(name) {
        if(!groups.has(name)) groups.set(name,{name,tasks:[],answers:0,correct:0,wrong:0,lessons:[]});
        return groups.get(name);
      }
      for(const task of st.tasks) {
        if(task.kind==='state') {
          for(const key of task.progress || []) {
            if(typeof key!=='string'||!key.startsWith('lesson:'))continue;
            const [title,code]=key.slice(7).split('|');
            const node=window.SP5 && SP5.MODULES.find(m=>m.title===title);
            const g=group(node?moduleFor(node.id):title);
            const lesson=node && SP5.LESSONS && SP5.LESSONS.get(node.id);
            const entry=lesson && lesson.find(l=>l.code===code);
            g.lessons.push(code+(entry?' · '+entry.title:''));
          }
          continue;
        }
        const g=group(task.module);g.tasks.push(task);
        for(const a of task.answers){g.answers++;if(a.ok)g.correct++;else g.wrong++;}
      }
      const modules=[...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'ru',{numeric:true}));
      if(st.audio.length) group('Аудиозаписи');
      if(st.audio.length) modules.push(groups.get('Аудиозаписи'));
      if(!modules.length){body.append(element('p','Сохранённых результатов пока нет.'));return;}
      if(!modules.some(m=>m.name===profileModule))profileModule=modules[0].name;
      const picker=element('div',null,'teacher-profile-modules');body.append(picker);
      const mobileLabel=element('label','Модуль','teacher-profile-select teacher-field');
      const mobileSelect=element('select');mobileLabel.append(mobileSelect);body.append(mobileLabel);
      for(const m of modules){const opt=element('option',m.name);opt.value=m.name;mobileSelect.append(opt);}
      mobileSelect.addEventListener('change',()=>{profileModule=mobileSelect.value;profileFilter='all';drawModule();});
      const panel=element('section',null,'teacher-profile-panel');body.append(panel);
      function drawModule() {
        picker.replaceChildren();panel.replaceChildren();mobileSelect.value=profileModule;
        for(const m of modules) {
          const b=button('',()=>{profileModule=m.name;profileFilter='all';drawModule();picker.querySelector('[aria-pressed=true]').focus({preventScroll:true});});
          b.className='teacher-profile-module'+(profileModule===m.name?' is-selected':'');
          b.setAttribute('aria-pressed',String(profileModule===m.name));
          b.append(element('b',m.name),element('span',m.answers?rate(m.correct,m.answers)+' верно · '+m.wrong+' ошибок':
            m.name==='Аудиозаписи'?st.audio.length+' записей':m.lessons.length+' уроков'));
          if(m.answers){
            const meter=element('i',null,'teacher-meter'),fill=element('i');
            fill.style.width=Math.round(m.correct/m.answers*100)+'%';meter.append(fill);b.append(meter);
          }
          picker.append(b);
        }
        const m=groups.get(profileModule);
        panel.append(element('h3',m.name));
        if(m.name==='Аудиозаписи') {
          for(const a of st.audio) {
            const d=details(panel,plain(a.phrase)+' · '+date(a.created_at));
            const play=button('Прослушать',async()=>{
              play.disabled=true;
              try{
                const {data:signed,error}=await client.storage.from('sp5-student-audio').createSignedUrl(a.storage_path,120);
                if(error||!signed||!signed.signedUrl)throw Error();
                const audio=element('audio');audio.controls=true;audio.src=signed.signedUrl;d.append(audio);play.remove();
              }catch(_){play.disabled=false;play.textContent='Повторить загрузку';}
            });d.append(play);
          }
          return;
        }
        if(m.lessons.length){
          const done=element('details',null,'teacher-profile-lessons');
          done.append(element('summary','Завершённые уроки · '+m.lessons.length));
          for(const l of m.lessons)done.append(element('p',l));
          panel.append(done);
        }
        const filters=element('div',null,'teacher-profile-filters');
        filters.setAttribute('aria-label','Фильтр ответов');
        const counts={all:m.answers,wrong:m.wrong,correct:m.correct};
        for(const [key,label] of [['all','Все ответы'],['wrong','Ошибки'],['correct','Верные']]){
          const b=button(label+' · '+counts[key],()=>{profileFilter=key;drawModule();panel.querySelector('.teacher-profile-filters [aria-pressed=true]').focus({preventScroll:true});});
          b.setAttribute('aria-pressed',String(profileFilter===key));filters.append(b);
        }
        panel.append(filters);
        let visible=0, first=true;
        for(const t of [...m.tasks].sort((a,b)=>String(b.updated).localeCompare(String(a.updated)))) {
          const answers=t.answers.filter(a=>profileFilter==='all'||(profileFilter==='correct'?a.ok:!a.ok));
          if(t.answers.length && !answers.length)continue;
          if(profileFilter!=='all' && !t.answers.length)continue;
          visible++;
          const d=element('details',null,'teacher-profile-task');
          const summary=element('summary');
          const correct=t.answers.filter(a=>a.ok).length;
          summary.append(element('b',t.title),element('small',date(t.updated)));
          if(t.answers.length)summary.append(element('span',correct+'/'+t.answers.length+' верно','teacher-profile-score'));
          d.append(summary);
          const content=element('div',null,'teacher-profile-answers');d.append(content);
          let built=false;
          function fill() {
            if(built)return;built=true;
            if(t.context){const ctx=element('details',null,'teacher-answer-passage');ctx.append(element('summary','Условие письма'),element('p',t.context));content.append(ctx);}
            if(t.text)content.append(element('p',t.text,'teacher-profile-writing'));
            for(const [i,a] of t.answers.entries()) {
              if(profileFilter==='wrong'&&a.ok || profileFilter==='correct'&&!a.ok)continue;
              const card=element('article',null,'teacher-answer-card '+(a.ok?'is-correct':'is-wrong'));
              const top=element('div',null,'teacher-answer-head');
              top.append(element('span',a.ok?'Верно':'Ошибка','teacher-answer-status'),element('small','Вопрос '+(i+1)));
              card.append(top,element('b',a.question));
              if(a.passage){
                const passage=element('details',null,'teacher-answer-passage');
                passage.append(element('summary','Текст для чтения'),element('p',plain(a.passage)));card.append(passage);
              }
              if (a.transcript) {
                const tr=element('details',null,'teacher-answer-passage');
                tr.append(element('summary','Текст записи'),element('p',a.transcript));card.append(tr);
              }
              if (a.explanation) card.append(element('p',a.explanation));
              const pair=element('dl',null,'teacher-answer-pair');
              pair.append(element('dt','Ответ ученика'),element('dd',a.given),
                element('dt','Правильный ответ'),element('dd',a.right));card.append(pair);content.append(card);
            }
          }
          d.addEventListener('toggle',()=>{if(d.open)fill();});
          if(first){d.open=true;fill();first=false;}
          panel.append(d);
        }
        if(!visible)panel.append(element('p',profileFilter==='wrong'?'Ошибок в этом модуле нет.':
          profileFilter==='correct'?'Верных ответов пока нет.':'Подробных ответов пока нет.'));
      }
      drawModule();
    }
    function renderCommon() {
      const hero=element('div',null,'teacher-common-highlight');
      const intro=element('div');intro.append(element('h3','Частые ошибки класса'),
        element('span','Вопросы сгруппированы по модулю. Выберите нужные для тренировки.'));
      hero.append(intro);body.append(hero);
      if(notice) body.append(element('p',notice,'teacher-correct'));
      if (drillError) body.append(element('p','Не удалось загрузить или создать тренировки. Обновите статистику.','teacher-incorrect'));
      if (data.common.length) {
        const chosen=new Set(data.common.slice(0,3).map(q=>q.key));
        const form=element('form',null,'teacher-chart-panel teacher-drill-form');
        const title=element('input');title.value='Тренировка по общим ошибкам';title.maxLength=120;title.required=true;
        const titleLabel=element('label','Название','teacher-field');titleLabel.append(title);
        const due=element('input');due.type='date';
        const dueLabel=element('label','Срок (необязательно)','teacher-field');dueLabel.append(due);
        const status=element('p');status.setAttribute('role','status');
        const counter=element('span');
        const submit=element('button','Выдать тренировку классу','sp5-btn primary');submit.type='submit';
        function update(){counter.textContent='Выбрано: '+chosen.size+' из 20';submit.disabled=!chosen.size||chosen.size>20;}
        update();
        form.append(element('h3','Новая тренировка'),titleLabel,dueLabel,counter,submit,status);body.append(form);
        const top=element('div',null,'teacher-common-top');
        for(const q of data.common.slice(0,3)){
          const card=element('div',null,'teacher-chart-panel');
          card.append(element('small',q.module),element('b',q.question),
            element('span',q.count+' ошибок из '+q.attempts+' · '+Math.round(q.count/q.attempts*100)+'%'));top.append(card);
        }
        body.append(top,element('h3','Вопросы с ошибками'));
        paged(data.common,(q,container)=>{
          const row=element('label',null,'teacher-common-row');
          const check=element('input');check.type='checkbox';check.checked=chosen.has(q.key);
          check.addEventListener('change',()=>{if(check.checked)chosen.add(q.key);else chosen.delete(q.key);update();});
          const info=element('div');const popular=[...q.wrongValues.entries()].sort((a,b)=>b[1]-a[1])[0];
          info.append(element('b',q.question),element('small',q.module+' · '+q.count+'/'+q.attempts+' ошибок · '+q.students.size+' учеников'),
            element('span','Чаще выбирали: '+(popular?popular[0]:'—')+' · Верно: '+q.right));
          row.append(check,info);container.append(row);
        });
        form.onsubmit=async e=>{
          e.preventDefault();if(!chosen.size||chosen.size>20||!title.value.trim())return;
          submit.disabled=true;status.textContent='Создаём тренировку…';
          const questions=data.common.filter(q=>chosen.has(q.key)).map(q=>({
            question:String(q.question).slice(0,2000),right:String(q.right).slice(0,500),module:String(q.module).slice(0,200),passage:q.passage || ''}));
          if((window.TextEncoder ? new TextEncoder().encode(JSON.stringify(questions)).length : JSON.stringify(questions).length*3)>60000){status.textContent='Слишком много текста. Выберите меньше вопросов.';update();return;}
          try{
            const {error}=await client.from('sp5_class_drills').insert({class_id:cls.id,title:title.value.trim(),
              questions,due_on:due.value||null});
            if(error)throw error;
            notice='Тренировка выдана классу.';await reload();
          }catch(_){status.textContent='Не удалось выдать тренировку. Проверьте подключение.';update();}
        };
      } else body.append(element('p','Ошибок в сохранённых ответах пока нет.'));
      body.append(element('h3','Выданные тренировки'));
      if(!drills.length)body.append(element('p','Тренировок пока нет.'));
      for(const d of drills){
        const done=results.filter(r=>r.drill_id===d.id);
        const section=details(body,d.title+' · Выполнили: '+done.length+'/'+data.students.filter(s=>!s.disabled).length);
        if(d.due_on)section.append(element('p','Срок: '+d.due_on));
        for(const r of done){
          const st=data.students.find(s=>s.id===r.owner_id);
          const marked=window.SP5_CLASS_DRILLS.grade(d.questions,(r.answers||[]).map(a=>a.given));
          section.append(element('p',(st?st.name:'Ученик')+' · '+marked.filter(a=>a.ok).length+'/'+marked.length));
        }
      }
    }
    async function reload() {
      const token = ++generation;
      warning.textContent = '';
      body.replaceChildren(element('p','Загружаем статистику…')); drawNav();
      try {
        const accounts = await pages(client,'sp5_student_accounts','user_id,display_name,disabled_at',cls.id,['user_id']);
        const rows = await pages(client,'sp5_student_attempts','owner_id,task_key,payload,updated_at',cls.id,['owner_id','task_key']);
        let audio = [], audioError = false;
        try {
          audio = await pages(client,'sp5_student_audio','id,owner_id,phrase,storage_path,created_at',cls.id,['id']);
        } catch (_) { audioError = true; }
        if (token !== generation || !host.isConnected) return;
        drillError = false; drills = []; results = [];
        try {
          drills = await pages(client,'sp5_class_drills','id,title,questions,due_on,created_at',cls.id,['created_at','id']);
          results = await pages(client,'sp5_class_drill_results','drill_id,owner_id,answers,submitted_at',cls.id,['drill_id','owner_id']);
        } catch (_) { drillError = true; }
        if (token !== generation || !host.isConnected) return;
        data = aggregate(accounts,rows,audio); render();
        if (audioError) warning.textContent = 'Не удалось загрузить аудиозаписи. Обновите статистику для повтора.';
      } catch (_) {
        if (token !== generation || !host.isConnected) return;
        data = null; body.replaceChildren(element('p','Не удалось загрузить статистику. Проверьте подключение и вход учителя.'),
          button('Повторить',reload));
      }
    }
    reload();
  }
  window.SP5_TEACHER_STATS = { mount, aggregate, decode };
})();
