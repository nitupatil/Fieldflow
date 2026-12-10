import { createClient } from "npm:@supabase/supabase-js@2";
const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
const secret=(name:string,key="default")=>{const raw=Deno.env.get(name)||"";try{return JSON.parse(raw)[key]||raw}catch{return raw}};
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL")||"";
 const pub=secret("SUPABASE_PUBLISHABLE_KEYS")||Deno.env.get("SUPABASE_ANON_KEY")||"";
 const srv=secret("SUPABASE_SECRET_KEYS")||Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 if(!url||!pub||!srv)return json({error:"Admin service is not configured."},500);
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\\s+/i,"");
 if(!token)return json({error:"Please sign in."},401);
 const verifier=createClient(url,pub,{auth:{persistSession:false,autoRefreshToken:false}});
 const db=createClient(url,srv,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const {data:auth,error:authErr}=await verifier.auth.getUser(token);
  if(authErr||!auth.user)return json({error:"Your session has expired. Please sign in again."},401);
  const {data:member,error:memberErr}=await db.from("aquanic_admin_users").select("role,active").eq("user_id",auth.user.id).maybeSingle();
  if(memberErr)throw memberErr;
  if(!member?.active)return json({error:"This account is not authorised for the Aquanic order portal."},403);
  const body=await req.json();const role=member.role;

  if(body.action==="list-staff"){
   if(role!=="admin")return json({error:"Only administrators can manage staff accounts."},403);
   const {data,error}=await db.from("aquanic_admin_users").select("user_id,role,active,created_at").order("created_at",{ascending:false});if(error)throw error;
   const users=[];for(const row of data||[]){const {data:u}=await db.auth.admin.getUserById(row.user_id);users.push({id:row.user_id,role:row.role,active:row.active,email:u?.user?.email||"",name:u?.user?.user_metadata?.full_name||u?.user?.email||"Staff member"})}return json({users});
  }
  if(body.action==="invite-staff"){
   if(role!=="admin")return json({error:"Only administrators can invite staff."},403);
   const email=String(body.email||"").trim().toLowerCase(),name=String(body.full_name||"").trim(),staffRole=String(body.role||"");
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||name.length<2||!["manager","delivery","viewer"].includes(staffRole))return json({error:"Enter a valid name, email and role."},400);
   const {data:invited,error:inviteErr}=await db.auth.admin.inviteUserByEmail(email,{data:{full_name:name}});if(inviteErr)throw inviteErr;if(!invited.user)return json({error:"Invitation could not be created."},500);
   const {error:memberErr}=await db.from("aquanic_admin_users").upsert({user_id:invited.user.id,role:staffRole,active:true},{onConflict:"user_id"});if(memberErr)throw memberErr;return json({ok:true,email});
  }
  if(body.action==="update-staff"){
   if(role!=="admin")return json({error:"Only administrators can update staff."},403);
   const userId=String(body.user_id||"");if(!userId||userId===auth.user.id)return json({error:"Cannot change this account."},400);
   const {data,error}=await db.from("aquanic_admin_users").update({active:!!body.active}).eq("user_id",userId).select("user_id,active").maybeSingle();if(error)throw error;if(!data)return json({error:"Staff account not found."},404);return json({ok:true,user:data});
  }
  if(body.action==="list-orders"){
   let q=db.from("aquanic_orders").select("id,order_number,status,source,subtotal,delivery_fee,total_amount,jar_deposit_amount,payment_method,delivery_date,delivery_time_preference,delivery_location_url,customer_note,customer_phone_snapshot,created_at,assigned_to,assigned_at,confirmed_at,customer:aquanic_customers!aquanic_orders_customer_id_fkey(id,whatsapp_number,full_name),address:aquanic_addresses!aquanic_orders_address_id_fkey(id,flat_number,floor_number,building_name,street_address,area,landmark,city,postal_code,latitude,longitude,lift_available,distance_km,delivery_instructions),items:aquanic_order_items(id,product_name_snapshot,size_ltr_snapshot,quantity,unit_price,line_total)").order("created_at",{ascending:false}).limit(150);
   if(role==="delivery")q=q.eq("assigned_to",auth.user.id);
   if(!["admin","manager","delivery"].includes(role))return json({error:"Not authorised."},403);
   const {data,error}=await q;if(error)throw error;return json({orders:data||[],role});
  }
  if(body.action==="list-delivery-users"){
   if(!["admin","manager"].includes(role))return json({users:[]});
   const {data,error}=await db.from("aquanic_admin_users").select("user_id").eq("role","delivery").eq("active",true);if(error)throw error;
   const users=[];for(const row of data||[]){const {data:u}=await db.auth.admin.getUserById(row.user_id);users.push({id:row.user_id,name:u?.user?.user_metadata?.full_name||u?.user?.email||"Delivery staff"})}
   return json({users});
  }
  if(body.action==="update-order"){
   const id=String(body.order_id||"");const status=String(body.status||"");
   if(!id||!["received","confirmed","preparing","out_for_delivery","delivered","cancelled"].includes(status))return json({error:"Invalid order update."},400);
   if(role==="delivery"&&!["out_for_delivery","delivered"].includes(status))return json({error:"Delivery staff can only update delivery progress."},403);
   if(!["admin","manager","delivery"].includes(role))return json({error:"Not authorised."},403);
   const patch:Record<string,unknown>={status,updated_at:new Date().toISOString()};if(status==="confirmed")patch.confirmed_at=new Date().toISOString();
   let q=db.from("aquanic_orders").update(patch).eq("id",id);if(role==="delivery")q=q.eq("assigned_to",auth.user.id);
   const {data,error}=await q.select("id,order_number,status,confirmed_at").maybeSingle();if(error)throw error;if(!data)return json({error:"Order not found or not assigned to your account."},404);return json({ok:true,order:data});
  }
  if(body.action==="assign-order"){
   if(!["admin","manager"].includes(role))return json({error:"Only managers can assign deliveries."},403);
   const orderId=String(body.order_id||"");const userId=String(body.user_id||"");
   if(!orderId)return json({error:"Order ID is required."},400);
   if(userId){const {data:staff,error}=await db.from("aquanic_admin_users").select("user_id").eq("user_id",userId).eq("role","delivery").eq("active",true).maybeSingle();if(error)throw error;if(!staff)return json({error:"Select an active delivery staff member."},400)}
   const {data,error}=await db.from("aquanic_orders").update({assigned_to:userId||null,assigned_at:userId?new Date().toISOString():null,updated_at:new Date().toISOString()}).eq("id",orderId).select("id,order_number,assigned_to,assigned_at").maybeSingle();
   if(error)throw error;if(!data)return json({error:"Order not found."},404);return json({ok:true,order:data});
  }
  return json({error:"Unknown admin action."},400);
 }catch(e){console.error("aquanic-admin-orders:",e);return json({error:e instanceof Error?e.message:"Admin request failed."},500)}
});