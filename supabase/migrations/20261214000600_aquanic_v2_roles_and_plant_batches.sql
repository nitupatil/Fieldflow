-- Aquanic v2: two application roles and atomic plant fill batches.
alter table public.fieldflow_members drop constraint if exists fieldflow_members_role_check;
update public.fieldflow_members set role='delivery_staff' where role<>'admin';
alter table public.fieldflow_members add constraint fieldflow_members_role_check check (role in ('admin','delivery_staff'));

create table if not exists public.fieldflow_plant_batches (
 id uuid primary key default gen_random_uuid(),
 batch_number text not null unique,
 batch_date date not null,
 inventory_item_id uuid not null references public.fieldflow_inventory_items(id) on delete restrict,
 quantity_filled integer not null check(quantity_filled>0),
 washed_filled boolean not null default false,
 cap_sealed boolean not null default false,
 label_applied boolean not null default false,
 movement_id uuid not null references public.fieldflow_inventory_movements(id) on delete restrict,
 logged_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 constraint fieldflow_plant_batch_quality_ck check(washed_filled and cap_sealed and label_applied)
);
create index if not exists fieldflow_plant_batches_date_idx on public.fieldflow_plant_batches(batch_date desc,created_at desc);
alter table public.fieldflow_plant_batches enable row level security;
revoke all on public.fieldflow_plant_batches from anon,authenticated;
grant all on public.fieldflow_plant_batches to service_role;

create or replace function public.log_fieldflow_plant_batch(
 p_inventory_item_id uuid,
 p_quantity integer,
 p_batch_date date,
 p_washed_filled boolean,
 p_cap_sealed boolean,
 p_label_applied boolean,
 p_actor_id uuid
) returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
 v_item public.fieldflow_inventory_items%rowtype;
 v_movement_id uuid;
 v_batch_id uuid;
 v_batch_number text;
 v_entries jsonb;
begin
 if p_inventory_item_id is null or p_quantity is null or p_quantity<1 or p_quantity>10000 then raise exception 'Enter a valid whole-number batch quantity'; end if;
 if p_batch_date is null or p_batch_date>current_date then raise exception 'Batch date cannot be in the future'; end if;
 if p_washed_filled is not true or p_cap_sealed is not true or p_label_applied is not true then raise exception 'Complete all plant quality checks before posting'; end if;
 if p_actor_id is null then raise exception 'An authenticated administrator is required'; end if;
 select * into v_item from public.fieldflow_inventory_items where id=p_inventory_item_id and active and is_returnable for update;
 if not found then raise exception 'Choose an active returnable jar inventory item'; end if;
 v_batch_number:='PLT-'||to_char(p_batch_date,'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
 v_entries:=jsonb_build_array(
  jsonb_build_object('item_id',p_inventory_item_id,'condition','empty','location_type','depot','location_id',null,'quantity_delta',-p_quantity),
  jsonb_build_object('item_id',p_inventory_item_id,'condition','filled','location_type','depot','location_id',null,'quantity_delta',p_quantity)
 );
 insert into public.fieldflow_inventory_movements(reference,movement_type,status,created_by,note,proposed_entries,metadata)
 values(v_batch_number,'refill','pending',p_actor_id,'Plant fill, seal and label batch '||v_batch_number,v_entries,jsonb_build_object('batch_number',v_batch_number))
 returning id into v_movement_id;
 perform private.apply_fieldflow_inventory_entries(v_movement_id,v_entries);
 insert into public.fieldflow_plant_batches(batch_number,batch_date,inventory_item_id,quantity_filled,washed_filled,cap_sealed,label_applied,movement_id,logged_by)
 values(v_batch_number,p_batch_date,p_inventory_item_id,p_quantity,true,true,true,v_movement_id,p_actor_id)
 returning id into v_batch_id;
 return jsonb_build_object('id',v_batch_id,'batch_number',v_batch_number,'quantity_filled',p_quantity,'movement_id',v_movement_id);
end;
$$;
revoke all on function public.log_fieldflow_plant_batch(uuid,integer,date,boolean,boolean,boolean,uuid) from public,anon,authenticated;
grant execute on function public.log_fieldflow_plant_batch(uuid,integer,date,boolean,boolean,boolean,uuid) to service_role;

create table if not exists public.fieldflow_staff_settlements (
 id uuid primary key default gen_random_uuid(),
 settlement_ref text not null unique,
 staff_user_id uuid not null references public.fieldflow_members(user_id) on delete restrict,
 cash_expected numeric(12,2) not null default 0 check(cash_expected>=0),
 cash_received numeric(12,2) not null default 0 check(cash_received>=0),
 filled_returned integer not null default 0 check(filled_returned>=0),
 empty_returned integer not null default 0 check(empty_returned>=0),
 wallet_due_before numeric(12,2) not null default 0 check(wallet_due_before>=0),
 wallet_paid numeric(12,2) not null default 0 check(wallet_paid>=0),
 note text,
 status text not null default 'processing' check(status in('processing','settled','failed')),
 settled_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 settled_at timestamptz
);
create index if not exists fieldflow_staff_settlements_staff_date_idx on public.fieldflow_staff_settlements(staff_user_id,created_at desc);
alter table public.fieldflow_staff_settlements enable row level security;
revoke all on public.fieldflow_staff_settlements from anon,authenticated;
grant all on public.fieldflow_staff_settlements to service_role;
