/* VPR review, accessible audio seeking and per-account history. */
(function () {
  'use strict';
  const names = {listening:'Аудирование',reading:'Чтение',grammar_vocabulary:'Грамматика и лексика',writing:'Письмо'};
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const prefix = () => window.SP5_STUDENT && SP5_STUDENT.id
    ? 'sp5.account.v1:' + SP5_STUDENT.id + ':sp5.vpr:' : 'sp5.vpr.guest:';
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    if (window.crypto && crypto.getRandomValues) {
      const b=crypto.getRandomValues(new Uint8Array(16)); b[6]=(b[6]&15)|64; b[8]=(b[8]&63)|128;
      const h=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
      return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
    }
    return null;
  }
  function save(record) {
    const id=uuid(); if (!id) return false;
    try {
      localStorage.setItem(prefix()+id,JSON.stringify(record));
      if (window.SP5_STUDENT && SP5_STUDENT.id) SP5_STUDENT.saved('vpr:'+id,record);
      return true;
    } catch (_) { return false; }
  }
  function history() {
    const p=prefix(), out=[];
    try {
      for (let i=0;i<localStorage.length;i++) {
        const k=localStorage.key(i); if (!k || !k.startsWith(p)) continue;
        try { const r=JSON.parse(localStorage.getItem(k)); if(r && r.version===1 && names[r.category] && Array.isArray(r.items))out.push(r); } catch (_) {}
      }
    } catch (_) {}
    return out.sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
  }
  let coachPromise=null, coachFailed=false;
  function loadCoach() {
    if (window.SP5_VPR_COACH_DATA) return Promise.resolve(true);
    if (coachFailed) return Promise.resolve(false);
    if (!coachPromise) coachPromise=new Promise(resolve=>{
      const script=document.createElement('script');
      script.src='js/vpr-coaching-data.js?v=1';
      script.onload=()=>resolve(!!window.SP5_VPR_COACH_DATA);
      script.onerror=()=>{coachFailed=true;resolve(false);};
      document.head.appendChild(script);
    });
    return coachPromise;
  }
  function formDescription(value) {
    const v=String(value||'').toLowerCase().replace(/’/g,"'");
    const exact={
      is:'форма be для одного человека или предмета в настоящем',
      am:'форма be для I в настоящем',are:'форма be для you, we, they в настоящем',
      was:'форма be для I/he/she/it в прошлом',were:'форма be для you/we/they в прошлом',
      be:'начальная форма be',will:'вспомогательный глагол будущего',
      'don\'t':'отрицание с do для I/you/we/they',
      'doesn\'t':'отрицание с does для he/she/it',
      'isn\'t':'отрицательная форма is',
      'aren\'t':'отрицательная форма are',
      'didn\'t':'отрицание с did в прошлом',
      'can\'t':'форма невозможности или отсутствия умения',
      better:'сравнительная форма good/well',
      best:'превосходная форма good/well',
      good:'начальная форма прилагательного',
      interesting:'прилагательное «интересный» без степени сравнения',
      boring:'прилагательное «скучный» без степени сравнения',
      exciting:'прилагательное «увлекательный» без степени сравнения',
      more:'слово для образования сравнительной степени',
      well:'наречие «хорошо»',
      funnier:'сравнительная форма funny («смешнее»)',
      funniest:'превосходная форма funny',
      'more fun':'сравнение по значению «больше удовольствия»',
      them:'объектная форма местоимения',they:'местоимение-подлежащее',
      their:'притяжательное местоимение',these:'указание на несколько предметов',
      this:'указание на один близкий предмет',that:'указание на один предмет',
      goose:'единственное число goose',geese:'множественное число geese'
    };
    if(exact[v])return exact[v];
    if(/^(goes|likes|plays|buys|rides|studies|shows|tries|sleeps|says|makes|joins)$/.test(v))return 'форма Present Simple для he/she/it';
    if(/^(go|like|play|buy|ride|study|show|try|sleep|say|make|join|walk|take|give|drink|do|draw)$/.test(v))return 'начальная форма без окончания';
    if(/^(in|on|at|to)$/.test(v))return 'предлог '+v;
    if(/^(is|am|are) .+ing$/.test(v))return 'форма Present Continuous';
    if(/^(has|have) /.test(v))return 'форма Present Perfect';
    if(/^will /.test(v))return 'форма будущего времени';
    if(/^most /.test(v)||/est$/.test(v))return 'превосходная степень';
    if(/^more /.test(v)||/er$/.test(v))return 'сравнительная степень';
    if(/ing$/.test(v))return 'слово с окончанием -ing, которое нужно проверить по контексту';
    if(/ed$/.test(v)||/^(went|bought|took|gave|made|heard|met|said|rode|drank|read|had)$/.test(v))return 'форма прошлого времени или третья форма глагола';
    return 'форма «'+value+'»';
  }
  function coaching(item,category) {
    if(!['listening','grammar_vocabulary'].includes(category))return null;
    const data=(window.SP5_VPR_COACH_DATA||{})[item.id];
    if(!data) {
      if(category==='listening') return {reason:'Ключ указывает '+item.right+'. Подтверждённого скрипта для этого комплекта пока нет, поэтому точную причину по записи показать нельзя.',
        example:'',action:'Прослушай запись ещё раз вместе с учителем и проверь спорную деталь.'};
      return null;
    }
    if(category==='listening') {
      const verdict=item.ok?'Ответ совпал с ключом.':
        'Ты выбрал '+item.given+'. По ключу здесь '+item.right+'.';
      const match=item.right==='True'?'Эта деталь подтверждает утверждение.':'Эта деталь отличается от утверждения, поэтому оно неверно.';
      return {reason:verdict+' '+data.fact+' '+match,example:data.quote,action:data.action};
    }
    const correct=item.right===data.right ? item.ok : item.given===data.right;
    const reason=correct?data.rule:
      'Ты выбрал «'+item.given+'» ('+formDescription(item.given)+'). Здесь нужна форма «'+data.right+'». '+data.rule;
    return {reason,example:data.marked||data.sentence,action:data.action};
  }
  const practice={
    be:['They ___ at home yesterday.',['was','were','are'],1,'They во множественном числе, а yesterday указывает на прошлое.'],
    comparison:['My bag is ___ than yours.',['heavy','heavier','heaviest'],1,'Than сравнивает две сумки, поэтому нужна сравнительная степень.'],
    adverb:['She speaks very ___.',['quiet','quietly','quietest'],1,'Нужно наречие quietly, оно отвечает на вопрос «как говорит?».'],
    modal:['I ___ swim yet. I need lessons.',['can’t','doesn’t','isn’t'],0,'Can’t передаёт отсутствие умения, после него идёт swim.'],
    negative:['My brother ___ like tea.',['don’t','doesn’t','isn’t'],1,'My brother соответствует he. В отрицании нужен doesn’t.'],
    pronoun:['I can see the birds. I can see ___.',['they','their','them'],2,'После see нужна объектная форма them.'],
    plural:['One goose, two ___.',['gooses','geese','goose'],1,'У goose особое множественное число geese.'],
    preposition:['We read books ___ the evening.',['at','on','in'],2,'С частью дня the evening используется in.'],
    perfect:['She has just ___ a letter.',['write','wrote','written'],2,'После has нужна третья форма write, то есть written.'],
    continuous:['Look! The dog ___ now.',['is running','runs','ran'],0,'Действие идёт сейчас. Нужны is и форма с -ing.'],
    future:['Tomorrow it ___ sunny.',['was','will be','be'],1,'Tomorrow указывает на будущее, will be выражает будущее состояние.'],
    past:['We ___ to the park yesterday.',['go','went','going'],1,'Yesterday указывает на прошлое. Past Simple от go это went.'],
    third:['He ___ football on Sundays.',['play','plays','playing'],1,'He требует plays в Present Simple.'],
    base:['They ___ to school every day.',['walks','walk','walking'],1,'С they в Present Simple используется walk без -s.']
  };
  function practiceHTML(item,category) {
    if(item.ok || category!=='grammar_vocabulary')return '';
    const meta=(window.SP5_VPR_COACH_DATA||{})[item.id], p=meta && practice[meta.type];
    if(!p)return '';
    return '<details class="vpr-coach-practice"><summary>Проверить правило на примере</summary><p lang="en">'+esc(p[0])+
      '</p><div class="vpr-coach-options">'+p[1].map((o,i)=>'<button type="button" data-coach-choice="'+i+'">'+esc(o)+'</button>').join('')+
      '</div><p role="status" data-coach-result></p><span hidden data-coach-correct="'+p[2]+'">'+esc(p[3])+'</span></details>';
  }
  function checkPractice(button) {
    const box=button.closest('.vpr-coach-practice'); if(!box)return;
    const answer=box.querySelector('[data-coach-correct]'), result=box.querySelector('[data-coach-result]');
    const ok=button.dataset.coachChoice===answer.dataset.coachCorrect;
    result.textContent=ok?'Верно. '+answer.textContent:'Попробуй ещё раз. Проверь правило выше.';
    button.classList.toggle('is-correct',ok);button.classList.toggle('is-wrong',!ok);
  }
  function coachingText(c) {
    return c.reason+'\nПример: '+c.example.replace(/[⟦⟧]/g,'')+'\nКак исправить: '+c.action;
  }
  const stop=new Set('the a an is are was were be been to of in on at and or for he she it they his her their my your i you we this that with does do did not has have had from'.split(' '));
  const words=s=>(String(s||'').toLowerCase().match(/[a-z]+/g)||[]).filter(w=>w.length>2&&!stop.has(w));
  function evidence(text,question,right,category) {
    if (!text) return '';
    const target=new Set(words(question).concat(category==='reading'?words(right):[]));
    const sentences=String(text).match(/[^.!?]+[.!?]+(?:[”’"']|$)?|[^.!?]+$/g)||[];
    let best='', score=0;
    for(const sentence of sentences) {
      const common=new Set(words(sentence).filter(w=>target.has(w)));
      const n=common.size;
      if(n>score){score=n;best=sentence.trim();}
    }
    return score>=2?best:'';
  }
  function grammarSentence(q,right) {
    if (!q.passage || !q.part) return '';
    const re=new RegExp('([\\s]|^)'+q.part+'_{2,}','g');
    const sentence=String(q.passage).match(/[^.!?]+[.!?]+|[^.!?]+$/g)||[];
    return (sentence.find(s=>re.test(s))||'').trim().replace(new RegExp('([\\s]|^)'+q.part+'_{2,}','g'),'$1'+right);
  }
  function explanation(q,chosen,cat) {
    const right=q.options && q.options[q.answer] || '';
    if (cat==='grammar_vocabulary') {
      const line=grammarSentence(q,right);
      const opts=(q.options||[]).map(x=>String(x).toLowerCase().trim());
      let rule='Проверь смысл предложения и форму слова рядом с пропуском.';
      if(opts.every(x=>/^(am|is|are|was|were|be)$/.test(x))) rule='Форма be зависит от подлежащего и времени.';
      else if(opts.every(x=>/^(do|does|did|don't|doesn't|didn't)$/.test(x))) rule='Вспомни, как образуются вопросы и отрицания с do, does и did.';
      else if(opts.every(x=>/^(in|on|at|to|from|for|by|of)$/.test(x))) rule='Выбор предлога зависит от места, времени или направления.';
      else if(opts.every(x=>/^(some|any|much|many|a lot of)$/.test(x))) rule='Проверь, исчисляемое ли существительное и какой это тип предложения.';
      else if(opts.every(x=>/^(i|me|he|him|she|her|we|us|they|them|it|my|his|their|our)$/.test(x))) rule='Определи роль местоимения в предложении.';
      else if(opts.some(x=>/^(will |has |have |had |is |are |was |were )/.test(x))) rule='Посмотри на подлежащее и указатели времени, затем выбери форму глагола.';
      if (/\b(yesterday|last (week|month|year|night|saturday|sunday)|ago)\b/i.test(line)) rule+=' Слова о прошлом помогают выбрать прошедшее время.';
      else if (/\b(now|at the moment|right now)\b/i.test(line)) rule+=' Указатель времени помогает понять, происходит ли действие сейчас.';
      else if (/\b(every|usually|often|always|sometimes|never)\b/i.test(line)) rule+=' Эти слова часто указывают на привычное действие.';
      else if (/\b(tomorrow|next (week|month|year))\b/i.test(line)) rule+=' Обрати внимание на указание будущего времени.';
      return rule+(line?' Пример с правильной формой: '+line:' Правильная форма: '+right+'.');
    }
    const text=cat==='listening'?q.transcript:q.passage;
    const fragment=evidence(text,q.prompt,right,cat);
    if(cat==='listening') {
      const meaning=right==='True'?'Утверждение соответствует записи.':'Утверждение не соответствует записи.';
      return meaning+(fragment?' Сравни утверждение с фрагментом: «'+fragment+'»':' Прослушай запись ещё раз и сравни детали утверждения с тем, что говорит рассказчик.');
    }
    return fragment?'Найди в тексте информацию, которая отвечает на вопрос. Фрагмент для сравнения: «'+fragment+'» Правильный вариант: '+right+'.':
      'Найди в тексте ответ на вопрос и сравни его с вариантами. Правильный вариант: '+right+'.';
  }
  function record(category,set,selections,writingText) {
    const x=set[0];
    const items=category==='writing'?[]:set.map((q,i)=>({
      id:q.id,question:q.prompt,given:q.options[selections[i]]||'—',right:q.options[q.answer]||'',
      ok:selections[i]===q.answer,explanation:(()=> {
        const c=coaching({id:q.id,given:q.options[selections[i]]||'—',right:q.options[q.answer],ok:selections[i]===q.answer},category);
        return c?coachingText(c):explanation(q,selections[i],category);
      })()
    }));
    return {version:1,category,createdAt:new Date().toISOString(),title:names[category],
      context:category==='listening'?'':category==='writing'?String(x.prompt||'')+'\n'+String(x.passage||''):String(x.passage||''),
      transcript:category==='listening'?String(x.transcript||''):'',
      writingText:category==='writing'?String(writingText||'').slice(0,12000):'',items};
  }
  function reviewHTML(r) {
    const items=(r.items||[]).map((a,i)=>{
      const c=coaching(a,r.category);
      const example=c && r.category==='grammar_vocabulary' && c.example.includes('⟦')
        ? esc(c.example).replace('⟦','<mark>').replace('⟧','</mark>') : esc(c && c.example);
      const detail=c?'<p><b>Почему</b><br>'+esc(c.reason)+'</p>'+
        (c.example?'<p><b>Фрагмент для проверки</b><br><span lang="en">'+example+'</span></p>':'')+
        '<p><b>Как исправить</b><br>'+esc(c.action)+'</p>':'<p>'+esc(a.explanation)+'</p>';
      const meta=(window.SP5_VPR_COACH_DATA||{})[a.id];
      const corrected=r.category==='grammar_vocabulary' && meta && meta.right && a.right!==meta.right;
      const right=corrected?meta.right:a.right;
      const ok=corrected?a.given===right:a.ok;
      const correction=corrected?'<p>Ключ исправлен после этой попытки. В истории сохранён первоначальный балл.</p>':'';
      return '<article class="vpr-review-item '+(ok?'is-correct':'is-wrong')+'"><b>'+
        (i+1)+'. '+esc(a.question)+'</b><p class="vpr-verdict">'+(ok?'Верно':'Ошибка')+'</p><p>Ваш ответ: '+esc(a.given)+
        '<br>Правильный ответ: '+esc(right)+'</p>'+correction+detail+practiceHTML(a,r.category)+'</article>';
    }).join('');
    return items+(r.writingText?'<details><summary>Ваше письмо</summary><p class="vpr-passage">'+esc(r.writingText)+'</p></details>':'')+
      (r.context?'<details><summary>Исходный текст</summary><p class="vpr-passage">'+esc(r.context)+'</p></details>':'')+
      (r.transcript?'<details><summary>Скрипт аудиозаписи</summary><p class="vpr-passage">'+esc(r.transcript)+'</p></details>':'')+
      (r.category==='listening'&&!r.transcript?'<p class="vpr-note">Скрипт этой записи пока не подтверждён.</p>':'');
  }
  function historyHTML(limit) {
    const rows=history(), answers=rows.flatMap(r=>r.items), correct=answers.filter(a=>a.ok).length;
    return '<p class="vpr-note">Проверено ответов: '+answers.length+' · Верно: '+correct+' · Ошибок: '+(answers.length-correct)+
      '. Письма проверяются отдельно.</p>'+(rows.length?rows.slice(0,limit||20).map(r=>{
        const dt=new Date(r.createdAt);const date=isNaN(dt.getTime())?'':dt.toLocaleString('ru-RU');
        return '<details class="vpr-history-entry"><summary>'+esc(names[r.category])+' · '+esc(date)+
          (r.items.length?' · '+r.items.filter(a=>a.ok).length+'/'+r.items.length:' · письмо')+'</summary>'+reviewHTML(r)+'</details>';
      }).join(''):'<p>Завершите комплект ВПР, чтобы увидеть здесь ответы.</p>') + (rows.length>(limit||20)?'<button type="button" data-vpr="history-more">Показать ещё</button>':'');
  }
  let objectUrl=null, controller=null;
  function release() {
    if(controller){controller.abort();controller=null;}
    if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=null;}
  }
  function audioHTML(src,synthetic) {
    return (synthetic?'<p class="vpr-note">Учебная озвучка синтезированным голосом.</p>':'')+
      '<div class="vpr-player" data-vpr-player><audio controls preload="metadata" data-src="'+esc(src)+'"></audio>'+
      '<label>Позиция записи <input type="range" min="0" max="1000" value="0" disabled aria-label="Перемотать запись"></label>'+
      '<small role="status">Загрузка записи…</small></div>';
  }
  function attachAudio(root) {
    const p=root.querySelector('[data-vpr-player]');if(!p)return;
    const audio=p.querySelector('audio'), slider=p.querySelector('input'), status=p.querySelector('small');
    const src=audio.dataset.src;
    const format=n=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0');
    function update(){
      if(!Number.isFinite(audio.duration)||audio.duration<=0)return;
      slider.disabled=false;slider.value=String(Math.round(audio.currentTime/audio.duration*1000));
      status.textContent=format(audio.currentTime)+' / '+format(audio.duration);
    }
    audio.addEventListener('loadedmetadata',update);audio.addEventListener('timeupdate',update);
    slider.addEventListener('input',()=>{if(Number.isFinite(audio.duration))audio.currentTime=Number(slider.value)/1000*audio.duration;});
    audio.addEventListener('error',()=>{status.textContent='Не удалось загрузить запись.';});
    // A complete local blob makes seeking independent of server Range support.
    controller=new AbortController();const signal=controller.signal;
    fetch(src,{signal}).then(r=>{if(!r.ok)throw Error('audio');return r.blob();}).then(blob=>{
      if(signal.aborted||!p.isConnected)return;
      objectUrl=URL.createObjectURL(blob);audio.src=objectUrl;
    }).catch(()=>{if(!signal.aborted&&p.isConnected){audio.src=src;status.textContent='Загрузка записи…';}});
  }
  window.SP5_VPR_REVIEW={names,esc,save,history,record,reviewHTML,historyHTML,audioHTML,attachAudio,release,loadCoach,coaching,checkPractice};
})();
