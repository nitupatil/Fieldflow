alter publication supabase_realtime add table public.aquanic_orders;
create policy "Delivery staff can read assigned orders for realtime"
on public.aquanic_orders
for select
to authenticated
using (assigned_to = auth.uid());
