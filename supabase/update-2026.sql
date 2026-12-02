-- Spotlight 5: assignments, writing submissions, teacher notes.
-- Run once in Supabase SQL Editor after schema.sql.

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  title text not null,
  description text,
  kind text not null default 'homework' check (kind in ('homework', 'drill')),
  module text,
  lesson_code text,
  test_id text,
  due_at timestamptz,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.writings (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  student_code text not null,
  student_name text,
  module text,
  lesson_code text,
  body text not null,
  updated_at timestamptz not null default now(),
  unique (class_id, student_code, module, lesson_code)
);

create table if not exists public.student_notes (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  student_code text not null,
  teacher_id uuid default auth.uid() references auth.users(id) on delete set null,
  note text not null,
  updated_at timestamptz not null default now(),
  unique (class_id, student_code)
);

alter table public.assignments enable row level security;
alter table public.writings enable row level security;
alter table public.student_notes enable row level security;

drop policy if exists "assignments_teacher_all" on public.assignments;
create policy "assignments_teacher_all" on public.assignments
  for all to authenticated
  using (exists (select 1 from public.classes c where c.id = assignments.class_id and c.owner_id = auth.uid()))
  with check (exists (select 1 from public.classes c where c.id = assignments.class_id and c.owner_id = auth.uid()));

drop policy if exists "writings_teacher_select" on public.writings;
create policy "writings_teacher_select" on public.writings
  for select to authenticated
  using (exists (select 1 from public.classes c where c.id = writings.class_id and c.owner_id = auth.uid()));

drop policy if exists "notes_teacher_all" on public.student_notes;
create policy "notes_teacher_all" on public.student_notes
  for all to authenticated
  using (exists (select 1 from public.classes c where c.id = student_notes.class_id and c.owner_id = auth.uid()))
  with check (exists (select 1 from public.classes c where c.id = student_notes.class_id and c.owner_id = auth.uid()));

-- Students read only the safe assignment fields for their class.
create or replace function public.get_assignments(p_class_code text)
returns table (
  id uuid, title text, description text, kind text, module text,
  lesson_code text, test_id text, due_at timestamptz, created_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select a.id, a.title, a.description, a.kind, a.module,
         a.lesson_code, a.test_id, a.due_at, a.created_at
  from public.assignments a
  join public.classes c on c.id = a.class_id
  where c.code = upper(trim(p_class_code))
  order by a.due_at nulls last, a.created_at desc;
$$;

revoke all on function public.get_assignments(text) from public;
grant execute on function public.get_assignments(text) to anon, authenticated;

-- Students submit a writing once per lesson; the teacher reads it through RLS.
create or replace function public.submit_writing(
  p_class_code text,
  p_student_code text,
  p_student_name text,
  p_module text,
  p_lesson text,
  p_body text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_class uuid;
begin
  select id into v_class from public.classes where code = upper(trim(p_class_code)) limit 1;
  if v_class is null then raise exception 'class not found'; end if;
  if p_body is null or length(trim(p_body)) < 1 then raise exception 'empty writing'; end if;

  insert into public.writings (class_id, student_code, student_name, module, lesson_code, body, updated_at)
  values (v_class, left(trim(p_student_code), 32), left(trim(coalesce(p_student_name, '')), 60),
          left(p_module, 80), left(p_lesson, 24), left(p_body, 4000), now())
  on conflict (class_id, student_code, module, lesson_code)
  do update set body = excluded.body, student_name = excluded.student_name, updated_at = now();

  return true;
end;
$$;

revoke all on function public.submit_writing(text, text, text, text, text, text) from public;
grant execute on function public.submit_writing(text, text, text, text, text, text) to anon, authenticated;

grant select, insert, update, delete on public.assignments to authenticated;
grant select on public.writings to authenticated;
grant select, insert, update, delete on public.student_notes to authenticated;

create index if not exists assignments_class_due_idx on public.assignments (class_id, due_at);
create index if not exists writings_class_updated_idx on public.writings (class_id, updated_at desc);
create index if not exists notes_class_student_idx on public.student_notes (class_id, student_code);
