import {useCallback,useEffect,useState} from "react";
import type {FormEvent} from "react";
import {fieldflowApi} from "../lib/api";
import {supabase} from "../lib/supabase";
type Order={id:string;order_number:string;status:string;total_amount:number;created_at:string;assigned_to:string|null;delivery_location_url:string|null;customer_phone_snapshot:string|null;customer:any;address:any;items:any[]};
type StockItem={id:string;name:string;sku:string};
type Balance={item_id:string;condition:string;location_type:string;location_id:string|null;quantity_on_hand:number};
const money=(n:number)=>"₹"+Number(n||0).toLocaleString("en-IN",{maximumFractionDigits:0});
const title=(s:string)=>s.replaceAll("_"," ").replace(/\b\w/g,x=>x.toUpperCase());
export default function DeliveryPage({userId,role}:{userId:string;role:string}){
 const [orders,setOrders]=useState<Order[]>([]),[items,setItems]=useState<StockItem[]>([]),[balances,setBalances]=useState<Balance[]>([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(""),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [view,setView]=useState<"active"|"history">("active"),[filter,setFilter]=useState<"all"|"to_start"|"on_way">("all");
 const [completion,setCompletion]=useState<string|null>(null),[empties,setEmpties]=useState("0"),[expectedEmptyJars,setExpectedEmptyJars]=useState(0),[jarDeposit,setJarDeposit]=useState("0"),[baseAmount,setBaseAmount]=useState(0),[amount,setAmount]=useState(""),[mode,setMode]=useState("cash"),[note,setNote]=useState("");
 const refresh=useCallback(async()=>{try{const [result,stock]=await Promise.all([fieldflowApi<{orders:Order[]}>("list-orders"),role==="delivery_staff"||role==="partner"?Promise.resolve(null):fieldflowApi<{items:StockItem[];balances:Balance[]}>("list-inventory")]);setOrders(result.orders||[]);setItems(stock?.items||[]);setBalances(stock?.balances||[]);setError("")}catch(e){setError(e instanceof Error?e.message:"Could not load delivery workspace")}finally{setLoading(false)}},[role]);
 useEffect(()=>{void refresh()},[refresh]);
 useEffect(()=>{const channel=supabase.channel("delivery-assignments-"+userId).on("postgres_changes",{event:"*",schema:"public",table:"aquanic_orders",filter:"assigned_to=eq."+userId},()=>{void refresh()}).subscribe();return()=>{void supabase.removeChannel(channel)}},[userId,refresh]);
 const activeOrders=orders.filter(o=>!["delivered","cancelled"].includes(o.status));
 const historyOrders=orders.filter(o=>o.status==="delivered");
 const visible=(view==="history"?historyOrders:activeOrders).filter(o=>filter==="all"||(filter==="to_start"&&["received","confirmed","preparing"].includes(o.status))||(filter==="on_way"&&o.status==="out_for_delivery"));
 async function start(order:Order){setBusy(order.id);setError("");setNotice("");try{await fieldflowApi("update-order",{order_id:order.id,status:"out_for_delivery"});setNotice(order.order_number+" is now on the way.");await refresh()}catch(e){setError(e instanceof Error?e.message:"Could not start delivery")}finally{setBusy("")}}
 async function openCompletion(order:Order){setBusy(order.id);setError("");try{const summary=await fieldflowApi<any>("get-delivery-summary",{order_id:order.id});const expected=Number(summary.expected_empty_jars||0),deposit=Number(summary.current_delivery_deposit||expected*150),base=Number(summary.base_total_amount??(Number(order.total_amount)-deposit));setExpectedEmptyJars(expected);setEmpties(String(summary.empty_jars_collected||0));setJarDeposit(String(deposit));setBaseAmount(base);setAmount(String(base+deposit));setMode("cash");setNote("");setCompletion(order.id)}catch(e){setError(e instanceof Error?e.message:"Could not load delivery details")}finally{setBusy("")}}
 async function complete(e:FormEvent,order:Order){e.preventDefault();setBusy(order.id);setError("");setNotice("");try{const result=await fieldflowApi<any>("complete-delivery",{order_id:order.id,empty_jars_collected:Number(empties||0),jar_deposit_adjustment:Number(jarDeposit||0),amount_collected:Number(amount||0),payment_mode:mode,delivery_note:note});setNotice(result.payment_status==="credit"?"Delivery completed. Payment marked on credit.":"Delivery completed successfully.");setCompletion(null);await refresh()}catch(e){setError(e instanceof Error?e.message:"Could not complete delivery")}finally{setBusy("")}}
 return <div className="module-page delivery-staff-page">
  <div className="delivery-view-head"><div><h2>{view==="active"?"My deliveries":"Delivery history"}</h2><p>New assignments appear automatically.</p></div><button className={view==="active"?"secondary":"primary"} onClick={()=>{setView(view==="active"?"history":"active");setFilter("all")}}>{view==="active"?"Delivery history":"Back to active deliveries"}</button></div>
  {error&&<div className="error inline-error">{error}</div>}{notice&&<div className="success-note">{notice}</div>}
  {role!=="delivery_staff"&&role!=="partner"&&<section className="panel"><div className="panel-head"><div><h2>Delivery stock</h2><p>Filled and empty containers currently assigned to delivery staff.</p></div></div><div className="delivery-stock-grid">{items.map(item=>{const filled=balances.filter(x=>x.item_id===item.id&&x.condition==="filled"&&x.location_type==="depot").reduce((n,x)=>n+x.quantity_on_hand,0),empty=balances.filter(x=>x.item_id===item.id&&x.condition==="empty"&&x.location_type==="depot").reduce((n,x)=>n+x.quantity_on_hand,0);return <div className="delivery-stock" key={item.id}><b>{item.name}</b><small>{item.sku}</small><div><strong>{filled}</strong><span>Filled</span><strong>{empty}</strong><span>Empty</span></div></div>})}</div></section>}
  {view==="active"&&<div className="delivery-filter-row">{([["all","All"],["to_start","To start"],["on_way","On the way"]] as const).map(([key,label])=><button key={key} className={filter===key?"selected":""} onClick={()=>setFilter(key)}>{label}<span>{key==="all"?activeOrders.length:key==="to_start"?activeOrders.filter(o=>["received","confirmed","preparing"].includes(o.status)).length:activeOrders.filter(o=>o.status==="out_for_delivery").length}</span></button>)}</div>}
  {loading?<div className="panel empty-state">Loading deliveries…</div>:visible.length===0?<div className="panel empty-state">{view==="history"?"No completed deliveries yet.":"No assigned deliveries. New assignments will appear here automatically."}</div>:visible.map(order=>{
   const address=order.address||{},customer=order.customer||{},phone=customer.whatsapp_number||order.customer_phone_snapshot||"";
   const addressText=[address.flat_number,address.building_name,address.street_address,address.area,address.city].filter(Boolean).join(", ")||"Address unavailable";
   const map=order.delivery_location_url||(address.latitude&&address.longitude?"https://www.google.com/maps?q="+address.latitude+","+address.longitude:"");
   return <section className="panel delivery-order delivery-staff-order" key={order.id}>
    <div className="delivery-order-top"><div><b>{order.order_number}</b><small>{new Date(order.created_at).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"})}</small></div><span className={"status-pill "+(order.status==="delivered"?"done":"pending")}>{title(order.status)}</span></div>
    <div className="delivery-staff-details">
     <div><small>NAME</small><b>{customer.full_name||"Customer"}</b></div><div><small>NO.</small><b>{phone||"Not available"}</b></div>
     <div><small>FLOOR</small><b>{address.floor_number??"—"}</b></div><div><small>LIFT AVAILABLE</small><b>{address.lift_available?"Yes":"No"}</b></div>
     <div className="delivery-staff-address"><small>ADDRESS</small><b>{addressText}</b></div>
     <div className="delivery-staff-links">{phone&&<a className="delivery-call-link" href={"tel:"+phone.replace(/[^+\d]/g,"")}>☎ Call</a>}{map&&<a className="delivery-map-link" href={map} target="_blank" rel="noreferrer">↗ Navigate</a>}</div>
    </div>
    <div className="delivery-items"><div>{(order.items||[]).map((item:any)=><span className="delivery-item-line" key={item.id}>{item.product_name_snapshot} × {item.quantity}</span>)}</div><b>Collect {money(order.total_amount)}</b></div>
    {view==="active"&&(["confirmed","preparing"].includes(order.status)?<div className="delivery-actions"><button className="primary" disabled={busy===order.id} onClick={()=>void start(order)}>{busy===order.id?"Updating…":"Start delivery"}</button></div>:order.status==="received"?<div className="notice">Waiting for order confirmation.</div>:order.status==="out_for_delivery"?<div className="delivery-actions"><button className="primary" disabled={busy===order.id} onClick={()=>void openCompletion(order)}>{busy===order.id?"Loading…":"Complete delivery"}</button></div>:null)}
    {completion===order.id&&<form className="delivery-complete-form" onSubmit={e=>void complete(e,order)}>
     <h3>Complete delivery</h3><div className="delivery-jar-summary"><div><small>EMPTY JARS EXPECTED</small><b>{expectedEmptyJars}</b></div><div><small>DEPOSIT</small><b>{money(Number(jarDeposit||0))}</b></div></div>
     <label>Empty jars collected<input type="number" min="0" step="1" max={expectedEmptyJars} value={empties} onChange={e=>{const next=Math.max(0,Math.min(expectedEmptyJars,Number(e.target.value||0)));const deposit=Math.max(0,expectedEmptyJars-next)*150;setEmpties(String(next));setJarDeposit(String(deposit));if(mode!=="credit")setAmount(String(baseAmount+deposit))}}/></label>
     <label>Amount collected (₹)<input type="number" min="0" step="0.01" value={amount} disabled={mode==="credit"} onChange={e=>setAmount(e.target.value)}/></label>
     <label>Payment mode<select value={mode} onChange={e=>{const next=e.target.value;setMode(next);setAmount(next==="credit"?"0":String(baseAmount+Number(jarDeposit||0)))}}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option><option value="other">Other</option><option value="credit">On credit</option></select></label>
     <label>Delivery note<input value={note} onChange={e=>setNote(e.target.value)} placeholder="Optional"/></label>
     <div className="delivery-form-actions"><button type="button" className="secondary" onClick={()=>setCompletion(null)}>Cancel</button><button className="primary" disabled={busy===order.id}>{busy===order.id?"Saving…":"Confirm delivered"}</button></div>
    </form>}
   </section>
  })}
 </div>;
}
