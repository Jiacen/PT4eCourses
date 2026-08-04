-- 已上线项目只需要在 Supabase SQL Editor 执行本文件一次。
-- 不会修改 courses、materials、events，也不会接触服务器 private_uploads/。

create table if not exists course_catalog (
  code text primary key,
  title text not null,
  days numeric not null check (days > 0),
  price numeric check (price is null or price >= 0),
  is_active boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table course_catalog enable row level security;
revoke all on table course_catalog from anon, authenticated;
grant select, insert, update, delete on table course_catalog to service_role;

-- 验证：应返回 course_catalog，且当前记录数允许为 0。
select to_regclass('public.course_catalog') as table_name,
       (select count(*) from course_catalog) as override_count;
