(() => {
  "use strict";
  const SUPABASE_URL="https://pldwrbjolcytodqedrqc.supabase.co";
  const SUPABASE_KEY="sb_publishable_NvlCKo8LQFIi74V0FPgZ_Q_qT40YS77";
  const ORG_ID="a43a7998-0649-4807-8b08-d62beb3e7a0a";
  const STAFF_FN=SUPABASE_URL+"/functions/v1/aquanic-staff";
  const $=s=>document.querySelector(s);
  const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const money=n=>"₹"+Number(n||0).toLocaleString("en-IN",{maximumFractionDigits:2});
  const dateText=d=>d?new Date(String(d).length===10?String(d)+"T12:00:00":d).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",year:"numeric"}):"—";
  const dateTimeText=d=>d?new Date(d).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"}):"—";
  let db,session,user,selectedStaffId="",staff=[],tasks=[],businesses=new Map(),events=[],signedPhotos=new Map(),gps=null,selectedDate=today(),selectedOrder=null,busy=false;
  function notice(message,bad=false){const el=$("#deliveryLoginNotice");el.textContent=message||"";el.className="delivery-notice"+(bad?" bad":"");}
  function pinNotice(message,bad=false){const el=$("#deliveryPinNotice");el.textContent=message||"";el.className="delivery-notice"+(bad?" bad":"");}
  async function staffRequest(payload,token){
    const response=await fetch(STAFF_FN,{method:"POST",headers:{"Content-Type":"application/json","apikey":SUPABASE_KEY,"Authorization":"Bearer "+(token||SUPABASE_KEY)},body:JSON.stringify(payload)});
    const data=await response.json().catch(()=>({error:"Unexpected login response"}));
    if(!response.ok)throw new Error(data.error||"Could not complete staff request.");
    return data;
  }
  function showLogin(message="",bad=false){
    $("#deliveryLogin").hidden=false;$("#deliveryPinChange").hidden=true;$("#deliveryApp").hidden=true;
    $("#deliveryLoginForm").hidden=true;selectedStaffId="";notice(message,bad);loadStaff();
  }
  async function loadStaff(){
    const host=$("#deliveryStaffList");host.innerHTML='<div class="delivery-loading">Loading delivery profiles…</div>';
    try{
      const data=await staffRequest({action:"delivery-list"});staff=data.users||[];
      if(!staff.length){host.innerHTML='<div class="delivery-empty"><strong>No delivery profiles yet</strong><span>Ask the Aquanic administrator to add your delivery staff profile.</span></div>';return;}
      host.innerHTML=staff.map(x=>'<button type="button" class="delivery-staff-option" data-staff="'+x.id+'"><span class="delivery-staff-avatar">'+esc((x.name||"D").slice(0,1).toUpperCase())+'</span><span><strong>'+esc(x.name)+'</strong><small>Delivery staff</small></span><span class="delivery-option-arrow">›</span></button>').join("");
    }catch(e){host.innerHTML='<div class="delivery-empty"><strong>Could not load profiles</strong><span>'+esc(e.message)+'</span><button type="button" id="deliveryRetryStaff" class="delivery-secondary">Try again</button></div>';}
  }
  async function getCurrentPosition(options={}) {
    if(!navigator.geolocation)throw new Error("Location is not supported on this device.");
    return new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(
      pos=>resolve({latitude:pos.coords.latitude,longitude:pos.coords.longitude,accuracy:pos.coords.accuracy,at:new Date().toISOString()}),
      err=>reject(new Error(err.code===1?"Location permission is blocked. Enable it in browser settings.":err.code===2?"Your location is unavailable.":"Location request timed out.")),
      {enableHighAccuracy:true,timeout:options.timeout||12000,maximumAge:options.maximumAge||60000}
    ));
  }
  async function verifySession(){
    const {data:{session:s}}=await db.auth.getSession();
    if(!s){showLogin();return;}
    session=s;user=s.user;
    const {data:m,error}=await db.from("organization_members").select("organization_id,role,active").eq("organization_id",ORG_ID).eq("user_id",user.id).eq("active",true).maybeSingle();
    if(error||!m||m.role!=="delivery"){await db.auth.signOut({scope:"local"});showLogin("This account is not authorised for the delivery portal.",true);return;}
    if(user.user_metadata?.must_change_pin===true){
      $("#deliveryLogin").hidden=true;$("#deliveryApp").hidden=true;$("#deliveryPinChange").hidden=false;pinNotice("Please set your personal PIN to continue.");return;
    }
    await startApp();
  }
  async function startApp(){
    $("#deliveryLogin").hidden=true;$("#deliveryPinChange").hidden=true;$("#deliveryApp").hidden=false;
    const name=user.user_metadata?.full_name||staff.find(x=>x.id===user.id)?.name||"Delivery partner";
    $("#deliveryGreeting").textContent="Hello, "+name.split(" ")[0];
    $("#deliveryAvatar").textContent=name.slice(0,1).toUpperCase();
    $("#deliverySubline").textContent="Here are the customer stops assigned to you.";
    $("#deliveryDate").value=selectedDate;
    refreshLocation(false);
    await loadTasks();
  }
  async function refreshLocation(showMessage=true){
    const state=$("#deliveryGpsState");
    state.textContent="Finding your location…";
    try{
      gps=await getCurrentPosition({timeout:10000,maximumAge:30000});
      state.textContent="Location ready · ±"+Math.round(gps.accuracy)+"m";
      if(tasks.length)renderTasks();
    }catch(e){
      state.textContent="Location unavailable";
      if(showMessage)alert(e.message+" You can still open each address in Google Maps.");
      if(tasks.length)renderTasks();
    }
  }
  function haversine(a,b){
    const rad=x=>x*Math.PI/180,R=6371,dLat=rad(b.latitude-a.latitude),dLon=rad(b.longitude-a.longitude),x=Math.sin(dLat/2)**2+Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(dLon/2)**2;
    return 2*R*Math.asin(Math.sqrt(x));
  }
  function distanceInfo(b){
    if(!gps||b?.latitude==null||b?.longitude==null)return null;
    const direct=haversine(gps,{latitude:Number(b.latitude),longitude:Number(b.longitude)}),road=direct*1.25,minutes=Math.max(2,Math.round(road/20*60));
    return {direct,road,minutes};
  }
  function mapUrl(b){
    if(b?.latitude!=null&&b?.longitude!=null)return "https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(b.latitude+","+b.longitude)+"&travelmode=driving";
    const q=[b?.name,b?.address,b?.city].filter(Boolean).join(", ");
    return q?"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(q):"";
  }
  async function loadTasks(){
    const host=$("#deliveryList");host.innerHTML='<div class="delivery-loading">Loading your assigned deliveries…</div>';
    selectedDate=$("#deliveryDate").value||today();$("#deliveryDateLabel").textContent=dateText(selectedDate);
    const {data:rows,error}=await db.from("water_orders").select("id,business_id,distributor_id,delivery_date,order_date,quantity,delivered_quantity,status,delivery_note,delivery_boy_id,unit_price,total,created_at").eq("organization_id",ORG_ID).eq("delivery_boy_id",user.id).eq("delivery_date",selectedDate).neq("status","Cancelled").order("status",{ascending:true});
    if(error){host.innerHTML='<div class="delivery-empty"><strong>Could not load deliveries</strong><span>'+esc(error.message)+'</span><button id="deliveryRetryTasks" type="button" class="delivery-secondary">Try again</button></div>';return;}
    tasks=rows||[];businesses=new Map();events=[];signedPhotos=new Map();
    const ids=[...new Set(tasks.flatMap(o=>[o.business_id,o.distributor_id].filter(Boolean)))];
    if(ids.length){
      const {data:b,error:be}=await db.from("businesses").select("id,name,kind,phone,contact_person,address,city,latitude,longitude").eq("organization_id",ORG_ID).in("id",ids);
      if(be)console.warn("Delivery business details",be);
      (b||[]).forEach(x=>businesses.set(x.id,x));
      const orderIds=tasks.map(x=>x.id);
      const {data:e,error:ee}=await db.from("delivery_events").select("id,order_id,delivery_user_id,delivered_quantity,empty_jars_returned,latitude,longitude,photo_path,note,created_at").eq("organization_id",ORG_ID).in("order_id",orderIds).order("created_at",{ascending:false});
      if(ee)console.warn("Delivery proof history",ee);events=e||[];
      for(const ev of events){if(ev.photo_path){const {data:sign}=await db.storage.from("fieldflow-private").createSignedUrl(ev.photo_path,1800);if(sign?.signedUrl)signedPhotos.set(ev.id,sign.signedUrl);}}
    }
    renderTasks();
  }
  function renderTasks(){
    const host=$("#deliveryList");
    const enriched=tasks.map(o=>{const b=businesses.get(o.business_id)||{},dist=distanceInfo(b);return {...o,_business:b,_distributor:businesses.get(o.distributor_id)||null,_distance:dist,_latest:events.find(e=>e.order_id===o.id)||null};});
    enriched.sort((a,b)=>{
      const aDone=a.status==="Delivered",bDone=b.status==="Delivered";
      if(aDone!==bDone)return aDone?1:-1;
      const ad=a._distance?.direct??Infinity,bd=b._distance?.direct??Infinity;
      return ad-bd||String(a.delivery_date).localeCompare(String(b.delivery_date));
    });
    const delivered=enriched.filter(x=>x.status==="Delivered"),pending=enriched.filter(x=>x.status!=="Delivered"),remaining=enriched.reduce((n,x)=>n+Math.max(0,Number(x.quantity||0)-Number(x.delivered_quantity||0)),0);
    $("#deliveryStops").textContent=enriched.length;$("#deliveryDone").textContent=delivered.length;$("#deliveryRemaining").textContent=remaining;
    if(!enriched.length){host.innerHTML='<div class="delivery-empty"><span class="delivery-empty-icon">✓</span><strong>No deliveries assigned for '+dateText(selectedDate)+'</strong><span>Your route is clear. Pull to refresh or choose another date.</span></div>';return;}
    host.innerHTML=enriched.map((o,i)=>deliveryCard(o,i+1)).join("");
  }
  function deliveryCard(o,index){
    const b=o._business||{},d=o._distributor,remaining=Math.max(0,Number(o.quantity||0)-Number(o.delivered_quantity||0)),distance=o._distance,latest=o._latest,phone=b.phone||"",map=mapUrl(b);
    const dist=distance?'<span class="delivery-distance">⌖ '+distance.road.toFixed(1)+' km · ~'+distance.minutes+' min est.</span>':'<span class="delivery-distance muted">Distance appears when customer GPS is saved</span>';
    const proof=latest?'<div class="delivery-proof-row">'+(latest.photo_path&&signedPhotos.get(latest.id)?'<a class="delivery-proof-photo" href="'+esc(signedPhotos.get(latest.id))+'" target="_blank" rel="noopener"><img src="'+esc(signedPhotos.get(latest.id))+'" alt="Delivery proof photo"></a>':'')+'<div><strong>'+Number(o.delivered_quantity||0)+' / '+Number(o.quantity||0)+' delivered</strong><small>'+dateTimeText(latest.created_at)+(latest.latitude!=null&&latest.longitude!=null?' · <a target="_blank" rel="noopener" href="https://www.google.com/maps?q='+latest.latitude+','+latest.longitude+'">GPS proof</a>':'')+'</small></div></div>':'';
    return '<article class="delivery-card '+(o.status==="Delivered"?"is-delivered":"")+'"><div class="delivery-card-top"><span class="delivery-stop-number">'+String(index).padStart(2,"0")+'</span><div class="delivery-customer"><strong>'+esc(b.name||"Customer")+'</strong><small>'+esc([b.contact_person,b.phone].filter(Boolean).join(" · ")||"Contact not added")+'</small></div><span class="delivery-status '+(o.status==="Delivered"?"done":o.status==="Partially Delivered"?"partial":"pending")+'">'+esc(o.status)+'</span></div><div class="delivery-card-info"><span class="delivery-qty"><b>'+remaining+'</b><small>jars remaining</small></span><span class="delivery-total-qty">'+Number(o.delivered_quantity||0)+' of '+Number(o.quantity||0)+' delivered</span></div>'+(d?'<div class="delivery-distributor">Distributor · '+esc(d.name)+'</div>':'')+'<div class="delivery-address">'+esc([b.address,b.city].filter(Boolean).join(", ")||"Customer address not added")+'</div>'+dist+(o.delivery_note?'<div class="delivery-note">Note: '+esc(o.delivery_note)+'</div>':'')+proof+'<div class="delivery-card-actions">'+(map?'<a class="delivery-map-link" href="'+esc(map)+'" target="_blank" rel="noopener"><span>⌖</span> Open map</a>':'<span class="delivery-map-link disabled">Location not available</span>')+(phone?'<a class="delivery-call-link" href="tel:'+esc(phone)+'">☎ Call</a>':'')+(remaining>0?'<button type="button" class="delivery-complete-button" data-deliver="'+o.id+'">Mark delivered</button>':'<span class="delivery-complete-label">✓ Completed</span>')+'</div></article>';
  }
  function openComplete(orderId){
    const o=tasks.find(x=>x.id===orderId);if(!o)return;selectedOrder=o;
    const remaining=Math.max(0,Number(o.quantity||0)-Number(o.delivered_quantity||0)),b=businesses.get(o.business_id)||{};
    $("#deliveryModalTitle").textContent="Complete delivery";
    $("#deliveryModalOrder").innerHTML='<strong>'+esc(b.name||"Customer")+'</strong><span>'+remaining+' jars remaining of '+Number(o.quantity||0)+'</span>';
    const form=$("#deliveryCompleteForm");form.dataset.orderId=orderId;form.elements.quantity.value=remaining;form.elements.quantity.max=remaining;form.elements.returned.value=0;form.elements.photo.value="";form.elements.note.value="";
    $("#deliveryPhotoPreview").innerHTML="";$("#deliveryModal").hidden=false;document.body.classList.add("delivery-modal-open");
  }
  function closeComplete(){$("#deliveryModal").hidden=true;document.body.classList.remove("delivery-modal-open");selectedOrder=null;}
  async function onComplete(ev){
    ev.preventDefault();if(busy)return;const form=ev.currentTarget,o=tasks.find(x=>x.id===form.dataset.orderId);if(!o)throw new Error("Delivery order not found.");
    const quantity=Number(form.elements.quantity.value),returned=Number(form.elements.returned.value||0),note=form.elements.note.value.trim(),file=form.elements.photo.files[0]||null,remaining=Number(o.quantity||0)-Number(o.delivered_quantity||0);
    if(!Number.isInteger(quantity)||quantity<1||quantity>remaining)throw new Error("Enter a valid quantity up to "+remaining+".");
    if(!Number.isInteger(returned)||returned<0)throw new Error("Enter a valid empty jar return quantity.");
    if(file&&(!file.type.startsWith("image/")||file.size>8*1024*1024))throw new Error("Choose an image under 8 MB.");
    busy=true;const btn=$("#deliveryCompleteSubmit");btn.disabled=true;btn.textContent="Saving delivery…";
    try{
      let coords=null;try{coords=await getCurrentPosition({timeout:12000,maximumAge:0});gps=coords;}catch(e){if(!confirm(e.message+" Save this delivery without GPS proof?"))return;}
      let path=null;
      if(file){
        const ext=(file.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"")||"jpg";
        path=ORG_ID+"/delivery/"+o.id+"/"+user.id+"/"+Date.now()+"-"+crypto.randomUUID()+"."+ext;
        const {error:uploadError}=await db.storage.from("fieldflow-private").upload(path,file,{contentType:file.type,cacheControl:"3600",upsert:false});
        if(uploadError)throw new Error("Photo upload failed: "+uploadError.message);
      }
      const {error}=await db.rpc("fieldflow_delivery_complete",{p_order:o.id,p_quantity:quantity,p_returned:returned,p_lat:coords?.latitude??null,p_lng:coords?.longitude??null,p_photo_path:path,p_note:note||null});
      if(error)throw error;
      closeComplete();await loadTasks();
    }finally{busy=false;btn.disabled=false;btn.textContent="Confirm delivery";}
  }
  async function init(){
    if(!window.supabase?.createClient){showLogin("The sign-in service did not load. Refresh this page.",true);return;}
    db=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
    $("#deliveryStaffList").addEventListener("click",ev=>{const button=ev.target.closest("[data-staff]");if(button){selectedStaffId=button.dataset.staff;const p=staff.find(x=>x.id===selectedStaffId);$("#deliverySelectedName").textContent="Signing in as "+(p?.name||"Delivery staff");$("#deliveryLoginForm").hidden=false;$("#deliveryLoginForm").elements.pin.focus();}});
    $("#deliveryStaffList").addEventListener("click",ev=>{if(ev.target.id==="deliveryRetryStaff")loadStaff();});
    $("#deliveryLoginForm").addEventListener("submit",async ev=>{ev.preventDefault();const pin=ev.currentTarget.elements.pin.value;if(!selectedStaffId||!pin){notice("Choose your profile and enter your PIN.",true);return;}const btn=ev.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;btn.textContent="Signing in…";try{const result=await staffRequest({action:"delivery-login",userId:selectedStaffId,pin});const {error}=await db.auth.setSession(result.session);if(error)throw error;await verifySession();}catch(e){notice(e.message,true);}finally{btn.disabled=false;btn.textContent="Sign in to delivery";}});
    $("#deliveryBack").addEventListener("click",()=>{$("#deliveryLoginForm").hidden=true;$("#deliveryLoginForm").reset();selectedStaffId="";});
    $("#deliveryPinForm").addEventListener("submit",async ev=>{ev.preventDefault();const f=ev.currentTarget,pin=f.elements.pin.value;if(pin!==f.elements.confirm.value){pinNotice("The PIN entries do not match.",true);return;}try{const {data,error}=await db.auth.updateUser({password:pin,data:{...user.user_metadata,must_change_pin:false}});if(error)throw error;user=data.user;pinNotice("PIN saved.");await startApp();}catch(e){pinNotice(e.message,true);}});
    $("#deliveryDate").addEventListener("change",loadTasks);$("#deliveryRefresh").addEventListener("click",loadTasks);$("#deliveryLocationRefresh").addEventListener("click",()=>refreshLocation(true));
    $("#deliverySignOut").addEventListener("click",async()=>{await db.auth.signOut();session=null;user=null;tasks=[];showLogin("You have signed out.");});
    $("#deliveryList").addEventListener("click",ev=>{const b=ev.target.closest("[data-deliver]");if(b)openComplete(b.dataset.deliver);if(ev.target.id==="deliveryRetryTasks")loadTasks();});
    $("#deliveryModalClose").addEventListener("click",closeComplete);$("#deliveryModal").addEventListener("click",ev=>{if(ev.target.id==="deliveryModal")closeComplete();});
    $("#deliveryCompleteForm").addEventListener("submit",onComplete);
    $("#deliveryCompleteForm").elements.photo.addEventListener("change",ev=>{const file=ev.target.files[0],host=$("#deliveryPhotoPreview");if(!file){host.innerHTML="";return;}const url=URL.createObjectURL(file);host.innerHTML='<img src="'+url+'" alt="Selected delivery photo"><span>'+esc(file.name)+'</span>';});
    await verifySession();
  }
  init().catch(e=>{console.error(e);showLogin(e.message,true);});
})();