-- Fieldflow v2 operations schema. Additive only; never drops Aquanic source tables or rows.
-- Requires fieldflow_members from fieldflow-foundation.sql.
-- See the deployed functions for the service-side API and transaction orchestration.

create or replace function private.fieldflow_has_role(p_roles text[])
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.fieldflow_members m where m.user_id=auth.uid() and m.active and m.role=any(p_roles)); $$;
revoke all on function private.fieldflow_has_role(text[]) from public,anon;
grant execute on function private.fieldflow_has_role(text[]) to authenticated;

create table if not exists public.fieldflow_inventory_items(
 id uuid primary key default gen_random_uuid(),sku text not null unique,name text not null,
 category text not null default 'container',unit_label text not null default 'piece',
 source_product_id uuid references public.aquanic_products(id) on delete set null,
 is_returnable boolean not null default true,tracks_condition boolean not null default true,
 reorder_level integer not null default 0 check(reorder_level>=0),active boolean not null default true,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
insert into public.fieldflow_inventory_items(sku,name,category,unit_label,source_product_id,is_returnable,tracks_condition,active)
select sku,name,'container',case when size_ltr=20 then 'jar' else 'bottle' end,id,true,true,active from public.aquanic_products
on conflict(sku) do update set name=excluded.name,source_product_id=excluded.source_product_id,active=excluded.active,updated_at=now();

create table if not exists public.fieldflow_inventory_movements(
 id uuid primary key default gen_random_uuid(),reference text not null unique,
 movement_type text not null check(movement_type in('opening','purchase','refill','delivery','customer_return','staff_transfer','adjustment','damage','write_off','stock_take')),
 status text not null default 'pending' check(status in('pending','posted','rejected','reversed')),
 order_id uuid references public.aquanic_orders(id) on delete set null,
 customer_id uuid references public.aquanic_customers(id) on delete set null,
 staff_user_id uuid references auth.users(id) on delete set null,
 created_by uuid references auth.users(id) on delete set null,
 verified_by uuid references auth.users(id) on delete set null,note text,
 proposed_entries jsonb not null default '[]'::jsonb check(jsonb_typeof(proposed_entries)='array'),
 metadata jsonb not null default '{}'::jsonb,created_at timestamptz not null default now(),posted_at timestamptz
);
create index if not exists ff_inv_movements_created_idx on public.fieldflow_inventory_movements(created_at desc);
create index if not exists ff_inv_movements_staff_idx on public.fieldflow_inventory_movements(staff_user_id,created_at desc);

create table if not exists public.fieldflow_inventory_balances(
 id uuid primary key default gen_random_uuid(),item_id uuid not null references public.fieldflow_inventory_items(id),
 condition text not null check(condition in('empty','filled','damaged','unclassified')),
 location_type text not null check(location_type in('depot','customer','staff','refill')),location_id uuid,
 quantity_on_hand integer not null default 0 check(quantity_on_hand>=0),updated_at timestamptz not null default now(),
 constraint ff_inv_balance_location_ck check((location_type='depot' and location_id is null) or(location_type<>'depot' and location_id is not null)),
 constraint ff_inv_balance_unique unique nulls not distinct(item_id,condition,location_type,location_id)
);
create table if not exists public.fieldflow_inventory_ledger(
 id uuid primary key default gen_random_uuid(),movement_id uuid not null references public.fieldflow_inventory_movements(id),
 item_id uuid not null references public.fieldflow_inventory_items(id),
 condition text not null check(condition in('empty','filled','damaged','unclassified')),
 location_type text not null check(location_type in('depot','customer','staff','refill')),location_id uuid,
 quantity_delta integer not null check(quantity_delta<>0),created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 constraint ff_inv_ledger_location_ck check((location_type='depot' and location_id is null) or(location_type<>'depot' and location_id is not null))
);
create index if not exists ff_inv_ledger_item_idx on public.fieldflow_inventory_ledger(item_id,created_at desc);
create index if not exists ff_inv_ledger_movement_idx on public.fieldflow_inventory_ledger(movement_id);

create or replace function private.apply_fieldflow_inventory_entries(p_movement_id uuid,p_entries jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare m public.fieldflow_inventory_movements%rowtype; e jsonb; iid uuid; cond text; loc text; lid uuid; delta integer; n integer:=0;
begin
 if p_movement_id is null or jsonb_typeof(p_entries)<>'array' or jsonb_array_length(p_entries)=0 or jsonb_array_length(p_entries)>100 then raise exception 'A movement and 1–100 ledger entries are required'; end if;
 select * into m from public.fieldflow_inventory_movements where id=p_movement_id for update;
 if not found then raise exception 'Inventory movement not found'; end if;
 if m.status<>'pending' then raise exception 'Only pending movements can be posted'; end if;
 for e in select value from jsonb_array_elements(p_entries) loop
  iid:=(e->>'item_id')::uuid;cond:=e->>'condition';loc:=e->>'location_type';lid:=nullif(e->>'location_id','')::uuid;delta:=(e->>'quantity_delta')::integer;
  if delta=0 or cond not in('empty','filled','damaged','unclassified') or loc not in('depot','customer','staff','refill') then raise exception 'Invalid inventory ledger line'; end if;
  if (loc='depot' and lid is not null) or (loc<>'depot' and lid is null) then raise exception 'Inventory location ID does not match location type'; end if;
  if not exists(select 1 from public.fieldflow_inventory_items where id=iid and active) then raise exception 'Inventory item is missing or inactive'; end if;
  insert into public.fieldflow_inventory_balances(item_id,condition,location_type,location_id,quantity_on_hand) values(iid,cond,loc,lid,delta)
  on conflict(item_id,condition,location_type,location_id) do update set quantity_on_hand=public.fieldflow_inventory_balances.quantity_on_hand+excluded.quantity_on_hand,updated_at=now();
  insert into public.fieldflow_inventory_ledger(movement_id,item_id,condition,location_type,location_id,quantity_delta,created_by) values(p_movement_id,iid,cond,loc,lid,delta,m.created_by);
  n:=n+1;
 end loop;
 update public.fieldflow_inventory_movements set status='posted',posted_at=now(),proposed_entries=p_entries where id=p_movement_id;
 return jsonb_build_object('ok',true,'movement_id',p_movement_id,'ledger_lines',n);
end; $$;
revoke all on function private.apply_fieldflow_inventory_entries(uuid,jsonb) from public,anon,authenticated;
grant execute on function private.apply_fieldflow_inventory_entries(uuid,jsonb) to service_role;
create or replace function public.post_fieldflow_inventory_entries(p_movement_id uuid,p_entries jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$ begin return private.apply_fieldflow_inventory_entries(p_movement_id,p_entries); end; $$;
revoke all on function public.post_fieldflow_inventory_entries(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.post_fieldflow_inventory_entries(uuid,jsonb) to service_role;

create table if not exists public.fieldflow_accounts(
 id uuid primary key default gen_random_uuid(),code text not null unique,name text not null,
 account_type text not null check(account_type in('asset','liability','equity','income','expense')),
 active boolean not null default true,created_at timestamptz not null default now()
);
insert into public.fieldflow_accounts(code,name,account_type) values
 ('CASH','Cash on hand','asset'),('BANK','Bank / UPI clearing','asset'),
 ('ACCOUNTS_RECEIVABLE','Customer receivables','asset'),('STAFF_CASH_CUSTODY','Cash held by delivery staff','asset'),
 ('INVENTORY_ASSET','Inventory asset','asset'),('JAR_DEPOSIT_LIABILITY','Customer jar deposits','liability'),
 ('STAFF_PAYABLE','Staff payable / commission','liability'),('SUPPLIER_PAYABLE','Supplier payable','liability'),
 ('SALES_REVENUE','Product sales revenue','income'),('DELIVERY_REVENUE','Delivery revenue','income'),
 ('OPERATING_EXPENSE','Operating expenses','expense') on conflict(code) do nothing;

create table if not exists public.fieldflow_journal_entries(
 id uuid primary key default gen_random_uuid(),reference text not null unique,
 entry_date date not null default (now() at time zone 'Asia/Kolkata')::date,
 description text not null,source_type text,source_id uuid,
 status text not null default 'posted' check(status in('draft','posted','reversed')),
 created_by uuid references auth.users(id) on delete set null,posted_at timestamptz not null default now(),created_at timestamptz not null default now()
);
create table if not exists public.fieldflow_journal_lines(
 id uuid primary key default gen_random_uuid(),journal_id uuid not null references public.fieldflow_journal_entries(id),
 account_id uuid not null references public.fieldflow_accounts(id),
 customer_id uuid references public.aquanic_customers(id) on delete set null,
 staff_user_id uuid references auth.users(id) on delete set null,
 debit numeric(14,2) not null default 0 check(debit>=0),credit numeric(14,2) not null default 0 check(credit>=0),
 memo text,created_at timestamptz not null default now(),
 constraint ff_journal_line_one_side_ck check((debit>0 and credit=0) or(credit>0 and debit=0))
);
create index if not exists ff_journal_customer_idx on public.fieldflow_journal_lines(customer_id,created_at desc);
create index if not exists ff_journal_staff_idx on public.fieldflow_journal_lines(staff_user_id,created_at desc);

create or replace function private.post_fieldflow_journal(p_journal jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare jid uuid; ln jsonb; d numeric(14,2); c numeric(14,2); n integer;
begin
 if jsonb_typeof(p_journal->'lines')<>'array' then raise exception 'Journal lines are required'; end if;
 select coalesce(sum((x->>'debit')::numeric),0),coalesce(sum((x->>'credit')::numeric),0),count(*) into d,c,n from jsonb_array_elements(p_journal->'lines') x;
 if n<2 or d<=0 or d<>c then raise exception 'Journal must have at least two balanced debit/credit lines'; end if;
 insert into public.fieldflow_journal_entries(reference,entry_date,description,source_type,source_id,created_by)
 values(coalesce(nullif(p_journal->>'reference',''),'JV-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12))),
 coalesce((p_journal->>'entry_date')::date,(now() at time zone 'Asia/Kolkata')::date),
 coalesce(nullif(p_journal->>'description',''),'Journal entry'),p_journal->>'source_type',
 nullif(p_journal->>'source_id','')::uuid,nullif(p_journal->>'created_by','')::uuid) returning id into jid;
 for ln in select value from jsonb_array_elements(p_journal->'lines') loop
  if coalesce((ln->>'debit')::numeric,0)<0 or coalesce((ln->>'credit')::numeric,0)<0 or
   (coalesce((ln->>'debit')::numeric,0)>0 and coalesce((ln->>'credit')::numeric,0)>0) or
   (coalesce((ln->>'debit')::numeric,0)=0 and coalesce((ln->>'credit')::numeric,0)=0) then raise exception 'Invalid journal line'; end if;
  insert into public.fieldflow_journal_lines(journal_id,account_id,customer_id,staff_user_id,debit,credit,memo)
  values(jid,(ln->>'account_id')::uuid,nullif(ln->>'customer_id','')::uuid,nullif(ln->>'staff_user_id','')::uuid,
   coalesce((ln->>'debit')::numeric,0),coalesce((ln->>'credit')::numeric,0),ln->>'memo');
 end loop;
 return jsonb_build_object('ok',true,'journal_id',jid,'debit',d,'credit',c);
end; $$;
revoke all on function private.post_fieldflow_journal(jsonb) from public,anon,authenticated;
grant execute on function private.post_fieldflow_journal(jsonb) to service_role;
create or replace function public.post_fieldflow_journal(p_journal jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$ begin return private.post_fieldflow_journal(p_journal); end; $$;
revoke all on function public.post_fieldflow_journal(jsonb) from public,anon,authenticated;
grant execute on function public.post_fieldflow_journal(jsonb) to service_role;

create table if not exists public.fieldflow_payments(
 id uuid primary key default gen_random_uuid(),receipt_number text not null unique,
 party_type text not null check(party_type in('customer','staff','supplier','other')),
 purpose text not null default 'order_payment' check(purpose in('order_payment','jar_deposit','staff_deposit','supplier_payment','expense','commission_accrual','commission_paid','customer_refund')),
 customer_id uuid references public.aquanic_customers(id) on delete set null,
 staff_user_id uuid references auth.users(id) on delete set null,order_id uuid references public.aquanic_orders(id) on delete set null,
 direction text not null check(direction in('in','out')),payment_mode text not null check(payment_mode in('cash','upi','bank','card','other')),
 amount numeric(14,2) not null check(amount>0),reference text,description text,
 collected_by uuid references auth.users(id) on delete set null,verified_by uuid references auth.users(id) on delete set null,
 status text not null default 'pending' check(status in('pending','posted','reversed')),
 journal_id uuid references public.fieldflow_journal_entries(id) on delete set null,
 created_at timestamptz not null default now(),posted_at timestamptz
);
create index if not exists ff_payments_customer_idx on public.fieldflow_payments(customer_id,created_at desc);
create index if not exists ff_payments_staff_idx on public.fieldflow_payments(staff_user_id,created_at desc);

create table if not exists public.fieldflow_whatsapp_rules(
 id uuid primary key default gen_random_uuid(),event_key text not null unique,template_name text not null,
 language_code text not null default 'en_US' check(language_code ~ '^[a-z]{2}_[A-Z]{2}$'),
 components jsonb not null default '[]'::jsonb,active boolean not null default true,
 updated_by uuid references auth.users(id) on delete set null,updated_at timestamptz not null default now()
);
create table if not exists public.fieldflow_whatsapp_outbox(
 id uuid primary key default gen_random_uuid(),event_key text not null,dedupe_key text not null unique,
 order_id uuid references public.aquanic_orders(id) on delete set null,
 customer_id uuid references public.aquanic_customers(id) on delete set null,recipient_phone text,
 payload jsonb not null default '{}'::jsonb,status text not null default 'pending'
 check(status in('pending','processing','sent','failed','needs_template')),
 attempts integer not null default 0,next_attempt_at timestamptz not null default now(),locked_at timestamptz,
 meta_message_id text,last_error text,created_at timestamptz not null default now(),sent_at timestamptz
);
create index if not exists ff_whatsapp_outbox_ready_idx on public.fieldflow_whatsapp_outbox(status,next_attempt_at,created_at);

-- The live order trigger inserts durable outbox rows; the worker sends only approved configured templates.
create or replace function private.queue_fieldflow_order_whatsapp_event()
returns trigger language plpgsql security definer set search_path=''
as $$
declare ph text; cn text; sn text; ev text; dedupe text; payload jsonb;
begin
 select whatsapp_number,full_name into ph,cn from public.aquanic_customers where id=new.customer_id;
 ph:=coalesce(ph,new.customer_phone_snapshot);
 if new.assigned_to is not null then select full_name into sn from public.fieldflow_members where user_id=new.assigned_to; end if;
 payload:=jsonb_build_object('order_number',new.order_number,'status',new.status,'total_amount',new.total_amount,
 'customer_name',coalesce(cn,'Customer'),'delivery_location_url',new.delivery_location_url,'delivery_staff_name',sn);
 if tg_op='INSERT' then
  ev:='order_received';dedupe:=ev||':'||new.id::text;
  insert into public.fieldflow_whatsapp_outbox(event_key,dedupe_key,order_id,customer_id,recipient_phone,payload)
  values(ev,dedupe,new.id,new.customer_id,ph,payload) on conflict(dedupe_key) do nothing;
 else
  if old.status is distinct from new.status then
   ev:=case new.status when 'confirmed' then 'order_confirmed' when 'preparing' then 'order_preparing'
   when 'out_for_delivery' then 'out_for_delivery' when 'delivered' then 'order_delivered'
   when 'cancelled' then 'order_cancelled' else null end;
   if ev is not null then
    dedupe:=ev||':'||new.id::text||':'||new.status;
    insert into public.fieldflow_whatsapp_outbox(event_key,dedupe_key,order_id,customer_id,recipient_phone,payload)
    values(ev,dedupe,new.id,new.customer_id,ph,payload) on conflict(dedupe_key) do nothing;
   end if;
  end if;
  if old.assigned_to is distinct from new.assigned_to and new.assigned_to is not null then
   ev:='delivery_assigned';dedupe:=ev||':'||new.id::text||':'||new.assigned_to::text;
   insert into public.fieldflow_whatsapp_outbox(event_key,dedupe_key,order_id,customer_id,recipient_phone,payload)
   values(ev,dedupe,new.id,new.customer_id,ph,payload) on conflict(dedupe_key) do nothing;
  end if;
 end if;
 return new;
end; $$;
revoke all on function private.queue_fieldflow_order_whatsapp_event() from public,anon;
grant execute on function private.queue_fieldflow_order_whatsapp_event() to authenticated,service_role;
drop trigger if exists fieldflow_order_whatsapp_event on public.aquanic_orders;
create trigger fieldflow_order_whatsapp_event after insert or update of status,assigned_to on public.aquanic_orders
for each row execute function private.queue_fieldflow_order_whatsapp_event();

create or replace function public.claim_fieldflow_whatsapp_outbox(p_limit integer default 25)
returns setof public.fieldflow_whatsapp_outbox language sql security definer set search_path=''
as $$
 with picked as (
  select id from public.fieldflow_whatsapp_outbox
  where ((status in('pending','failed') and next_attempt_at<=now()) or(status='processing' and locked_at<now()-interval '5 minutes'))
  order by created_at for update skip locked limit greatest(1,least(coalesce(p_limit,25),100))
 )
 update public.fieldflow_whatsapp_outbox o set status='processing',locked_at=now(),attempts=o.attempts+1
 from picked where o.id=picked.id returning o.*;
$$;
revoke all on function public.claim_fieldflow_whatsapp_outbox(integer) from public,anon,authenticated;
grant execute on function public.claim_fieldflow_whatsapp_outbox(integer) to service_role;

alter table public.fieldflow_inventory_items enable row level security;
alter table public.fieldflow_inventory_movements enable row level security;
alter table public.fieldflow_inventory_balances enable row level security;
alter table public.fieldflow_inventory_ledger enable row level security;
alter table public.fieldflow_accounts enable row level security;
alter table public.fieldflow_journal_entries enable row level security;
alter table public.fieldflow_journal_lines enable row level security;
alter table public.fieldflow_payments enable row level security;
alter table public.fieldflow_whatsapp_rules enable row level security;
alter table public.fieldflow_whatsapp_outbox enable row level security;

drop policy if exists ff_inventory_items_read on public.fieldflow_inventory_items;
create policy ff_inventory_items_read on public.fieldflow_inventory_items for select to authenticated using((select private.fieldflow_has_role(array['admin','manager','sales','delivery_manager','delivery_staff','inventory_manager','accountant','viewer'])));
drop policy if exists ff_inventory_items_manage on public.fieldflow_inventory_items;
-- All inventory writes are routed through the role-checked fieldflow-api Edge Function.
drop policy if exists ff_inventory_movements_read on public.fieldflow_inventory_movements;
create policy ff_inventory_movements_read on public.fieldflow_inventory_movements for select to authenticated using((select private.fieldflow_has_role(array['admin','manager','inventory_manager','accountant','viewer'])) or(staff_user_id=(select auth.uid()) and(select private.fieldflow_has_role(array['delivery_staff','delivery_manager']))) or(created_by=(select auth.uid()) and(select private.fieldflow_has_role(array['delivery_staff','delivery_manager']))));
drop policy if exists ff_inventory_balances_read on public.fieldflow_inventory_balances;
create policy ff_inventory_balances_read on public.fieldflow_inventory_balances for select to authenticated using((select private.fieldflow_has_role(array['admin','manager','inventory_manager','accountant','viewer'])) or(location_type='staff' and location_id=(select auth.uid()) and(select private.fieldflow_has_role(array['delivery_staff','delivery_manager']))));
drop policy if exists ff_inventory_ledger_read on public.fieldflow_inventory_ledger;
create policy ff_inventory_ledger_read on public.fieldflow_inventory_ledger for select to authenticated using((select private.fieldflow_has_role(array['admin','manager','inventory_manager','accountant','viewer'])) or exists(select 1 from public.fieldflow_inventory_movements m where m.id=movement_id and(m.staff_user_id=(select auth.uid()) or m.created_by=(select auth.uid())) and(select private.fieldflow_has_role(array['delivery_staff','delivery_manager']))));
drop policy if exists ff_accounts_read on public.fieldflow_accounts;
create policy ff_accounts_read on public.fieldflow_accounts for select to authenticated using((select private.fieldflow_has_role(array['admin','manager','accountant','viewer'])));
drop policy if exists ff_journal_entries_read on public.fieldflow_journal_entries;
create policy ff_journal_entries_read on public.fieldflow_journal_entries for select to authenticated using((select private.fieldflow_has_role(array['admin','manager','accountant','viewer'])));
drop policy if exists ff_journal_lines_read on public.fieldflow_journal_lines;
create policy ff_journal_lines_read on public.fieldflow_journal_lines for select to authenticated using((select private.fieldflow_has_role(array['admin','manager','accountant','viewer'])));
drop policy if exists ff_payments_read on public.fieldflow_payments;
create policy ff_payments_read on public.fieldflow_payments for select to authenticated using((select private.fieldflow_has_role(array['admin','manager','accountant','viewer'])) or(collected_by=(select auth.uid()) and(select private.fieldflow_has_role(array['delivery_staff','delivery_manager']))));
drop policy if exists ff_whatsapp_rules_read on public.fieldflow_whatsapp_rules;
create policy ff_whatsapp_rules_read on public.fieldflow_whatsapp_rules for select to authenticated using((select private.fieldflow_has_role(array['admin','manager'])));
drop policy if exists ff_whatsapp_outbox_read on public.fieldflow_whatsapp_outbox;
create policy ff_whatsapp_outbox_read on public.fieldflow_whatsapp_outbox for select to authenticated using((select private.fieldflow_has_role(array['admin','manager'])));

grant select on public.fieldflow_inventory_items,public.fieldflow_inventory_movements,public.fieldflow_inventory_balances,public.fieldflow_inventory_ledger,
 public.fieldflow_accounts,public.fieldflow_journal_entries,public.fieldflow_journal_lines,public.fieldflow_payments,
 public.fieldflow_whatsapp_rules,public.fieldflow_whatsapp_outbox to authenticated;

create or replace view public.fieldflow_inventory_summary with(security_invoker=true) as
select i.id item_id,i.sku,i.name,i.unit_label,i.active,
 coalesce(sum(b.quantity_on_hand) filter(where b.location_type='depot' and b.condition='empty'),0)::bigint depot_empty,
 coalesce(sum(b.quantity_on_hand) filter(where b.location_type='depot' and b.condition='filled'),0)::bigint depot_filled,
 coalesce(sum(b.quantity_on_hand) filter(where b.location_type='customer'),0)::bigint with_customers,
 coalesce(sum(b.quantity_on_hand) filter(where b.location_type='staff'),0)::bigint with_staff,
 coalesce(sum(b.quantity_on_hand) filter(where b.location_type='refill'),0)::bigint in_refill,
 coalesce(sum(b.quantity_on_hand),0)::bigint total_tracked
from public.fieldflow_inventory_items i left join public.fieldflow_inventory_balances b on b.item_id=i.id
group by i.id,i.sku,i.name,i.unit_label,i.active;

create or replace view public.fieldflow_customer_ledger with(security_invoker=true) as
select jl.id line_id,je.id journal_id,je.entry_date,je.reference,je.description,a.code account_code,a.name account_name,
 jl.customer_id,jl.debit,jl.credit,sum(jl.debit-jl.credit) over(partition by jl.customer_id order by je.entry_date,je.created_at,je.id,jl.id) running_balance
from public.fieldflow_journal_lines jl join public.fieldflow_journal_entries je on je.id=jl.journal_id
join public.fieldflow_accounts a on a.id=jl.account_id where jl.customer_id is not null and je.status='posted';

create or replace view public.fieldflow_staff_ledger with(security_invoker=true) as
select jl.id line_id,je.id journal_id,je.entry_date,je.reference,je.description,a.code account_code,a.name account_name,
 jl.staff_user_id,jl.debit,jl.credit,sum(jl.debit-jl.credit) over(partition by jl.staff_user_id order by je.entry_date,je.created_at,je.id,jl.id) running_balance
from public.fieldflow_journal_lines jl join public.fieldflow_journal_entries je on je.id=jl.journal_id
join public.fieldflow_accounts a on a.id=jl.account_id where jl.staff_user_id is not null and je.status='posted';
grant select on public.fieldflow_inventory_summary,public.fieldflow_customer_ledger,public.fieldflow_staff_ledger to authenticated;

-- Additional WhatsApp notifications after verified receipts and stock movements.
create or replace function private.queue_fieldflow_payment_whatsapp_event()
returns trigger language plpgsql security definer set search_path=''
as $$
declare ph text; cn text; ev text;
begin
 if old.status is distinct from new.status and new.status='posted' and new.direction='in' and new.customer_id is not null then
  select whatsapp_number,full_name into ph,cn from public.aquanic_customers where id=new.customer_id;
  ev:=case when new.purpose='jar_deposit' then 'jar_deposit_received' else 'payment_received' end;
  insert into public.fieldflow_whatsapp_outbox(event_key,dedupe_key,customer_id,recipient_phone,payload)
  values(ev,ev||':'||new.id::text,new.customer_id,ph,jsonb_build_object('receipt_number',new.receipt_number,'amount',new.amount,'payment_mode',new.payment_mode,'customer_name',coalesce(cn,'Customer'),'description',new.description))
  on conflict(dedupe_key) do nothing;
 end if;
 return new;
end; $$;
revoke all on function private.queue_fieldflow_payment_whatsapp_event() from public,anon;
grant execute on function private.queue_fieldflow_payment_whatsapp_event() to service_role;
drop trigger if exists fieldflow_payment_whatsapp_event on public.fieldflow_payments;
create trigger fieldflow_payment_whatsapp_event after update of status on public.fieldflow_payments
for each row execute function private.queue_fieldflow_payment_whatsapp_event();

create or replace function private.queue_fieldflow_inventory_whatsapp_event()
returns trigger language plpgsql security definer set search_path=''
as $$
declare ph text; cn text; ev text; qty integer:=0; e jsonb;
begin
 if old.status is distinct from new.status and new.status='posted' and new.customer_id is not null then
  select whatsapp_number,full_name into ph,cn from public.aquanic_customers where id=new.customer_id;
  if new.movement_type='refill' then
   ev:='refill_completed';
   for e in select value from jsonb_array_elements(new.proposed_entries) loop
    if e->>'condition'='filled' and (e->>'quantity_delta')::integer>0 then qty:=qty+(e->>'quantity_delta')::integer; end if;
   end loop;
  elsif new.movement_type='delivery' then
   ev:='empty_jars_collected';
   for e in select value from jsonb_array_elements(new.proposed_entries) loop
    if e->>'condition'='empty' and e->>'location_type'='customer' and (e->>'quantity_delta')::integer<0 then qty:=qty+abs((e->>'quantity_delta')::integer); end if;
   end loop;
   if qty=0 then ev:=null; end if;
  else ev:=null;
  end if;
  if ev is not null then
   insert into public.fieldflow_whatsapp_outbox(event_key,dedupe_key,order_id,customer_id,recipient_phone,payload)
   values(ev,ev||':'||new.id::text,new.order_id,new.customer_id,ph,jsonb_build_object('reference',new.reference,'quantity',qty,'customer_name',coalesce(cn,'Customer'),'movement_type',new.movement_type))
   on conflict(dedupe_key) do nothing;
  end if;
 end if;
 return new;
end; $$;
revoke all on function private.queue_fieldflow_inventory_whatsapp_event() from public,anon;
grant execute on function private.queue_fieldflow_inventory_whatsapp_event() to service_role;
drop trigger if exists fieldflow_inventory_whatsapp_event on public.fieldflow_inventory_movements;
create trigger fieldflow_inventory_whatsapp_event after update of status on public.fieldflow_inventory_movements
for each row execute function private.queue_fieldflow_inventory_whatsapp_event();

-- Order invoices are posted on order creation; cancellation posts a reversing journal.
create or replace function private.post_aquanic_order_accounting()
returns trigger language plpgsql security definer set search_path=''
as $$
declare ar_id uuid; sales_id uuid; delivery_id uuid; deposit_id uuid; lines jsonb; original_id uuid; original_ref text; expected numeric(14,2);
begin
 select id into ar_id from public.fieldflow_accounts where code='ACCOUNTS_RECEIVABLE';
 select id into sales_id from public.fieldflow_accounts where code='SALES_REVENUE';
 select id into delivery_id from public.fieldflow_accounts where code='DELIVERY_REVENUE';
 select id into deposit_id from public.fieldflow_accounts where code='JAR_DEPOSIT_LIABILITY';
 if tg_op='INSERT' then
  if coalesce(new.total_amount,0)<=0 then return new; end if;
  expected:=coalesce(new.subtotal,0)+coalesce(new.delivery_fee,0)+coalesce(new.jar_deposit_amount,0);
  if abs(expected-coalesce(new.total_amount,0))>0.01 then raise exception 'Order totals do not reconcile; accounting invoice was not posted'; end if;
  lines:=jsonb_build_array(jsonb_build_object('account_id',ar_id,'debit',new.total_amount,'credit',0,'customer_id',new.customer_id,'memo','Order receivable'));
  if coalesce(new.subtotal,0)>0 then lines:=lines||jsonb_build_array(jsonb_build_object('account_id',sales_id,'debit',0,'credit',new.subtotal,'memo','Product sales')); end if;
  if coalesce(new.delivery_fee,0)>0 then lines:=lines||jsonb_build_array(jsonb_build_object('account_id',delivery_id,'debit',0,'credit',new.delivery_fee,'memo','Delivery revenue')); end if;
  if coalesce(new.jar_deposit_amount,0)>0 then lines:=lines||jsonb_build_array(jsonb_build_object('account_id',deposit_id,'debit',0,'credit',new.jar_deposit_amount,'customer_id',new.customer_id,'memo','Refundable jar deposit')); end if;
  perform private.post_fieldflow_journal(jsonb_build_object('reference','INV-'||new.order_number,'description','Invoice for Aquanic order '||new.order_number,'source_type','aquanic_order_invoice','source_id',new.id,'lines',lines));
 elsif old.status is distinct from new.status and new.status='cancelled' then
  select id,reference into original_id,original_ref from public.fieldflow_journal_entries where source_type='aquanic_order_invoice' and source_id=new.id and status='posted' limit 1;
  if original_id is not null then
   select jsonb_agg(jsonb_build_object('account_id',account_id,'debit',credit,'credit',debit,'customer_id',customer_id,'staff_user_id',staff_user_id,'memo','Reversal of '||original_ref))
   into lines from public.fieldflow_journal_lines where journal_id=original_id;
   if lines is not null then perform private.post_fieldflow_journal(jsonb_build_object('reference','REV-'||new.order_number,'description','Reversal for cancelled order '||new.order_number,'source_type','aquanic_order_reversal','source_id',new.id,'lines',lines)); end if;
  end if;
 end if;
 return new;
end; $$;
revoke all on function private.post_aquanic_order_accounting() from public,anon;
grant execute on function private.post_aquanic_order_accounting() to service_role;
drop trigger if exists fieldflow_order_accounting on public.aquanic_orders;
create trigger fieldflow_order_accounting after insert or update of status on public.aquanic_orders
for each row execute function private.post_aquanic_order_accounting();

-- Customer and staff running balances are separated by ledger account (receivable vs jar deposit, cash custody vs commission payable).
create or replace view public.fieldflow_customer_ledger with(security_invoker=true) as
select jl.id line_id,je.id journal_id,je.entry_date,je.reference,je.description,a.code account_code,a.name account_name,
 jl.customer_id,jl.debit,jl.credit,
 sum(jl.debit-jl.credit) over(partition by jl.customer_id,jl.account_id order by je.entry_date,je.created_at,je.id,jl.id) running_balance
from public.fieldflow_journal_lines jl join public.fieldflow_journal_entries je on je.id=jl.journal_id
join public.fieldflow_accounts a on a.id=jl.account_id where jl.customer_id is not null and je.status='posted';
create or replace view public.fieldflow_staff_ledger with(security_invoker=true) as
select jl.id line_id,je.id journal_id,je.entry_date,je.reference,je.description,a.code account_code,a.name account_name,
 jl.staff_user_id,jl.debit,jl.credit,
 sum(jl.debit-jl.credit) over(partition by jl.staff_user_id,jl.account_id order by je.entry_date,je.created_at,je.id,jl.id) running_balance
from public.fieldflow_journal_lines jl join public.fieldflow_journal_entries je on je.id=jl.journal_id
join public.fieldflow_accounts a on a.id=jl.account_id where jl.staff_user_id is not null and je.status='posted';

-- Cover foreign-key lookup paths used by the admin and staff workspaces.
create index if not exists aquanic_conversations_customer_id_idx on public.aquanic_conversations(customer_id);
create index if not exists aquanic_leads_address_id_idx on public.aquanic_leads(address_id);
create index if not exists aquanic_order_items_product_id_idx on public.aquanic_order_items(product_id);
create index if not exists aquanic_orders_address_id_idx on public.aquanic_orders(address_id);
create index if not exists aquanic_orders_assigned_to_idx on public.aquanic_orders(assigned_to);
create index if not exists ff_inventory_items_source_product_idx on public.fieldflow_inventory_items(source_product_id);
create index if not exists ff_inventory_ledger_created_by_idx on public.fieldflow_inventory_ledger(created_by);
create index if not exists ff_inventory_movements_created_by_idx on public.fieldflow_inventory_movements(created_by);
create index if not exists ff_inventory_movements_customer_id_idx on public.fieldflow_inventory_movements(customer_id);
create index if not exists ff_inventory_movements_verified_by_idx on public.fieldflow_inventory_movements(verified_by);
create index if not exists ff_journal_entries_created_by_idx on public.fieldflow_journal_entries(created_by);
create index if not exists ff_journal_lines_account_id_idx on public.fieldflow_journal_lines(account_id);
create index if not exists ff_members_created_by_idx on public.fieldflow_members(created_by);
create index if not exists ff_payments_collected_by_idx on public.fieldflow_payments(collected_by);
create index if not exists ff_payments_journal_id_idx on public.fieldflow_payments(journal_id);
create index if not exists ff_payments_order_id_idx on public.fieldflow_payments(order_id);
create index if not exists ff_payments_verified_by_idx on public.fieldflow_payments(verified_by);
create index if not exists ff_whatsapp_outbox_customer_id_idx on public.fieldflow_whatsapp_outbox(customer_id);
create index if not exists ff_whatsapp_outbox_order_id_idx on public.fieldflow_whatsapp_outbox(order_id);
create index if not exists ff_whatsapp_rules_updated_by_idx on public.fieldflow_whatsapp_rules(updated_by);

create or replace view public.fieldflow_account_balances with(security_invoker=true) as
select a.id account_id,a.code account_code,a.name account_name,a.account_type,
 coalesce(sum(jl.debit),0)::numeric(14,2) total_debit,
 coalesce(sum(jl.credit),0)::numeric(14,2) total_credit,
 coalesce(sum(jl.debit-jl.credit),0)::numeric(14,2) net_debit_balance
from public.fieldflow_accounts a
left join public.fieldflow_journal_lines jl on jl.account_id=a.id
left join public.fieldflow_journal_entries je on je.id=jl.journal_id and je.status='posted'
group by a.id,a.code,a.name,a.account_type;
grant select on public.fieldflow_account_balances to authenticated;
