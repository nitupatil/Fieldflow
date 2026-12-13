-- Partner ownership, monthly profit share and delivery-account support.
alter table public.fieldflow_members drop constraint if exists fieldflow_members_role_check;
alter table public.fieldflow_members add constraint fieldflow_members_role_check
 check(role in('admin','manager','sales','delivery_manager','delivery_staff','partner','inventory_manager','accountant','viewer'));

create table if not exists public.fieldflow_partner_shares(
 user_id uuid primary key references public.fieldflow_members(user_id) on delete cascade,
 share_percent numeric(5,2) not null check(share_percent>0 and share_percent<=100),
 effective_from date not null default (now() at time zone 'Asia/Kolkata')::date,
 updated_at timestamptz not null default now()
);
create table if not exists public.fieldflow_partner_settlements(
 id uuid primary key default gen_random_uuid(),
 partner_user_id uuid not null references public.fieldflow_members(user_id),
 amount numeric(14,2) not null check(amount>0),
 settlement_date date not null default (now() at time zone 'Asia/Kolkata')::date,
 payment_mode text not null check(payment_mode in('cash','upi','bank','card','other')),
 reference text,notes text,created_by uuid references auth.users(id),
 created_at timestamptz not null default now()
);
alter table public.fieldflow_partner_shares enable row level security;
alter table public.fieldflow_partner_settlements enable row level security;
drop policy if exists ff_partner_share_admin_read on public.fieldflow_partner_shares;
create policy ff_partner_share_admin_read on public.fieldflow_partner_shares for select to authenticated
 using(private.fieldflow_has_role(array['admin','accountant']) or user_id=auth.uid());
drop policy if exists ff_partner_settlement_read on public.fieldflow_partner_settlements;
create policy ff_partner_settlement_read on public.fieldflow_partner_settlements for select to authenticated
 using(private.fieldflow_has_role(array['admin','accountant']) or partner_user_id=auth.uid());
grant select on public.fieldflow_partner_shares,public.fieldflow_partner_settlements to authenticated;

create or replace view public.fieldflow_monthly_profit_summary with(security_invoker=true) as
select date_trunc('month',je.entry_date)::date month_start,
 sum(case when a.account_type='income' then jl.credit-jl.debit else 0 end)::numeric(14,2) total_income,
 sum(case when a.account_type='expense' then jl.debit-jl.credit else 0 end)::numeric(14,2) total_expenses,
 (sum(case when a.account_type='income' then jl.credit-jl.debit else 0 end)-
  sum(case when a.account_type='expense' then jl.debit-jl.credit else 0 end))::numeric(14,2) net_profit
from public.fieldflow_journal_entries je
join public.fieldflow_journal_lines jl on jl.journal_id=je.id
join public.fieldflow_accounts a on a.id=jl.account_id
where je.status='posted' and a.account_type in('income','expense')
group by date_trunc('month',je.entry_date)::date;

create or replace function public.set_fieldflow_partner_share(p_user_id uuid,p_share_percent numeric)
returns void language plpgsql security definer set search_path=''
as $$
declare v_total numeric(7,2);
begin
 if p_user_id is null or p_share_percent<=0 or p_share_percent>100 then raise exception 'Partner share must be between 0.01 and 100 percent'; end if;
 if not exists(select 1 from public.fieldflow_members where user_id=p_user_id and role='partner' and active) then raise exception 'Select an active partner account'; end if;
 select coalesce(sum(share_percent),0) into v_total from public.fieldflow_partner_shares where user_id<>p_user_id;
 if v_total+p_share_percent>100 then raise exception 'Total partner ownership cannot exceed 100 percent'; end if;
 insert into public.fieldflow_partner_shares(user_id,share_percent) values(p_user_id,p_share_percent)
 on conflict(user_id) do update set share_percent=excluded.share_percent,updated_at=now();
end; $$;
revoke all on function public.set_fieldflow_partner_share(uuid,numeric) from public,anon,authenticated;
grant execute on function public.set_fieldflow_partner_share(uuid,numeric) to service_role;
grant select on public.fieldflow_monthly_profit_summary to authenticated;
