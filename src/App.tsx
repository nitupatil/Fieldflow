import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, roleLabels, type FieldflowRole } from "./lib/supabase";
import { fieldflowApi } from "./lib/api";
import InventoryPage from "./pages/InventoryPage";
import WhatsAppAutomationPage from "./pages/WhatsAppAutomationPage";
import OrdersPage from "./pages/OrdersPage";
import DeliveryPage from "./pages/DeliveryPage";
import AccountsPage from "./pages/AccountsPage";
import CustomersPage from "./pages/CustomersPage";
import TeamPage from "./pages/TeamPage";
import POSPage from "./pages/POSPage";
import SettingsPage from "./pages/SettingsPage";
import LeadsPage from "./pages/LeadsPage";
import CouponsPage from "./pages/CouponsPage";
import DeliveryProfilePanel from "./components/DeliveryProfilePanel";

type Page = "dashboard"|"pos"|"orders"|"leads"|"customers"|"inventory"|"delivery"|"accounts"|"automation"|"team"|"settings"|"coupons";
type Member = { role: FieldflowRole; active: boolean; full_name?: string; must_change_password?: boolean };
type AuthMode = "login"|"first-admin";

const nav: {id:Page;label:string;icon:string;group:string}[] = [
 {id:"dashboard",label:"Overview",icon:"◫",group:"WORKSPACE"},
 {id:"orders",label:"Orders",icon:"▤",group:"WORKSPACE"},
 {id:"pos",label:"Point of sale",icon:"＋",group:"WORKSPACE"},
 {id:"customers",label:"Customers",icon:"♙",group:"WORKSPACE"},
 {id:"leads",label:"Lead pipeline",icon:"◈",group:"WORKSPACE"},
 {id:"delivery",label:"Delivery",icon:"⌁",group:"OPERATIONS"},
 {id:"inventory",label:"Inventory",icon:"▦",group:"OPERATIONS"},
 {id:"accounts",label:"Accounts & ledger",icon:"₹",group:"FINANCE"},
 {id:"coupons",label:"Coupons & promotions",icon:"％",group:"FINANCE"},
 {id:"automation",label:"WhatsApp automation",icon:"◉",group:"SETTINGS"},
 {id:"team",label:"Team & roles",icon:"♧",group:"SETTINGS"},
 {id:"settings",label:"Settings",icon:"⚙",group:"SETTINGS"}
];

function pageAllowed(role:FieldflowRole,id:Page){
 if(role==="admin")return true;
 const rules:Record<Page,FieldflowRole[]>={dashboard:[],orders:["manager","sales","delivery_manager","delivery_staff","partner","accountant","viewer"],pos:["manager","sales"],customers:["manager","sales","delivery_manager","accountant","viewer"],leads:["manager","sales","viewer"],delivery:["manager","delivery_manager","delivery_staff","partner"],inventory:["inventory_manager","manager","delivery_manager","delivery_staff","accountant","viewer"],accounts:["accountant","manager"],coupons:["manager"],automation:["manager"],team:["manager"],settings:["manager"]};
 return id==="dashboard"||rules[id].includes(role);
}

