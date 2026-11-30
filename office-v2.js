/* Aquanic Office — customers, water POs, sales and accounts */
(() => {
  "use strict";
  const SUPABASE_URL = "https://pldwrbjolcytodqedrqc.supabase.co";
  const SUPABASE_KEY = "sb_publishable_NvlCKo8LQFIi74V0FPgZ_Q_qT40YS77";
  const ORG_ID = "a43a7998-0649-4807-8b08-d62beb3e7a0a";
  const MASTER_EMAIL = "nitishbadak14@gmail.com";
  const STAFF_FN = SUPABASE_URL + "/functions/v1/aquanic-staff";
  const $ = (s, root=document) => root.querySelector(s);
  const $$ = (s, root=document) => [...root.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const money = n => "₹" + Number(n || 0).toLocaleString("en-IN",{maximumFractionDigits:2});
  const today = () => new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const monthStart = () => today().slice(0,7) + "-01";
  const dateText = d => d ? new Date(String(d).length===10?String(d)+"T12:00:00":d).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"short",year:"numeric"}) : "—";
  const timeText = d => d ? new Date(d).toLocaleString("en-IN",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}) : "—";
  const inRange = (d,from,to) => { if(!d)return false;const raw=String(d);const day=raw.length===10?raw:new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(raw));return day>=from&&day<=to; };
  const sum = rows => (rows||[]).reduce((n,x)=>n+Number(x.amount||0),0);
  const palette = ["#65d5dc","#9b9cf4","#f0b66e","#86d8a9","#e88fb2","#78b8ed","#c4a2f2","#d4d66d","#ef9a79"];
  let db, session, currentUser, orgId, role, page="dashboard", staffDirectory=[], selectedStaffId="", customers=[], distributors=[], orders=[], sales=[], saleItems=[], posPayments=[], waterCollections=[], products=[], waterPlans=[], deliveryEvents=[], financeEntries=[], ledgers=[], financeReady=false, activityRows=[], customerSearch="", expenseFilter="all", incomeTab="deposits", reportFrom=monthStart(), reportTo=today(), poFrom="", poTo="", busy=false,salesShowAll=false,ordersShowAll=false,reportCustomer="all",deliveryReportDate=today(),deliveryReportDistributor="all";

  function notify(message,bad=false){
    const el=$("#notice"); if(!el)return;
    el.textContent=message;el.className="notice show"+(bad?" bad":"");
    clearTimeout(notify.timer);notify.timer=setTimeout(()=>el.className="notice",3800);
  }
  function member(id){return staffDirectory.find(x=>x.id===id);}
  function memberName(id){const m=member(id);return m?.name || (id===currentUser?.id ? (currentUser.user_metadata?.full_name||currentUser.email?.split("@")[0]||"You") : "Team member");}
  function memberColor(id){
    if(!id)return "#64869a";
    let n=0;for(let i=0;i<id.length;i++)n=(n*31+id.charCodeAt(i))>>>0;
    return palette[n%palette.length];
  }
  function creatorTag(id){
    if(!id)return '<span class="creator"><i></i>Unassigned</span>';
    return '<span class="creator" style="--creator-color:'+memberColor(id)+'"><i></i>'+esc(memberName(id))+'</span>';
  }
  function creatorStyle(id){return ' style="--creator-color:'+memberColor(id)+'"';}
  function statusPill(status){
    const s=String(status||"Pending"),cl=s==="Delivered"||s==="Paid"?"green":s==="Out for delivery"||s==="Part paid"||s==="Partially Delivered"?"yellow":s==="Cancelled"||s==="Failed"?"red":"";
    return '<span class="status-pill '+cl+'">'+esc(s)+'</span>';
  }
  function staffRequest(body,token=""){
    const headers={"Content-Type":"application/json","apikey":SUPABASE_KEY};
    if(token)headers.Authorization="Bearer "+token;
    return fetch(STAFF_FN,{method:"POST",headers,body:JSON.stringify(body)}).then(async res=>{
      const data=await res.json().catch(()=>({error:"Unexpected server response"}));
      if(!res.ok)throw new Error(data.error||"Staff service unavailable");
      return data;
    });
  }
  function showAuth(){
    selectedStaffId="";
    $("#authView").hidden=false;$("#appView").hidden=true;
    $("#staffPicker").hidden=false;$("#pinLoginForm").hidden=true;$("#masterLoginForm").hidden=true;$("#firstPinForm").hidden=true;
    loadStaffDirectory();
  }
  async function loadStaffDirectory(){
    const host=$("#staffDirectory");if(!host)return;
    host.innerHTML='<div class="empty-state">Loading staff profiles…</div>';
    try{
      const result=await staffRequest({action:"list"});staffDirectory=result.users||[];
      host.innerHTML=staffDirectory.length?staffDirectory.map(u=>'<button type="button" class="staff-tile" data-staff="'+esc(u.id)+'"><span class="staff-avatar">'+esc((u.name||"?").slice(0,1).toUpperCase())+'</span><strong>'+esc(u.name||"Team member")+'</strong><small>'+(u.role==="admin"?"Administrator":"Team member")+'</small></button>').join(""):'<div class="empty-state">No team profiles found.<br>Sign in as administrator to add the first team member.</div>';
    }catch(err){host.innerHTML='<div class="empty-state">Staff list could not load.<br>Use administrator sign in.</div>';notify(err.message,true);}
  }
  function pickStaff(id){
    const selected=staffDirectory.find(x=>x.id===id);if(!selected)return;selectedStaffId=id;
    $("#staffPicker").hidden=true;$("#pinLoginForm").hidden=false;$("#selectedStaffName").textContent=selected.name;
    $("#pinLoginForm [name=pin]").value="";$("#pinLoginForm [name=pin]").focus();
  }
  async function finishSignIn(data){
    session=data.session;currentUser=data.user||data.session?.user;
    if(!session||!currentUser){notify("Sign in did not return a session.",true);return;}
    await enter();
  }
  async function init(){
    if(!window.supabase){notify("Secure data service did not load. Refresh the page.",true);return;}
    db=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
    const {data:{session:s}}=await db.auth.getSession();
    if(s)await db.auth.signOut({scope:"local"});
    session=null;currentUser=null;showAuth();
  }
  async function enter(){
    currentUser=session.user;
    const {data:membership,error}=await db.from("organization_members").select("organization_id,role,active").eq("user_id",currentUser.id).eq("organization_id",ORG_ID).eq("active",true).maybeSingle();
    if(error||!membership){await db.auth.signOut({scope:"local"});session=null;currentUser=null;showAuth();notify(error?.message||"This profile is not active for Aquanic.",true);return;}
    orgId=membership.organization_id;role=membership.role;
    if(currentUser.user_metadata?.must_change_pin===true){$("#authView").hidden=false;$("#appView").hidden=true;$("#staffPicker").hidden=true;$("#pinLoginForm").hidden=true;$("#masterLoginForm").hidden=true;$("#firstPinForm").hidden=false;return;}
    if(role==="delivery"){location.replace("./delivery.html");return;}
    showApp();await loadWorkspace();go("dashboard");
  }
  function showApp(){
    $("#authView").hidden=true;$("#appView").hidden=false;
    const name=currentUser.user_metadata?.full_name||currentUser.email?.split("@")[0]||"Team member";
    $("#sideUserName").textContent=name;$("#sideUserRole").textContent=role==="admin"?"Administrator":role==="manager"?"Manager":"Aquanic team";
    $("#sideAvatar").textContent=name.slice(0,1).toUpperCase();$("#sideAvatar").style.background="linear-gradient(145deg,"+memberColor(currentUser.id)+",#287f9f)";
    $("#topUserChip").textContent=name;
  }
  $("#pinLoginForm").onsubmit=async ev=>{
    ev.preventDefault();const id=selectedStaffId;
    if(!id){notify("Choose your profile again.",true);return;}
    const pin=new FormData(ev.target).get("pin");
    try{
      const result=await staffRequest({action:"login",userId:id,pin});
      const {data,error}=await db.auth.setSession({access_token:result.session.access_token,refresh_token:result.session.refresh_token});
      if(error)throw error;await finishSignIn({session:data.session,user:data.user});
    }catch(error){notify(error.message||"Incorrect PIN. Please try again.",true);}
  };
  $("#masterLogin").onclick=()=>{$("#staffPicker").hidden=true;$("#masterLoginForm").hidden=false;};
  $("#backToStaff").onclick=showAuth;$("#backToStaffMaster").onclick=showAuth;
  $("#masterLoginForm").onsubmit=async ev=>{
    ev.preventDefault();const v=Object.fromEntries(new FormData(ev.target));
    const {data,error}=await db.auth.signInWithPassword({email:v.email,password:v.password});
    if(error){notify(error.message,true);return;}await finishSignIn(data);
  };
  $("#firstPinForm").onsubmit=async ev=>{
    ev.preventDefault();const v=Object.fromEntries(new FormData(ev.target));
    if(v.pin!==v.confirm){notify("PIN entries do not match.",true);return;}
    const {data,error}=await db.auth.updateUser({password:v.pin,data:{...currentUser.user_metadata,must_change_pin:false}});
    if(error){notify(error.message,true);return;}
    currentUser=data.user;session=(await db.auth.getSession()).data.session;notify("Your personal PIN is saved.");if(role==="delivery"){location.replace("./delivery.html");return;}showApp();await loadWorkspace();go("dashboard");
  };
  $("#changePin").onclick=()=>openModal("Change your PIN",'<form id="changePinForm" class="form-grid"><label class="wide">New PIN / password<input name="pin" type="password" minlength="6" required autocomplete="new-password"></label><label class="wide">Confirm new PIN<input name="confirm" type="password" minlength="6" required autocomplete="new-password"></label><div class="wide modal-actions"><button type="button" class="outline-button" data-close>Cancel</button><button class="primary">Update PIN</button></div></form>');
  $("#logout").onclick=async()=>{await db.auth.signOut({scope:"local"});session=null;currentUser=null;orgId=null;showAuth();};
  async function loadWorkspace(){
    if(["admin","manager","sales"].includes(role)){
      const {error:generateError}=await db.rpc("fieldflow_generate_water_orders",{p_date:today()});
      if(generateError)console.info("Recurring delivery generation skipped:",generateError.message);
    }
    const specs=[
      ["customers",db.from("businesses").select("*").eq("organization_id",orgId).eq("kind","customer").order("created_at",{ascending:false}).limit(1500)],
      ["distributors",db.from("businesses").select("*").eq("organization_id",orgId).eq("kind","distributor").order("created_at",{ascending:false}).limit(500)],
      ["orders",db.from("water_orders").select("*").eq("organization_id",orgId).order("delivery_date",{ascending:false}).limit(2500)],
      ["sales",db.from("pos_sales").select("*").eq("organization_id",orgId).order("sale_date",{ascending:false}).limit(2000)],
      ["saleItems",db.from("pos_sale_items").select("*").eq("organization_id",orgId).limit(4000)],
      ["posPayments",db.from("pos_payments").select("*").eq("organization_id",orgId).order("paid_at",{ascending:false}).limit(3000)],
      ["waterCollections",db.from("water_collections").select("*").eq("organization_id",orgId).order("collected_at",{ascending:false}).limit(3000)],
      ["products",db.from("products").select("*").eq("organization_id",orgId).eq("active",true).order("name").limit(1000)],
      ["waterPlans",db.from("water_plans").select("*").eq("organization_id",orgId).order("created_at",{ascending:false}).limit(1000)],
      ["deliveryEvents",db.from("delivery_events").select("*").eq("organization_id",orgId).order("created_at",{ascending:false}).limit(3000)]
    ];
    const results=await Promise.all(specs.map(x=>x[1]));
    results.forEach((r,i)=>{
      if(r.error){console.error("Aquanic load "+specs[i][0],r.error);notify("Could not load "+specs[i][0]+": "+r.error.message,true);return;}
      const k=specs[i][0];
      if(k==="customers")customers=r.data||[];if(k==="distributors")distributors=r.data||[];if(k==="orders")orders=r.data||[];if(k==="sales")sales=r.data||[];if(k==="saleItems")saleItems=r.data||[];if(k==="posPayments")posPayments=r.data||[];if(k==="waterCollections")waterCollections=r.data||[];if(k==="products")products=r.data||[];if(k==="waterPlans")waterPlans=r.data||[];if(k==="deliveryEvents")deliveryEvents=r.data||[];
    });
    const [f,l]=await Promise.all([db.from("finance_entries").select("*,finance_ledgers(name)").eq("organization_id",orgId).is("deleted_at",null).order("entry_date",{ascending:false}).limit(3000),db.from("finance_ledgers").select("id,name,ledger_type").eq("organization_id",orgId).is("deleted_at",null).order("name")]);
    financeReady=!f.error&&!l.error;financeEntries=financeReady?(f.data||[]):[];ledgers=financeReady?(l.data||[]):[];
    if(!financeReady)console.info("Finance setup is pending. Apply supabase/office_v2.sql to enable expenses and revenue entries.");
  }
  const navItems=[
    ["dashboard","⌂","Dashboard"],["customers","♙","Customers"],["orders","▤","Purchase Orders"],["sales","▣","Sales"],["expenses","↘","Expenses"],["income","↗","Income"],["reports","◷","Reports"],["more","•••","More"]
  ];
  function go(next){
    page=next;
    const titles={dashboard:"Dashboard",customers:"Customers",orders:"Customer Orders",sales:"Sales",expenses:"Expenses",income:"Income",reports:"Monthly report",more:"More tools",products:"Products",staff:"Team",activity:"Activity log",distributors:"Distributors",recurring:"Recurring deliveries",deliveryReports:"Delivery reports"};
    $("#pageTitle").textContent=titles[next]||"Dashboard";
    $("#desktopNav").innerHTML=navItems.map(x=>'<button class="nav-item '+(x[0]===next?"active":"")+'" data-page="'+x[0]+'"><span class="nav-icon">'+x[1]+'</span>'+x[2]+'</button>').join("");
    const mobile=[["dashboard","⌂","Home"],["customers","♙","People"],["orders","▤","POs"],["sales","▣","Sales"],["more","•••","More"]],morePages=["expenses","income","reports","products","staff","activity","distributors","recurring","deliveryReports"];
    $("#mobileNav").innerHTML=mobile.map(x=>'<button data-page="'+x[0]+'" class="'+((x[0]===next||(x[0]==="more"&&morePages.includes(next)))?"active":"")+'"><span>'+x[1]+'</span><span>'+x[2]+'</span></button>').join("");
    const renderers={dashboard:renderDashboard,customers:renderCustomers,orders:renderOrders,sales:renderSales,expenses:renderExpenses,income:renderIncome,reports:renderReports,more:renderMore,products:renderProducts,staff:renderStaff,activity:renderActivity,distributors:renderDistributors,recurring:renderRecurring,deliveryReports:renderDeliveryReports};
    $("#pageContent").innerHTML=(renderers[next]||renderDashboard)();if(next==="activity")loadActivity();
  }
  function openModal(title,html){
    $("#modalTitle").textContent=title;$("#modalBody").innerHTML=html;$("#modal").hidden=false;
  }
  function closeModal(){$("#modal").hidden=true;$("#modalBody").innerHTML="";}
  function customerById(id){return customers.find(x=>x.id===id)||distributors.find(x=>x.id===id);}
  function distributorById(id){return distributors.find(x=>x.id===id);}
  function orderById(id){return orders.find(x=>x.id===id);}
  function saleById(id){return sales.find(x=>x.id===id);}
  function reportStats(from,to){
    const converted=new Set(orders.filter(x=>x.converted_sale_id).map(x=>x.id)),water=orders.filter(x=>!x.converted_sale_id&&x.status==="Delivered"&&inRange(x.delivered_at||x.delivery_date||x.order_date,from,to)),pos=sales.filter(x=>x.status!=="Cancelled"&&inRange(x.sale_date,from,to)),other=financeEntries.filter(x=>x.entry_type==="income"&&inRange(x.entry_date,from,to)),expense=financeEntries.filter(x=>x.entry_type==="expense"&&inRange(x.entry_date,from,to)),operating=expense.filter(x=>x.expense_category!=="asset"),assets=expense.filter(x=>x.expense_category==="asset"),depositsA=waterCollections.filter(x=>!converted.has(x.order_id)&&inRange(x.collected_at,from,to)),depositsB=posPayments.filter(x=>inRange(x.paid_at,from,to)),waterRevenue=water.reduce((n,x)=>n+Number(x.quantity||0)*Number(x.unit_price||0),0),posRevenue=pos.reduce((n,x)=>n+Number(x.subtotal??(Number(x.total||0)-Number(x.tax_total||0))),0),otherRevenue=sum(other),operatingExpense=sum(operating),assetSpend=sum(assets),deposits=sum(depositsA)+sum(depositsB);
    return {waterRevenue,posRevenue,salesRevenue:waterRevenue+posRevenue,otherRevenue,operatingExpense,assetSpend,deposits,profit:waterRevenue+posRevenue+otherRevenue-operatingExpense,waterCount:water.length,posCount:pos.length};
  }
  function heroIllustration(){
    return '<div class="hero-illustration" aria-hidden="true"><svg viewBox="0 0 360 290"><defs><linearGradient id="officeDrop" x1="80" y1="20" x2="290" y2="270" gradientUnits="userSpaceOnUse"><stop stop-color="#e0ffff"/><stop offset=".38" stop-color="#70e0e8"/><stop offset="1" stop-color="#2789b6"/></linearGradient><linearGradient id="officeGlass" x1="125" y1="70" x2="260" y2="250" gradientUnits="userSpaceOnUse"><stop stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#a8f9ff" stop-opacity=".08"/></linearGradient><filter id="officeBlur"><feGaussianBlur stdDeviation="12"/></filter></defs><ellipse cx="188" cy="255" rx="95" ry="15" fill="#000" opacity=".3" filter="url(#officeBlur)"/><path d="M187 22c-30 49-93 107-93 165a93 93 0 0 0 186 0c0-58-63-116-93-165Z" fill="url(#officeDrop)" stroke="#dcffff" stroke-opacity=".6" stroke-width="2"/><path d="M185 51c-20 37-57 78-57 118 0 30 18 52 47 60-18-16-23-36-16-56 7-22 28-44 43-64-4-22-10-41-17-58Z" fill="url(#officeGlass)"/><path d="M144 157c7-18 20-34 34-52" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".75"/><circle cx="278" cy="77" r="13" fill="#a7f7f4" opacity=".8"/><circle cx="79" cy="116" r="8" fill="#80e7ec" opacity=".7"/><path d="m263 184 14 14 26-29" stroke="#eaffff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></svg></div>';
  }
  function renderDashboard(){
    const stats=reportStats(monthStart(),today()),poCount=orders.filter(x=>inRange(x.order_date,monthStart(),today())&&x.status!=="Cancelled").length,saleCount=sales.filter(x=>inRange(x.sale_date,monthStart(),today())&&x.status!=="Cancelled").length;
    const recent=orders.slice().sort((a,b)=>String(b.order_date).localeCompare(String(a.order_date))).slice(0,5);
    return '<section class="hero-panel"><div class="hero-copy"><span class="eyebrow">AQUANIC BUSINESS OVERVIEW</span><h1>Every drop.<br><span>Every rupee.</span></h1><p>Your daily operations, sales and accounts — all connected, all accountable.</p><div class="page-actions"><button class="primary" data-action="add-po">＋ Create PO</button><button class="outline-button" data-action="add-sale">＋ Add sale</button></div></div>'+heroIllustration()+'<div class="hero-floating">THIS MONTH<strong>'+money(stats.salesRevenue)+'</strong><span>Sales value recorded</span></div></section>'+
    '<div class="stats-grid"><article class="metric-card" style="--metric-glow:#72e5e9"><div class="metric-label">Customers <span class="metric-icon">♙</span></div><div class="metric-value">'+customers.length.toLocaleString("en-IN")+'</div><div class="metric-foot">Active customer profiles</div></article><article class="metric-card" style="--metric-glow:#8f9ff0"><div class="metric-label">Purchase orders <span class="metric-icon">▤</span></div><div class="metric-value">'+poCount.toLocaleString("en-IN")+'</div><div class="metric-foot">This month · '+orders.length+' total records</div></article><article class="metric-card" style="--metric-glow:#a8e2a6"><div class="metric-label">Sales bills <span class="metric-icon">▣</span></div><div class="metric-value">'+saleCount.toLocaleString("en-IN")+'</div><div class="metric-foot">This month · '+sales.length+' total bills</div></article><article class="metric-card" style="--metric-glow:#e8b46e"><div class="metric-label">Net profit <span class="metric-icon">↗</span></div><div class="metric-value">'+(financeReady?money(stats.profit):"—")+'</div><div class="metric-foot">'+(financeReady?"Sales + other revenue − expenses":"Finance setup required")+'</div></article></div>'+
    '<div class="section-grid"><section class="surface"><div class="surface-head"><h3>Quick actions</h3><small>Common tasks</small></div><div class="surface-body"><div class="quick-actions"><button class="quick-action" data-action="add-customer"><span class="quick-icon">♙</span><strong>Add customer</strong><small>Create a customer profile</small></button><button class="quick-action" data-action="add-po"><span class="quick-icon">▤</span><strong>Add purchase order</strong><small>Record a water-jar PO</small></button><button class="quick-action" data-action="add-sale"><span class="quick-icon">▣</span><strong>Record a sale</strong><small>Create a customer bill</small></button><button class="quick-action" data-action="add-expense"><span class="quick-icon">↘</span><strong>Add expense</strong><small>Operating, asset or recurring</small></button><button class="quick-action" data-action="add-income"><span class="quick-icon">↗</span><strong>Add income</strong><small>Record other revenue</small></button></div></div></section><section class="surface"><div class="surface-head"><h3>Monthly snapshot</h3><small>'+dateText(monthStart())+' – '+dateText(today())+'</small></div><div class="surface-body"><div class="list-stack"><div class="record-card"><div class="record-main"><div class="record-title">Sales revenue</div><div class="record-meta">Water POs + sales bills</div></div><strong class="record-amount">'+money(stats.salesRevenue)+'</strong></div><div class="record-card"><div class="record-main"><div class="record-title">Deposits collected</div><div class="record-meta">Cash received against sales</div></div><strong class="record-amount">'+money(stats.deposits)+'</strong></div><div class="record-card"><div class="record-main"><div class="record-title">Other revenue</div><div class="record-meta">Manual income entries</div></div><strong class="record-amount">'+(financeReady?money(stats.otherRevenue):"—")+'</strong></div><div class="record-card"><div class="record-main"><div class="record-title">Expenses</div><div class="record-meta">Operating + recurring</div></div><strong class="record-amount">'+(financeReady?money(stats.operatingExpense):"—")+'</strong></div></div></div></section></div>'+
    '<section class="surface" style="margin-top:16px"><div class="surface-head"><h3>Latest purchase orders</h3><button class="small-button" data-page="orders">View all →</button></div><div class="surface-body"><div class="list-stack">'+(recent.length?recent.map(o=>{const c=customerById(o.business_id);return '<div class="record-card"'+creatorStyle(o.created_by)+'><div class="record-main"><div class="record-title">'+esc(c?.name||"Customer")+'</div><div class="record-meta">'+dateText(o.order_date)+' · '+Number(o.quantity||0)+' jars · '+creatorTag(o.created_by)+'</div></div><div class="record-amount">'+money(o.total||Number(o.quantity||0)*Number(o.unit_price||0))+'</div>'+statusPill(o.status)+'</div>';}).join(""):'<div class="empty-state">No purchase orders yet. Create your first PO to get started.</div>')+'</div></div></section>';
  }
  function customerCards(){
    const filtered=customers.filter(c=>[c.name,c.phone,c.contact_person,c.address,c.city].join(" ").toLowerCase().includes(customerSearch.toLowerCase()));
    return filtered.length?filtered.map(c=>'<article class="record-card customer-card" data-customer="'+c.id+'"'+creatorStyle(c.created_by)+'><span class="staff-avatar" style="--creator-color:'+memberColor(c.created_by)+';background:linear-gradient(145deg,'+memberColor(c.created_by)+',#1b6683)">'+esc((c.name||"?").slice(0,1).toUpperCase())+'</span><div class="record-main"><div class="record-title">'+esc(c.name)+'</div><div class="record-meta">'+esc(c.phone||"No mobile")+' · '+esc(c.city||c.address||"Location not added")+'</div><div class="record-meta">'+creatorTag(c.created_by)+'</div></div><span class="small-button">Open</span></article>').join(""):'<div class="empty-state"><strong>No customers found</strong>Add a customer or try another search.</div>';
  }
  function renderCustomers(){
    return '<div class="page-intro"><div><div class="page-kicker">PEOPLE & RELATIONSHIPS</div><h1>Customers</h1><p>One reliable record for every customer and delivery location.</p></div><div class="page-actions"><button class="primary" data-action="add-customer">＋ Add customer</button></div></div><section class="surface"><div class="surface-head"><h3>Customer directory <span class="status-pill">'+customers.length+' records</span></h3><div class="toolbar"><input class="search-box" id="customerSearch" value="'+esc(customerSearch)+'" placeholder="Search name, mobile or area"></div></div><div class="surface-body"><div id="customerList" class="list-stack">'+customerCards()+'</div></div></section>';
  }

  function productThumb(p,cls="product-thumb"){
    const src=String(p?.image_url||"").trim(),valid=/^https?:\/\//i.test(src);
    const glyph=p?.tracks_jars?"💧":String(p?.name||"A").slice(0,1).toUpperCase();
    return '<span class="'+cls+'">'+(valid?'<img src="'+esc(src)+'" alt="'+esc(p?.name||"Product")+'" loading="lazy">':'<span class="product-fallback">'+esc(glyph)+'</span>')+'</span>';
  }
  function posProductTile(p,action="quick-pos-product"){
    return '<button type="button" class="pos-product-tile" data-action="'+action+'" data-id="'+p.id+'">'+productThumb(p,"pos-product-image")+'<span class="pos-product-copy"><strong>'+esc(p.name)+'</strong><small>'+money(p.price)+' / '+esc(p.unit||"unit")+'</small></span></button>';
  }
  function poTransactionCard(o){
    const recipient=customers.find(x=>x.id===o.business_id),dist=distributorById(o.distributor_id),due=Math.max(0,Number(o.total??Number(o.quantity||0)*Number(o.unit_price||0))-Number(o.collected_amount||0)),jar=products.find(p=>p.tracks_jars)||null,delivered=Number(o.delivered_quantity||0);
    return '<article class="transaction-card"'+creatorStyle(o.created_by)+'><div class="transaction-top">'+productThumb(jar,"transaction-art")+'<div class="transaction-heading"><span class="transaction-kicker">CUSTOMER ORDER</span><strong>'+esc(recipient?.name||"Customer")+'</strong><small>'+dateText(o.delivery_date||o.order_date)+' · '+Number(o.quantity||0)+' jars'+(dist?' · '+esc(dist.name):'')+'</small></div>'+statusPill(o.status)+'</div><div class="transaction-summary"><span>Order value <strong>'+money(o.total||Number(o.quantity||0)*Number(o.unit_price||0))+'</strong></span><span>Delivered <strong>'+delivered+'/'+Number(o.quantity||0)+'</strong></span><span>Due <strong>'+money(due)+'</strong></span></div><div class="transaction-foot">'+creatorTag(o.delivery_boy_id)+'<div class="transaction-actions"><button class="small-button" data-action="po-detail" data-id="'+o.id+'">View</button><button class="small-button" data-action="assign-delivery" data-id="'+o.id+'">Assign</button>'+(due>0?'<button class="small-button" data-action="po-deposit" data-id="'+o.id+'">Payment</button>':'')+'</div></div></article>';
  }
  function saleTransactionCard(s){
    const c=customerById(s.business_id),recipient=customerById(s.delivery_customer_id),items=saleItems.filter(x=>x.sale_id===s.id),first=products.find(p=>p.id===items[0]?.product_id),due=Math.max(0,Number(s.total||0)-Number(s.paid_amount||0));
    const names=items.slice(0,2).map(x=>esc(x.description)+' × '+Number(x.quantity||0)).join(' · ');
    const party=recipient?esc(recipient.name)+' · billed to '+esc(c?.name||"Distributor"):esc(c?.name||"Walk-in customer");
    return '<article class="transaction-card"'+creatorStyle(s.created_by)+'><div class="transaction-top">'+productThumb(first,"transaction-art")+'<div class="transaction-heading"><span class="transaction-kicker">POS SALE</span><strong>'+esc(s.bill_number||"Sales bill")+'</strong><small>'+party+' · '+dateText(s.sale_date)+'</small></div>'+statusPill(s.status)+'</div><div class="transaction-products">'+(names||"No item details")+(items.length>2?' · +'+(items.length-2)+' more':'')+'</div><div class="transaction-summary"><span>Total <strong>'+money(s.total)+'</strong></span><span>Paid <strong>'+money(s.paid_amount)+'</strong></span><span>Due <strong>'+money(due)+'</strong></span></div><div class="transaction-foot">'+creatorTag(s.created_by)+'<div class="transaction-actions"><button class="small-button" data-action="sale-detail" data-id="'+s.id+'">View</button><button class="small-button" data-action="print-receipt-80" data-id="'+s.id+'">Print</button></div></div></article>';
  }


  function renderOrders(){
    const from=poFrom,to=poTo,all=orders.filter(o=>(!from||o.order_date>=from)&&(!to||o.order_date<=to)).sort((a,b)=>String(b.delivery_date||b.order_date).localeCompare(String(a.delivery_date||a.order_date))),active=all.filter(o=>!o.converted_sale_id),total=active.filter(x=>x.status!=="Cancelled").reduce((n,x)=>n+Number(x.total||Number(x.quantity||0)*Number(x.unit_price||0)),0),paid=active.reduce((n,x)=>n+Number(x.collected_amount||0),0),pending=active.filter(x=>x.status!=="Delivered"&&x.status!=="Cancelled").length,shown=ordersShowAll?all:all.slice(0,6);
    return '<div class="page-intro"><div><div class="page-kicker">WATER JAR OPERATIONS</div><h1>Customer orders</h1><p>Orders, distributor billing, delivery assignments and collections.</p></div><div class="page-actions"><button class="outline-button" data-action="generate-recurring">Generate today’s recurring</button><button class="primary" data-action="add-po">＋ Create order</button></div></div><div class="stats-grid"><article class="metric-card"><div class="metric-label">Order value</div><div class="metric-value">'+money(total)+'</div><div class="metric-foot">Unconverted orders</div></article><article class="metric-card"><div class="metric-label">Payments received</div><div class="metric-value">'+money(paid)+'</div><div class="metric-foot">Against customer orders</div></article><article class="metric-card"><div class="metric-label">Balance receivable</div><div class="metric-value">'+money(Math.max(0,total-paid))+'</div><div class="metric-foot">Pending collection</div></article><article class="metric-card"><div class="metric-label">Deliveries pending</div><div class="metric-value">'+pending+'</div><div class="metric-foot">Awaiting completion</div></article></div><section class="surface"><div class="surface-head"><h3>'+(ordersShowAll?'Customer order register':'Recent customer orders')+'</h3><div class="toolbar"><button class="small-button" data-action="orders-view" data-id="'+(ordersShowAll?'recent':'all')+'">'+(ordersShowAll?'Recent':'Other · Full register')+'</button>'+(ordersShowAll?'<input class="date-filter" id="poFrom" type="date" value="'+esc(from)+'" aria-label="From date"><input class="date-filter" id="poTo" type="date" value="'+esc(to)+'" aria-label="To date"><button class="small-button" data-action="filter-pos">Filter</button><button class="small-button" data-action="clear-po-filter">Clear</button>':'')+'</div></div><div class="surface-body"><div class="transaction-grid">'+(shown.length?shown.map(poTransactionCard).join(''):'<div class="empty-state"><strong>No customer orders yet</strong>Create an order to see it here.</div>')+'</div></div></section>';
  }

  
  function renderSales(){
    const all=sales.slice().sort((a,b)=>String(b.sale_date).localeCompare(String(a.sale_date))).slice(0,150);
    const shown=salesShowAll?all:all.slice(0,6);
    const active=all.filter(x=>x.status!=="Cancelled"),total=active.reduce((n,x)=>n+Number(x.total||0),0),paid=active.reduce((n,x)=>n+Number(x.paid_amount||0),0),receivable=active.reduce((n,x)=>n+Math.max(0,Number(x.total||0)-Number(x.paid_amount||0)),0);
    const tiles=products.slice(0,12).map(p=>posProductTile(p)).join('');
    return '<div class="page-intro"><div><div class="page-kicker">COUNTER BILLING</div><h1>Sales / POS</h1><p>Tap a product to start a bill, or open a recent transaction.</p></div><div class="page-actions"><button class="outline-button" data-page="products">Products</button><button class="primary" data-action="add-sale">＋ New sale</button></div></div>'+
      '<div class="stats-grid"><article class="metric-card"><div class="metric-label">Sales value</div><div class="metric-value">'+money(total)+'</div><div class="metric-foot">Latest 150 bills</div></article><article class="metric-card"><div class="metric-label">Payments received</div><div class="metric-value">'+money(paid)+'</div><div class="metric-foot">Against sales bills</div></article><article class="metric-card"><div class="metric-label">Balance receivable</div><div class="metric-value">'+money(receivable)+'</div><div class="metric-foot">Pending collection</div></article><article class="metric-card"><div class="metric-label">Products</div><div class="metric-value">'+products.length+'</div><div class="metric-foot">Active POS items</div></article></div>'+
      '<section class="surface pos-catalogue"><div class="surface-head"><h3>Quick POS</h3><small>Tap a product to add it to a bill</small></div><div class="surface-body"><div class="pos-product-grid">'+(tiles||'<div class="empty-state">Add products to start using POS.</div>')+'</div></div></section>'+
      '<section class="surface"><div class="surface-head"><h3>'+(salesShowAll?'Sales register':'Recent transactions')+'</h3><div class="toolbar"><button class="small-button" data-action="sales-view" data-id="'+(salesShowAll?'recent':'all')+'">'+(salesShowAll?'Recent':'Other · Full sales register')+'</button></div></div><div class="surface-body"><div class="transaction-grid">'+(shown.length?shown.map(saleTransactionCard).join(''):'<div class="empty-state"><strong>No sales recorded yet</strong>Choose a product above or create your first sale.</div>')+'</div></div></section>';
  }

    function financeSetup(){
    return '<section class="surface"><div class="surface-body"><div class="empty-state"><strong>Finance module needs its database setup</strong>Expenses, assets, recurring expense details and other revenue use the Aquanic finance tables. The SQL is prepared in <b>supabase/office_v2.sql</b> but has not been applied to your Supabase project. Run that script once in the Supabase SQL Editor, then refresh this app. Existing customers, POs and sales are not changed by that script.</div></div></section>';
  }
  function renderExpenses(){
    if(!financeReady)return '<div class="page-intro"><div><div class="page-kicker">COSTS & ASSETS</div><h1>Expenses</h1><p>Track daily costs, assets and recurring commitments.</p></div></div>'+financeSetup();
    const list=financeEntries.filter(x=>x.entry_type==="expense"&&(expenseFilter==="all"||x.expense_category===expenseFilter)).sort((a,b)=>String(b.entry_date).localeCompare(String(a.entry_date)));
    const operating=sum(financeEntries.filter(x=>x.entry_type==="expense"&&x.expense_category!=="asset")),asset=sum(financeEntries.filter(x=>x.entry_type==="expense"&&x.expense_category==="asset"));
    return '<div class="page-intro"><div><div class="page-kicker">COSTS & ASSETS</div><h1>Expenses</h1><p>Know what the business spends — and who recorded it.</p></div><div class="page-actions"><button class="primary" data-action="add-expense">＋ Add expense</button></div></div><div class="stats-grid"><article class="metric-card"><div class="metric-label">Operating + recurring</div><div class="metric-value">'+money(operating)+'</div><div class="metric-foot">Included in profit calculation</div></article><article class="metric-card"><div class="metric-label">Asset purchases</div><div class="metric-value">'+money(asset)+'</div><div class="metric-foot">Tracked separately from expenses</div></article><article class="metric-card"><div class="metric-label">Expense records</div><div class="metric-value">'+financeEntries.filter(x=>x.entry_type==="expense").length+'</div><div class="metric-foot">All recorded expenses</div></article><article class="metric-card"><div class="metric-label">Recurring records</div><div class="metric-value">'+financeEntries.filter(x=>x.entry_type==="expense"&&x.expense_category==="recurring").length+'</div><div class="metric-foot">Frequency tagged</div></article></div><section class="surface"><div class="surface-head"><h3>Expense register</h3><div class="toolbar"><select class="date-filter" id="expenseFilter"><option value="all" '+(expenseFilter==="all"?"selected":"")+'>All expenses</option><option value="operating" '+(expenseFilter==="operating"?"selected":"")+'>Operating</option><option value="recurring" '+(expenseFilter==="recurring"?"selected":"")+'>Recurring</option><option value="asset" '+(expenseFilter==="asset"?"selected":"")+'>Assets</option></select></div></div><div class="surface-body"><div class="list-stack">'+(list.length?list.map(x=>'<article class="record-card"'+creatorStyle(x.created_by)+'><div class="record-main"><div class="record-title">'+esc(x.description)+' '+statusPill(x.expense_category==="asset"?"Asset":x.expense_category==="recurring"?"Recurring":"Operating")+'</div><div class="record-meta">'+dateText(x.entry_date)+' · '+esc(x.finance_ledgers?.name||"Unassigned ledger")+(x.asset_name?" · "+esc(x.asset_name):"")+(x.recurrence_frequency?" · "+esc(x.recurrence_frequency)+" cycle":"")+' · '+creatorTag(x.created_by)+'</div></div><div class="record-amount">'+money(x.amount)+'</div>'+(x.expense_category==="recurring"?'<button class="small-button" data-action="repeat-expense" data-id="'+x.id+'">Record next</button>':"")+'</article>').join(""):'<div class="empty-state"><strong>No expenses yet</strong>Add the first operating cost, asset purchase or recurring expense.</div>')+'</div></div></section>';
  }
  function depositRows(){
    const convertedOrders=new Set(orders.filter(o=>o.converted_sale_id).map(o=>o.id));\n    const a=waterCollections.filter(x=>!convertedOrders.has(x.order_id)).map(x=>{const o=orderById(x.order_id),c=customerById(x.business_id);return {id:x.id,date:x.collected_at,kind:"PO deposit",customer:c?.name||"Customer",amount:x.amount,method:x.method,created_by:x.created_by,reference:o?"PO · "+dateText(o.order_date):"Water PO"};});
    const b=posPayments.map(x=>{const s=saleById(x.sale_id),c=customerById(s?.business_id);return {id:x.id,date:x.paid_at,kind:"Sales deposit",customer:c?.name||"Customer",amount:x.amount,method:x.method,created_by:x.created_by,reference:s?.bill_number||"POS bill"};});
    return a.concat(b).sort((x,y)=>String(y.date).localeCompare(String(x.date)));
  }
  function renderIncome(){
    const deposits=depositRows(),other=financeReady?financeEntries.filter(x=>x.entry_type==="income").sort((a,b)=>String(b.entry_date).localeCompare(String(a.entry_date))):[];
    const isDeposits=incomeTab==="deposits",list=isDeposits?deposits:other;
    if(!financeReady&&!isDeposits)return '<div class="page-intro"><div><div class="page-kicker">MONEY RECEIVED</div><h1>Income</h1><p>Keep customer deposits separate from other business revenue.</p></div></div>'+financeSetup()+'<div class="page-actions" style="margin-top:12px"><button class="outline-button" data-action="income-tab" data-id="deposits">← View sales deposits</button></div>';
    return '<div class="page-intro"><div><div class="page-kicker">MONEY RECEIVED</div><h1>Income</h1><p>Keep customer deposits separate from other business revenue.</p></div><div class="page-actions"><button class="primary" data-action="add-income" '+(financeReady?"":"disabled")+'>＋ Add other income</button></div></div><div class="stats-grid"><article class="metric-card"><div class="metric-label">Sales deposits</div><div class="metric-value">'+money(sum(deposits))+'</div><div class="metric-foot">Cash collected against POs and bills</div></article><article class="metric-card"><div class="metric-label">Other revenue</div><div class="metric-value">'+(financeReady?money(sum(other)):"—")+'</div><div class="metric-foot">Manual income entries</div></article><article class="metric-card"><div class="metric-label">Deposit records</div><div class="metric-value">'+deposits.length+'</div><div class="metric-foot">Customer payments</div></article><article class="metric-card"><div class="metric-label">Revenue records</div><div class="metric-value">'+(financeReady?other.length:"—")+'</div><div class="metric-foot">Other income entries</div></article></div><section class="surface"><div class="surface-head"><h3>'+(isDeposits?"Sales deposits":"Other revenue")+'</h3><div class="toolbar"><button class="small-button" data-action="income-tab" data-id="deposits">Sales deposits</button><button class="small-button" data-action="income-tab" data-id="revenue">Other income</button></div></div><div class="surface-body"><div class="list-stack">'+(list.length?list.map(x=>'<article class="record-card"'+creatorStyle(x.created_by)+'><div class="record-main"><div class="record-title">'+esc(isDeposits?x.customer:x.description)+'</div><div class="record-meta">'+dateText(isDeposits?x.date:x.entry_date)+' · '+esc(isDeposits?x.kind:(x.finance_ledgers?.name||"Revenue"))+(isDeposits?" · "+esc(x.method||"Cash"):"")+' · '+creatorTag(x.created_by)+'</div></div><div class="record-amount">'+money(x.amount)+'</div></article>').join(""):'<div class="empty-state"><strong>'+(isDeposits?"No deposits received yet":"No other revenue recorded")+'</strong>'+(isDeposits?"Payments recorded against POs and sales bills will appear here.":"Add a revenue entry to keep non-sales income visible.")+'</div>')+'</div></div></section>';
  }

  function reportDay(d){
    if(!d)return "";
    const raw=String(d);
    return raw.length===10?raw:new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(raw));
  }
  function customerStatementData(from,to,customerId){
    const converted=new Set(orders.filter(o=>o.converted_sale_id).map(o=>o.id)),parties=[...customers,...distributors],invoices=[...orders.filter(o=>!o.converted_sale_id&&o.status!=="Cancelled").map(o=>({date:reportDay(o.order_date),business_id:o.distributor_id||o.business_id,type:"Customer order",reference:"PO · "+String(o.id).slice(0,8).toUpperCase(),amount:Number(o.total??Number(o.quantity||0)*Number(o.unit_price||0))})),...sales.filter(s=>s.status!=="Cancelled").map(s=>({date:reportDay(s.sale_date),business_id:s.business_id,type:"POS sale",reference:s.bill_number||"Sales bill",amount:Number(s.total||0)}))],payments=[...waterCollections.filter(p=>!converted.has(p.order_id)).map(p=>({date:reportDay(p.collected_at),business_id:p.business_id,type:"Payment received",reference:"PO payment · "+String(p.order_id||"").slice(0,8).toUpperCase(),amount:Number(p.amount||0),method:p.method||"Cash"})),...posPayments.map(p=>{const sale=saleById(p.sale_id);return sale?({date:reportDay(p.paid_at),business_id:sale.business_id,type:"Payment received",reference:"POS payment · "+(sale.bill_number||""),amount:Number(p.amount||0),method:p.method||"Cash"}):null;}).filter(Boolean)],all=[...invoices,...payments].filter(x=>customerId==="all"||x.business_id===customerId),period=all.filter(x=>x.date>=from&&x.date<=to).sort((a,b)=>a.date.localeCompare(b.date)||a.type.localeCompare(b.type)),selected=customerId==="all"?parties:parties.filter(c=>c.id===customerId),summary=selected.map(c=>{const rows=all.filter(x=>x.business_id===c.id),before=rows.filter(x=>x.date<from),upto=rows.filter(x=>x.date<=to),during=rows.filter(x=>x.date>=from&&x.date<=to),openingDue=before.reduce((n,x)=>n+(x.type==="Payment received"?-x.amount:x.amount),0),closingDue=upto.reduce((n,x)=>n+(x.type==="Payment received"?-x.amount:x.amount),0);return {business_id:c.id,name:c.name,openingDue,periodSales:during.filter(x=>x.type!=="Payment received").reduce((n,x)=>n+x.amount,0),periodPayments:during.filter(x=>x.type==="Payment received").reduce((n,x)=>n+x.amount,0),closingDue};}).filter(x=>Math.abs(x.openingDue)+Math.abs(x.periodSales)+Math.abs(x.periodPayments)+Math.abs(x.closingDue)>0.001);
    return {summary,rows:period,selectedCustomer:customerId==="all"?null:customerById(customerId)};
  }

  function customerLedgerEntries(customerId){
    const converted=new Set(orders.filter(o=>o.converted_sale_id).map(o=>o.id)),rows=[];
    orders.filter(o=>(o.distributor_id||o.business_id)===customerId&&!converted.has(o.id)&&o.status!=="Cancelled").forEach(o=>rows.push({date:reportDay(o.order_date),sortAt:String(o.order_date)+"T00:00:00",kind:"debit",particular:o.distributor_id?"Distributor delivery order":"Water jar customer order",reference:"PO · "+String(o.id).slice(0,8).toUpperCase(),debit:Number(o.total??Number(o.quantity||0)*Number(o.unit_price||0)),credit:0}));
    sales.filter(s=>s.business_id===customerId&&s.status!=="Cancelled").forEach(s=>rows.push({date:reportDay(s.sale_date),sortAt:String(s.sale_date)+"T00:00:00",kind:"debit",particular:s.source_water_order_id?"Delivered water order sale":"POS sale",reference:s.bill_number||"Sales bill",debit:Number(s.total||0),credit:0}));
    waterCollections.filter(p=>p.business_id===customerId&&!converted.has(p.order_id)).forEach(p=>rows.push({date:reportDay(p.collected_at),sortAt:String(p.collected_at),kind:"credit",particular:"PO payment · "+String(p.method||"Cash"),reference:p.reference||("PO · "+String(p.order_id||"").slice(0,8).toUpperCase()),debit:0,credit:Number(p.amount||0)}));
    posPayments.forEach(p=>{const sale=saleById(p.sale_id);if(sale&&sale.business_id===customerId)rows.push({date:reportDay(p.paid_at),sortAt:String(p.paid_at),kind:"credit",particular:"POS payment · "+String(p.method||"Cash"),reference:p.reference||sale.bill_number||"POS payment",debit:0,credit:Number(p.amount||0)});});
    return rows.sort((a,b)=>{const byDate=a.sortAt.localeCompare(b.sortAt);return byDate||((a.kind==="debit"?0:1)-(b.kind==="debit"?0:1));});
  }
  function ledgerBalanceText(value){
    const n=Number(value||0);
    return money(Math.abs(n))+(n>=0?" Dr":" Cr");
  }
  function customerLedgerPeriodData(customerId,from,to){
    const all=customerLedgerEntries(customerId);
    const opening=all.filter(x=>x.date<from).reduce((n,x)=>n+x.debit-x.credit,0);
    let balance=opening;
    const entries=all.filter(x=>x.date>=from&&x.date<=to).map(x=>{
      balance+=x.debit-x.credit;
      return {...x,balance};
    });
    return {opening,entries,totalDebit:entries.reduce((n,x)=>n+x.debit,0),totalCredit:entries.reduce((n,x)=>n+x.credit,0),closing:balance};
  }
  function showCustomerLedger(customerId,from="",to=today()){
    const c=customerById(customerId);if(!c)return;
    const all=customerLedgerEntries(customerId),past=all.filter(x=>x.date<=today());
    const start=from||(past.length?past[0].date:monthStart()),end=to||today();
    if(start>end){notify("Choose a valid ledger date range.",true);return;}
    const data=customerLedgerPeriodData(customerId,start,end);
    const openingDebit=data.opening>0?money(data.opening):"—",openingCredit=data.opening<0?money(Math.abs(data.opening)):"—";
    const openingRow='<tr class="ledger-opening"><td>'+dateText(start)+'</td><td><strong>Opening balance</strong></td><td class="num">'+openingDebit+'</td><td class="num">'+openingCredit+'</td><td class="num"><strong>'+ledgerBalanceText(data.opening)+'</strong></td></tr>';
    const rows=data.entries.map(x=>'<tr><td>'+dateText(x.date)+'</td><td><strong>'+esc(x.particular)+'</strong><small>'+esc(x.reference||"")+'</small></td><td class="num">'+(x.debit?money(x.debit):"—")+'</td><td class="num">'+(x.credit?money(x.credit):"—")+'</td><td class="num"><strong>'+ledgerBalanceText(x.balance)+'</strong></td></tr>').join("");
    const closingLabel=data.closing>0?"Receivable from customer":data.closing<0?"Customer advance":"Settled";
    openModal("Customer ledger · "+esc(c.name),'<div class="ledger-customer-head"><div><strong>'+esc(c.name)+'</strong><small>'+esc(c.phone||"No mobile")+' · '+esc(c.address||c.city||"")+'</small></div><span class="status-pill">'+(data.closing>0?"Due":data.closing<0?"Advance":"Settled")+'</span></div><div class="ledger-toolbar"><label>From<input id="customerLedgerFrom" type="date" value="'+esc(start)+'"></label><label>To<input id="customerLedgerTo" type="date" value="'+esc(end)+'"></label><button class="primary" data-action="filter-customer-ledger" data-id="'+customerId+'">Apply</button></div><div class="ledger-summary"><article><small>Opening balance</small><strong>'+ledgerBalanceText(data.opening)+'</strong></article><article><small>Sales / PO billed</small><strong>'+money(data.totalDebit)+'</strong></article><article><small>Payments received</small><strong>'+money(data.totalCredit)+'</strong></article><article><small>'+closingLabel+'</small><strong>'+ledgerBalanceText(data.closing)+'</strong></article></div><div class="table-wrap ledger-table-wrap"><table class="ledger-table"><thead><tr><th>Date</th><th>Particulars</th><th class="num">Debit</th><th class="num">Credit</th><th class="num">Balance</th></tr></thead><tbody>'+openingRow+(rows||'<tr><td colspan="5" class="ledger-empty">No transactions in this date range.</td></tr>')+'<tr class="ledger-total"><td colspan="2"><strong>Period totals</strong></td><td class="num"><strong>'+money(data.totalDebit)+'</strong></td><td class="num"><strong>'+money(data.totalCredit)+'</strong></td><td class="num"><strong>'+ledgerBalanceText(data.closing)+'</strong></td></tr></tbody></table></div><div class="modal-actions ledger-actions"><button class="outline-button" data-close>Close</button><button class="primary" data-action="print-customer-ledger" data-id="'+customerId+'">Print customer ledger</button></div>');
  }
  function printCustomerLedger(customerId,from,to){
    const c=customerById(customerId);if(!c)return;
    const data=customerLedgerPeriodData(customerId,from,to);
    const openingDebit=data.opening>0?money(data.opening):"—",openingCredit=data.opening<0?money(Math.abs(data.opening)):"—";
    const rows=data.entries.map(x=>'<tr><td>'+dateText(x.date)+'</td><td><strong>'+esc(x.particular)+'</strong><small>'+esc(x.reference||"")+'</small></td><td class="num">'+(x.debit?money(x.debit):"—")+'</td><td class="num">'+(x.credit?money(x.credit):"—")+'</td><td class="num">'+ledgerBalanceText(x.balance)+'</td></tr>').join("");
    const closingLabel=data.closing>0?"Amount receivable":data.closing<0?"Advance held":"Account settled";
    const page='<!doctype html><html><head><meta charset="utf-8"><title>Aquanic · '+esc(c.name)+' ledger</title><style>@page{size:A4 portrait;margin:12mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#20202a;margin:0;font-size:10px}.brand{font-size:13px;font-weight:900;letter-spacing:2px;color:#5f259f;margin-bottom:8px}.heading{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;border-bottom:2px solid #5f259f;padding-bottom:12px}.heading h1{font-size:21px;margin:0 0 5px}.muted{color:#737184;font-size:9px;line-height:1.5}.period{margin:13px 0 16px;color:#737184}.summary{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:14px 0 20px}.metric{border:1px solid #e4e1e9;border-radius:7px;padding:9px}.metric span{display:block;color:#737184;font-size:8px;margin-bottom:6px}.metric strong{font-size:12px}table{width:100%;border-collapse:collapse}th{background:#f2eff6;text-align:left;color:#625b70;font-size:8px}th,td{padding:8px 7px;border-bottom:1px solid #e8e5ec;vertical-align:top}td small{display:block;color:#7e7988;margin-top:3px;font-size:8px}.num{text-align:right;white-space:nowrap}.opening,.total{background:#faf8fc;font-weight:700}.footer{margin-top:25px;padding-top:9px;border-top:1px solid #e6e3eb;color:#888392;font-size:8px}@media print{tr{break-inside:avoid}}</style></head><body><div class="brand">AQUANIC OFFICE</div><div class="heading"><div><h1>Party Ledger</h1><strong>'+esc(c.name)+'</strong><div class="muted">'+esc(c.phone||"")+' · '+esc(c.contact_person||"")+'<br>'+esc(c.address||c.city||"")+'</div></div><div class="muted">Statement period<br><strong>'+dateText(from)+' – '+dateText(to)+'</strong><br>Printed '+dateText(today())+'</div></div><div class="summary"><div class="metric"><span>Opening balance</span><strong>'+ledgerBalanceText(data.opening)+'</strong></div><div class="metric"><span>Sales / PO billed</span><strong>'+money(data.totalDebit)+'</strong></div><div class="metric"><span>Payments received</span><strong>'+money(data.totalCredit)+'</strong></div><div class="metric"><span>'+closingLabel+'</span><strong>'+ledgerBalanceText(data.closing)+'</strong></div></div><table><thead><tr><th>Date</th><th>Particulars</th><th class="num">Debit</th><th class="num">Credit</th><th class="num">Balance</th></tr></thead><tbody><tr class="opening"><td>'+dateText(from)+'</td><td>Opening balance</td><td class="num">'+openingDebit+'</td><td class="num">'+openingCredit+'</td><td class="num">'+ledgerBalanceText(data.opening)+'</td></tr>'+rows+'<tr class="total"><td colspan="2">Period totals</td><td class="num">'+money(data.totalDebit)+'</td><td class="num">'+money(data.totalCredit)+'</td><td class="num">'+ledgerBalanceText(data.closing)+'</td></tr></tbody></table><div class="footer">Aquanic · Freshness in Every Drop · Debit represents billed sales / purchase orders; credit represents payments received.</div></body></html>';
    openPrintWindow(page);
  }


  function openPrintWindow(content){
    const w=window.open("","_blank","popup=yes,width=520,height=860");
    if(!w){notify("Allow pop-ups for this site to open the print preview.",true);return;}
    w.document.open();w.document.write(content);w.document.close();
    setTimeout(()=>{
      try{
        if(w.closed)return;
        if(!w.document.querySelector(".preview-actions,.universal-print-actions")){
          const style=w.document.createElement("style");
          style.textContent=".universal-print-actions{position:sticky;top:0;z-index:999;display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 14px;background:#fff;border-bottom:1px solid #e5e2eb;font:12px Arial,sans-serif}.universal-print-actions button{border:0;border-radius:7px;padding:9px 13px;background:#5f259f;color:#fff;font-weight:700;margin-left:6px}.universal-print-actions button.secondary{background:#eeeaf2;color:#44394f}@media print{.universal-print-actions{display:none!important}}";
          w.document.head.appendChild(style);
          const bar=w.document.createElement("div");bar.className="universal-print-actions";
          const label=w.document.createElement("strong");label.textContent="Aquanic · Print preview";
          const actions=w.document.createElement("span");
          const close=w.document.createElement("button");close.className="secondary";close.textContent="Close";close.addEventListener("click",()=>w.close());
          const print=w.document.createElement("button");print.textContent="Print";print.addEventListener("click",()=>w.print());
          actions.append(close,print);bar.append(label,actions);w.document.body.insertBefore(bar,w.document.body.firstChild);
        }
        w.focus();w.print();
      }catch(e){try{w.focus();}catch(ignore){}}
    },650);
  }
  function printReceipt(id,width=80){
    const s=saleById(id);if(!s)return;
    const c=customerById(s.business_id),recipient=customerById(s.delivery_customer_id),items=saleItems.filter(x=>x.sale_id===id),payments=posPayments.filter(x=>x.sale_id===id).sort((a,b)=>String(a.paid_at).localeCompare(String(b.paid_at)));
    const paper=width===58?58:80,contentWidth=paper+"mm",due=Math.max(0,Number(s.total||0)-Number(s.paid_amount||0));
    const itemRows=items.map(x=>'<tr><td class="item-name">'+esc(x.description)+'</td></tr><tr class="item-detail"><td><span>'+Number(x.quantity)+' × '+money(x.unit_price)+'</span><strong>'+money(x.line_total)+'</strong></td></tr>').join("");
    const paymentRows=payments.map(p=>'<div class="row"><span>'+dateText(p.paid_at)+' · '+esc(p.method||"Cash")+'</span><b>'+money(p.amount)+'</b></div>').join("");
    const page='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(s.bill_number||"Aquanic receipt")+'</title><style>@page{size:'+paper+'mm auto;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;width:100%;font-family:Arial,"Noto Sans",sans-serif;color:#111;background:#f1f2f5;font-size:11px;line-height:1.4}.preview-actions{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;background:#fff;border-bottom:1px solid #ddd;font:12px Arial,sans-serif}.preview-actions button{border:0;border-radius:7px;background:#5f259f;color:#fff;padding:9px 13px;font-weight:700}.preview-actions button.secondary{background:#eeeaf2;color:#44394f}.paper{width:'+contentWidth+';max-width:calc(100vw - 20px);margin:16px auto;background:#fff;box-shadow:0 3px 18px #0002}.receipt{width:100%;padding:4mm 3.5mm;margin:0 auto}.center{text-align:center}.brand{font-size:20px;font-weight:900;letter-spacing:2px;line-height:1.15}.muted{color:#555;font-size:10px}.receipt-title{font-size:10px;letter-spacing:1px;margin-top:2px}.rule{border:0;border-top:1px dashed #333;margin:9px 0}.row{display:flex;justify-content:space-between;gap:8px;margin:5px 0;align-items:flex-start}.row span{min-width:0}.row b{max-width:62%;text-align:right;overflow-wrap:anywhere}.item-name{font-weight:700;padding-top:7px;overflow-wrap:anywhere}.item-detail td{display:flex;justify-content:space-between;gap:8px;padding:2px 0 5px}.item-detail span{color:#333}.item-detail strong{white-space:nowrap}.total{font-size:14px;font-weight:900}.thanks{font-weight:700;margin-top:13px;font-size:12px}.small{font-size:8px;line-height:1.5}.receipt table{width:100%;border-collapse:collapse}.receipt td{padding:2px 0;vertical-align:top}.preview-note{font-size:9px;color:#777;text-align:center;margin:5px auto 20px}@media print{@page{size:'+paper+'mm auto;margin:0}html,body{width:'+contentWidth+';margin:0!important;padding:0!important;background:#fff!important}.preview-actions,.preview-note{display:none!important}.paper{width:'+contentWidth+';max-width:none;margin:0;box-shadow:none}.receipt{width:'+contentWidth+';padding:3mm 3mm}.receipt tr{break-inside:avoid}}</style></head><body><div class="preview-actions"><strong>Aquanic · '+paper+'mm receipt</strong><span><button class="secondary" onclick="window.close()">Close</button> <button onclick="window.print()">Print receipt</button></span></div><div class="paper"><main class="receipt"><div class="center"><div class="brand">AQUANIC</div><div class="muted">Freshness in Every Drop</div><div class="muted receipt-title">SALES RECEIPT</div></div><hr class="rule"><div class="row"><span>Bill</span><b>'+esc(s.bill_number||"—")+'</b></div><div class="row"><span>Date</span><b>'+dateText(s.sale_date)+'</b></div><div class="row"><span>Customer / billing party</span><b>'+esc(c?.name||"Walk-in customer")+'</b></div>'+(recipient?'<div class="row"><span>Delivered to</span><b>'+esc(recipient.name)+'</b></div>':"")+(c?.phone?'<div class="row"><span>Mobile</span><b>'+esc(c.phone)+'</b></div>':'')+'<hr class="rule"><table>'+itemRows+'</table><hr class="rule"><div class="row"><span>Subtotal</span><b>'+money(s.subtotal)+'</b></div><div class="row"><span>Tax</span><b>'+money(s.tax_total)+'</b></div><div class="row total"><span>Total</span><span>'+money(s.total)+'</span></div><hr class="rule"><div class="row"><span>Paid</span><b>'+money(s.paid_amount)+'</b></div><div class="row"><span>Balance due</span><b>'+money(due)+'</b></div>'+(paymentRows?'<hr class="rule"><strong>PAYMENT DETAILS</strong>'+paymentRows:'')+'<hr class="rule"><div class="center thanks">Thank you for choosing Aquanic!</div><div class="center muted">Have a refreshing day.</div><hr class="rule"><div class="center small">Computer-generated receipt · Please retain for your records</div></main></div><div class="preview-note">For thermal printing, choose the matching 58mm or 80mm roll in printer settings.</div></body></html>';
    openPrintWindow(page);
  }

    function printReceivablesReport(){
    const from=reportFrom,to=reportTo,customerId=reportCustomer||"all",data=customerStatementData(from,to,customerId);
    const totalSales=data.summary.reduce((n,x)=>n+x.periodSales,0),totalPayments=data.summary.reduce((n,x)=>n+x.periodPayments,0),totalDue=data.summary.reduce((n,x)=>n+Math.max(0,x.closingDue),0);
    const summaryRows=data.summary.map(x=>'<tr><td>'+esc(x.name)+'</td><td class="num">'+money(x.openingDue)+'</td><td class="num">'+money(x.periodSales)+'</td><td class="num">'+money(x.periodPayments)+'</td><td class="num">'+money(x.closingDue)+'</td></tr>').join("");
    const transactionRows=data.rows.map(x=>'<tr><td>'+dateText(x.date)+'</td>'+(customerId==="all"?'<td>'+esc(customers.find(c=>c.id===x.business_id)?.name||"Customer")+'</td>':'')+'<td>'+esc(x.type)+'</td><td>'+esc(x.reference||"—")+(x.method?' · '+esc(x.method):'')+'</td><td class="num">'+(x.type==="Payment received"?"—":money(x.amount))+'</td><td class="num">'+(x.type==="Payment received"?money(x.amount):"—")+'</td></tr>').join("");
    const title=data.selectedCustomer?data.selectedCustomer.name+" · Account statement":"Customer receivables report";
    const page='<!doctype html><html><head><meta charset="utf-8"><title>Aquanic · '+esc(title)+'</title><style>@page{size:A4 portrait;margin:14mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#1c2230;margin:0;font-size:11px}h1{font-size:22px;margin:0 0 5px}h2{font-size:14px;margin:22px 0 8px}.muted{color:#687386}.brand{font-size:12px;font-weight:900;letter-spacing:2px;color:#5f259f;margin-bottom:8px}.period{margin:0 0 18px;color:#687386}.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:16px 0}.metric{border:1px solid #dfe3eb;border-radius:8px;padding:10px}.metric span{display:block;color:#687386;font-size:9px;margin-bottom:6px}.metric strong{font-size:15px}table{width:100%;border-collapse:collapse;margin-top:8px}th{background:#f1f2f6;text-align:left;font-size:9px;color:#4d5565}th,td{padding:8px 7px;border-bottom:1px solid #e6e8ee;vertical-align:top}.num{text-align:right;white-space:nowrap}.footer{margin-top:25px;border-top:1px solid #e2e5eb;padding-top:9px;color:#778091;font-size:9px}</style></head><body><div class="brand">AQUANIC OFFICE</div><h1>'+esc(title)+'</h1><p class="period">Period: '+dateText(from)+' – '+dateText(to)+' · Printed '+dateText(today())+'</p><div class="summary"><div class="metric"><span>Sales in period</span><strong>'+money(totalSales)+'</strong></div><div class="metric"><span>Payments received</span><strong>'+money(totalPayments)+'</strong></div><div class="metric"><span>Outstanding receivables</span><strong>'+money(totalDue)+'</strong></div></div><h2>Customer balances</h2><table><thead><tr><th>Customer</th><th class="num">Opening due</th><th class="num">Sales</th><th class="num">Payments</th><th class="num">Closing due</th></tr></thead><tbody>'+summaryRows+'</tbody></table><h2>Transactions in selected period</h2><table><thead><tr><th>Date</th>'+(customerId==="all"?"<th>Customer</th>":"")+'<th>Type</th><th>Reference / method</th><th class="num">Sales</th><th class="num">Received</th></tr></thead><tbody>'+transactionRows+'</tbody></table><div class="footer">Aquanic · Freshness in Every Drop · This statement includes purchase orders, POS sales and recorded payments.</div></body></html>';
    openPrintWindow(page);
  }


  function renderReports(){
    const st=reportStats(reportFrom,reportTo),parties=[...customers,...distributors],options='<option value="all">All customers and distributors</option>'+parties.map(c=>'<option value="'+c.id+'" '+(reportCustomer===c.id?'selected':'')+'>'+esc(c.name)+(c.kind==="distributor"?" · Distributor":"")+'</option>').join("");
    return '<div class="page-intro"><div><div class="page-kicker">BUSINESS PERFORMANCE</div><h1>Reports</h1><p>Review sales, collections, outstanding customer and distributor balances.</p></div><div class="page-actions"><button class="outline-button" data-action="export-report">Export CSV</button><button class="primary" data-action="print-report">Print report</button></div></div><section class="surface" style="margin-bottom:16px"><div class="surface-head"><h3>Report filters</h3><div class="toolbar"><input class="date-filter" id="reportFrom" type="date" value="'+esc(reportFrom)+'"><span class="form-note">to</span><input class="date-filter" id="reportTo" type="date" value="'+esc(reportTo)+'"><select class="date-filter" id="reportCustomer" aria-label="Customer or distributor">'+options+'</select><button class="primary" data-action="apply-report">Apply</button></div></div></section><div class="stats-grid"><article class="metric-card"><div class="metric-label">Net profit</div><div class="metric-value">'+(financeReady?money(st.profit):"—")+'</div><div class="metric-foot">'+(financeReady?"Revenue less operating costs":"Finance setup required")+'</div></article><article class="metric-card"><div class="metric-label">Sales revenue</div><div class="metric-value">'+money(st.salesRevenue)+'</div><div class="metric-foot">'+st.waterCount+' unconverted orders · '+st.posCount+' POS bills</div></article><article class="metric-card"><div class="metric-label">Payments received</div><div class="metric-value">'+money(st.deposits)+'</div><div class="metric-foot">Collections during selected period</div></article><article class="metric-card"><div class="metric-label">Outstanding</div><div class="metric-value">'+money(customerStatementData(reportFrom,reportTo,reportCustomer).summary.reduce((n,x)=>n+Math.max(0,x.closingDue),0))+'</div><div class="metric-foot">Receivables as of '+dateText(reportTo)+'</div></article></div><section class="surface"><div class="surface-head"><h3>Profit & cash summary</h3><small>'+dateText(reportFrom)+' – '+dateText(reportTo)+'</small></div><div class="surface-body"><div class="list-stack"><div class="record-card"><div class="record-main"><div class="record-title">Unconverted customer orders</div><div class="record-meta">Orders not yet invoiced</div></div><strong class="record-amount">'+money(st.waterRevenue)+'</strong></div><div class="record-card"><div class="record-main"><div class="record-title">POS and delivered order sales</div><div class="record-meta">Sales bills, including completed deliveries</div></div><strong class="record-amount">'+money(st.posRevenue)+'</strong></div><div class="record-card"><div class="record-main"><div class="record-title">Other income</div><div class="record-meta">Non-sales revenue entries</div></div><strong class="record-amount">'+(financeReady?money(st.otherRevenue):"—")+'</strong></div><div class="record-card"><div class="record-main"><div class="record-title">Operating + recurring expenses</div><div class="record-meta">Deducted from profit</div></div><strong class="record-amount">− '+(financeReady?money(st.operatingExpense):"—")+'</strong></div><div class="record-card"><div class="record-main"><div class="record-title">Asset purchases</div><div class="record-meta">Tracked separately</div></div><strong class="record-amount">'+(financeReady?money(st.assetSpend):"—")+'</strong></div><div class="record-card"><div class="record-main"><div class="record-title">Payments received</div><div class="record-meta">Collections against orders and POS bills</div></div><strong class="record-amount">'+money(st.deposits)+'</strong></div></div><div class="form-total" style="margin-top:14px"><span>NET PROFIT FOR SELECTED PERIOD</span><strong>'+(financeReady?money(st.profit):"—")+'</strong></div>'+(financeReady?'':'<p class="form-note">Sales and collections are available. Complete finance setup to include expenses and other income in profit.</p>')+'</div></section>';
  }

  
  function distributorOptions(selected=""){return '<option value="">Direct customer · Aquanic bills customer</option>'+distributors.map(d=>'<option value="'+d.id+'" '+(d.id===selected?"selected":"")+'>'+esc(d.name)+' · '+esc(d.phone||"")+'</option>').join("");}
  function deliveryStaffOptions(selected=""){return '<option value="">Unassigned</option>'+staffDirectory.filter(x=>x.role==="delivery").map(u=>'<option value="'+u.id+'" '+(u.id===selected?"selected":"")+'>'+esc(u.name)+'</option>').join("");}
  function productOptions(selected=""){return '<option value="">Generic water delivery</option>'+products.map(p=>'<option value="'+p.id+'" '+(p.id===selected?"selected":"")+'>'+esc(p.name)+' · '+money(p.price)+'</option>').join("");}
  function distributorForm(){openModal("Add distributor",'<form id="distributorForm" class="form-grid"><label class="wide">Distributor / firm name<input name="name" required></label><label>Contact person<input name="contact_person"></label><label>Mobile number<input name="phone" inputmode="tel"></label><label>WhatsApp<input name="whatsapp" inputmode="tel"></label><label>GSTIN<input name="gstin"></label><label>City / area<input name="city"></label><label class="wide">Address<input name="address"></label><label class="wide">Notes<textarea name="notes" rows="2"></textarea></label><div class="wide modal-actions"><button type="button" class="outline-button" data-close>Cancel</button><button class="primary">Save distributor</button></div></form>');}
  async function saveDistributor(form){const v=Object.fromEntries(new FormData(form)),name=(v.name||"").trim();if(!name)throw new Error("Distributor name is required.");const {error}=await db.from("businesses").insert({organization_id:orgId,kind:"distributor",name,contact_person:v.contact_person||null,phone:v.phone||null,whatsapp:v.whatsapp||null,gstin:v.gstin||null,city:v.city||null,address:v.address||null,notes:v.notes||null,status:"Active",created_by:currentUser.id,assigned_to:currentUser.id});if(error)throw error;closeModal();await loadWorkspace();go("distributors");notify("Distributor added.");}
  function renderDistributors(){
    const rows=distributors.map(d=>{const related=orders.filter(o=>o.distributor_id===d.id),salesValue=related.filter(o=>!o.converted_sale_id&&o.status!=="Cancelled").reduce((n,o)=>n+Number(o.total||0),0)+sales.filter(s=>s.business_id===d.id).reduce((n,s)=>n+Number(s.total||0),0),due=related.filter(o=>!o.converted_sale_id).reduce((n,o)=>n+Math.max(0,Number(o.total||0)-Number(o.collected_amount||0)),0)+sales.filter(s=>s.business_id===d.id).reduce((n,s)=>n+Math.max(0,Number(s.total||0)-Number(s.paid_amount||0)),0);return '<article class="transaction-card"><div class="transaction-top"><span class="transaction-art distributor-art">D</span><div class="transaction-heading"><span class="transaction-kicker">DISTRIBUTOR</span><strong>'+esc(d.name)+'</strong><small>'+esc(d.contact_person||"")+' · '+esc(d.phone||"No mobile")+'</small></div><span class="status-pill green">Active</span></div><div class="transaction-summary"><span>Orders <strong>'+related.length+'</strong></span><span>Business <strong>'+money(salesValue)+'</strong></span><span>Due <strong>'+money(due)+'</strong></span></div><div class="transaction-foot"><span class="record-meta">'+esc(d.city||d.address||"Address not added")+'</span><button class="small-button" data-action="distributor-ledger" data-id="'+d.id+'">Ledger</button></div></article>';}).join("");
    return '<div class="page-intro"><div><div class="page-kicker">PARTIES & WHOLESALE</div><h1>Distributors</h1><p>Manage distributors who bill for deliveries made to their customers.</p></div><div class="page-actions"><button class="primary" data-action="add-distributor">＋ Add distributor</button></div></div><div class="stats-grid"><article class="metric-card"><div class="metric-label">Distributors</div><div class="metric-value">'+distributors.length+'</div><div class="metric-foot">Active billing parties</div></article><article class="metric-card"><div class="metric-label">Distributor orders</div><div class="metric-value">'+orders.filter(o=>o.distributor_id).length+'</div><div class="metric-foot">Customer deliveries assigned</div></article><article class="metric-card"><div class="metric-label">Pending balance</div><div class="metric-value">'+money(orders.filter(o=>o.distributor_id&&!o.converted_sale_id).reduce((n,o)=>n+Math.max(0,Number(o.total||0)-Number(o.collected_amount||0)),0)+sales.filter(s=>distributors.some(d=>d.id===s.business_id)).reduce((n,s)=>n+Math.max(0,Number(s.total||0)-Number(s.paid_amount||0)),0))+'</div><div class="metric-foot">Across distributor accounts</div></article></div><section class="surface"><div class="surface-head"><h3>Distributor register</h3><small>'+distributors.length+' parties</small></div><div class="surface-body"><div class="transaction-grid">'+(rows||'<div class="empty-state"><strong>No distributors added</strong>Add a distributor to group customer deliveries and billing.</div>')+'</div></div></section>';
  }
  function weekdayLabels(days){const names=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];return (days||[]).map(n=>names[Number(n)-1]).filter(Boolean).join(", ");}
  function waterPlanForm(){
    if(!customers.length){notify("Add customers before creating a recurring delivery.",true);customerForm();return;}
    openModal("Create recurring delivery",'<form id="waterPlanForm" class="form-grid"><label class="wide">Delivery customer / shop<select name="business_id" required>'+customerOptions()+'</select></label><label class="wide">Distributor / billing party<select name="distributor_id">'+distributorOptions()+'</select></label><label>Product (optional)<select name="product_id">'+productOptions()+'</select></label><label>Delivery person<select name="delivery_boy_id">'+deliveryStaffOptions()+'</select></label><label>Quantity (jars)<input name="quantity" type="number" min="1" step="1" value="1" required></label><label>Price per jar (₹)<input name="unit_price" type="number" min="0" step=".01" value="50" required></label><label>Tax %<input name="tax_rate" type="number" min="0" max="100" step=".01" value="0"></label><label>Start date<input name="start_date" type="date" value="'+today()+'" required></label><label>End date (optional)<input name="end_date" type="date"></label><label>Preferred delivery time<input name="delivery_time" type="time"></label><div class="wide"><strong>Repeat on</strong><div class="weekday-picks">'+[1,2,3,4,5,6,7].map(n=>'<label><input type="checkbox" name="weekdays" value="'+n+'" '+(n<=6?"checked":"")+'><span>'+["Mon","Tue","Wed","Thu","Fri","Sat","Sun"][n-1]+'</span></label>').join("")+'</div></div><label class="wide">Delivery notes<input name="notes" placeholder="Optional recurring instructions"></label><div class="wide modal-actions"><button type="button" class="outline-button" data-close>Cancel</button><button class="primary">Save recurring plan</button></div></form>');
  }
  async function saveWaterPlan(form){const fd=new FormData(form),v=Object.fromEntries(fd),weekdays=fd.getAll("weekdays").map(Number),quantity=Number(v.quantity),price=Number(v.unit_price),tax=Number(v.tax_rate||0);if(!v.business_id||!weekdays.length)throw new Error("Choose a customer and at least one repeat day.");if(!Number.isInteger(quantity)||quantity<1||price<0||tax<0||tax>100)throw new Error("Check quantity, price and tax.");if(v.end_date&&v.end_date<v.start_date)throw new Error("End date must be after the start date.");const {error}=await db.from("water_plans").insert({organization_id:orgId,business_id:v.business_id,distributor_id:v.distributor_id||null,delivery_boy_id:v.delivery_boy_id||null,product_id:v.product_id||null,quantity,unit_price:price,tax_rate:tax,weekdays,start_date:v.start_date,end_date:v.end_date||null,delivery_time:v.delivery_time||null,notes:v.notes||null,active:true});if(error)throw error;closeModal();await loadWorkspace();go("recurring");notify("Recurring delivery plan saved. Scheduled orders generate automatically when the office opens.");}
  function renderRecurring(){
    const rows=waterPlans.map(p=>{const c=customers.find(x=>x.id===p.business_id),d=distributorById(p.distributor_id);return '<article class="record-card"><div class="record-main"><div class="record-title">'+esc(c?.name||"Customer")+'</div><div class="record-meta">'+weekdayLabels(p.weekdays)+' · '+Number(p.quantity)+' jars · '+money(p.unit_price)+' each<br>'+esc(d?.name||"Direct billing")+' · '+esc(memberName(p.delivery_boy_id))+'</div></div><span class="status-pill '+(p.active?"green":"red")+'">'+(p.active?"Active":"Paused")+'</span><button class="small-button" data-action="toggle-water-plan" data-id="'+p.id+'" data-active="'+(!p.active)+'">'+(p.active?"Pause":"Resume")+'</button></article>';}).join("");
    return '<div class="page-intro"><div><div class="page-kicker">SCHEDULED CUSTOMER ORDERS</div><h1>Recurring deliveries</h1><p>Set the customer, distributor, delivery person and repeat days once.</p></div><div class="page-actions"><button class="outline-button" data-action="generate-recurring">Generate today’s orders</button><button class="primary" data-action="add-recurring">＋ New recurring plan</button></div></div><section class="surface"><div class="surface-head"><h3>Standing delivery plans</h3><small>'+waterPlans.length+' plans</small></div><div class="surface-body"><div class="list-stack">'+(rows||'<div class="empty-state"><strong>No recurring plans</strong>Create a plan for daily or weekly deliveries.</div>')+'</div></div></section>';
  }
  function deliveryReportRows(){return orders.filter(o=>(o.delivery_date||o.order_date)===deliveryReportDate&&(deliveryReportDistributor==="all"||o.distributor_id===deliveryReportDistributor)).sort((a,b)=>String(a.distributor_id||"").localeCompare(String(b.distributor_id||""))||String(a.business_id).localeCompare(String(b.business_id)));}
  function renderDeliveryReports(){
    const rows=deliveryReportRows(),delivered=rows.filter(o=>o.status==="Delivered"),qty=delivered.reduce((n,o)=>n+Number(o.delivered_quantity||0),0),ordered=rows.reduce((n,o)=>n+Number(o.quantity||0),0),opts='<option value="all">All distributors</option>'+distributors.map(d=>'<option value="'+d.id+'" '+(deliveryReportDistributor===d.id?"selected":"")+'>'+esc(d.name)+'</option>').join("");
    const cards=rows.map(o=>{const c=customers.find(x=>x.id===o.business_id),d=distributorById(o.distributor_id),events=deliveryEvents.filter(e=>e.order_id===o.id);return '<article class="record-card"><div class="record-main"><div class="record-title">'+esc(c?.name||"Customer")+' '+(d?'<span class="report-distributor">'+esc(d.name)+'</span>':'')+'</div><div class="record-meta">'+esc(c?.phone||"")+' · '+esc(c?.address||c?.city||"Address not added")+'<br>'+Number(o.delivered_quantity||0)+' / '+Number(o.quantity||0)+' jars delivered · '+esc(memberName(o.delivery_boy_id))+' · '+events.length+' proof event(s)</div></div>'+statusPill(o.status)+'</article>';}).join("");
    return '<div class="page-intro"><div><div class="page-kicker">DISTRIBUTOR & ROUTE ACCOUNTABILITY</div><h1>Delivery reports</h1><p>Print a daily delivery statement for each distributor or the complete Aquanic route.</p></div><div class="page-actions"><button class="primary" data-action="print-delivery-report">Print daily report</button></div></div><section class="surface"><div class="surface-head"><h3>Report filters</h3><div class="toolbar"><input class="date-filter" id="deliveryReportDate" type="date" value="'+esc(deliveryReportDate)+'"><select class="date-filter" id="deliveryReportDistributor">'+opts+'</select></div></div><div class="surface-body"><div class="stats-grid"><article class="metric-card"><div class="metric-label">Stops</div><div class="metric-value">'+rows.length+'</div><div class="metric-foot">Scheduled for this date</div></article><article class="metric-card"><div class="metric-label">Completed</div><div class="metric-value">'+delivered.length+'</div><div class="metric-foot">Delivered stops</div></article><article class="metric-card"><div class="metric-label">Jars delivered</div><div class="metric-value">'+qty+'</div><div class="metric-foot">Of '+ordered+' scheduled</div></article><article class="metric-card"><div class="metric-label">Pending</div><div class="metric-value">'+rows.filter(o=>!["Delivered","Cancelled"].includes(o.status)).length+'</div><div class="metric-foot">Awaiting completion</div></article></div><div class="list-stack">'+(cards||'<div class="empty-state"><strong>No deliveries for this filter</strong>Choose another date or distributor.</div>')+'</div></div></section>';
  }
  async function printDeliveryReport(){
    const rows=deliveryReportRows(),events=deliveryEvents.filter(e=>rows.some(o=>o.id===e.order_id)),signed={};for(const e of events){if(e.photo_path){const {data}=await db.storage.from("fieldflow-private").createSignedUrl(e.photo_path,300);if(data?.signedUrl)signed[e.id]=data.signedUrl;}}
    const title=deliveryReportDistributor==="all"?"All distributors":(distributorById(deliveryReportDistributor)?.name||"Distributor");
    const table=rows.map(o=>{const c=customers.find(x=>x.id===o.business_id),d=distributorById(o.distributor_id),proof=events.filter(e=>e.order_id===o.id),latest=proof[0],photo=latest&&signed[latest.id]?'<a href="'+esc(signed[latest.id])+'">View proof</a>':(latest?"Photo not attached":"—"),map=latest?.latitude!=null&&latest?.longitude!=null?'https://www.google.com/maps?q='+latest.latitude+','+latest.longitude:null;return '<tr><td>'+esc(c?.name||"Customer")+'<small>'+esc(c?.phone||"")+'</small></td><td>'+esc(d?.name||"Direct")+'</td><td>'+esc(c?.address||c?.city||"—")+'</td><td class="num">'+Number(o.quantity||0)+'</td><td class="num">'+Number(o.delivered_quantity||0)+'</td><td>'+esc(o.status)+'</td><td>'+esc(memberName(o.delivery_boy_id))+'</td><td>'+(latest?timeText(latest.created_at):"—")+'<br>'+photo+(map?'<br><a href="'+map+'">GPS location</a>':'')+'</td></tr>';}).join("");
    const page='<!doctype html><html><head><meta charset="utf-8"><title>Aquanic daily delivery report</title><style>@page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font:10px Arial,sans-serif;color:#252333;margin:0}.brand{font-size:13px;letter-spacing:2px;font-weight:900;color:#5f259f}.heading{display:flex;justify-content:space-between;border-bottom:2px solid #6b35a8;padding:8px 0 12px}.heading h1{font-size:21px;margin:5px 0}.muted{color:#777386;font-size:9px}table{width:100%;border-collapse:collapse;margin-top:18px}th{background:#f0ebf6;color:#5b4c6b;text-align:left}th,td{padding:8px 6px;border-bottom:1px solid #e6e3eb;vertical-align:top}td small{display:block;color:#777386;margin-top:3px}.num{text-align:right}.summary{display:flex;gap:22px;margin-top:15px}.summary b{font-size:13px}.footer{margin-top:20px;color:#777386;border-top:1px solid #e6e3eb;padding-top:8px;font-size:8px}</style></head><body><div class="brand">AQUANIC OFFICE</div><div class="heading"><div><h1>Daily delivery statement</h1><div class="muted">'+esc(title)+'</div></div><div class="muted">Delivery date<br><b>'+dateText(deliveryReportDate)+'</b><br>Printed '+dateText(today())+'</div></div><div class="summary"><span>Scheduled stops: <b>'+rows.length+'</b></span><span>Delivered stops: <b>'+rows.filter(o=>o.status==="Delivered").length+'</b></span><span>Jars delivered: <b>'+rows.reduce((n,o)=>n+Number(o.delivered_quantity||0),0)+'</b></span></div><table><thead><tr><th>Recipient / shop</th><th>Distributor</th><th>Delivery address</th><th class="num">Ordered</th><th class="num">Delivered</th><th>Status</th><th>Delivery person</th><th>Proof / GPS</th></tr></thead><tbody>'+table+'</tbody></table><div class="footer">Aquanic · Freshness in Every Drop · This statement is generated from delivery orders and recorded proof events.</div></body></html>';openPrintWindow(page);
  }
  function assignDeliveryForm(id){const o=orderById(id);if(!o)return;openModal("Assign delivery",'<form id="assignDeliveryForm" data-id="'+id+'" class="form-grid"><label class="wide">Delivery person<select name="delivery_boy_id">'+deliveryStaffOptions(o.delivery_boy_id||"")+'</select></label><label class="wide">Distributor / billing party<select name="distributor_id">'+distributorOptions(o.distributor_id||"")+'</select></label><label class="wide">Delivery date<input type="date" name="delivery_date" value="'+esc(o.delivery_date||o.order_date)+'" required></label><div class="wide modal-actions"><button type="button" class="outline-button" data-close>Cancel</button><button class="primary">Save assignment</button></div></form>');}
  async function saveOrderAssignment(form){
    const id=form.dataset.id,o=orderById(id),v=Object.fromEntries(new FormData(form));if(!o)throw new Error("Order not found.");
    const nextDistributor=v.distributor_id||null,currentDistributor=o.distributor_id||null;
    if(o.converted_sale_id&&nextDistributor!==currentDistributor)throw new Error("This order has already been invoiced. Its billing party cannot be changed.");
    if(Number(o.collected_amount||0)>0&&nextDistributor!==currentDistributor)throw new Error("This order already has a recorded payment. Keep the original billing party so its ledger stays correct.");
    const {error}=await db.from("water_orders").update({delivery_boy_id:v.delivery_boy_id||null,distributor_id:nextDistributor,delivery_date:v.delivery_date}).eq("id",id).eq("organization_id",orgId);
    if(error)throw error;closeModal();await loadWorkspace();go("orders");notify("Delivery assignment updated.");
  }

  function renderMore(){
    const links=[["products","▦","Product catalogue","Manage items and sale prices"],["distributors","♧","Distributors","Manage wholesale billing parties"],["recurring","↻","Recurring deliveries","Set daily and weekly customer schedules"],["deliveryReports","⌖","Delivery reports","Daily distributor-wise delivery summaries"]];
    if(currentUser?.email?.toLowerCase()===MASTER_EMAIL)links.push(["staff","♙","Team members","Add delivery people and office staff"]);
    links.push(["reports","◷","Profit report","Review any date range"],["income","↗","Income register","Sales deposits and other revenue"],["expenses","↘","Expense register","Operating, recurring and asset costs"],["activity","⌁","Activity log","See who created recent records"]);
    return '<div class="page-intro"><div><div class="page-kicker">MORE WORKSPACE TOOLS</div><h1>More tools</h1><p>Everything else you need to keep Aquanic organised.</p></div></div><div class="more-grid">'+links.map(x=>'<button class="more-link" data-page="'+x[0]+'"><span>'+x[1]+'</span><strong>'+x[2]+'</strong><small>'+x[3]+'</small></button>').join("")+'</div><section class="surface" style="margin-top:16px"><div class="surface-body"><div class="record-card"><div class="record-main"><div class="record-title">Delivery team portal</div><div class="record-meta">Separate PIN login · assigned jobs only · GPS and photo proof</div></div><a class="small-button" href="./delivery.html" target="_blank" rel="noopener">Open delivery.html ↗</a></div><div class="record-card" style="margin-top:10px"><div class="record-main"><div class="record-title">Signed in as '+esc(currentUser.user_metadata?.full_name||currentUser.email)+'</div><div class="record-meta">'+esc(role||"team")+' · Each new record is automatically tagged to your profile.</div></div><button class="small-button" data-action="change-pin">Change PIN</button></div></div></section>';
  }

  function renderProducts(){
    return '<div class="page-intro"><div><div class="page-kicker">SALES CATALOGUE</div><h1>Products</h1><p>Manage the items and images that appear in the POS screen.</p></div><div class="page-actions">'+(canManageProducts()?'<button class="primary" data-action="add-product">＋ Add product</button>':'')+'</div></div><section class="surface"><div class="surface-head"><h3>Product catalogue</h3><small>'+products.length+' active items</small></div><div class="surface-body"><div class="pos-product-grid product-library-grid">'+(products.length?products.map(p=>'<article class="product-library-card">'+productThumb(p,"pos-product-image")+'<div><strong>'+esc(p.name)+'</strong><small>'+esc(p.sku||"No SKU")+' · '+esc(p.category||"General")+'</small><b>'+money(p.price)+'</b></div></article>').join(''):'<div class="empty-state"><strong>No active products</strong>Add your first product so the team can record sales.</div>')+'</div></div></section>';
  }

    function canManageProducts(){return role==="admin"||role==="manager"||currentUser?.email?.toLowerCase()===MASTER_EMAIL;}
  function renderStaff(){
    if(currentUser?.email?.toLowerCase()!==MASTER_EMAIL)return '<section class="surface"><div class="surface-body"><div class="empty-state"><strong>Administrator access required</strong>Only the master account can add staff profiles.</div></div></section>';
    const roleName={admin:"Administrator",manager:"Manager",sales:"Sales",accounts:"Accounts",delivery:"Delivery person"};
    return '<div class="page-intro"><div><div class="page-kicker">TEAM & ACCESS</div><h1>Team members</h1><p>Assign a role to each team member. Delivery staff use the separate delivery portal.</p></div><div class="page-actions"><button class="primary" data-action="add-staff">＋ Add staff</button></div></div><section class="surface"><div class="surface-head"><h3>Active profiles</h3><small>'+staffDirectory.length+' members</small></div><div class="surface-body"><div class="list-stack">'+staffDirectory.map(u=>'<article class="record-card"'+creatorStyle(u.id)+'><span class="staff-avatar" style="background:linear-gradient(145deg,'+memberColor(u.id)+',#6b35a8)">'+esc((u.name||"?").slice(0,1).toUpperCase())+'</span><div class="record-main"><div class="record-title">'+esc(u.name)+'</div><div class="record-meta">'+esc(roleName[u.role]||"Team member")+' · '+creatorTag(u.id)+'</div></div>'+(u.role==="delivery"?'<a class="small-button" href="./delivery.html" target="_blank" rel="noopener">Delivery portal</a>':'')+'</article>').join("")+'</div></div></section>';
  }
  function renderActivity(){
    return '<div class="page-intro"><div><div class="page-kicker">ACTIVITY & ACCOUNTABILITY</div><h1>Activity log</h1><p>See recent changes and who recorded them across your Aquanic workspace.</p></div></div><section class="surface"><div class="surface-head"><h3>Recent activity</h3><small>Latest 150 records</small></div><div class="surface-body"><div id="activityContent" class="list-stack"><div class="empty-state">Loading activity…</div></div></div></section>';
  }
  async function loadActivity(){
    const host=$("#activityContent");if(!host)return;
    const {data,error}=await db.from("audit_logs").select("id,actor_id,entity,action,created_at").eq("organization_id",orgId).order("created_at",{ascending:false}).limit(150);
    if(!host.isConnected)return;
    if(error){
      console.warn("Aquanic activity log",error);
      host.innerHTML='<div class="empty-state"><strong>Activity log is unavailable</strong>Your account could not read the audit log.</div>';
      return;
    }
    activityRows=data||[];
    const rows=activityRows.map(x=>'<article class="record-card"'+creatorStyle(x.actor_id)+'><div class="record-main"><div class="record-title">'+esc(x.action)+' · '+esc(x.entity)+'</div><div class="record-meta">'+timeText(x.created_at)+' · '+creatorTag(x.actor_id)+'</div></div></article>').join("");
    host.innerHTML=rows||'<div class="empty-state"><strong>No activity recorded yet</strong>New workspace activity will appear here.</div>';
  }
  function customerOptions(selected){
    return '<option value="">Choose a customer</option>'+customers.map(c=>'<option value="'+c.id+'" '+(c.id===selected?"selected":"")+'>'+esc(c.name)+' · '+esc(c.phone||"")+'</option>').join("");
  }
  function customerForm(){
    openModal("Add customer",'<form id="customerForm" class="form-grid"><label>Customer / business name<input name="name" required placeholder="Customer name"></label><label>Mobile number<input name="phone" inputmode="tel" placeholder="Mobile number"></label><label>Contact person<input name="contact_person" placeholder="Optional"></label><label>City / area<input name="city" placeholder="Pune, area"></label><label class="wide">Search address<input id="locationSearch" placeholder="Type area, street or landmark"></label><div class="wide inline-tools"><button type="button" class="outline-button" id="searchLocation">Find location</button><select id="locationResults"><option value="">Choose a matching location</option></select></div><label class="wide">Address<input name="address" id="customerAddress" placeholder="Delivery address"></label><div class="wide inline-tools"><button type="button" class="outline-button" id="useLocation">Use current location</button><input id="mapsLink" placeholder="Or paste a Google Maps link"><button type="button" class="outline-button" id="parseMaps">Read link</button></div><input type="hidden" name="latitude"><input type="hidden" name="longitude"><label class="wide">Notes<textarea name="notes" rows="2" placeholder="Optional customer notes"></textarea></label><div class="wide modal-actions"><button type="button" class="outline-button" data-close>Cancel</button><button class="primary">Save customer</button></div></form>');
    $("#searchLocation").onclick=async()=>{
      const q=$("#locationSearch").value.trim();if(!q)return;
      try{const r=await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q="+encodeURIComponent(q));const a=await r.json();$("#locationResults").innerHTML='<option value="">Choose a matching location</option>'+a.map((x,i)=>'<option value="'+i+'">'+esc(x.display_name)+'</option>').join("");$("#locationResults").dataset.results=JSON.stringify(a);if(!a.length)notify("No matching locations found.",true);}
      catch(e){notify("Location search failed. Try current location or a Maps link.",true);}
    };
    $("#locationResults").onchange=()=>{
      const a=JSON.parse($("#locationResults").dataset.results||"[]"),x=a[Number($("#locationResults").value)];
      if(x){$("#customerAddress").value=x.display_name;$("#customerForm [name=latitude]").value=x.lat;$("#customerForm [name=longitude]").value=x.lon;}
    };
    $("#useLocation").onclick=()=>{
      if(!navigator.geolocation){notify("Location is not available in this browser.",true);return;}
      navigator.geolocation.getCurrentPosition(p=>{$("#customerForm [name=latitude]").value=p.coords.latitude;$("#customerForm [name=longitude]").value=p.coords.longitude;notify("Current location captured.");},e=>notify(e.message,true),{enableHighAccuracy:true,timeout:12000});
    };
    $("#parseMaps").onclick=()=>{
      const s=$("#mapsLink").value,m=s.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/)||s.match(/[?&]q=(-?\d+\.\d+),\s*(-?\d+\.\d+)/)||s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
      if(m){$("#customerForm [name=latitude]").value=m[1];$("#customerForm [name=longitude]").value=m[2];notify("Map coordinates extracted.");}else notify("Could not read coordinates. Paste a Google Maps pin link.",true);
    };
  }
  function poForm(){
    if(!customers.length){notify("Add a customer before creating an order.",true);customerForm();return;}
    openModal("Create customer order",'<form id="poForm" class="form-grid"><label class="wide">Delivery customer / shop<select name="business_id" required>'+customerOptions()+'</select></label><label class="wide">Distributor / billing party<select name="distributor_id">'+distributorOptions()+'</select><small>Leave blank when Aquanic bills the delivery customer directly.</small></label><label>Order date<input name="order_date" type="date" value="'+today()+'" required></label><label>Delivery date<input name="delivery_date" type="date" value="'+today()+'" required></label><label>Assign delivery person<select name="delivery_boy_id">'+deliveryStaffOptions()+'</select></label><label>Product (optional)<select name="product_id">'+productOptions()+'</select></label><label>Quantity (jars)<input name="quantity" type="number" min="1" step="1" value="1" required></label><label>Price per jar (₹)<input name="unit_price" type="number" min="0" step=".01" value="50" required></label><label>Tax %<input name="tax_rate" type="number" min="0" max="100" step=".01" value="0"></label><label>Initial deposit (₹)<input name="deposit" type="number" min="0" step=".01" value="0"></label><label>Payment method<select name="method"><option>Cash</option><option>UPI</option><option>Bank transfer</option><option>Card</option></select></label><label class="wide">Delivery note<input name="delivery_note" placeholder="Optional instructions for the delivery person"></label><div class="wide form-total"><span>ORDER TOTAL</span><strong id="poTotal">₹50</strong></div><div class="wide modal-actions"><button type="button" class="outline-button" data-close>Cancel</button><button class="primary">Save order</button></div></form>');
    const update=()=>{const q=Number($("#poForm [name=quantity]").value||0),p=Number($("#poForm [name=unit_price]").value||0),t=Number($("#poForm [name=tax_rate]").value||0);$("#poTotal").textContent=money(q*p*(1+t/100));};["quantity","unit_price","tax_rate"].forEach(n=>$("#poForm [name="+n+"]").oninput=update);update();
  }
  function saleLineHtml(){
    return '<div class="sale-line"><label>Product<select name="product_id" required><option value="">Choose product</option>'+products.map(p=>'<option value="'+p.id+'">'+esc(p.name)+' · '+money(p.price)+'</option>').join("")+'</select></label><label>Qty<input name="quantity" type="number" min=".01" step=".01" value="1" required></label><label>Rate ₹<input name="unit_price" type="number" min="0" step=".01" value="0" required></label><label>Tax %<input name="tax_rate" type="number" min="0" max="100" step=".01" value="0" required></label><button type="button" class="line-remove" data-action="remove-sale-line">×</button></div>';
  }
  function saleTotal(){
    const lines=$$("#saleLines .sale-line").map(row=>{
      const q=Number(row.querySelector('[name=quantity]').value||0),p=Number(row.querySelector('[name=unit_price]').value||0),t=Number(row.querySelector('[name=tax_rate]').value||0);
      return q*p*(1+t/100);
    });
    const total=lines.reduce((a,b)=>a+b,0);const el=$("#saleTotal");if(el)el.textContent=money(total);const deposit=$("#saleForm [name=deposit]");if(deposit)deposit.max=total;
  }

  function posAddProduct(id){
    const p=products.find(x=>x.id===id),host=$("#saleLines");if(!p||!host)return;
    const rows=$$("#saleLines .sale-line");
    let row=rows.find(x=>x.querySelector('[name=product_id]').value===id);
    if(row){const q=row.querySelector('[name=quantity]');q.value=String(Number(q.value||0)+1);}
    else{
      row=rows.find(x=>!x.querySelector('[name=product_id]').value);
      if(!row){host.insertAdjacentHTML("beforeend",saleLineHtml());row=host.lastElementChild;}
      row.querySelector('[name=product_id]').value=id;
      row.querySelector('[name=unit_price]').value=p.price;
      row.querySelector('[name=tax_rate]').value=p.tax_rate||0;
    }
    saleTotal();
  }
  function saleForm(prefillProductId=""){
    if(!customers.length){notify("Add a customer before creating a sale.",true);customerForm();return;}
    if(!products.length){openModal("Add products first",'<div class="empty-state"><strong>Your product catalogue is empty</strong>Add at least one active product before creating a sale.</div><div class="modal-actions"><button class="outline-button" data-close>Close</button>'+(canManageProducts()?'<button class="primary" data-action="add-product">Add product</button>':"")+'</div>');return;}
    openModal("New POS sale",'<form id="saleForm" class="form-grid"><label class="wide">Customer<select name="business_id" required>'+customerOptions()+'</select></label><div class="wide"><div class="inline-tools" style="justify-content:space-between;margin-bottom:10px"><strong>Choose products</strong><span class="form-note">Tap a tile to add one item</span></div><div class="pos-product-grid pos-modal-grid">'+products.map(p=>posProductTile(p,"pos-add-product")).join('')+'</div></div><div class="wide"><div class="inline-tools" style="justify-content:space-between;margin-bottom:9px"><strong>Bill items</strong><button type="button" class="small-button" data-action="add-sale-line">＋ Add line</button></div><div id="saleLines">'+saleLineHtml()+'</div></div><label>Payment received (₹)<input name="deposit" type="number" min="0" step=".01" value="0"></label><label>Payment method<select name="method"><option>Cash</option><option>UPI</option><option>Bank transfer</option><option>Card</option></select></label><label class="wide">Notes<input name="notes" placeholder="Optional bill note"></label><div class="wide form-total"><span>SALE TOTAL</span><strong id="saleTotal">₹0</strong></div><div class="wide modal-actions"><button type="button" class="outline-button" data-close>Cancel</button><button class="primary">Save sale</button></div></form>');
    $("#saleLines").addEventListener("change",ev=>{
      if(ev.target.name==="product_id"){const p=products.find(x=>x.id===ev.target.value),row=ev.target.closest(".sale-line");if(p){row.querySelector('[name=unit_price]').value=p.price;row.querySelector('[name=tax_rate]').value=p.tax_rate||0;}}
      saleTotal();
    });
    $("#saleLines").addEventListener("input",saleTotal);saleTotal();
    if(prefillProductId)posAddProduct(prefillProductId);
  }

    async function poDepositForm(id){
    const o=orderById(id);if(!o)return;
    const due=Math.max(0,Number(o.total??Number(o.quantity||0)*Number(o.unit_price||0))-Number(o.collected_amount||0));
    if(due<=0){notify("This PO is already fully paid.");return;}
    openModal("Record PO deposit",'<form id="poDepositForm" class="form-grid" data-id="'+id+'"><div class="wide form-note">Outstanding balance: <b>'+money(due)+'</b></div><label>Amount received (₹)<input name="amount" type="number" min=".01" max="'+due+'" step=".01" required></label><label>Payment method<select name="method"><option>Cash</option><option>UPI</option><option>Bank transfer</option><option>Card</option></select></label><label class="wide">Reference / note<input name="reference" placeholder="Optional UPI reference"></label><div class="wide modal-actions"><button type="button" class="outline-button" data-close>Cancel</button><button class="primary">Save deposit</button></div></form>');
  }
  async function saleDepositForm(id){
    const s=saleById(id);if(!s)return;
    const due=Math.max(0,Number(s.total||0)-Number(s.paid_amount||0));
    if(due<=0){notify("This sale is already fully paid.");return;}
    openModal("Record sales deposit",'<form id="saleDepositForm" class="form-grid" data-id="'+id+'"><div class="wide form-note">Outstanding bill balance: <b>'+money(due)+'</b></div><label>Amount received (₹)<input name="amount" type="number" min=".01" max="'+due+'" step=".01" required></label><label>Payment method<select name="method"><option>Cash</option><option>UPI</option><option>Bank transfer</option><option>Card</option></select></label><label class="wide">Reference<input name="reference" placeholder="Optional payment reference"></label><div class="wide modal-actions"><button type="button" class="outline-button" data-close>Cancel</button><button class="primary">Save deposit</button></div></form>');
  }
  async function expenseForm(){
    if(!financeReady){notify("Apply the finance SQL migration to enable expenses.",true);return;}
    openModal("Add expense",'<form id="expenseForm" class="form-grid"><label>Amount (₹)<input name="amount" type="number" min=".01" step=".01" required></label><label>Date<input name="entry_date" type="date" value="'+today()+'" required></label><label class="wide">Expense type<select name="expense_category"><option value="operating">Operating expense</option><option value="recurring">Recurring expense</option><option value="asset">Asset purchase</option></select></label><label class="wide">Description<input name="description" required placeholder="What was paid for?"></label><label class="wide">Ledger<select name="ledger_id"><option value="">No ledger selected</option>'+ledgers.filter(x=>x.ledger_type!=="income").map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join("")+'</select></label><div class="wide inline-tools"><input id="newLedger" placeholder="New expense ledger name"><button type="button" class="outline-button" id="createLedger">＋ Create ledger</button></div><label class="wide">Asset name (assets only)<input name="asset_name" placeholder="e.g. Water purifier, delivery vehicle"></label><label>Recurring frequency<select name="recurrence_frequency"><option value="">Not recurring</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></label><label>Recurring until<input name="recurrence_end_date" type="date"></label><div class="wide form-note">Recurring entries are tagged by frequency. Use “Record next” on an existing recurring expense when the next payment is made. Asset purchases are tracked separately and excluded from the simple profit calculation.</div><div class="wide modal-actions"><button type="button" class="outline-button" data-close>Cancel</button><button class="primary">Save expense</button></div></form>');
    $("#createLedger").onclick=async()=>{
      const name=$("#newLedger").value.trim();if(!name)return;
      const {data,error}=await db.from("finance_ledgers").insert({organization_id:orgId,name,ledger_type:"expense",created_by:currentUser.id}).select().single();
      if(error){notify(error.message,true);return;}
      ledgers.push(data);const opt=document.createElement("option");opt.value=data.id;opt.textContent=data.name;$("#expenseForm [name=ledger_id]").append(opt);$("#expenseForm [name=ledger_id]").value=data.id;$("#newLedger").value="";
    };
  }
  async function incomeForm(){
    if(!financeReady){notify("Apply the finance SQL migration to enable income entries.",true);return;}
    openModal("Add other income",'<form id="incomeForm" class="form-grid"><label>Amount (₹)<input name="amount" type="number" min=".01" step=".01" required></label><label>Date<input name="entry_date" type="date" value="'+today()+'" required></label><label class="wide">Revenue description<input name="description" required placeholder="e.g. Interest, service revenue, other receipts"></label><label class="wide">Income ledger<select name="ledger_id"><option value="">No ledger selected</option>'+ledgers.filter(x=>x.ledger_type!=="expense").map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join("")+'</select></label><div class="wide inline-tools"><input id="newLedger" placeholder="New income ledger name"><button type="button" class="outline-button" id="createLedger">＋ Create ledger</button></div><div class="wide form-note">Sales and PO payments appear separately as customer deposits. Add only non-sales revenue here to avoid counting deposits twice.</div><div class="wide modal-actions"><button type="button" class="outline-button" data-close>Cancel</button><button class="primary">Save income</button></div></form>');
    $("#createLedger").onclick=async()=>{
      const name=$("#newLedger").value.trim();if(!name)return;
      const {data,error}=await db.from("finance_ledgers").insert({organization_id:orgId,name,ledger_type:"income",created_by:currentUser.id}).select().single();
      if(error){notify(error.message,true);return;}
      ledgers.push(data);const opt=document.createElement("option");opt.value=data.id;opt.textContent=data.name;$("#incomeForm [name=ledger_id]").append(opt);$("#incomeForm [name=ledger_id]").value=data.id;$("#newLedger").value="";
    };
  }

  function productForm(){
    if(!canManageProducts()){notify("Only an administrator or manager can manage products.",true);return;}
    openModal("Add product",'<form id="productForm" class="form-grid"><label class="wide">Product name<input name="name" required></label><label>SKU<input name="sku"></label><label>Category<input name="category" placeholder="Water, accessories…"></label><label>Unit<input name="unit" value="pcs" required></label><label>Sale price (₹)<input name="price" type="number" min="0" step=".01" value="0" required></label><label>Cost price (₹)<input name="cost" type="number" min="0" step=".01" value="0"></label><label>Tax rate %<input name="tax_rate" type="number" min="0" max="100" step=".01" value="0"></label><label>Opening stock<input name="stock_qty" type="number" min="0" step=".01" value="0"></label><label class="wide">Product image URL<input name="image_url" type="url" placeholder="https://…"><small>Use a direct HTTPS image link. It will appear as a tile in POS.</small></label><label class="wide">Description<textarea name="description" rows="2"></textarea></label><div class="wide modal-actions"><button type="button" class="outline-button" data-close>Cancel</button><button class="primary">Save product</button></div></form>');
  }

    function staffForm(){
    if(currentUser?.email?.toLowerCase()!==MASTER_EMAIL){notify("Only the master administrator can add staff.",true);return;}
    openModal("Add team member",'<form id="staffForm" class="form-grid"><label class="wide">Full name<input name="name" required minlength="2"></label><label class="wide">Login email<input name="email" type="email" required></label><label>Access role<select name="role"><option value="sales">Sales staff</option><option value="manager">Manager</option><option value="accounts">Accounts</option><option value="delivery">Delivery person</option></select></label><label>Temporary PIN / password<input name="temporaryPin" type="password" minlength="6" required><small>They must change this on first sign-in.</small></label><div class="wide modal-actions"><button type="button" class="outline-button" data-close>Cancel</button><button class="primary">Create staff profile</button></div></form>');
  }


  function customerEditForm(id){
    const c=customerById(id);if(!c)return;
    openModal("Edit customer & delivery location",'<form id="customerEditForm" data-id="'+id+'" class="form-grid"><label class="wide">Customer / shop name<input name="name" value="'+esc(c.name||"")+'" required></label><label>Mobile number<input name="phone" inputmode="tel" value="'+esc(c.phone||"")+'"></label><label>Contact person<input name="contact_person" value="'+esc(c.contact_person||"")+'"></label><label>City / area<input name="city" value="'+esc(c.city||"")+'"></label><label class="wide">Search address<input id="editLocationSearch" placeholder="Search street, area or landmark"></label><div class="wide inline-tools"><button type="button" class="outline-button" id="editSearchLocation">Find location</button><select id="editLocationResults"><option value="">Choose a matching location</option></select></div><label class="wide">Delivery address<input name="address" id="editCustomerAddress" value="'+esc(c.address||"")+'"></label><div class="wide inline-tools"><button type="button" class="outline-button" id="editUseLocation">Use my current GPS</button><input id="editMapsLink" placeholder="Paste Google Maps link"><button type="button" class="outline-button" id="editParseMaps">Read link</button></div><div class="wide"><small id="editGpsStatus" class="form-note">'+(c.latitude!=null&&c.longitude!=null?"Saved GPS: "+Number(c.latitude).toFixed(5)+", "+Number(c.longitude).toFixed(5):"No GPS coordinates saved. Add them so delivery stops can be sorted by distance.")+'</small></div><input type="hidden" name="latitude" id="editLatitude" value="'+esc(c.latitude??"")+'"><input type="hidden" name="longitude" id="editLongitude" value="'+esc(c.longitude??"")+'"><div class="wide modal-actions"><button type="button" class="outline-button" data-close>Cancel</button><button class="primary">Save customer details</button></div></form>');
    $("#editSearchLocation").onclick=async()=>{const q=$("#editLocationSearch").value.trim();if(!q)return;try{const r=await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q="+encodeURIComponent(q));if(!r.ok)throw new Error("Search service unavailable");const a=await r.json();$("#editLocationResults").innerHTML='<option value="">Choose a matching location</option>'+a.map((x,i)=>'<option value="'+i+'">'+esc(x.display_name)+'</option>').join("");$("#editLocationResults").dataset.results=JSON.stringify(a);if(!a.length)notify("No matching locations found.",true);}catch(e){notify("Location search failed. Try a Google Maps link.",true);}};
    $("#editLocationResults").onchange=()=>{const a=JSON.parse($("#editLocationResults").dataset.results||"[]"),x=a[Number($("#editLocationResults").value)];if(x){$("#editCustomerAddress").value=x.display_name;$("#editLatitude").value=x.lat;$("#editLongitude").value=x.lon;$("#editGpsStatus").textContent="GPS saved from selected address.";}};
    $("#editUseLocation").onclick=()=>{if(!navigator.geolocation){notify("Location is not supported on this device.",true);return;}navigator.geolocation.getCurrentPosition(p=>{$("#editLatitude").value=p.coords.latitude;$("#editLongitude").value=p.coords.longitude;$("#editGpsStatus").textContent="Current GPS captured. Accuracy ±"+Math.round(p.coords.accuracy)+"m.";},e=>notify(e.message||"Could not get current location.",true),{enableHighAccuracy:true,timeout:12000,maximumAge:0});};
    $("#editParseMaps").onclick=()=>{const u=$("#editMapsLink").value.trim(),m=u.match(/@(-?\\d+(?:\\.\\d+)?),(-?\\d+(?:\\.\\d+)?)/)||u.match(/[?&](?:q|query|ll)=(-?\\d+(?:\\.\\d+)?),\\s*(-?\\d+(?:\\.\\d+)?)/)||u.match(/!3d(-?\\d+(?:\\.\\d+)?)!4d(-?\\d+(?:\\.\\d+)?)/);if(!m){notify("Could not read coordinates. Use a full Google Maps link or search the address.",true);return;}$("#editLatitude").value=m[1];$("#editLongitude").value=m[2];$("#editGpsStatus").textContent="GPS coordinates read from Google Maps link.";};
  }
  async function saveCustomerEdit(form){
    const id=form.dataset.id,v=Object.fromEntries(new FormData(form)),name=(v.name||"").trim(),lat=v.latitude===""?null:Number(v.latitude),lng=v.longitude===""?null:Number(v.longitude);
    if(!name)throw new Error("Customer name is required.");
    if(lat!==null&&(!Number.isFinite(lat)||lat < -90||lat>90))throw new Error("Latitude must be between -90 and 90.");
    if(lng!==null&&(!Number.isFinite(lng)||lng < -180||lng>180))throw new Error("Longitude must be between -180 and 180.");
    const {error}=await db.from("businesses").update({name,phone:v.phone||null,contact_person:v.contact_person||null,city:v.city||null,address:v.address||null,latitude:lat,longitude:lng}).eq("id",id).eq("organization_id",orgId);
    if(error)throw error;closeModal();await loadWorkspace();showCustomer(id);notify("Customer details and delivery location updated.");
  }

  function showCustomer(id){
    const c=customerById(id);if(!c)return;
    const po=orders.filter(x=>x.business_id===id),sale=sales.filter(x=>x.business_id===id),ledgerRows=customerLedgerEntries(id),balance=ledgerRows.reduce((n,x)=>n+x.debit-x.credit,0);
    openModal(c.name,'<div class="list-stack"><div class="record-card"><div class="record-main"><div class="record-title">Contact</div><div class="record-meta">'+esc(c.phone||"No mobile")+' · '+esc(c.contact_person||"")+'</div></div>'+creatorTag(c.created_by)+'</div><div class="record-card"><div class="record-main"><div class="record-title">Location</div><div class="record-meta">'+esc(c.address||"Not added")+' · '+esc(c.city||"")+'</div><div class="record-meta">'+(c.latitude!=null&&c.longitude!=null?"GPS saved":"GPS not saved · distance sorting unavailable")+'</div></div></div><div class="record-card"><div class="record-main"><div class="record-title">Purchase orders</div><div class="record-meta">'+po.length+' recorded</div></div><strong class="record-amount">'+money(po.reduce((n,x)=>n+Number(x.total||0),0))+'</strong></div><div class="record-card"><div class="record-main"><div class="record-title">Sales bills</div><div class="record-meta">'+sale.length+' recorded</div></div><strong class="record-amount">'+money(sale.reduce((n,x)=>n+Number(x.total||0),0))+'</strong></div><div class="record-card"><div class="record-main"><div class="record-title">Current ledger balance</div><div class="record-meta">'+(balance>0?"Amount receivable":balance<0?"Customer advance":"Account settled")+'</div></div><strong class="record-amount">'+ledgerBalanceText(balance)+'</strong></div></div><div class="modal-actions" style="margin-top:15px;flex-wrap:wrap"><button class="outline-button" data-close>Close</button><button class="outline-button" data-action="edit-customer" data-id="'+id+'">Edit details & GPS</button><button class="outline-button" data-action="customer-po" data-id="'+id+'">Create order</button><button class="primary" data-action="customer-ledger" data-id="'+id+'">View customer ledger</button></div>');
  }

    function showPoDetail(id){
    const o=orderById(id);if(!o)return;const c=customers.find(x=>x.id===o.business_id),d=distributorById(o.distributor_id),sale=saleById(o.converted_sale_id),events=deliveryEvents.filter(x=>x.order_id===id).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))),remaining=Math.max(0,Number(o.quantity||0)-Number(o.delivered_quantity||0));
    openModal("Customer order",'<div class="list-stack"><div class="record-card"><div class="record-main"><div class="record-title">'+esc(c?.name||"Delivery customer")+'</div><div class="record-meta">'+esc(c?.contact_person||"")+' · '+esc(c?.phone||"No mobile")+'<br>'+esc(c?.address||c?.city||"Address not added")+'</div></div>'+statusPill(o.status)+'</div><div class="record-card"><div class="record-main"><div class="record-title">Distributor / billing party</div><div class="record-meta">'+esc(d?.name||"Direct Aquanic customer")+'</div></div></div><div class="record-card"><div class="record-main"><div class="record-title">Delivery assignment</div><div class="record-meta">'+dateText(o.delivery_date||o.order_date)+' · '+esc(memberName(o.delivery_boy_id))+'</div></div><button class="small-button" data-action="assign-delivery" data-id="'+id+'">Change</button></div><div class="record-card"><div class="record-main"><div class="record-title">Order quantity</div><div class="record-meta">'+Number(o.delivered_quantity||0)+' delivered · '+remaining+' remaining</div></div><strong class="record-amount">'+Number(o.quantity)+' jars</strong></div><div class="record-card"><div class="record-main"><div class="record-title">Order total</div></div><strong class="record-amount">'+money(o.total||Number(o.quantity)*Number(o.unit_price))+'</strong></div><div class="record-card"><div class="record-main"><div class="record-title">Payments received</div></div><strong class="record-amount">'+money(o.collected_amount)+'</strong></div><div class="record-card"><div class="record-main"><div class="record-title">Balance due</div></div><strong class="record-amount">'+money(Math.max(0,Number(o.total||0)-Number(o.collected_amount||0)))+'</strong></div><div class="record-card"><div class="record-main"><div class="record-title">Delivery note</div><div class="record-meta">'+esc(o.delivery_note||"—")+'</div></div></div>'+(sale?'<div class="record-card"><div class="record-main"><div class="record-title">Sales invoice created</div><div class="record-meta">'+esc(sale.bill_number||"")+'</div></div><button class="small-button" data-action="sale-detail" data-id="'+sale.id+'">View bill</button></div>':'')+(events.length?'<div class="record-card"><div class="record-main"><div class="record-title">Delivery proof</div><div class="record-meta">'+events.length+' proof event(s) · Latest '+timeText(events[0].created_at)+'</div></div></div>':'')+'</div><div class="modal-actions" style="margin-top:15px;flex-wrap:wrap"><button class="outline-button" data-close>Close</button><button class="small-button" data-action="assign-delivery" data-id="'+id+'">Assign delivery</button>'+(Number(o.collected_amount||0)<Number(o.total||0)?'<button class="small-button" data-action="po-deposit" data-id="'+id+'">Record payment</button>':'')+(remaining>0&&o.status!=="Cancelled"?'<button class="primary" data-action="po-delivered" data-id="'+id+'">Mark remaining delivered</button>':'')+'</div>');
  }

  function showSaleDetail(id){
    const s=saleById(id);if(!s)return;const c=customerById(s.business_id),recipient=customerById(s.delivery_customer_id),items=saleItems.filter(x=>x.sale_id===id),payments=posPayments.filter(x=>x.sale_id===id).sort((a,b)=>String(a.paid_at).localeCompare(String(b.paid_at)));
    const due=Math.max(0,Number(s.total||0)-Number(s.paid_amount||0));
    openModal("Sales bill · "+esc(s.bill_number||""),'<div class="list-stack"><div class="record-card"><div class="record-main"><div class="record-title">'+esc(c?.name||"Walk-in customer")+'</div><div class="record-meta">'+(recipient?'Delivered to '+esc(recipient.name)+' · ':'')+dateText(s.sale_date)+' · '+creatorTag(s.created_by)+'</div></div>'+statusPill(s.status)+'</div>'+(items.map(x=>'<div class="record-card"><div class="record-main"><div class="record-title">'+esc(x.description)+'</div><div class="record-meta">'+Number(x.quantity)+' × '+money(x.unit_price)+' · Tax '+Number(x.tax_rate||0)+'%</div></div><strong class="record-amount">'+money(x.line_total)+'</strong></div>').join(""))+'<div class="record-card"><div class="record-main"><div class="record-title">Bill total</div></div><strong class="record-amount">'+money(s.total)+'</strong></div><div class="record-card"><div class="record-main"><div class="record-title">Payments received</div><div class="record-meta">'+(payments.length?payments.map(p=>dateText(p.paid_at)+' · '+esc(p.method||"Cash")+' · '+money(p.amount)).join('<br>'):'No payment recorded yet')+'</div></div><strong class="record-amount">'+money(s.paid_amount)+'</strong></div><div class="record-card"><div class="record-main"><div class="record-title">Balance due</div></div><strong class="record-amount">'+money(due)+'</strong></div></div><div class="modal-actions" style="margin-top:15px;flex-wrap:wrap"><button class="outline-button" data-close>Close</button><button class="outline-button" data-action="print-receipt-58" data-id="'+id+'">Print 58mm</button><button class="outline-button" data-action="print-receipt-80" data-id="'+id+'">Print 80mm</button>'+(due>0?'<button class="primary" data-action="sale-deposit" data-id="'+id+'">Record payment</button>':'')+'</div>');
  }

    async function saveCustomer(form){
    const v=Object.fromEntries(new FormData(form));const name=(v.name||"").trim();if(!name)throw new Error("Customer name is required.");
    const payload={organization_id:orgId,kind:"customer",name,phone:v.phone||null,contact_person:v.contact_person||null,city:v.city||null,address:v.address||null,latitude:v.latitude?Number(v.latitude):null,longitude:v.longitude?Number(v.longitude):null,notes:v.notes||null,status:"Active",created_by:currentUser.id,assigned_to:currentUser.id};
    const {data,error}=await db.from("businesses").insert(payload).select().single();if(error)throw error;
    closeModal();notify("Customer saved and assigned to "+memberName(currentUser.id)+".");await loadWorkspace();go("customers");
  }
  async function savePO(form){
    const v=Object.fromEntries(new FormData(form)),q=Number(v.quantity),price=Number(v.unit_price),tax=Number(v.tax_rate||0),deposit=Number(v.deposit||0);
    if(!v.business_id)throw new Error("Choose the delivery customer.");if(!Number.isInteger(q)||q<1||price<0||tax<0||tax>100)throw new Error("Enter a valid quantity, rate and tax.");
    const total=Math.round(q*price*(1+tax/100)*100)/100;if(deposit>total)throw new Error("Initial deposit cannot exceed the order total.");
    if(orders.some(x=>x.business_id===v.business_id&&x.order_date===v.order_date))throw new Error("This customer already has an order on that order date. Review the existing order first.");
    const payload={organization_id:orgId,business_id:v.business_id,distributor_id:v.distributor_id||null,delivery_boy_id:v.delivery_boy_id||null,product_id:v.product_id||null,tax_rate:tax,order_date:v.order_date,delivery_date:v.delivery_date||v.order_date,quantity:q,unit_price:price,collected_amount:0,status:"Pending",delivery_note:v.delivery_note||null,created_by:currentUser.id};
    const {data,error}=await db.from("water_orders").insert(payload).select().single();if(error)throw error;
    let paymentError=null;if(deposit>0){const {error:pe}=await db.from("water_collections").insert({organization_id:orgId,business_id:v.distributor_id||v.business_id,order_id:data.id,amount:deposit,method:v.method||"Cash",notes:"Initial order deposit",created_by:currentUser.id});paymentError=pe;}
    closeModal();await loadWorkspace();go("orders");if(paymentError)notify("Order saved, but the initial payment failed: "+paymentError.message,true);else notify(deposit>0?"Order and initial payment saved.":"Customer order saved and ready for delivery.");
  }
  async function saveSale(form){
    const v=Object.fromEntries(new FormData(form)),rows=$$("#saleLines .sale-line");
    const lines=rows.map(row=>({product_id:row.querySelector('[name=product_id]').value,quantity:Number(row.querySelector('[name=quantity]').value),unit_price:Number(row.querySelector('[name=unit_price]').value),tax_rate:Number(row.querySelector('[name=tax_rate]').value)}));
    if(!v.business_id)throw new Error("Choose a customer.");
    if(!lines.length||lines.some(x=>!x.product_id||!(x.quantity>0)||x.unit_price<0||x.tax_rate<0||x.tax_rate>100))throw new Error("Check the products, quantities and rates.");
    const estimate=lines.reduce((n,x)=>n+x.quantity*x.unit_price*(1+x.tax_rate/100),0),deposit=Number(v.deposit||0);
    if(deposit>estimate)throw new Error("Deposit cannot exceed the sale total.");
    const {data:saleId,error}=await db.rpc("fieldflow_save_pos",{p_org:orgId,p_sale:null,p_business:v.business_id,p_notes:v.notes||null,p_lines:lines});
    if(error)throw error;
    let paymentError=null;
    if(deposit>0){const {error:pe}=await db.rpc("fieldflow_pos_collect",{p_sale:saleId,p_amount:deposit,p_method:v.method||"Cash",p_reference:null});paymentError=pe;}
    closeModal();await loadWorkspace();go("sales");
    if(paymentError)notify("Sale saved, but the deposit failed: "+paymentError.message,true);else notify(deposit>0?"Sale and deposit saved.":"Sale saved.");
  }
  async function savePoDeposit(form){
    const id=form.dataset.id,o=orderById(id),v=Object.fromEntries(new FormData(form)),amount=Number(v.amount);
    if(!o||!(amount>0)||amount>Number(o.total??Number(o.quantity||0)*Number(o.unit_price||0))-Number(o.collected_amount||0))throw new Error("Enter an amount within the outstanding balance.");
    const {error}=await db.from("water_collections").insert({organization_id:orgId,business_id:o.distributor_id||o.business_id,order_id:o.id,amount,method:v.method||"Cash",reference:v.reference||null,notes:"Customer order deposit",created_by:currentUser.id});
    if(error)throw error;closeModal();await loadWorkspace();incomeTab="deposits";go("income");notify("Payment recorded against the billing party.");
  }
  async function saveSaleDeposit(form){
    const id=form.dataset.id,v=Object.fromEntries(new FormData(form)),amount=Number(v.amount),s=saleById(id);
    if(!s||!(amount>0)||amount>Number(s.total)-Number(s.paid_amount))throw new Error("Enter an amount within the outstanding bill balance.");
    const {error}=await db.rpc("fieldflow_pos_collect",{p_sale:id,p_amount:amount,p_method:v.method||"Cash",p_reference:v.reference||null});
    if(error)throw error;closeModal();await loadWorkspace();incomeTab="deposits";go("income");notify("Sales deposit recorded.");
  }
  async function saveFinance(form,kind){
    const v=Object.fromEntries(new FormData(form)),amount=Number(v.amount);
    if(!(amount>0))throw new Error("Enter an amount above zero.");
    const payload={organization_id:orgId,entry_type:kind,amount,entry_date:v.entry_date,description:(v.description||"").trim(),ledger_id:v.ledger_id||null,created_by:currentUser.id};
    if(kind==="expense"){
      payload.expense_category=v.expense_category||"operating";
      payload.asset_name=payload.expense_category==="asset"?(v.asset_name||null):null;
      payload.recurrence_frequency=payload.expense_category==="recurring"?(v.recurrence_frequency||"monthly"):null;
      payload.recurrence_end_date=payload.expense_category==="recurring"?(v.recurrence_end_date||null):null;
      if(payload.expense_category==="asset"&&!payload.asset_name)payload.asset_name=payload.description;
    }
    const {error}=await db.from("finance_entries").insert(payload);if(error)throw error;
    closeModal();await loadWorkspace();if(kind==="income")incomeTab="revenue";go(kind==="expense"?"expenses":"income");notify(kind==="expense"?"Expense saved under your profile.":"Other revenue saved under your profile.");
  }
  async function repeatExpense(id){
    const x=financeEntries.find(e=>e.id===id);if(!x||x.expense_category!=="recurring")return;if(x.recurrence_end_date&&today()>x.recurrence_end_date){notify("This recurring expense has reached its end date.",true);return;}
    const payload={organization_id:orgId,entry_type:"expense",amount:x.amount,entry_date:today(),description:x.description,ledger_id:x.ledger_id||null,expense_category:"recurring",recurrence_frequency:x.recurrence_frequency||"monthly",recurrence_end_date:x.recurrence_end_date||null,created_by:currentUser.id};
    const {error}=await db.from("finance_entries").insert(payload);if(error)throw error;
    await loadWorkspace();go("expenses");notify("Next recurring expense entry recorded.");
  }
  async function saveProduct(form){
    if(!canManageProducts())throw new Error("Only administrators and managers can add products.");
    const v=Object.fromEntries(new FormData(form)),name=(v.name||"").trim();if(!name)throw new Error("Product name is required.");
    const payload={organization_id:orgId,name,sku:v.sku||null,category:v.category||null,description:v.description||null,unit:v.unit||"pcs",price:Number(v.price||0),cost:Number(v.cost||0),tax_rate:Number(v.tax_rate||0),stock_qty:Number(v.stock_qty||0),image_url:(v.image_url||"").trim()||null,active:true,tracks_jars:false,jars_per_unit:1};
    const {error}=await db.from("products").insert(payload);if(error)throw error;
    closeModal();await loadWorkspace();go("products");notify("Product added to the sales catalogue.");
  }
  async function saveStaff(form){
    const v=Object.fromEntries(new FormData(form));
    const {data:{session:active}}=await db.auth.getSession();if(!active?.access_token)throw new Error("Please sign in again before adding staff.");await staffRequest({action:"create",...v},active.access_token);
    closeModal();await loadStaffDirectory();go("staff");notify("Staff profile created. They can now select their name and sign in.");
  }
  async function handleAction(action,id,el){
    if(action==="add-customer"){customerForm();return;}if(action==="edit-customer"){customerEditForm(id);return;}if(action==="add-po"){poForm();return;}if(action==="add-sale"){saleForm();return;}if(action==="quick-pos-product"){saleForm(id);return;}if(action==="pos-add-product"){posAddProduct(id);return;}
    if(action==="sales-view"){salesShowAll=id==="all";go("sales");return;}if(action==="orders-view"){ordersShowAll=id==="all";go("orders");return;}
    if(action==="print-receipt-58"){printReceipt(id,58);return;}if(action==="print-receipt-80"){printReceipt(id,80);return;}
    if(action==="customer-ledger"||action==="distributor-ledger"){showCustomerLedger(id);return;}
    if(action==="filter-customer-ledger"){const f=$("#customerLedgerFrom")?.value||"",t=$("#customerLedgerTo")?.value||today();if(!f||!t||f>t){notify("Choose a valid ledger date range.",true);return;}showCustomerLedger(id,f,t);return;}
    if(action==="print-customer-ledger"){const f=$("#customerLedgerFrom")?.value||"",t=$("#customerLedgerTo")?.value||today();if(!f||!t||f>t){notify("Choose a valid ledger date range.",true);return;}printCustomerLedger(id,f,t);return;}
    if(action==="print-report"){const f=$("#reportFrom")?.value||reportFrom,t=$("#reportTo")?.value||reportTo;if(f&&t&&f<=t){reportFrom=f;reportTo=t;reportCustomer=$("#reportCustomer")?.value||"all";}printReceivablesReport();return;}
    if(action==="add-expense"){await expenseForm();return;}if(action==="add-income"){await incomeForm();return;}if(action==="add-product"){productForm();return;}if(action==="add-staff"){staffForm();return;}if(action==="add-distributor"){distributorForm();return;}if(action==="add-recurring"){waterPlanForm();return;}if(action==="change-pin"){$("#changePin").click();return;}
    if(action==="add-sale-line"){$("#saleLines").insertAdjacentHTML("beforeend",saleLineHtml());saleTotal();return;}if(action==="remove-sale-line"){const row=el.closest(".sale-line");if($$("#saleLines .sale-line").length>1)row.remove();else row.querySelectorAll("input").forEach(x=>x.value=x.name==="quantity"?"1":"0");saleTotal();return;}
    if(action==="po-deposit"){await poDepositForm(id);return;}if(action==="sale-deposit"){await saleDepositForm(id);return;}if(action==="po-detail"){showPoDetail(id);return;}if(action==="sale-detail"){showSaleDetail(id);return;}if(action==="assign-delivery"){assignDeliveryForm(id);return;}
    if(action==="po-status"){const {error}=await db.from("water_orders").update({status:el.dataset.status,updated_at:new Date().toISOString()}).eq("id",id).eq("organization_id",orgId);if(error)throw error;closeModal();await loadWorkspace();go("orders");notify("Order status updated.");return;}
    if(action==="po-delivered"){const o=orderById(id);if(!o)throw new Error("Order not found.");const remaining=Math.max(0,Number(o.quantity||0)-Number(o.delivered_quantity||0));if(!remaining)throw new Error("This order is already fully delivered.");const {error}=await db.rpc("fieldflow_delivery_complete",{p_order:id,p_quantity:remaining,p_returned:0,p_lat:null,p_lng:null,p_photo_path:null,p_note:"Marked delivered by office"});if(error)throw error;closeModal();await loadWorkspace();go("orders");notify("Delivery completed and the linked sales bill was created.");return;}
    if(action==="toggle-water-plan"){const {error}=await db.from("water_plans").update({active:el.dataset.active==="true",updated_at:new Date().toISOString()}).eq("id",id).eq("organization_id",orgId);if(error)throw error;await loadWorkspace();go("recurring");notify(el.dataset.active==="true"?"Recurring plan resumed.":"Recurring plan paused.");return;}
    if(action==="generate-recurring"){const {data,error}=await db.rpc("fieldflow_generate_water_orders",{p_date:today()});if(error)throw error;await loadWorkspace();go("orders");notify((Number(data)||0)+" recurring order(s) generated for today.");return;}
    if(action==="print-delivery-report"){await printDeliveryReport();return;}
    if(action==="income-tab"){incomeTab=id;go("income");return;}
    if(action==="filter-pos"){poFrom=$("#poFrom")?.value||"";poTo=$("#poTo")?.value||"";if(poFrom&&poTo&&poFrom>poTo){notify("Choose a valid PO date range.",true);return;}go("orders");return;}if(action==="clear-po-filter"){poFrom="";poTo="";go("orders");return;}
    if(action==="apply-report"){const f=$("#reportFrom").value,t=$("#reportTo").value;if(!f||!t||f>t){notify("Choose a valid date range.",true);return;}reportFrom=f;reportTo=t;reportCustomer=$("#reportCustomer")?.value||"all";go("reports");return;}
    if(action==="export-report"){exportReport();return;}if(action==="repeat-expense"){await repeatExpense(id);return;}
  }

  function exportReport(){
    const s=reportStats(reportFrom,reportTo),statement=customerStatementData(reportFrom,reportTo,reportCustomer||"all");
    const rows=[["Metric","Amount (INR)"],["Water PO sales",s.waterRevenue],["POS sales",s.posRevenue],["Other revenue",s.otherRevenue],["Operating and recurring expenses",s.operatingExpense],["Asset purchases",s.assetSpend],["Payments received",s.deposits],["Net profit",s.profit],["Opening receivable",statement.summary.reduce((n,x)=>n+x.openingDue,0)],["Period sales",statement.summary.reduce((n,x)=>n+x.periodSales,0)],["Period payments",statement.summary.reduce((n,x)=>n+x.periodPayments,0)],["Closing receivable",statement.summary.reduce((n,x)=>n+x.closingDue,0)]];
    const csv=rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\r\n");
    const blob=new Blob([csv],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download="aquanic-report-"+reportFrom+"-to-"+reportTo+".csv";document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
  }

    document.addEventListener("click",async ev=>{
    const staff=ev.target.closest("[data-staff]");if(staff){pickStaff(staff.dataset.staff);return;}
    const nav=ev.target.closest("[data-page]");if(nav){go(nav.dataset.page);return;}
    const action=ev.target.closest("[data-action]");if(action){try{await handleAction(action.dataset.action,action.dataset.id,action);}catch(err){notify(err.message||"Action failed.",true);}return;}
    if(ev.target.closest("[data-close]")||ev.target.id==="modal"){closeModal();return;}
    const customer=ev.target.closest("[data-customer]");if(customer){showCustomer(customer.dataset.customer);return;}
  });
  document.addEventListener("input",ev=>{
    if(ev.target.id==="customerSearch"){customerSearch=ev.target.value;const host=$("#customerList");if(host)host.innerHTML=customerCards();}
    if(ev.target.closest("#saleLines"))saleTotal();
  });
  document.addEventListener("change",ev=>{
    if(ev.target.id==="expenseFilter"){expenseFilter=ev.target.value;go("expenses");}
    if(ev.target.id==="reportCustomer"){reportCustomer=ev.target.value||"all";}
    if(ev.target.id==="deliveryReportDate"){deliveryReportDate=ev.target.value||today();go("deliveryReports");}
    if(ev.target.id==="deliveryReportDistributor"){deliveryReportDistributor=ev.target.value||"all";go("deliveryReports");}
    if(ev.target.closest("#saleLines")&&ev.target.name==="product_id"){
      const p=products.find(x=>x.id===ev.target.value),row=ev.target.closest(".sale-line");
      if(p){row.querySelector('[name=unit_price]').value=p.price;row.querySelector('[name=tax_rate]').value=p.tax_rate||0;}saleTotal();
    }
  });
  document.addEventListener("submit",async ev=>{
    const form=ev.target;if(!form.id)return;
    const handlers={
      customerForm:()=>saveCustomer(form),
      poForm:()=>savePO(form),
      saleForm:()=>saveSale(form),
      poDepositForm:()=>savePoDeposit(form),
      saleDepositForm:()=>saveSaleDeposit(form),
      expenseForm:()=>saveFinance(form,"expense"),
      incomeForm:()=>saveFinance(form,"income"),
      productForm:()=>saveProduct(form),
      staffForm:()=>saveStaff(form),
      customerEditForm:()=>saveCustomerEdit(form),
      distributorForm:()=>saveDistributor(form),
      waterPlanForm:()=>saveWaterPlan(form),
      assignDeliveryForm:()=>saveOrderAssignment(form)
    };
    if(form.id==="changePinForm"){
      ev.preventDefault();const v=Object.fromEntries(new FormData(form));if(v.pin!==v.confirm){notify("PIN entries do not match.",true);return;}
      const {data,error}=await db.auth.updateUser({password:v.pin,data:{...currentUser.user_metadata,must_change_pin:false}});
      if(error){notify(error.message,true);return;}currentUser=data.user;closeModal();showApp();notify("Your PIN has been changed.");return;
    }
    if(!handlers[form.id])return;
    ev.preventDefault();if(busy)return;busy=true;
    const submit=form.querySelector('button[type="submit"],button:not([type])');if(submit){submit.disabled=true;submit.textContent="Saving…";}
    try{await handlers[form.id]();}
    catch(err){notify(err.message||"Could not save this record.",true);}
    finally{busy=false;if(submit&&submit.isConnected){submit.disabled=false;submit.textContent="Save";}}
  });
  $("#periodApply")?.addEventListener("click",()=>{});
  init();
})();