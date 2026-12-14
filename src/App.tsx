import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, roleLabels, type FieldflowRole } from "./lib/supabase";
import InventoryPage from "./pages/InventoryPage";
import PurchasesPage from "./pages/PurchasesPage";
import WhatsAppAutomationPage from "./pages/WhatsAppAutomationPage";
import OrdersPage from "./pages/OrdersPage";
import DeliveryPage from "./pages/DeliveryPage";
import AccountsPage from "./pages/AccountsPage";
import CustomersPage from "./pages/CustomersPage";
import TeamPage from "./pages/TeamPage";
import POSPage from "./pages/POSPage";
import SettingsPage from "./pages/SettingsPage";
import LeadsPage from "./pages/LeadsPage";

type Page = "dashboard"|"pos"|"orders"|"leads"|"customers"|"inventory"|"delivery"|"accounts"|"automation"|"team"|"settings"|"purchases";
type Member = { role: FieldflowRole; active: boolean; full_name?: string };
type AuthMode = "login"|"first-admin";

const nav: {id:Page;label:string;icon:string;group:string}[] = [
 {id:"dashboard",label:"Overview",icon:"◫",group:"WORKSPACE"},
 {id:"pos",label:"Add order",icon:"＋",group:"WORKSPACE"},
 {id:"orders",label:"Orders",icon:"▤",group:"WORKSPACE"},
 {id:"delivery",label:"Assignments",icon:"⌁",group:"OPERATIONS"},
 {id:"purchases",label:"Purchases",icon:"↙",group:"OPERATIONS"},
 {id:"inventory",label:"Jar management",icon:"▦",group:"OPERATIONS"},
 {id:"accounts",label:"Accounts & ledgers",icon:"₹",group:"FINANCE"},
 {id:"customers",label:"Customers",icon:"♙",group:"MORE"},
 {id:"leads",label:"Leads",icon:"◈",group:"MORE"},
 {id:"team",label:"Team & roles",icon:"♧",group:"MORE"},
 {id:"automation",label:"WhatsApp",icon:"◉",group:"MORE"},
 {id:"settings",label:"Settings",icon:"⚙",group:"MORE"}
];

