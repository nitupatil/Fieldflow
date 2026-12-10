CREATE OR REPLACE FUNCTION public.create_aquanic_store_order(payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_phone text:=regexp_replace(coalesce(payload->>'whatsapp_number',''),'[^0-9]','','g');
 v_name text:=btrim(coalesce(payload->>'full_name',''));
 v_floor integer:=greatest(0,coalesce((payload->>'floor_number')::integer,0));
 v_lift boolean:=coalesce((payload->>'lift_available')::boolean,false);
 v_lat double precision:=nullif(payload->>'latitude','')::double precision;
 v_lon double precision:=nullif(payload->>'longitude','')::double precision;
 v_service record; v_distance numeric; v_customer_id uuid; v_address_id uuid;
 v_order_id uuid; v_order_number text; v_subtotal numeric(12,2):=0;
 v_floor_fee numeric(12,2):=0; v_deposit numeric(12,2):=0; v_discount numeric(12,2):=0;
 v_total numeric(12,2); v_item jsonb; v_product record; v_qty integer; v_price numeric(12,2);
 v_line_floor_fee numeric(12,2); v_has_jar boolean:=coalesce((payload->>'has_20l_jar')::boolean,false);
 v_total_20l integer:=0; v_expected_empty integer:=0;
 v_lines jsonb:='[]'::jsonb; v_coupon public.aquanic_coupons%rowtype;
 v_coupon_code text:=upper(btrim(coalesce(payload->>'coupon_code','')));
 v_usage integer; v_customer_usage integer; v_discount_base numeric(12,2);
 v_saved_address public.aquanic_addresses%rowtype;
begin
 if length(v_phone) not between 10 and 15 then raise exception 'Enter a valid WhatsApp number.'; end if;
 if length(v_name)<2 then raise exception 'Enter your full name.'; end if;
 if coalesce(length(btrim(payload->>'building_name')),0)<2 and nullif(payload->>'address_id','') is null then raise exception 'Enter your building or society name.'; end if;
 if coalesce(length(btrim(payload->>'street_address')),0)<3 and nullif(payload->>'address_id','') is null then raise exception 'Enter your flat or street address.'; end if;
 if v_lat is null or v_lon is null then raise exception 'Please share your delivery location to check the 5 km service area.'; end if;
 if v_lat not between -90 and 90 or v_lon not between -180 and 180 then raise exception 'Invalid delivery coordinates.'; end if;
 select * into v_service from public.aquanic_service_area where id=1;
 if v_service.center_latitude is null or v_service.center_longitude is null then raise exception 'Delivery service area is not configured.'; end if;
 v_distance:=6371*2*asin(sqrt(power(sin(radians(v_lat-v_service.center_latitude)/2),2)+cos(radians(v_service.center_latitude))*cos(radians(v_lat))*power(sin(radians(v_lon-v_service.center_longitude)/2),2)));
 if v_distance>v_service.radius_km then raise exception 'Sorry, this address is outside our current 5 km delivery area.'; end if;
 if jsonb_typeof(payload->'items')<>'array' or jsonb_array_length(payload->'items')=0 then raise exception 'Choose at least one product.'; end if;

 for v_item in select value from jsonb_array_elements(payload->'items') loop
  v_qty:=(v_item->>'quantity')::integer;
  if v_qty<1 or v_qty>50 then raise exception 'Product quantity must be between 1 and 50.'; end if;
  select * into v_product from public.aquanic_products where sku=v_item->>'sku' and active=true;
  if not found then raise exception 'A selected product is unavailable.'; end if;
  v_line_floor_fee:=0;
  if v_product.size_ltr=20 then
   v_total_20l:=v_total_20l+v_qty;
   if v_floor=0 then v_price:=v_product.ground_price;
   elsif v_lift then v_price:=v_product.above_ground_lift_price;
   elsif v_floor=1 then v_price:=v_product.first_floor_price;
   else
    v_price:=v_product.first_floor_price;
    v_line_floor_fee:=(v_floor-1)*coalesce(v_product.extra_floor_fee,5)*v_qty;
   end if;
   else
   v_price:=v_product.ground_price;
   if v_floor>1 and not v_lift then v_line_floor_fee:=(v_floor-1)*coalesce(nullif(v_product.extra_floor_fee,0),5)*v_qty; end if;
  end if;
  v_subtotal:=v_subtotal+(v_price*v_qty);
  v_floor_fee:=v_floor_fee+v_line_floor_fee;
  v_lines:=v_lines||jsonb_build_array(jsonb_build_object('product_id',v_product.id,'product_name_snapshot',v_product.name,
   'size_ltr_snapshot',v_product.size_ltr,'quantity',v_qty,'unit_price',v_price,'line_total',v_price*v_qty));
 end loop;

 if nullif(payload->>'empty_jars_expected','') is not null then
  v_expected_empty:=(payload->>'empty_jars_expected')::integer;
 else
  v_expected_empty:=case when v_has_jar then v_total_20l else 0 end;
 end if;
 if v_expected_empty<0 or v_expected_empty>v_total_20l then raise exception 'Expected empty jar quantity must be between zero and the number of 20L jars in this order.'; end if;
 v_deposit:=(v_total_20l-v_expected_empty)*150;

 if nullif(payload->>'customer_id','') is not null then
  select id into v_customer_id from public.aquanic_customers where id=(payload->>'customer_id')::uuid and whatsapp_number=v_phone;
  if v_customer_id is null then raise exception 'Selected customer does not match the WhatsApp number.'; end if;
  update public.aquanic_customers set full_name=v_name,updated_at=now() where id=v_customer_id;
 else
  insert into public.aquanic_customers(whatsapp_number,full_name) values(v_phone,v_name)
  on conflict(whatsapp_number) do update set full_name=excluded.full_name,updated_at=now()
  returning id into v_customer_id;
 end if;

 if v_coupon_code<>'' then
  select * into v_coupon from public.aquanic_coupons where code=v_coupon_code and active=true for update;
  if not found then raise exception 'Coupon code is invalid or inactive.'; end if;
  if v_coupon.valid_from is not null and now()<v_coupon.valid_from then raise exception 'This coupon is not active yet.'; end if;
  if v_coupon.valid_until is not null and now()>v_coupon.valid_until then raise exception 'This coupon has expired.'; end if;
  if v_subtotal+v_floor_fee<v_coupon.min_order_value then raise exception 'Minimum order value for this coupon is INR %.',v_coupon.min_order_value; end if;
  select count(*) into v_usage from public.aquanic_coupon_redemptions where coupon_id=v_coupon.id;
  if v_coupon.usage_limit is not null and v_usage>=v_coupon.usage_limit then raise exception 'This coupon has reached its usage limit.'; end if;
  select count(*) into v_customer_usage from public.aquanic_coupon_redemptions where coupon_id=v_coupon.id and customer_id=v_customer_id;
  if v_coupon.per_customer_limit is not null and v_customer_usage>=v_coupon.per_customer_limit then raise exception 'This customer has already used this coupon the maximum number of times.'; end if;
  v_discount_base:=v_subtotal+v_floor_fee;
  if v_coupon.discount_type='percentage' then v_discount:=round(v_discount_base*v_coupon.discount_value/100,2);
  else v_discount:=least(v_discount_base,v_coupon.discount_value); end if;
  if v_coupon.max_discount is not null then v_discount:=least(v_discount,v_coupon.max_discount); end if;
  v_discount:=least(v_discount,v_discount_base);
 end if;

 if nullif(payload->>'address_id','') is not null then
  select * into v_saved_address from public.aquanic_addresses where id=(payload->>'address_id')::uuid and customer_id=v_customer_id;
  if not found then raise exception 'Selected saved address does not belong to this customer.'; end if;
  v_address_id:=v_saved_address.id;
  v_floor:=v_saved_address.floor_number; v_lift:=v_saved_address.lift_available;
  v_lat:=v_saved_address.latitude; v_lon:=v_saved_address.longitude;
  v_distance:=6371*2*asin(sqrt(power(sin(radians(v_lat-v_service.center_latitude)/2),2)+cos(radians(v_service.center_latitude))*cos(radians(v_lat))*power(sin(radians(v_lon-v_service.center_longitude)/2),2)));
 else
  insert into public.aquanic_addresses(customer_id,label,flat_number,floor_number,building_name,street_address,area,landmark,city,state,postal_code,latitude,longitude,lift_available,serviceable,distance_km,delivery_instructions,is_default)
  values(v_customer_id,coalesce(nullif(payload->>'address_label',''),'Home'),nullif(payload->>'flat_number',''),v_floor,
   btrim(payload->>'building_name'),btrim(payload->>'street_address'),nullif(payload->>'area',''),nullif(payload->>'landmark',''),
   coalesce(nullif(payload->>'city',''),'Pune'),coalesce(nullif(payload->>'state',''),'Maharashtra'),nullif(payload->>'postal_code',''),
   v_lat,v_lon,v_lift,true,round(v_distance,2),nullif(payload->>'delivery_instructions',''),
   not exists(select 1 from public.aquanic_addresses where customer_id=v_customer_id and is_default=true))
  returning id into v_address_id;
 end if;

 v_total:=v_subtotal+coalesce((payload->>'delivery_fee')::numeric,0)+v_floor_fee+v_deposit-v_discount;
 if v_total<0 then raise exception 'Order total cannot be negative.'; end if;
 v_order_number:='AQ-'||to_char(now() at time zone 'Asia/Kolkata','YYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
 insert into public.aquanic_orders(order_number,customer_id,address_id,status,source,delivery_location_url,delivery_date,delivery_time_preference,
  subtotal,delivery_fee,floor_handling_fee,coupon_discount,coupon_code,total_amount,customer_note,customer_phone_snapshot,jar_deposit_amount,payment_method)
 values(v_order_number,v_customer_id,v_address_id,'received',coalesce(nullif(payload->>'source',''),'website'),
  coalesce(nullif(payload->>'delivery_location_url',''),'https://www.google.com/maps?q='||v_lat||','||v_lon),
  nullif(payload->>'delivery_date','')::date,nullif(payload->>'delivery_time_preference',''),
  v_subtotal,coalesce((payload->>'delivery_fee')::numeric,0),v_floor_fee,v_discount,nullif(v_coupon_code,''),v_total,
  nullif(payload->>'customer_note',''),v_phone,v_deposit,coalesce(nullif(payload->>'payment_method',''),'cod'))
 returning id into v_order_id;

 insert into public.aquanic_order_items(order_id,product_id,product_name_snapshot,size_ltr_snapshot,quantity,unit_price,line_total)
 select v_order_id,(line->>'product_id')::uuid,line->>'product_name_snapshot',(line->>'size_ltr_snapshot')::integer,
  (line->>'quantity')::integer,(line->>'unit_price')::numeric,(line->>'line_total')::numeric
 from jsonb_array_elements(v_lines) line;

 if v_coupon.id is not null then
  insert into public.aquanic_coupon_redemptions(coupon_id,order_id,customer_id,discount_amount,created_by)
  values(v_coupon.id,v_order_id,v_customer_id,v_discount,auth.uid());
 end if;
 return jsonb_build_object('ok',true,'order_id',v_order_id,'order_number',v_order_number,'subtotal',v_subtotal,
  'floor_handling_fee',v_floor_fee,'expected_empty_jars',v_expected_empty,'jar_deposit',v_deposit,'coupon_discount',v_discount,'coupon_code',nullif(v_coupon_code,''),
  'total_amount',v_total,'distance_km',round(v_distance,2),'status','received');
end;
$function$
