-- Shared textbook library and ebook application data. Never stores PDF bytes.
-- Apply as the owner of db_materials_test or db_materials.
begin;
select pg_advisory_xact_lock(20261210, 1);
do $$ begin
  if current_database() not in ('db_materials_test','db_materials') then
    raise exception 'Refusing to apply materials schema to database %', current_database();
  end if;
end $$;

create schema if not exists library;
create schema if not exists ebook;
revoke all on schema library, ebook from public;

create table if not exists ebook.schema_migrations (
  version integer primary key,
  applied_at timestamptz not null default now()
);
create table if not exists ebook.platform_state (
  singleton boolean primary key default true check (singleton),
  environment text not null check (environment in ('test','production')),
  schema_version integer not null default 1
);
insert into ebook.platform_state(singleton,environment)
values(true, case current_database() when 'db_materials_test' then 'test' else 'production' end)
on conflict(singleton) do nothing;
do $$ begin
  if not exists (select 1 from ebook.platform_state where singleton and environment =
    case current_database() when 'db_materials_test' then 'test' else 'production' end) then
    raise exception 'Database environment marker does not match database name';
  end if;
end $$;
create table if not exists ebook.migration_batches (
  id text primary key,
  source_kind text not null,
  source_exported_at timestamptz not null,
  source_digest text not null,
  row_counts jsonb not null,
  imported_at timestamptz not null default now()
);

create table if not exists library.textbooks (
  id text primary key,
  course_code text not null unique check (course_code = upper(btrim(course_code)) and course_code <> ''),
  title text not null,
  language text,
  created_at timestamptz not null default now()
);
create table if not exists library.versions (
  id text primary key,
  textbook_id text not null references library.textbooks(id),
  kind text not null check (kind in ('reading','print')),
  version_name text not null check (btrim(version_name) <> ''),
  status text not null default 'published' check (status in ('draft','published','archived')),
  related_reading_version_id text,
  related_kind text not null default 'reading' check (related_kind = 'reading'),
  change_note text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique(textbook_id,kind,version_name),
  unique(id,kind),
  unique(id,textbook_id,kind),
  check (kind = 'print' or related_reading_version_id is null),
  foreign key(related_reading_version_id,textbook_id,related_kind) references library.versions(id,textbook_id,kind)
);
create table if not exists library.files (
  id text primary key,
  kind text not null check (kind in ('reading','print')),
  storage_key text not null unique,
  file_name text not null,
  mime_type text not null default 'application/pdf',
  byte_size bigint not null check (byte_size > 0),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  page_count integer check (page_count > 0),
  created_at timestamptz not null default now(),
  unique(id,kind),
  check (left(storage_key,length(kind)+1) = kind || '/'),
  check (storage_key !~ '(^|/)\.\.?(/|$)' and position(E'\\' in storage_key) = 0 and storage_key not like '%//%')
);
create table if not exists library.version_files (
  id text primary key,
  version_id text not null,
  file_id text not null,
  kind text not null check (kind in ('reading','print')),
  material_id text,
  title text not null,
  sort_order integer not null default 0,
  is_current boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key(version_id,kind) references library.versions(id,kind),
  foreign key(file_id,kind) references library.files(id,kind)
);
create unique index if not exists version_files_current_chapter on library.version_files(version_id,material_id)
  where is_current and material_id is not null;
create index if not exists version_files_file_idx on library.version_files(file_id);
create index if not exists versions_related_idx on library.versions(related_reading_version_id) where related_reading_version_id is not null;

