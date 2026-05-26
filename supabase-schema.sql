create table if not exists courses (
  id text primary key,
  course_code text not null default '',
  title text not null,
  version text not null default '',
  days numeric,
  price numeric,
  description text,
  created_at timestamptz not null default now()
);

alter table courses add column if not exists course_code text not null default '';
alter table courses add column if not exists version text not null default '';
alter table courses add column if not exists days numeric;
alter table courses add column if not exists price numeric;

create unique index if not exists courses_code_version_unique_ci
  on courses(lower(course_code), version)
  where version ~ '^[0-9]{2}\.[0-9]{2}\.[0-9]{2}$';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'courses_version_format_check'
  ) then
    alter table courses
      add constraint courses_version_format_check
      check (version ~ '^[0-9]{2}\.[0-9]{2}\.[0-9]{2}$')
      not valid;
  end if;
end $$;

create table if not exists materials (
  id text primary key,
  course_id text not null references courses(id) on delete cascade,
  title text not null,
  file_name text not null,
  file_path text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists events (
  id text primary key,
  course_id text not null references courses(id),
  title text not null unique,
  city text,
  venue text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  password text not null,
  manual_status text not null default 'active',
  created_at timestamptz not null default now()
);

create unique index if not exists events_title_unique on events(title);

create table if not exists event_students (
  id text primary key,
  event_id text not null references events(id) on delete cascade,
  phone text not null,
  name text,
  note text,
  created_at timestamptz not null default now(),
  unique(event_id, phone)
);

create table if not exists access_logs (
  id text primary key,
  event_id text not null references events(id) on delete cascade,
  phone text not null,
  session_id text,
  material_id text,
  action text not null,
  ip text,
  user_agent text,
  created_at timestamptz not null default now()
);

alter table access_logs add column if not exists session_id text;

create table if not exists student_sessions (
  id text primary key,
  event_id text not null references events(id) on delete cascade,
  phone text not null,
  session_id text not null,
  created_at timestamptz not null default now(),
  unique(event_id, phone)
);
