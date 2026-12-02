-- Spotlight 5: demo class with 29 anonymised students and two completed modules.
-- Run in Supabase SQL Editor. Safe to re-run: it recreates only the demo class events.
-- Real names of children are intentionally NOT used. Labels are "Ученик 01"..."Ученик 29".

do $$
declare
  v_class uuid;
  v_student int;
  v_module int;
  v_lesson int;
  v_q int;
  v_score int;
  v_name text;
  v_module_name text;
  v_lesson_code text;
  v_task_type text;
  v_correct boolean;
  v_answer text;
  v_chosen text;
  v_base timestamptz;
begin
  insert into public.classes (owner_id, code, name)
  select id, 'DEMO-6G-2026', '6Г · демо 29 учеников'
  from auth.users
  where email = 'nikitamitrasov@gmail.com'
  on conflict (code) do update set name = excluded.name;

  select id into v_class from public.classes where code = 'DEMO-6G-2026';
  if v_class is null then
    raise exception 'Teacher not found. Create the teacher user first.';
  end if;

  delete from public.events where class_id = v_class;

  for v_student in 1..29 loop
    v_name := 'Ученик ' || lpad(v_student::text, 2, '0');
    v_base := now() - ((30 - v_student) * interval '1 day');

    insert into public.events
      (class_id, class_code, student_code, event_type, metadata, created_at)
    values
      (v_class, 'DEMO-6G-2026', 'DEMO-' || lpad(v_student::text, 2, '0'),
       'student_join', jsonb_build_object('student_name', v_name, 'demo', true), v_base);

    for v_module in 1..2 loop
      v_module_name := case when v_module = 1 then 'School days' else 'That''s me' end;

      for v_lesson in 1..7 loop
        if v_lesson = 7 then
          v_lesson_code := 'PC';
        else
          v_lesson_code := v_module::text || chr(96 + v_lesson);
        end if;

        insert into public.events
          (class_id, class_code, student_code, event_type, module, lesson_code, metadata, created_at)
        values
          (v_class, 'DEMO-6G-2026', 'DEMO-' || lpad(v_student::text, 2, '0'),
           'lesson_open', v_module_name, v_lesson_code,
           jsonb_build_object('student_name', v_name, 'demo', true),
           v_base + (v_module * 6 + v_lesson) * interval '7 minutes');

        insert into public.events
          (class_id, class_code, student_code, event_type, module, lesson_code, metadata, created_at)
        values
          (v_class, 'DEMO-6G-2026', 'DEMO-' || lpad(v_student::text, 2, '0'),
           'lesson_complete', v_module_name, v_lesson_code,
           jsonb_build_object('student_name', v_name, 'demo', true),
           v_base + (v_module * 6 + v_lesson) * interval '7 minutes' + interval '5 minutes');
      end loop;

      -- A high but not identical test result: 16..20 / 20.
      v_score := 16 + ((v_student * 7 + v_module * 3) % 5);

      insert into public.events
        (class_id, class_code, student_code, event_type, module, task_type, metadata, created_at)
      values
        (v_class, 'DEMO-6G-2026', 'DEMO-' || lpad(v_student::text, 2, '0'),
         'test_start', v_module_name, 'test',
         jsonb_build_object('student_name', v_name, 'demo', true),
         v_base + (v_module * 10) * interval '1 hour');

      for v_q in 1..20 loop
        v_task_type := case (v_q % 4)
          when 0 then 'vocab'
          when 1 then 'grammar'
          when 2 then 'reading'
          else 'word'
        end;
        v_correct := ((v_q + v_student * 5 + v_module * 3) % 20) < v_score;

        if v_task_type = 'vocab' then
          v_answer := 'teacher';
          v_chosen := case when v_correct then v_answer else 'pencil' end;
        elsif v_task_type = 'grammar' then
          v_answer := 'is';
          v_chosen := case when v_correct then v_answer else 'are' end;
        elsif v_task_type = 'reading' then
          v_answer := 'True';
          v_chosen := case when v_correct then v_answer else 'False' end;
        else
          v_answer := 'школа';
          v_chosen := case when v_correct then v_answer else 'учитель' end;
        end if;

        insert into public.events
          (class_id, class_code, student_code, event_type, module, task_type, task_id, correct, metadata, created_at)
        values
          (v_class, 'DEMO-6G-2026', 'DEMO-' || lpad(v_student::text, 2, '0'),
           'test_answer', v_module_name, v_task_type, 'demo-' || v_module || '-' || v_q,
           v_correct,
           jsonb_build_object(
             'student_name', v_name,
             'demo', true,
             'question', v_module_name || ' · ' || v_task_type || ' · задание ' || v_q,
             'chosen', v_chosen,
             'answer', v_answer
           ),
           v_base + (v_module * 10) * interval '1 hour' + v_q * interval '2 minutes');
      end loop;

      insert into public.events
        (class_id, class_code, student_code, event_type, module, task_type, score, total, correct, metadata, created_at)
      values
        (v_class, 'DEMO-6G-2026', 'DEMO-' || lpad(v_student::text, 2, '0'),
         'test_complete', v_module_name, 'test', v_score, 20, true,
         jsonb_build_object('student_name', v_name, 'demo', true),
         v_base + (v_module * 10) * interval '1 hour' + interval '50 minutes');
    end loop;
  end loop;
end $$;

select count(*) as demo_events,
       count(distinct student_code) as demo_students
from public.events
where class_code = 'DEMO-6G-2026';