create table if not exists ebook.course_catalog (
  code text primary key,
  title text not null,
  days numeric not null check (days > 0),
  price numeric check (price is null or price >= 0),
  is_active boolean not null default true,
  updated_at timestamptz not null default now()
);
create table if not exists ebook.courses (
  id text primary key,
  course_code text not null,
  title text not null,
  version text not null,
  days numeric,
  price numeric,
  description text,
  created_at timestamptz not null default now(),
  library_version_id text not null unique,
  library_kind text not null default 'reading' check (library_kind = 'reading'),
  foreign key(library_version_id,library_kind) references library.versions(id,kind)
);
create unique index if not exists courses_code_version_unique_ci on ebook.courses(lower(course_code),version);
create table if not exists ebook.materials (
  id text primary key,
  course_id text not null references ebook.courses(id) on delete cascade,
  title text not null,
  file_name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  library_file_id text not null,
  library_kind text not null default 'reading' check (library_kind = 'reading'),
  foreign key(library_file_id,library_kind) references library.files(id,kind)
);
create index if not exists materials_course_idx on ebook.materials(course_id,sort_order);
create index if not exists materials_file_idx on ebook.materials(library_file_id);
create table if not exists ebook.events (
  id text primary key,
  course_id text not null references ebook.courses(id),
  title text not null unique,
  city text,
  venue text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  password text not null,
  manual_status text not null default 'active' check (manual_status in ('active','paused','ended','archived')),
  created_at timestamptz not null default now()
);
create index if not exists events_course_idx on ebook.events(course_id);
create table if not exists ebook.event_students (
  id text primary key,
  event_id text not null references ebook.events(id) on delete cascade,
  phone text not null,
  name text,
  note text,
  created_at timestamptz not null default now(),
  unique(event_id,phone)
);
create index if not exists event_students_phone_idx on ebook.event_students(phone,event_id);
create table if not exists ebook.access_logs (
  id text primary key,
  event_id text not null references ebook.events(id) on delete cascade,
  phone text not null,
  session_id text,
  material_id text,
  action text not null,
  ip text,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists access_logs_event_time_idx on ebook.access_logs(event_id,created_at desc);
create index if not exists access_logs_created_idx on ebook.access_logs(created_at);
create table if not exists ebook.student_sessions (
  id text primary key,
  event_id text not null references ebook.events(id) on delete cascade,
  phone text not null,
  session_id text not null,
  created_at timestamptz not null default now(),
  unique(event_id,phone)
);

-- Policies are explicit; schema separation by itself does not restrict rows.
alter table library.versions enable row level security;
alter table library.files enable row level security;
alter table library.version_files enable row level security;
do $$
declare t text;
begin
  foreach t in array array['versions','files','version_files'] loop
    if not exists (select 1 from pg_policies where schemaname='library' and tablename=t and policyname='ebook_reading') then
      execute format('create policy ebook_reading on library.%I to ebook_app using (kind = ''reading'') with check (kind = ''reading'')',t);
    end if;
    if not exists (select 1 from pg_policies where schemaname='library' and tablename=t and policyname='print_access') then
      execute format('create policy print_access on library.%I for select to materials_print_app using (kind = ''print'')',t);
    end if;
  end loop;
end $$;

alter policy print_access on library.versions using (kind='print' and status='published');
alter policy print_access on library.version_files using (
  kind='print' and is_current and exists (select 1 from library.versions v where v.id=version_id and v.kind='print' and v.status='published')
);
alter policy print_access on library.files using (
  kind='print' and exists (select 1 from library.version_files vf where vf.file_id=files.id and vf.kind='print' and vf.is_current)
);
grant usage on schema ebook,library to ebook_app;
grant select,insert,update,delete on ebook.course_catalog,ebook.courses,ebook.materials,ebook.events,
  ebook.event_students,ebook.access_logs,ebook.student_sessions to ebook_app;
grant select on ebook.platform_state to ebook_app;
grant select,insert on library.textbooks,library.versions,library.files,library.version_files to ebook_app;
grant update(title) on library.textbooks to ebook_app;
grant update(status) on library.versions to ebook_app;
grant update(is_current) on library.version_files to ebook_app;
grant usage on schema library to materials_print_app;
grant select on library.textbooks,library.versions,library.files,library.version_files to materials_print_app;
revoke all on ebook.schema_migrations,ebook.migration_batches from ebook_app,materials_print_app;

insert into ebook.schema_migrations(version) values(1) on conflict(version) do nothing;
commit;
