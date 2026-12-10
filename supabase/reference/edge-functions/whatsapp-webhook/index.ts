const H = { "Content-Type": "application/json" };
const json = (x: unknown, s=200) => new Response(JSON.stringify(x), {status:s,headers:H});
const env=(k:string)=>Deno.env.get(k)||"";
const phone=(s:string)=>String(s||"").replace(/\D/g,"");
async function db(path:string, init:RequestInit={}) {
 const key=env("SUPABASE_SERVICE_ROLE_KEY"), url=env("SUPABASE_URL");
 if(!key||!url) throw new Error("Supabase service credentials missing");
 const r=await fetch(url+"/rest/v1/"+path,{...init,headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",Prefer:"return=representation",...(init.headers||{})}});
 const t=await r.text(); if(!r.ok) throw new Error("DB "+r.status+": "+t); return t?JSON.parse(t):[];
}
async function wa(to:string, message:any) {
 const token=env("WHATSAPP_ACCESS_TOKEN"), id=env("WHATSAPP_PHONE_NUMBER_ID"), v=env("WHATSAPP_GRAPH_VERSION")||"v26.0";
 if(!token||!id) throw new Error("WhatsApp API secrets missing");
 const r=await fetch("https://graph.facebook.com/"+v+"/"+id+"/messages",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({messaging_product:"whatsapp",recipient_type:"individual",to,...message})});
 const d=await r.json(); if(!r.ok) throw new Error("Meta "+r.status+": "+JSON.stringify(d)); return d;
}
const txt=(s:string)=>({type:"text",text:{body:s}});
async function say(to:string,s:string){return wa(to,txt(s));}
async function sig(raw:string,head:string) {
 if(!head.startsWith("sha256=")||!env("WHATSAPP_APP_SECRET"))return false;
 const k=await crypto.subtle.importKey("raw",new TextEncoder().encode(env("WHATSAPP_APP_SECRET")),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const b=await crypto.subtle.sign("HMAC",k,new TextEncoder().encode(raw));
 return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("")===head.slice(7).toLowerCase();
}
function msgs(e:any){const a=[];for(const en of e?.entry||[])for(const c of en?.changes||[])for(const m of c?.value?.messages||[])a.push(m);return a;}
function body(m:any){return m.type==="text"?m.text?.body?.trim()||"":m.type==="interactive"?(m.interactive?.list_reply?.id||m.interactive?.button_reply?.id||""):m.type==="button"?(m.button?.payload||m.button?.text||""):"";}
async function catalog(to:string,ps:any[]){
 const p20=ps.find(p=>p.size_ltr===20),p5=ps.find(p=>p.size_ltr===5);
 if(p20?.image_url) await wa(to,{type:"image",image:{link:p20.image_url,caption:"Aquanic 20 Litre Water Jar — ₹50 onwards"}});
 if(p5?.image_url) await wa(to,{type:"image",image:{link:p5.image_url,caption:"Aquanic 5 Litre Bottle — ₹70"}});
 const rows=[]; if(p20)rows.push({id:"pick_20",title:"20 Litre Jar",description:"₹50 onwards"});
 if(p5)rows.push({id:"pick_5",title:"5 Litre Bottle",description:"₹70 onwards"});
 rows.push({id:"talk_team",title:"Talk to Aquanic",description:"Get help from our team"});
 return wa(to,{type:"interactive",interactive:{type:"list",body:{text:"Welcome to Aquanic 💧\nFreshness in Every Drop.\n\nChoose a product to order. Final price depends on floor and lift."},action:{button:"View product menu",sections:[{title:"Aquanic products",rows}]}}});
}
const hav=(a:number,b:number,c:number,d:number)=>{const R=6371,x=(c-a)*Math.PI/180,y=(d-b)*Math.PI/180;return 2*R*Math.asin(Math.sqrt(Math.sin(x/2)**2+Math.cos(a*Math.PI/180)*Math.cos(c*Math.PI/180)*Math.sin(y/2)**2));};
async function setConv(p:string,state:string,ctx:any,customer_id?:string){
 const row:any={whatsapp_number:p,state,context:ctx,last_message_at:new Date().toISOString(),updated_at:new Date().toISOString()};
 if(customer_id)row.customer_id=customer_id;
 await db("aquanic_conversations?on_conflict=whatsapp_number",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=representation"},body:JSON.stringify(row)});
}
async function handle(m:any,products:any[]){
 const p=phone(m.from),id=m.id;if(!p||!id)return;
 const dup=await db("aquanic_messages?select=id&meta_message_id=eq."+encodeURIComponent(id)+"&limit=1");if(dup.length)return;
 const text=body(m);
 await db("aquanic_messages",{method:"POST",body:JSON.stringify({meta_message_id:id,whatsapp_number:p,direction:"inbound",message_type:m.type||"unknown",message_text:text,payload:m,status:"received"})});
 const cr=await db("aquanic_conversations?select=id,state,context,customer_id&whatsapp_number=eq."+encodeURIComponent(p)+"&limit=1");
 const conv=cr[0]||{state:"idle",context:{}}, state=conv.state||"idle",ctx=conv.context||{};
 const customerRows=await db("aquanic_customers?select=id,full_name&whatsapp_number=eq."+encodeURIComponent(p)+"&limit=1");
 let customer=customerRows[0];
 const save=async(s:string,c:any)=>setConv(p,s,c,customer?.id);
 if(["idle","completed","cancelled","closed"].includes(state)){
   const rawToken=crypto.randomUUID().replaceAll("-","")+crypto.randomUUID().replaceAll("-","");
   const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(rawToken));
   const tokenHash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
   await db("aquanic_form_tokens",{method:"POST",body:JSON.stringify({token_hash:tokenHash,whatsapp_number:p,purpose:"storefront",expires_at:new Date(Date.now()+7*24*60*60*1000).toISOString()})});
   const link="https://aquanic.shop/catalog.html?token="+rawToken;
   const welcome="Welcome to Aquanic 💧\\nFreshness in Every Drop.\\n\\nExplore our water catalogue and place your order here:\\n"+link+"\\n\\nYour WhatsApp number will be linked to your order automatically. No account or login required.";
   const sent=await say(p,welcome);
   await db("aquanic_messages",{method:"POST",body:JSON.stringify({meta_message_id:sent?.messages?.[0]?.id||null,whatsapp_number:p,direction:"outbound",message_type:"text",message_text:welcome,payload:sent,status:"accepted"})});
   await save("menu",{});
   return;
 }
 if(state==="menu"){
   if(text==="talk_team"){await say(p,"Thank you! Our Aquanic team will contact you shortly.");await save("menu",{});return;}
   const size=text==="pick_20"?20:text==="pick_5"?5:0;
   if(!size){await catalog(p,products);return;}
   await save("quantity",{size,qty20:size===20?1:0,qty5:size===5?1:0});
   await say(p,"How many "+size+"L "+(size===20?"jars":"bottles")+" would you like? Reply with a number.");
   return;
 }
 if(state==="quantity"){
   const q=Number(text);if(!Number.isInteger(q)||q<1||q>100){await say(p,"Please reply with a quantity from 1 to 100.");return;}
   const c={...ctx};if(c.size===20)c.qty20=q;else c.qty5=q;
   if(c.size===20){await save("quantity_5",c);await say(p,"Would you also like 5L bottles? Reply with a quantity, or 0 for none.");}
   else {await save("customer_name",c);await say(p,"Please share your full name.");}
   return;
 }
 if(state==="quantity_5"){
   const q=Number(text);if(!Number.isInteger(q)||q<0||q>100){await say(p,"Reply with a number from 0 to 100.");return;}
   const c={...ctx,qty5:q};await save("customer_name",c);await say(p,"Please share your full name.");return;
 }
 if(state==="customer_name"){
   if(text.length<2){await say(p,"Please enter your name.");return;}
   const rows=await db("aquanic_customers?on_conflict=whatsapp_number",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=representation"},body:JSON.stringify({whatsapp_number:p,full_name:text})});
   customer=rows[0]||customer;const c={...ctx,name:text};
   await save("flat",c);await say(p,"Enter your flat / house number.");return;
 }
 if(state==="flat"){await save("building",{...ctx,flat:text});await say(p,"Enter your building or society name.");return;}
 if(state==="building"){await save("floor",{...ctx,building:text});await say(p,"Which floor? Reply 0 for ground floor, 1 for first floor, 2 for second, etc.");return;}
 if(state==="floor"){const f=Number(text);if(!Number.isInteger(f)||f<0||f>60){await say(p,"Enter a valid floor number (0 for ground floor).");return;}await save("area",{...ctx,floor:f});await say(p,"Enter your area / locality in Pune.");return;}
 if(state==="area"){await save("landmark",{...ctx,area:text});await say(p,"Enter a nearby landmark, or reply SKIP.");return;}
 if(state==="landmark"){await save("lift",{...ctx,landmark:text.toLowerCase()==="skip"?"":text});await say(p,"Is a lift available in your building? Reply YES or NO.");return;}
 if(state==="lift"){
   if(!["yes","y","no","n"].includes(text.toLowerCase())){await say(p,"Please reply YES or NO.");return;}
   await save("location",{...ctx,lift:["yes","y"].includes(text.toLowerCase())});
   await say(p,"Please share your WhatsApp live/current location using the 📎 attachment → Location → Send your current location. We need this to check delivery within 5 km.");
   return;
 }
 if(state==="location"){
   if(m.type!=="location"||!m.location?.latitude||!m.location?.longitude){await say(p,"Please share your current WhatsApp location using 📎 → Location → Send current location.");return;}
   const lat=Number(m.location.latitude),lon=Number(m.location.longitude);
   const area=(await db("aquanic_service_area?select=center_latitude,center_longitude,radius_km&id=eq.1"))[0];
   if(!area?.center_latitude||!area?.center_longitude){await say(p,"Our delivery area is temporarily unavailable. Please contact Aquanic directly.");return;}
   const dist=hav(area.center_latitude,area.center_longitude,lat,lon);
   if(dist>Number(area.radius_km)){await say(p,"Sorry, this location is "+dist.toFixed(1)+" km from our depot and currently outside our 5 km delivery area. We cannot accept this order yet.");await save("menu",{});return;}
   const c={...ctx,lat,lon,distance:dist};
   const price20=c.floor===0?50:(c.lift?60:60+Math.max(0,c.floor-1)*5);
   const price5=70+(!c.lift&&c.floor>1?10:0);
   const total=(c.qty20||0)*price20+(c.qty5||0)*price5;
   c.price20=price20;c.price5=price5;c.total=total;
   await save("confirm",c);
   await say(p,"Delivery available ✓ ("+dist.toFixed(2)+" km)\n\nOrder summary:\n20L × "+(c.qty20||0)+" @ ₹"+price20+" = ₹"+((c.qty20||0)*price20)+"\n5L × "+(c.qty5||0)+" @ ₹"+price5+" = ₹"+((c.qty5||0)*price5)+"\nTotal: ₹"+total+"\n\nAddress: "+c.flat+", "+c.building+", Floor "+c.floor+", "+c.area+"\nLift: "+(c.lift?"Yes":"No")+"\n\nReply CONFIRM to place order or CANCEL.");
   return;
 }
 if(state==="confirm"){
   if(text.toLowerCase()==="cancel"){await say(p,"Your order was cancelled. Send any message whenever you want to see our menu.");await save("cancelled",{});return;}
   if(text.toLowerCase()!=="confirm"){await say(p,"Reply CONFIRM to place this order, or CANCEL to stop.");return;}
   const c=ctx;
   const customerUp=await db("aquanic_customers?on_conflict=whatsapp_number",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=representation"},body:JSON.stringify({whatsapp_number:p,full_name:c.name})});
   customer=customerUp[0]||customer;
   const addr=await db("aquanic_addresses",{method:"POST",body:JSON.stringify({customer_id:customer.id,flat_number:c.flat,floor_number:c.floor,building_name:c.building,street_address:c.area,area:c.area,landmark:c.landmark||null,latitude:c.lat,longitude:c.lon,lift_available:c.lift,serviceable:true,distance_km:c.distance,is_default:true})});
   const address=addr[0];
   const orderNo="AQ-"+new Date().toISOString().replace(/[-:TZ.]/g,"").slice(0,14);
   const orders=await db("aquanic_orders",{method:"POST",body:JSON.stringify({order_number:orderNo,customer_id:customer.id,address_id:address.id,status:"received",source:"whatsapp",delivery_location_url:"https://www.google.com/maps?q="+c.lat+","+c.lon,subtotal:c.total,total_amount:c.total,customer_note:"Lift: "+(c.lift?"Yes":"No")})});
   const order=orders[0];
   for(const [size,qty,price] of [[20,c.qty20||0,c.price20],[5,c.qty5||0,c.price5]])if(qty>0){const prod=products.find(x=>x.size_ltr===size);await db("aquanic_order_items",{method:"POST",body:JSON.stringify({order_id:order.id,product_id:prod.id,product_name_snapshot:prod.name,size_ltr_snapshot:size,quantity:qty,unit_price:price,line_total:qty*price})});}
   const receipt="Thank you, "+c.name+"! 💧\nYour Aquanic order is received.\nOrder: "+orderNo+"\n20L: "+(c.qty20||0)+" × ₹"+c.price20+"\n5L: "+(c.qty5||0)+" × ₹"+c.price5+"\nTotal: ₹"+c.total+"\nDelivery: "+c.flat+", "+c.building+", "+c.area+"\nMap: https://www.google.com/maps?q="+c.lat+","+c.lon+"\nOur team will confirm delivery shortly.";
   await say(p,receipt);await save("completed",{order_number:orderNo});
   return;
 }
 await catalog(p,products);await save("menu",{});
}
Deno.serve(async(req:Request)=>{
 if(req.method==="GET"){const u=new URL(req.url);if(u.searchParams.get("hub.mode")==="subscribe"&&u.searchParams.get("hub.verify_token")===env("WHATSAPP_WEBHOOK_VERIFY_TOKEN"))return new Response(u.searchParams.get("hub.challenge")||"",{status:200});return json({error:"Webhook verification failed"},403);}
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const raw=await req.text();if(!(await sig(raw,req.headers.get("x-hub-signature-256")||"")))return json({error:"Invalid webhook signature"},401);
 let event:any;try{event=JSON.parse(raw)}catch{return json({error:"Invalid JSON"},400)}
 try{
  const ps=await db("aquanic_products?select=id,sku,name,size_ltr,ground_price,first_floor_price,extra_floor_fee,above_ground_lift_price,no_lift_above_first_floor_fee,image_url,active,sort_order&active=eq.true&order=sort_order.asc");
  let n=0;for(const m of msgs(event)){await handle(m,ps);n++;}
  return json({ok:true,processed:n});
 }catch(e){console.error(e);return json({error:"Webhook processing failed",detail:String(e)},500)}
});