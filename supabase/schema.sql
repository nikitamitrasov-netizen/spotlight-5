-- Spotlight 5: Supabase schema for anonymous learning events + teacher cabinet
-- Run this in Supabase SQL Editor once.

create extension if not exists pgcrypto;

create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  code text not null unique check (code ~ '^[A-Z0-9-]{3,24}$'),
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.events (
  id bigint generated always as identity primary key,
  class_id uuid not null references public.classes(id) on delete cascade,
  class_code text not null,
  student_code text not null,
  event_type text not null,
  module text,
  lesson_code text,
  task_type text,
  task_id text,
  correct boolean,
  score integer,
  total integer,
  duration_sec integer,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists events_class_created_idx on public.events (class_id, created_at desc);
create index if not exists events_class_student_idx on public.events (class_id, student_code);

alter table public.classes enable row level security;
alter table public.events enable row level security;

-- Teachers see only their own classes.
drop policy if exists "classes_select_own" on public.classes;
create policy "classes_select_own" on public.classes
  for select to authenticated
  using (owner_id = auth.uid());

drop policy if exists "classes_insert_own" on public.classes;
create policy "classes_insert_own" on public.classes
  for insert to authenticated
  with check (owner_id = auth.uid());

drop policy if exists "classes_update_own" on public.classes;
create policy "classes_update_own" on public.classes
  for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "classes_delete_own" on public.classes;
create policy "classes_delete_own" on public.classes
  for delete to authenticated
  using (owner_id = auth.uid());

-- Teachers see only events of their own classes.
drop policy if exists "events_select_own" on public.events;
create policy "events_select_own" on public.events
  for select to authenticated
  using (exists (
    select 1 from public.classes c
    where c.id = events.class_id and c.owner_id = auth.uid()
  ));

drop policy if exists "events_delete_own" on public.events;
create policy "events_delete_own" on public.events
  for delete to authenticated
  using (exists (
    select 1 from public.classes c
    where c.id = events.class_id and c.owner_id = auth.uid()
  ));

-- Students do not insert directly. They call this function with a class code.
create or replace function public.record_events(
  p_class_code text,
  p_student_code text,
  p_events jsonb
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_class_id uuid;
  v_count integer := 0;
  e jsonb;
begin
  if p_class_code is null or length(trim(p_class_code)) < 3 then
    raise exception 'class code is required';
  end if;
  if p_student_code is null or length(trim(p_student_code)) < 3 then
    raise exception 'student code is required';
  end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    raise exception 'events must be a JSON array';
  end if;

  select id into v_class_id
  from public.classes
  where code = upper(trim(p_class_code))
  limit 1;

  if v_class_id is null then
    raise exception 'class not found';
  end if;

  for e in select value from jsonb_array_elements(p_events) loop
    if v_count >= 100 then
      exit;
    end if;
    insert into public.events (
      class_id, class_code, student_code, event_type, module, lesson_code,
      task_type, task_id, correct, score, total, duration_sec, metadata, created_at
    ) values (
      v_class_id,
      upper(trim(p_class_code)),
      left(trim(p_student_code), 32),
      left(coalesce(e->>'event', 'unknown'), 40),
      left(e->>'module', 80),
      left(e->>'lesson', 24),
      left(e->>'task_type', 40),
      left(e->>'task_id', 120),
      nullif(e->>'correct', '')::boolean,
      nullif(e->>'score', '')::integer,
      nullif(e->>'total', '')::integer,
      nullif(e->>'duration', '')::integer,
      coalesce(e->'meta', '{}'::jsonb),
      coalesce(nullif(e->>'ts', '')::timestamptz, now())
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.record_events(text, text, jsonb) from public;
grant execute on function public.record_events(text, text, jsonb) to anon, authenticated;

grant select on public.classes to authenticated;
grant select, delete on public.events to authenticated;

-- Teachers create classes from the cabinet, not from SQL.
-- Create the teacher user in Authentication -> Users, then sign in on the site.
