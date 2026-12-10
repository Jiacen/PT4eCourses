-- Run once as a PostgreSQL administrator before database/schema.sql.
-- These are NOLOGIN privilege groups, not application credentials.
do $$
declare role_name text;
begin
  foreach role_name in array array['ebook_app','materials_print_app'] loop
    if not exists(select 1 from pg_roles where rolname=role_name) then
      execute format('create role %I nologin nosuperuser nocreatedb nocreaterole noreplication nobypassrls',role_name);
    elsif exists(select 1 from pg_roles where rolname=role_name and (rolsuper or rolcreatedb or rolcreaterole or rolbypassrls or rolcanlogin)) then
      raise exception 'Existing role % has unexpected privileges',role_name;
    end if;
  end loop;
end $$;