export default function App(){
 const [session,setSession]=useState<Session|null>(null);
 const [member,setMember]=useState<Member|null>(null);
 const [page,setPageState]=useState<Page>(()=>{const requested=new URLSearchParams(window.location.search).get("page") as Page|null;const allowed:Page[]=["dashboard","pos","orders","leads","customers","delivery","inventory","accounts","team","automation","settings","purchases"];return requested&&allowed.includes(requested)?requested:"dashboard"});
 const [moreOpen,setMoreOpen]=useState(false);
 const setPage=(next:Page)=>{setPageState(next);const url=new URL(window.location.href);url.searchParams.set("page",next);window.history.replaceState({}, "", url.toString())};
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [mode,setMode]=useState<AuthMode>("login");
 const [email,setEmail]=useState("");
 const [password,setPassword]=useState("");
 const [fullName,setFullName]=useState("");
 const [bootstrapCode,setBootstrapCode]=useState("");
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [stats,setStats]=useState({orders:"—",customers:"—",products:"—",pending:"—",deliveries:"—",sales:"—",collections:"—",receivables:"—",expenses:"—",empty:"—",filled:"—",customerStock:"—"});
 const name=useMemo(()=>member?.full_name||session?.user.user_metadata?.full_name||session?.user.email?.split("@")[0]||"Team member",[member,session]);

 useEffect(()=>{
  supabase.auth.getSession().then(({data})=>{setSession(data.session);setLoading(false)});
  const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,next)=>setSession(next));
  return()=>subscription.unsubscribe();
 },[]);

 useEffect(()=>{
  if(!session){setMember(null);return}
  let live=true;
  (async()=>{
   const {data,error:readError}=await supabase.from("fieldflow_members").select("role,active,full_name").eq("user_id",session.user.id).maybeSingle();
   if(!live)return;
   if(readError){setError("Could not load your Fieldflow role. Please contact the administrator.");return}
   if(!data||!data.active){setMember(null);setError("This Supabase account is not yet assigned to an active Fieldflow role.");return}
   setMember(data as Member);setError("");
  })().catch(e=>{if(live)setError(e instanceof Error?e.message:"Could not load account")});
  return()=>{live=false};
 },[session]);

 useEffect(()=>{
  if(!session||!member)return;
  let live=true;
  supabase.functions.invoke("fieldflow-api",{body:{action:"dashboard"}}).then(({data,error})=>{
   if(!live)return;
   if(error||data?.error){setError(data?.error||error?.message||"Dashboard data is temporarily unavailable");return}
   const s=data.stats||{};
   setStats({orders:String(s.orders??"—"),customers:String(s.customers??"—"),products:String(s.products??"—"),pending:String(s.pending??"—"),deliveries:String(s.deliveries??"—"),sales:money(s.sales),collections:money(s.collections_today),receivables:money(s.receivables),expenses:money(s.expenses),empty:String(s.empty_stock??"—"),filled:String(s.filled_stock??"—"),customerStock:String(s.customer_stock??"—")});
  }).catch(e=>{if(live)setError(e instanceof Error?e.message:"Dashboard data unavailable")});
  return()=>{live=false};
 },[session,member]);

 async function handleLogin(e:FormEvent){
  e.preventDefault();setBusy(true);setError("");setNotice("");
  const {data,error:loginError}=await supabase.auth.signInWithPassword({email:email.trim(),password});
  if(loginError)setError(loginError.message);else setSession(data.session);
  setBusy(false);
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
    options:{data:{full_name:fullName.trim()}}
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

 if(loading)return <div className="boot"><div className="brand-mark">F</div><span>Loading Fieldflow…</span></div>;

 if(!session)return <main className="login-screen">
  <div className="login-brand"><div className="brand-mark">F</div><div><b>Fieldflow</b><small>AQUANIC OPERATIONS</small></div></div>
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

 if(!member)return <main className="login-screen">
  <div className="login-brand"><div className="brand-mark">F</div><div><b>Fieldflow</b><small>ACCESS CONTROL</small></div></div>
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
 const pageTitle=nav.find(x=>x.id===page)?.label||"Overview";
 return <div className="shell">
  <aside className="sidebar">
   <div className="side-brand"><div className="brand-mark">F</div><div><b>Fieldflow</b><small>AQUANIC OPERATIONS</small></div></div>
   <div className="org-switch"><span className="org-dot"/> Aquanic Water <span className="chevron">⌄</span></div>
   {["WORKSPACE","OPERATIONS","FINANCE","MORE"].map(group=><div className="nav-group" key={group}><div className="nav-label">{group==="MORE"?"MORE":group}</div>{group==="MORE"&&<button className="nav-item more-toggle" onClick={()=>setMoreOpen(v=>!v)}><span className="nav-icon">•••</span>{moreOpen?"Less":"More"}</button>}{(group!=="MORE"||moreOpen)&&nav.filter(n=>n.group===group&&(n.id!=="pos"||can(["manager","sales"]))&&(n.id!=="customers"||can(["manager","sales","delivery_manager","accountant","viewer"]))&&(n.id!=="leads"||can(["manager","sales","viewer"]))&&(n.id!=="accounts"||can(["accountant","manager"]))&&(n.id!=="purchases"||can(["manager","inventory_manager","accountant"]))&&(n.id!=="inventory"||can(["inventory_manager","manager","delivery_manager","delivery_staff","accountant","viewer"]))&&(n.id!=="purchases"||can(["manager","inventory_manager","accountant"]))&&(n.id!=="team"||can(["manager"]))&&(n.id!=="automation"||can(["manager"]))&&(n.id!=="settings"||can(["manager"]))).map(n=><button key={n.id} onClick={()=>setPage(n.id)} className={page===n.id?"nav-item active":"nav-item"}><span className="nav-icon">{n.icon}</span>{n.label}{n.id==="orders"&&stats.pending!=="—"&&stats.pending!=="0"&&<em>{stats.pending}</em>}</button>)}</div>)}
   <div className="side-bottom"><div className="user-mini"><div className="avatar">{name.slice(0,1).toUpperCase()}</div><div><b>{name}</b><small>{roleLabels[member.role]}</small></div><button title="Sign out" onClick={()=>supabase.auth.signOut()}>↪</button></div><div className="secure-note">● Secure Supabase session</div></div>
  </aside>
  <main className="main">
   <header className="topbar"><button className="mobile-brand" onClick={()=>setPage("dashboard")}><span className="brand-mark">F</span> Fieldflow</button><div className="breadcrumbs">Aquanic <span>/</span> {pageTitle}</div><div className="top-right"><span className="live-dot">● Live workspace</span><button className="icon-btn" title="Refresh" onClick={()=>location.reload()}>↻</button><div className="avatar">{name.slice(0,1).toUpperCase()}</div></div></header>
   <div className="content">
    <div className="page-head"><div><div className="eyebrow">AQUANIC · OPERATIONS PLATFORM</div><h1>{page==="dashboard"?"Good day, "+name.split(" ")[0]+".":pageTitle}</h1><p>{page==="dashboard"?"Your connected operations workspace.":"Manage "+pageTitle.toLowerCase()+" from one connected workspace."}</p></div>{page==="orders"&&can(["manager","sales"])&&<button className="primary" onClick={()=>setPage("pos")}>＋ Create order</button>}</div>
    {page==="pos"?<POSPage/>:page==="purchases"?<PurchasesPage role={member.role}/>:page==="leads"?<LeadsPage/>:page==="customers"?<CustomersPage/>:page==="team"?<TeamPage role={member.role}/>:page==="accounts"?<AccountsPage role={member.role}/>:page==="delivery"?<DeliveryPage role={member.role} userId={session.user.id}/>:page==="orders"?<OrdersPage role={member.role}/>:page==="automation"?<WhatsAppAutomationPage role={member.role}/>:page==="inventory"?<InventoryPage role={member.role} userId={session.user.id}/>:page==="settings"?<SettingsPage/>:page==="dashboard"?<><div className="metric-grid"><Metric label="Total orders" value={stats.orders} hint="All recorded orders" icon="▤"/><Metric label="Pending deliveries" value={stats.deliveries} hint="Assigned and awaiting delivery" icon="⇢"/><Metric label="Collections today" value={stats.collections} hint="Posted customer receipts" icon="₹"/><Metric label="Customer receivables" value={stats.receivables} hint="Outstanding customer balances" icon="◷"/><Metric label="Empty jars at depot" value={stats.empty} hint="Available returnable stock" icon="◯"/><Metric label="Filled jars at depot" value={stats.filled} hint="Ready-to-dispatch stock" icon="◉"/></div><div className="dashboard-grid"><section className="panel"><div className="panel-head"><div><h2>Business modules</h2><p>Choose an operational area to continue.</p></div><span className="tag">ROLE BASED</span></div><div className="module-grid">{nav.filter(n=>["pos","orders","delivery","purchases","inventory","accounts"].includes(n.id)&&(n.id!=="pos"||can(["manager","sales"]))&&(n.id!=="customers"||can(["manager","sales","delivery_manager","accountant","viewer"]))&&(n.id!=="accounts"||can(["accountant","manager"]))&&(n.id!=="inventory"||can(["inventory_manager","manager","delivery_manager","delivery_staff","accountant","viewer"]))&&(n.id!=="team"||can(["manager"]))&&(n.id!=="automation"||can(["manager"]))&&(n.id!=="settings"||can(["manager"]))).map(n=><button className="module-card" key={n.id} onClick={()=>setPage(n.id)}><span className="module-icon">{n.icon}</span><b>{n.label}</b><small>Open module <span>→</span></small></button>)}</div></section><section className="panel"><div className="panel-head"><div><h2>System status</h2><p>Connected services and readiness.</p></div></div><div className="status-row"><span>Supabase Auth</span><b className="ok">Connected</b></div><div className="status-row"><span>Customer & orders</span><b className="ok">Existing backend</b></div><div className="status-row"><span>Inventory ledger</span><b className="pending">In build</b></div><div className="status-row"><span>WhatsApp event automation</span><b className="pending">In build</b></div><div className="status-row"><span>Accounting ledger</span><b className="pending">In build</b></div><div className="callout">Existing Aquanic customer and order data is preserved. New modules will use verified stock and financial ledgers rather than sample balances.</div></section></div></>:<section className="panel module-placeholder"><div className="module-icon large">{nav.find(n=>n.id===page)?.icon}</div><h2>{pageTitle}</h2><p>This module is being connected to the Fieldflow v2 data model. Existing Supabase orders, customers and WhatsApp integrations are being retained.</p><div className="status-row"><span>Signed in as</span><b>{name}</b></div><div className="status-row"><span>Access role</span><b>{roleLabels[member.role]}</b></div><div className="callout">This module will activate after its secure API and data model are deployed. No sample figures are shown as live business data.</div></section>}
    <footer>Fieldflow ERP <span>·</span> Asia/Kolkata <span>·</span> INR <span>·</span> FY 2026–27</footer>
   </div>
  </main>
 </div>;
}
function money(n:number|string|undefined){return "₹"+Number(n||0).toLocaleString("en-IN",{maximumFractionDigits:0})}
function Metric({label,value,hint,icon}:{label:string;value:string;hint:string;icon:string}){return <section className="metric-card"><div className="metric-top"><span>{label}</span><i>{icon}</i></div><strong>{value}</strong><small>{hint}</small></section>}
