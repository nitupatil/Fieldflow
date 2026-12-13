create or replace function public.fieldflow_profit_loss_summary(p_from_date date default null,p_to_date date default null)
returns table(total_income numeric,total_expenses numeric,net_profit numeric)
language sql stable security invoker set search_path=''
as $$
 select coalesce(sum(case when a.account_type='income' then jl.credit-jl.debit else 0 end),0)::numeric,
 coalesce(sum(case when a.account_type='expense' then jl.debit-jl.credit else 0 end),0)::numeric,
 (coalesce(sum(case when a.account_type='income' then jl.credit-jl.debit else 0 end),0)-coalesce(sum(case when a.account_type='expense' then jl.debit-jl.credit else 0 end),0))::numeric
 from public.fieldflow_journal_lines jl join public.fieldflow_journal_entries je on je.id=jl.journal_id join public.fieldflow_accounts a on a.id=jl.account_id
 where je.status='posted' and a.account_type in ('income','expense') and (p_from_date is null or je.entry_date>=p_from_date) and (p_to_date is null or je.entry_date<=p_to_date);
$$;
revoke all on function public.fieldflow_profit_loss_summary(date,date) from public,anon,authenticated;
grant execute on function public.fieldflow_profit_loss_summary(date,date) to service_role;