export default function App(){
 const [session,setSession]=useState<Session|null>(null);
 const [member,setMember]=useState<Member|null>(null);
 const [page,setPageState]=useState<Page>(()=>{const requested=new URLSearchParams(window.location.search).get("page") as Page|null;const allowed:Page[]=["dashboard","pos","orders","leads","customers","delivery","inventory","accounts","team","automation","settings","coupons"];return requested&&allowed.includes(requested)?requested:"dashboard"});
 const setPage=(next:Page)=>{setPageState(next);const url=new URL(window.location.href);url.searchParams.set("page",next);window.history.replaceState({}, "", url.toString())};
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [mode,setMode]=useState<AuthMode>("login");
 const [email,setEmail]=useState("");
 const [password,setPassword]=useState("");
 const [fullName,setFullName]=useState("");
 const [bootstrapCode,setBootstrapCode]=useState("");
 const [error,setError]=useState(()=>{const p=new URLSearchParams(window.location.hash.replace(/^#/,""));const code=p.get("error_code");return code==="otp_expired"?"This invitation link has expired or was opened by an email security scanner. Ask your administrator to send a fresh invitation, or use the temporary password provided by your administrator.":p.get("error_description")?p.get("error_description")!: "";});
 const [newPassword,setNewPassword]=useState("");
 const [confirmNewPassword,setConfirmNewPassword]=useState("");
 const [notice,setNotice]=useState("");
 const [mobileNavOpen,setMobileNavOpen]=useState(false);
 const [showProfile,setShowProfile]=useState(false);
 const [stats,setStats]=useState({orders:"—",customers:"—",products:"—",pending:"—",deliveries:"—",sales:"—",collections:"—",receivables:"—",expenses:"—",empty:"—",filled:"—",customerStock:"—"});
 const name=useMemo(()=>member?.full_name||session?.user.user_metadata?.full_name||session?.user.email?.split("@")[0]||"Team member",[member,session]);
 const inviteConfirmationUrl=useMemo(()=>{const raw=new URLSearchParams(window.location.search).get("confirmation_url");if(!raw)return null;try{const u=new URL(raw);return u.origin==="https://pldwrbjolcytodqedrqc.supabase.co"?u.toString():null}catch{return null}},[]);

 useEffect(()=>{
  supabase.auth.getSession().then(({data})=>{setSession(data.session);setLoading(false)});
  const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,next)=>setSession(next));
  return()=>subscription.unsubscribe();
 },[]);

 useEffect(()=>{
  if(!session){setMember(null);return}
  let live=true;
  (async()=>{
   const {data,error:readError}=await supabase.from("fieldflow_members").select("role,active,full_name,must_change_password").eq("user_id",session.user.id).maybeSingle();
   if(!live)return;
   if(readError){setError("Could not load your Fieldflow role. Please contact the administrator.");return}
   if(!data||!data.active){setMember(null);setError("This Supabase account is not yet assigned to an active Fieldflow role.");return}
   setMember(data as Member);setError("");
  })().catch(e=>{if(live)setError(e instanceof Error?e.message:"Could not load account")});
  return()=>{live=false};
 },[session]);

 useEffect(()=>{if(member?.role==="delivery_staff"&&page!=="delivery"){setPage("delivery");return}if(member&&!pageAllowed(member.role,page)){setPage("dashboard")}},[member,page]);

 useEffect(()=>{
  if(!session||!member)return;
  let live=true;
  fieldflowApi<any>("dashboard").then(data=>{
   if(!live)return;
   const s=data.stats||{};
   setStats({orders:String(s.orders??"—"),customers:String(s.customers??"—"),products:String(s.products??"—"),pending:String(s.pending??"—"),deliveries:String(s.deliveries??"—"),sales:money(s.sales),collections:money(s.collections_today),receivables:money(s.receivables),expenses:money(s.expenses),empty:String(s.empty_stock??"—"),filled:String(s.filled_stock??"—"),customerStock:String(s.customer_stock??"—")});
   setError("");
  }).catch(e=>{if(live)setError(e instanceof Error?e.message:"Dashboard data unavailable")});
  return()=>{live=false};
 },[session,member]);

 async function handleLogin(e:FormEvent){
  e.preventDefault();setBusy(true);setError("");setNotice("");
  const {data,error:loginError}=await supabase.auth.signInWithPassword({email:email.trim(),password});
  if(loginError)setError(loginError.message);else setSession(data.session);
  setBusy(false);
 }

 async function changeFirstPassword(e:FormEvent){
  e.preventDefault();if(newPassword.length<8){setError("Use at least 8 characters for the new password.");return}if(newPassword!==confirmNewPassword){setError("The passwords do not match.");return}
  setBusy(true);setError("");setNotice("");
  try{const {error:passwordError}=await supabase.auth.updateUser({password:newPassword});if(passwordError)throw passwordError;await fieldflowApi("complete-first-login");setMember(current=>current?{...current,must_change_password:false}:current);setNewPassword("");setConfirmNewPassword("");setNotice("Password updated. Welcome to Fieldflow.");}
  catch(e){setError(e instanceof Error?e.message:"Could not update your password.");}finally{setBusy(false)}
 }

 async function finishFirstAdmin(code:string,personName:string){
  const {data,error:fnError}=await supabase.functions.invoke("fieldflow-bootstrap",{
   body:{full_name:personName.trim()},
   headers:{"x-bootstrap-token":code.trim()}
  });
  if(fnError)throw fnError;
  if(!data?.ok)throw new Error(data?.error||"First administrator setup failed.");
  setMember({role:"admin",active:true,full_name:personName.trim()});
  setError("");setNotice("First administrator account activated.");
 }

 async function handleFirstAdmin(e:FormEvent){
  e.preventDefault();setBusy(true);setError("");setNotice("");
  try{
   const {data,error:signupError}=await supabase.auth.signUp({
    email:email.trim(),password,
    options:{data:{full_name:fullName.trim()},emailRedirectTo:window.location.origin+window.location.pathname}
   });
   if(signupError)throw signupError;
   if(!data.session){
    setNotice("Account created. Verify your email, sign in, then complete first-admin setup with the same bootstrap code.");
    setMode("login");
   }else{
    setSession(data.session);
    await finishFirstAdmin(bootstrapCode,fullName);
   }
  }catch(e){setError(e instanceof Error?e.message:"Could not create the first administrator.");}
  finally{setBusy(false);}
 }

 async function handleExistingBootstrap(e:FormEvent){
  e.preventDefault();if(!session)return;setBusy(true);setError("");setNotice("");
  try{await finishFirstAdmin(bootstrapCode,fullName||String(session.user.user_metadata?.full_name||""));}
  catch(e){setError(e instanceof Error?e.message:"Administrator setup failed.");}
  finally{setBusy(false);}
 }

 if(loading)return <div className="boot"><img className="aquanic-brand-logo" src="./aquanic-logo.svg" alt="Aquanic" /><span>Loading Fieldflow…</span></div>;

 if(inviteConfirmationUrl)return <main className="login-screen"><div className="login-brand"><img className="aquanic-brand-logo" src="./aquanic-logo.svg" alt="Aquanic" /><div className="brand-caption"><b>Fieldflow</b><small>AQUANIC OPERATIONS</small></div></div><section className="login-card"><div className="eyebrow">SECURE INVITATION</div><h1>You are invited to Fieldflow.</h1><p>Continue to Supabase to securely accept your invitation. This extra confirmation step helps prevent email security scanners from consuming your one-time link.</p><button className="primary full" onClick={()=>window.location.assign(inviteConfirmationUrl)}>Accept invitation →</button></section></main>;

 if(!session)return <main className="login-screen">
  <div className="login-brand"><img className="aquanic-brand-logo" src="./aquanic-logo.svg" alt="Aquanic" /><div><b>Fieldflow</b><small>AQUANIC OPERATIONS</small></div></div>
  <section className="login-card">
   <div className="eyebrow">{mode==="login"?"SECURE TEAM ACCESS":"ONE-TIME OWNER SETUP"}</div>
   <h1>{mode==="login"?"Welcome back.":"Create first admin."}</h1>
   <p>{mode==="login"?"Sign in with your Supabase account. Your assigned role controls access to Fieldflow.":"This setup works only while no Fieldflow member exists. It requires the one-time bootstrap code configured in Supabase Edge Function secrets."}</p>
   <form onSubmit={mode==="login"?handleLogin:handleFirstAdmin}>
    {mode==="first-admin"&&<label>Full name<input required minLength={2} value={fullName} onChange={e=>setFullName(e.target.value)} placeholder="Administrator name"/></label>}
    <label>Email address<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@aquanic.in"/></label>
    <label>Password<input type="password" autoComplete={mode==="login"?"current-password":"new-password"} minLength={8} required value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters"/></label>
    {mode==="first-admin"&&<label>One-time bootstrap code<input type="password" required minLength={32} value={bootstrapCode} onChange={e=>setBootstrapCode(e.target.value)} placeholder="Supabase bootstrap secret"/></label>}
    {error&&<div className="error">{error}</div>}{notice&&<div className="callout">{notice}</div>}
    <button className="primary full" disabled={busy}>{busy?"Please wait…":mode==="login"?"Sign in securely →":"Create administrator →"}</button>
   </form>
   <button className="text-switch" onClick={()=>{setMode(mode==="login"?"first-admin":"login");setError("");setNotice("");}}>{mode==="login"?"First-time setup? Create the first admin":"Already have an account? Sign in"}</button>
   <div className="login-foot">Authentication and sessions powered by Supabase Auth</div>
  </section>
 </main>;

 if(member?.must_change_password)return <main className="login-screen">
  <div className="login-brand"><img className="aquanic-brand-logo" src="./aquanic-logo.svg" alt="Aquanic" /><div><b>Fieldflow</b><small>SECURE FIRST LOGIN</small></div></div>
  <section className="login-card"><div className="eyebrow">ONE-TIME PASSWORD CHANGE</div><h1>Set your personal password.</h1><p>Your administrator created a temporary password for this account. Change it now before accessing Aquanic operations.</p>
   <form onSubmit={changeFirstPassword}><label>New password<input type="password" autoComplete="new-password" minLength={8} required value={newPassword} onChange={e=>setNewPassword(e.target.value)} placeholder="At least 8 characters"/></label><label>Confirm new password<input type="password" autoComplete="new-password" minLength={8} required value={confirmNewPassword} onChange={e=>setConfirmNewPassword(e.target.value)} placeholder="Enter it again"/></label>{error&&<div className="error">{error}</div>}{notice&&<div className="callout">{notice}</div>}<button className="primary full" disabled={busy}>{busy?"Updating…":"Save password & continue →"}</button></form>
   <button className="text-switch" onClick={()=>supabase.auth.signOut()}>Sign out</button>
  </section>
 </main>;

 if(!member)return <main className="login-screen">
  <div className="login-brand"><img className="aquanic-brand-logo" src="./aquanic-logo.svg" alt="Aquanic" /><div><b>Fieldflow</b><small>ACCESS CONTROL</small></div></div>
  <section className="login-card">
   <div className="eyebrow">SUPABASE ACCOUNT VERIFIED</div><h1>Finish administrator setup.</h1>
   <p>{error||"This account is not assigned to a Fieldflow role. If this is the first administrator, enter the one-time bootstrap code."}</p>
   <form onSubmit={handleExistingBootstrap}>
    <label>Full name<input value={fullName} onChange={e=>setFullName(e.target.value)} placeholder={String(session.user.user_metadata?.full_name||"Full name")} minLength={2} required/></label>
    <label>One-time bootstrap code<input type="password" minLength={32} required value={bootstrapCode} onChange={e=>setBootstrapCode(e.target.value)} placeholder="Supabase bootstrap secret"/></label>
    {notice&&<div className="callout">{notice}</div>}{error&&<div className="error">{error}</div>}
    <button className="primary full" disabled={busy}>{busy?"Verifying…":"Activate first administrator →"}</button>
   </form>
   <button className="text-switch" onClick={()=>supabase.auth.signOut()}>Sign out</button>
  </section>
 </main>;

 const can=(roles:FieldflowRole[])=>roles.includes(member.role)||member.role==="admin";
 const canAccessPage=(id:Page)=>pageAllowed(member.role,id);
 const visibleNav=nav.filter(n=>canAccessPage(n.id)&&(member.role!=="delivery_staff"||n.id==="delivery"));
 const pageTitle=nav.find(x=>x.id===page)?.label||"Overview";
 return <div className="shell">
  <aside className={mobileNavOpen?"sidebar mobile-open":"sidebar"}>
   <div className="side-brand"><img className="aquanic-brand-logo" src="./aquanic-logo.svg" alt="Aquanic" /><div><b>Fieldflow</b><small>AQUANIC OPERATIONS</small></div></div>
   <div className="org-switch"><span className="org-dot"/> Aquanic Water <span className="chevron">⌄</span></div>
   {["WORKSPACE","OPERATIONS","FINANCE","SETTINGS"].filter(group=>visibleNav.some(n=>n.group===group)).map(group=><div className="nav-group" key={group}><div className="nav-label">{group}</div>{visibleNav.filter(n=>n.group===group).map(n=><button key={n.id} onClick={()=>{setPage(n.id);setMobileNavOpen(false)}} className={page===n.id?"nav-item active":"nav-item"}><span className="nav-icon">{n.icon}</span>{n.label}{n.id==="orders"&&stats.pending!=="—"&&stats.pending!=="0"&&<em>{stats.pending}</em>}</button>)}</div>)}
   <div className="side-bottom"><div className="user-mini"><div className="avatar">{name.slice(0,1).toUpperCase()}</div><div><b>{name}</b><small>{roleLabels[member.role]}</small></div><button title="Sign out" onClick={()=>supabase.auth.signOut()}>↪</button></div><div className="secure-note">● Secure Supabase session</div></div>
  </aside>
  <main className="main">
   <header className="topbar"><button className="mobile-menu-toggle" aria-label="Open navigation" onClick={()=>setMobileNavOpen(v=>!v)}>☰</button><button className="mobile-brand" onClick={()=>setPage("dashboard")}><img className="mobile-aquanic-logo" src="./aquanic-logo.svg" alt="Aquanic" /> Fieldflow</button><div className="breadcrumbs">Aquanic <span>/</span> {pageTitle}</div><div className="top-right"><span className="live-dot">● Live workspace</span><button className="icon-btn" title="Refresh" onClick={()=>location.reload()}>↻</button>{(member.role==="delivery_staff"||member.role==="partner")?<button className="avatar profile-avatar" title="Profile & statement" aria-label="Open profile and statement" onClick={()=>setShowProfile(true)}>{name.slice(0,1).toUpperCase()}</button>:<div className="avatar">{name.slice(0,1).toUpperCase()}</div>}</div></header>
   <div className="content">
    <div className="page-head"><div><div className="eyebrow">AQUANIC · OPERATIONS PLATFORM</div><h1>{page==="dashboard"?"Good day, "+name.split(" ")[0]+".":pageTitle}</h1><p>{page==="dashboard"?"Your connected operations workspace.":"Manage "+pageTitle.toLowerCase()+" from one connected workspace."}</p></div>{page==="orders"&&can(["manager","sales"])&&<button className="primary" onClick={()=>setPage("pos")}>＋ Create order</button>}</div>
    {page==="pos"?<POSPage role={member.role}/>:page==="coupons"?<CouponsPage role={member.role}/>:page==="leads"?<LeadsPage/>:page==="customers"?<CustomersPage/>:page==="team"?<TeamPage role={member.role} userId={session.user.id}/>:page==="accounts"?<AccountsPage role={member.role}/>:page==="delivery"?<DeliveryPage userId={session.user.id} role={member.role}/>:page==="orders"?<OrdersPage role={member.role}/>:page==="automation"?<WhatsAppAutomationPage role={member.role}/>:page==="inventory"?<InventoryPage role={member.role} userId={session.user.id}/>:page==="settings"?<SettingsPage role={member.role}/>:page==="dashboard"?<div className="admin-dashboard">
     <section className="admin-hero">
      <div className="admin-hero-copy">
       <span className="hero-kicker"><i/> AQUANIC OPERATIONS</span>
       <h2>Your business,<br/><em>in one clear view.</em></h2>
       <p>Track orders, deliveries, customers and cash flow from your operations desk.</p>
       <div className="hero-actions">
        {can(["manager","sales"])&&<button className="hero-primary" onClick={()=>setPage("pos")}><span>＋</span> Create new order</button>}
        <button className="hero-secondary" onClick={()=>setPage("delivery")}>View deliveries <span>→</span></button>
       </div>
      </div>
      <div className="hero-visual" aria-hidden="true">
       <div className="hero-orbit orbit-one"/><div className="hero-orbit orbit-two"/>
       <div className="hero-spark spark-one">✦</div><div className="hero-spark spark-two">✦</div>
       <svg viewBox="0 0 360 250" role="img" aria-label="Illustration of Aquanic water delivery">
        <ellipse cx="190" cy="220" rx="130" ry="17" fill="#123c50" opacity=".13"/>
        <path d="M65 182 194 205 303 164 175 140Z" fill="#b7e9e8"/>
        <path d="m65 182 0 15 129 26v-18Z" fill="#72c9ca"/>
        <path d="m194 223 109-42v-17l-109 41Z" fill="#3aaab4"/>
        <g transform="translate(176 48)">
         <path d="M0 30 72 4l71 26-72 28Z" fill="#ffd65c"/>
         <path d="m0 30 0 91 71 31V59Z" fill="#f3b82e"/>
         <path d="m71 59 72-29v91l-72 31Z" fill="#e99821"/>
         <path d="m18 39 53-21 52 21-52 21Z" fill="#fff3c6"/>
         <path d="m35 40 36-14 35 14-35 14Z" fill="#8ed8df"/>
         <path d="m71 60 0 75" stroke="#fff" strokeWidth="3" opacity=".65"/>
         <path d="m17 76 36 14v26l-36-14Z" fill="#fff" opacity=".8"/>
         <path d="m88 80 38-15v25l-38 15Z" fill="#fff" opacity=".65"/>
        </g>
        <g transform="translate(34 100)">
         <path d="M22 61h92l17 29H8Z" fill="#087e94"/>
         <path d="M35 31h57l22 32H20Z" fill="#19a7b6"/>
         <path d="M48 37h37l15 22H34Z" fill="#d8f7f4"/>
         <path d="M15 66h102v19H15Z" fill="#075c75"/>
         <circle cx="35" cy="91" r="17" fill="#18394a"/><circle cx="35" cy="91" r="8" fill="#d8edf0"/>
         <circle cx="106" cy="91" r="17" fill="#18394a"/><circle cx="106" cy="91" r="8" fill="#d8edf0"/>
         <path d="M13 58h-9l-4 12h16M119 62h13l7 12h-16" fill="none" stroke="#ffd15a" strokeWidth="6" strokeLinecap="round"/>
         <path d="M52 20h25" stroke="#fff" strokeWidth="6" strokeLinecap="round"/>
        </g>
        <g transform="translate(260 25)">
         <path d="M18 0c-10 0-18 8-18 18 0 14 18 33 18 33s18-19 18-33C36 8 28 0 18 0Z" fill="#f06c63"/>
         <circle cx="18" cy="18" r="7" fill="#fff"/>
        </g>
        <path d="M120 33c13-15 32-18 45-7M125 47c8-8 18-10 27-7" stroke="#fff" strokeWidth="5" strokeLinecap="round" fill="none" opacity=".9"/>
       </svg>
       <div className="hero-float-card"><span>💧</span><div><b>Freshness in every drop</b><small>Every delivery matters</small></div></div>
      </div>
     </section>
     <div className="dashboard-section-heading"><div><span className="section-eyebrow">LIVE BUSINESS SNAPSHOT</span><h2>At a glance</h2></div><span className="live-chip"><i/> Live data</span></div>
     <div className="admin-kpi-grid">
      <Metric label="Total sales" value={stats.sales} hint="Sales & delivery revenue" icon="₹"/>
      <Metric label="Total orders" value={stats.orders} hint="All recorded orders" icon="▤"/>
      <Metric label="Customers" value={stats.customers} hint="Registered accounts" icon="♙"/>
      <Metric label="Pending orders" value={stats.pending} hint="Awaiting processing" icon="◷"/>
      <Metric label="Pending deliveries" value={stats.deliveries} hint="Out for delivery" icon="⇢"/>
      <Metric label="Collections today" value={stats.collections} hint="Customer receipts" icon="₹"/>
      <Metric label="Receivables" value={stats.receivables} hint="Outstanding balances" icon="◷"/>
      <Metric label="Expenses" value={stats.expenses} hint="Posted expenses" icon="↘"/>
      <Metric label="Empty at depot" value={stats.empty} hint="Returnable stock" icon="◯"/>
      <Metric label="Filled at depot" value={stats.filled} hint="Ready to dispatch" icon="◉"/>
      <Metric label="With customers" value={stats.customerStock} hint="Containers outside" icon="♙"/>
     </div>
     <div className="dashboard-lower">
      <section className="dashboard-modules-panel">
       <div className="dashboard-panel-heading"><div><span className="section-eyebrow">YOUR WORKSPACE</span><h2>Explore modules</h2><p>Everything you need to run Aquanic, neatly organised.</p></div><span className="module-count">{nav.filter(n=>n.id!=="dashboard").length} modules</span></div>
       <div className="admin-module-grid">{nav.filter(n=>n.id!=="dashboard"&&pageAllowed(member.role,n.id)&&(n.id!=="pos"||can(["manager","sales"]))&&(n.id!=="customers"||can(["manager","sales","delivery_manager","accountant","viewer"]))&&(n.id!=="accounts"||can(["accountant","manager"]))&&(n.id!=="coupons"||can(["manager"]))&&(n.id!=="inventory"||can(["inventory_manager","manager","delivery_manager","delivery_staff","accountant","viewer"]))&&(n.id!=="team"||can(["manager"]))&&(n.id!=="automation"||can(["manager"]))&&(n.id!=="settings"||can(["manager"]))).map((n,i)=><button className="admin-module-card" data-tone={i%8} key={n.id} onClick={()=>setPage(n.id)}><span className="admin-module-art"><i>{n.icon}</i><b/></span><span className="admin-module-copy"><b>{n.label}</b><small>Open module <span>↗</span></small></span></button>)}</div>
      </section>
      <section className="dashboard-system-panel">
       <div className="dashboard-panel-heading"><div><span className="section-eyebrow">PLATFORM HEALTH</span><h2>System status</h2><p>Connected services and readiness.</p></div><span className="system-pulse">●</span></div>
       <div className="admin-system-row"><span className="system-dot green"/> <span>Supabase authentication</span><b>Connected</b></div>
       <div className="admin-system-row"><span className="system-dot green"/> <span>Customers & orders</span><b>Available</b></div>
       <div className="admin-system-row"><span className="system-dot green"/> <span>Inventory ledger</span><b>Available</b></div>
       <div className="admin-system-row"><span className="system-dot amber"/> <span>WhatsApp automation</span><b>Setup required</b></div>
       <div className="admin-system-row"><span className="system-dot green"/> <span>Accounting ledger</span><b>Available</b></div>
       <div className="admin-system-note">Enter verified physical opening stock before relying on inventory balances. WhatsApp messages are sent only through approved templates and active rules.</div>
      </section>
     </div>
    </div>:<section className="panel module-placeholder"><div className="module-icon large">{nav.find(n=>n.id===page)?.icon}</div><h2>{pageTitle}</h2><p>This module is being connected to the Fieldflow v2 data model. Existing Supabase orders, customers and WhatsApp integrations are being retained.</p><div className="status-row"><span>Signed in as</span><b>{name}</b></div><div className="status-row"><span>Access role</span><b>{roleLabels[member.role]}</b></div><div className="callout">This module will activate after its secure API and data model are deployed. No sample figures are shown as live business data.</div></section>}
    <footer>Fieldflow ERP <span>·</span> Asia/Kolkata <span>·</span> INR <span>·</span> FY 2026–27</footer>
   </div>
  </main>
 {showProfile&&(member.role==="delivery_staff"||member.role==="partner")&&<DeliveryProfilePanel userId={session.user.id} name={name} role={roleLabels[member.role]} onClose={()=>setShowProfile(false)}/>}
  </div>;
}
function money(n:number|string|undefined){return "₹"+Number(n||0).toLocaleString("en-IN",{maximumFractionDigits:0})}
function Metric({label,value,hint,icon}:{label:string;value:string;hint:string;icon:string}){return <section className="metric-card"><div className="metric-top"><span>{label}</span><i>{icon}</i></div><strong>{value}</strong><small>{hint}</small></section>}
