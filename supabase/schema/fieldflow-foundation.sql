-- Fieldflow first-admin and membership foundation (additive; preserves Aquanic data)
create table if not exists public.fieldflow_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  phone text,
  role text not null check (role in ('admin','manager','sales','delivery_manager','delivery_staff','inventory_manager','accountant','viewer')),
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists fieldflow_members_role_active_idx on public.fieldflow_members(role, active);
alter table public.fieldflow_members enable row level security;
create or replace function private.fieldflow_is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.fieldflow_members m where m.user_id=auth.uid() and m.active=true and m.role='admin'); $$;
revoke all on function private.fieldflow_is_admin() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.fieldflow_is_admin() to authenticated;
drop policy if exists fieldflow_members_read_self_or_admin on public.fieldflow_members;
create policy fieldflow_members_read_self_or_admin on public.fieldflow_members for select to authenticated using (user_id=(select auth.uid()) or (select private.fieldflow_is_admin()));
drop policy if exists fieldflow_members_admin_insert on public.fieldflow_members;
create policy fieldflow_members_admin_insert on public.fieldflow_members for insert to authenticated with check ((select private.fieldflow_is_admin()));
drop policy if exists fieldflow_members_admin_update on public.fieldflow_members;
create policy fieldflow_members_admin_update on public.fieldflow_members for update to authenticated using ((select private.fieldflow_is_admin())) with check ((select private.fieldflow_is_admin()));
grant select,insert,update on public.fieldflow_members to authenticated;
create or replace function public.bootstrap_first_fieldflow_admin(p_user_id uuid,p_full_name text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_count integer;
begin
 if p_user_id is null or char_length(btrim(coalesce(p_full_name,'')))<2 then raise exception 'A valid authenticated user and full name are required'; end if;
 lock table public.fieldflow_members in exclusive mode;
 select count(*) into v_count from public.fieldflow_members;
 if v_count>0 then raise exception 'Fieldflow has already been bootstrapped'; end if;
 insert into public.fieldflow_members(user_id,full_name,role,active) values(p_user_id,btrim(p_full_name),'admin',true);
 return jsonb_build_object('ok',true,'role','admin');
end; $$;
revoke all on function public.bootstrap_first_fieldflow_admin(uuid,text) from public,anon,authenticated;
grant execute on function public.bootstrap_first_fieldflow_admin(uuid,text) to service_role;
