import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, roleLabels, type FieldflowRole } from "./lib/supabase";
import { fieldflowApi } from "./lib/api";
import OrdersPage from "./pages/OrdersPage";
import DeliveryPage from "./pages/DeliveryPage";
import AccountsPage from "./pages/AccountsPage";
import CustomersPage from "./pages/CustomersPage";
import TeamPage from "./pages/TeamPage";
import POSPage from "./pages/POSPage";
import SettingsPage from "./pages/SettingsPage";
import DeliveryProfilePanel from "./components/DeliveryProfilePanel";
import PlantOperationsPage from "./pages/PlantOperationsPage";
import SettlementPage from "./pages/SettlementPage";

type Page = "dashboard"|"pos"|"orders"|"customers"|"inventory"|"delivery"|"accounts"|"settlements"|"team"|"settings";
type Member = { role: FieldflowRole; active: boolean; full_name?: string; must_change_password?: boolean };
type AuthMode = "login"|"first-admin";

const nav: {id:Page;label:string;icon:string;group:string}[] = [
 {id:"dashboard",label:"Overview",icon:"⌂",group:"WORKSPACE"},
 {id:"pos",label:"New POS Order",icon:"＋",group:"WORKSPACE"},
 {id:"orders",label:"Orders & Dispatch",icon:"▤",group:"WORKSPACE"},
 {id:"customers",label:"Customers & Udhaar",icon:"♙",group:"WORKSPACE"},
 {id:"inventory",label:"Plant & Jars",icon:"◉",group:"OPERATIONS"},
 {id:"delivery",label:"Delivery Control",icon:"⇢",group:"OPERATIONS"},
 {id:"settlements",label:"EOD Settlement",icon:"⇄",group:"FINANCE"},
 {id:"accounts",label:"Accounts & Ledgers",icon:"₹",group:"FINANCE"},
 {id:"team",label:"Delivery Team",icon:"♧",group:"ADMIN"},
 {id:"settings",label:"Business Settings",icon:"⚙",group:"ADMIN"}
];

function pageAllowed(role:FieldflowRole,id:Page){
 return role==="admin"||id==="delivery";
}

