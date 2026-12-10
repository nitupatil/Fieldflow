-- Fieldflow onboarding and inventory catalogue enhancements
alter table public.fieldflow_members add column if not exists must_change_password boolean not null default false;
alter table public.fieldflow_inventory_items add column if not exists image_url text, add column if not exists selling_price numeric(12,2) not null default 0;
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('inventory-images','inventory-images',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=excluded.public,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "Active inventory managers upload inventory images" on storage.objects;
create policy "Active inventory managers upload inventory images" on storage.objects for insert to authenticated with check (bucket_id='inventory-images' and exists(select 1 from public.fieldflow_members m where m.user_id=(select auth.uid()) and m.active=true and m.role in ('admin','manager','inventory_manager')));
drop policy if exists "Active inventory managers update inventory images" on storage.objects;
create policy "Active inventory managers update inventory images" on storage.objects for update to authenticated using (bucket_id='inventory-images' and exists(select 1 from public.fieldflow_members m where m.user_id=(select auth.uid()) and m.active=true and m.role in ('admin','manager','inventory_manager'))) with check (bucket_id='inventory-images' and exists(select 1 from public.fieldflow_members m where m.user_id=(select auth.uid()) and m.active=true and m.role in ('admin','manager','inventory_manager')));
drop policy if exists "Active inventory managers delete inventory images" on storage.objects;
create policy "Active inventory managers delete inventory images" on storage.objects for delete to authenticated using (bucket_id='inventory-images' and exists(select 1 from public.fieldflow_members m where m.user_id=(select auth.uid()) and m.active=true and m.role in ('admin','manager','inventory_manager')));
drop policy if exists "Public read inventory images" on storage.objects;
create policy "Public read inventory images" on storage.objects for select to public using (bucket_id='inventory-images');