export default function App(){
 const [session,setSession]=useState<Session|null>(null);
 const [member,setMember]=useState<Member|null>(null);
 const [page,setPageState]=useState<Page>(()=>{const requested=new URLSearchParams(window.location.search).get("page") as Page|null;const allowed:Page[]=["dashboard","pos","orders","customers","delivery","inventory","accounts","settlements","team","settings"];return requested&&allowed.includes(requested)?requested:"dashboard"});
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
   setMember({...data,role:data.role==="admin"?"admin":"delivery_staff"} as Member);setError("");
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
 const visibleNav=nav.filter(n=>canAccessPage(n.id));
 const pageTitle=nav.find(x=>x.id===page)?.label||"Overview";
 return <div className={member.role==="delivery_staff"?"shell delivery-shell":"shell"}>
  <aside className={mobileNavOpen?"sidebar mobile-open":"sidebar"}>
   <div className="side-brand"><img className="aquanic-brand-logo" src="./aquanic-logo.svg" alt="Aquanic" /><div><b>Fieldflow</b><small>AQUANIC OPERATIONS</small></div></div>
   <div className="org-switch"><span className="org-dot"/> Aquanic Water <span className="chevron">⌄</span></div>
   {["WORKSPACE","OPERATIONS","FINANCE","ADMIN"].filter(group=>visibleNav.some(n=>n.group===group)).map(group=><div className="nav-group" key={group}><div className="nav-label">{group}</div>{visibleNav.filter(n=>n.group===group).map(n=><button key={n.id} onClick={()=>{setPage(n.id);setMobileNavOpen(false)}} className={page===n.id?"nav-item active":"nav-item"}><span className="nav-icon">{n.icon}</span>{n.label}{n.id==="orders"&&stats.pending!=="—"&&stats.pending!=="0"&&<em>{stats.pending}</em>}</button>)}</div>)}
   <div className="side-bottom"><div className="user-mini"><div className="avatar">{name.slice(0,1).toUpperCase()}</div><div><b>{name}</b><small>{roleLabels[member.role]}</small></div><button title="Sign out" onClick={()=>supabase.auth.signOut()}>↪</button></div><div className="secure-note">● Secure Supabase session</div></div>
  </aside>
  <main className="main">
   <header className="topbar"><button className="mobile-menu-toggle" aria-label="Open navigation" onClick={()=>setMobileNavOpen(v=>!v)}>☰</button><button className="mobile-brand" onClick={()=>setPage("dashboard")}><img className="mobile-aquanic-logo" src="./aquanic-logo.svg" alt="Aquanic" /> Fieldflow</button><div className="breadcrumbs">Aquanic <span>/</span> {pageTitle}</div><div className="top-right"><span className="live-dot">● Live workspace</span><button className="icon-btn" title="Refresh" onClick={()=>location.reload()}>↻</button>{(member.role==="delivery_staff")?<button className="avatar profile-avatar" title="Profile & statement" aria-label="Open profile and statement" onClick={()=>setShowProfile(true)}>{name.slice(0,1).toUpperCase()}</button>:<div className="avatar">{name.slice(0,1).toUpperCase()}</div>}</div></header>
   <div className="content">
    <div className="page-head"><div><div className="eyebrow">AQUANIC · OPERATIONS PLATFORM</div><h1>{page==="dashboard"?"Good day, "+name.split(" ")[0]+".":pageTitle}</h1><p>{page==="dashboard"?"Your connected operations workspace.":"Manage "+pageTitle.toLowerCase()+" from one connected workspace."}</p></div>{page==="orders"&&can(["admin"])&&<button className="primary" onClick={()=>setPage("pos")}>＋ Create order</button>}</div>
    {page==="pos"?<POSPage role={member.role}/>:page==="customers"?<CustomersPage/>:page==="team"?<TeamPage role={member.role} userId={session.user.id}/>:page==="settlements"?<SettlementPage/>:page==="accounts"?<AccountsPage role={member.role}/>:page==="delivery"?<DeliveryPage userId={session.user.id} role={member.role}/>:page==="orders"?<OrdersPage role={member.role}/>:page==="inventory"?<PlantOperationsPage/>:page==="settings"?<SettingsPage role={member.role}/>:page==="dashboard"?<div className="v2-dashboard">
     <section className="v2-welcome"><div><span className="section-eyebrow">AQUANIC OPERATIONS · TODAY</span><h2>Good day, {name.split(" ")[0]}.</h2><p>Run orders, plant stock and deliveries from one clear operations desk.</p><div className="v2-welcome-actions"><button className="primary" onClick={()=>setPage("pos")}>＋ Create POS order</button><button className="secondary" onClick={()=>setPage("inventory")}>Log fill batch</button></div></div><div className="v2-watermark">A<span>Q</span></div></section>
     <div className="v2-section-heading"><div><span className="section-eyebrow">LIVE BUSINESS SNAPSHOT</span><h2>Today's operations</h2></div><button className="secondary" onClick={()=>location.reload()}>↻ Refresh data</button></div>
     <div className="v2-kpi-grid"><Metric label="Total orders" value={stats.orders} hint="All recorded orders" icon="▤"/><Metric label="Pending orders" value={stats.pending} hint="Awaiting dispatch" icon="◷"/><Metric label="Deliveries in progress" value={stats.deliveries} hint="Assigned / on the way" icon="⇢"/><Metric label="Collections today" value={stats.collections} hint="Cash and UPI recorded" icon="₹"/><Metric label="Customer receivables" value={stats.receivables} hint="Outstanding udhaar" icon="◌"/><Metric label="Sales value" value={stats.sales} hint="Recorded business sales" icon="↗"/><Metric label="Depot empty jars" value={stats.empty} hint="Available to refill" icon="◯"/><Metric label="Ready filled jars" value={stats.filled} hint="Available for dispatch" icon="◉"/><Metric label="Jars with customers" value={stats.customerStock} hint="Reusable jar custody" icon="♙"/></div>
     <div className="v2-section-heading"><div><span className="section-eyebrow">DAILY WORKFLOW</span><h2>Quick access</h2></div></div>
     <div className="v2-quick-grid"><button onClick={()=>setPage("pos")}><i>＋</i><b>New POS order</b><small>Create a walk-in or phone order</small><span>Open POS →</span></button><button onClick={()=>setPage("inventory")}><i>◉</i><b>Plant & jar stock</b><small>Fill, seal, label and reconcile jars</small><span>Open plant →</span></button><button onClick={()=>setPage("orders")}><i>▤</i><b>Orders & dispatch</b><small>Assign deliveries and track status</small><span>Open orders →</span></button><button onClick={()=>setPage("customers")}><i>♙</i><b>Customers & udhaar</b><small>Customer details, jar custody and dues</small><span>Open customers →</span></button><button onClick={()=>setPage("accounts")}><i>₹</i><b>Accounts & settlement</b><small>Collections, staff ledger and payouts</small><span>Open accounts →</span></button><button onClick={()=>setPage("team")}><i>♧</i><b>Delivery team</b><small>Invite and manage delivery boys</small><span>Open team →</span></button></div>
    </div>:<section className="panel module-placeholder"><div className="module-icon large">{nav.find(n=>n.id===page)?.icon}</div><h2>{pageTitle}</h2><p>This module is being connected to the Fieldflow v2 data model. Existing Supabase orders, customers and WhatsApp integrations are being retained.</p><div className="status-row"><span>Signed in as</span><b>{name}</b></div><div className="status-row"><span>Access role</span><b>{roleLabels[member.role]}</b></div><div className="callout">This module will activate after its secure API and data model are deployed. No sample figures are shown as live business data.</div></section>}
    <footer>Fieldflow ERP <span>·</span> Asia/Kolkata <span>·</span> INR <span>·</span> FY 2026–27</footer>
   </div>
  </main>
 {showProfile&&member.role==="delivery_staff"&&<DeliveryProfilePanel userId={session.user.id} name={name} role={roleLabels[member.role]} onClose={()=>setShowProfile(false)}/>}
  </div>;
}
function money(n:number|string|undefined){return "₹"+Number(n||0).toLocaleString("en-IN",{maximumFractionDigits:0})}
function Metric({label,value,hint,icon}:{label:string;value:string;hint:string;icon:string}){return <section className="metric-card"><div className="metric-top"><span>{label}</span><i>{icon}</i></div><strong>{value}</strong><small>{hint}</small></section>}
