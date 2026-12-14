import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { fieldflowApi } from "../lib/api";
import type { FieldflowRole } from "../lib/supabase";

type Item={id:string;sku:string;name:string;unit_label:string;category:string;is_returnable:boolean;reorder_level:number};
type Balance={item_id:string;condition:string;location_type:string;location_id:string|null;quantity_on_hand:number};
type Movement={id:string;reference:string;movement_type:string;status:string;staff_user_id:string|null;customer_id:string|null;note:string|null;created_at:string;proposed_entries:any[]};
type InventoryData={items:Item[];balances:Balance[];movements:Movement[]};
type Props={role:FieldflowRole;userId:string};

const moneyQty=(n:number)=>Number(n||0).toLocaleString("en-IN");
const label=(s:string)=>s.replaceAll("_"," ").replace(/\b\w/g,x=>x.toUpperCase());

export default function InventoryPage({role,userId}:Props){
 const [data,setData]=useState<InventoryData>({items:[],balances:[],movements:[]});
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [itemForm,setItemForm]=useState(false),[movementForm,setMovementForm]=useState<"opening"|"refill"|"delivery"|null>(null);
 const [itemName,setItemName]=useState(""),[sku,setSku]=useState(""),[unit,setUnit]=useState("jar");
 const [itemId,setItemId]=useState(""),[quantity,setQuantity]=useState(""),[emptyQty,setEmptyQty]=useState(""),[filledQty,setFilledQty]=useState(""),[customerId,setCustomerId]=useState("");
 const canManage=["admin","manager","inventory_manager"].includes(role);
 const canVerify=["admin","manager","inventory_manager"].includes(role);
 const refresh=useCallback(async()=>{
  setLoading(true);setError("");
  try{const result=await fieldflowApi<InventoryData>("list-inventory");setData(result)}
  catch(e){setError(e instanceof Error?e.message:"Could not load inventory")}
  finally{setLoading(false)}
 },[]);
 useEffect(()=>{void refresh()},[refresh]);

 const rows=useMemo(()=>data.items.map(item=>{
  const get=(condition:string,location:string)=>data.balances.filter(b=>b.item_id===item.id&&b.condition===condition&&b.location_type===location).reduce((s,b)=>s+b.quantity_on_hand,0);
  return {...item,empty:get("empty","depot"),filled:get("filled","depot"),customer:data.balances.filter(b=>b.item_id===item.id&&b.location_type==="customer").reduce((s,b)=>s+b.quantity_on_hand,0),staff:data.balances.filter(b=>b.item_id===item.id&&b.location_type==="staff").reduce((s,b)=>s+b.quantity_on_hand,0),refill:data.balances.filter(b=>b.item_id===item.id&&b.location_type==="refill").reduce((s,b)=>s+b.quantity_on_hand,0),damaged:data.balances.filter(b=>b.item_id===item.id&&b.condition==="damaged").reduce((s,b)=>s+b.quantity_on_hand,0),total:data.balances.filter(b=>b.item_id===item.id).reduce((s,b)=>s+b.quantity_on_hand,0)};
 }),[data]);
 const totals=useMemo(()=>rows.reduce((a,x)=>({empty:a.empty+x.empty,filled:a.filled+x.filled,customer:a.customer+x.customer,staff:a.staff+x.staff,refill:a.refill+x.refill}),{empty:0,filled:0,customer:0,staff:0,refill:0}),[rows]);

 async function addItem(e:FormEvent){e.preventDefault();setBusy(true);setError("");setNotice("");try{await fieldflowApi("create-inventory-item",{sku,name:itemName,unit_label:unit,category:"container",is_returnable:true,tracks_condition:true});setItemName("");setSku("");setItemForm(false);setNotice("Inventory item created. Enter opening stock to initialise its balances.");await refresh()}catch(e){setError(e instanceof Error?e.message:"Could not add item")}finally{setBusy(false)}}
 async function submitMovement(e:FormEvent){e.preventDefault();if(!itemId){setError("Select an inventory item");return}setBusy(true);setError("");setNotice("");
  try{
   const item=data.items.find(x=>x.id===itemId);if(!item)throw new Error("Inventory item not found");
   const entries:any[]=[];let movementType=movementForm||"opening",customer=customerId||null;
   const push=(condition:string,location_type:string,location_id:string|null,delta:number)=>{if(delta)entries.push({item_id:itemId,condition,location_type,location_id,quantity_delta:delta})};
   if(movementForm==="opening"){
    const eQty=Number(emptyQty||0),fQty=Number(filledQty||0);if(eQty<0||fQty<0||eQty+fQty<=0)throw new Error("Enter a positive opening quantity");
    push("empty","depot",null,eQty);push("filled","depot",null,fQty);movementType="opening";
   }else if(movementForm==="refill"){
    const q=Number(quantity||0);if(!Number.isInteger(q)||q<=0)throw new Error("Enter a valid refill quantity");
    const location=role==="delivery_staff"?"staff":"depot",locationId=role==="delivery_staff"?userId:null;
    push("empty",location,locationId,-q);push("filled",location,locationId,q);movementType="refill";
   }else if(movementForm==="delivery"){
    const delivered=Number(filledQty||0),collected=Number(emptyQty||0);if(delivered<0||collected<0||delivered+collected<=0||!customer)throw new Error("Choose a customer and enter delivered or collected quantity");
    const source=role==="delivery_staff"?"staff":"depot",sourceId=role==="delivery_staff"?userId:null;
    push("filled",source,sourceId,-delivered);push("filled","customer",customer,delivered);
    push("empty","customer",customer,-collected);push("empty",source,sourceId,collected);movementType="delivery";
   }
   await fieldflowApi("create-inventory-movement",{movement_type:movementType,entries,staff_user_id:userId,customer_id:customer,note:movementForm==="refill"?"Refill quantity recorded":movementForm==="delivery"?"Delivery and empty-container return recorded":"Opening stock count"});
   setNotice(role==="delivery_staff"?"Movement submitted for admin verification.":"Inventory movement posted successfully.");
   setMovementForm(null);setQuantity("");setEmptyQty("");setFilledQty("");setCustomerId("");await refresh();
  }catch(e){setError(e instanceof Error?e.message:"Could not save movement")}
  finally{setBusy(false)}
 }
 async function verify(id:string){setBusy(true);setError("");setNotice("");try{await fieldflowApi("verify-inventory-movement",{movement_id:id});setNotice("Movement verified and stock ledger updated.");await refresh()}catch(e){setError(e instanceof Error?e.message:"Verification failed")}finally{setBusy(false)}}
 return <div className="module-page">
  <div className="module-toolbar"><div><h2>Jar management</h2><p>Filled and empty jars, customer custody, staff custody and stock movements.</p></div><div className="toolbar-actions"><button className="secondary" onClick={()=>void refresh()}>↻ Refresh</button>{canManage&&<button className="primary" onClick={()=>setItemForm(v=>!v)}>＋ Add item</button>}</div></div>
  {error&&<div className="error inline-error">{error}</div>}{notice&&<div className="success-note">{notice}</div>}
  <div className="inventory-metrics"><Metric label="Empty at depot" value={totals.empty} icon="◯"/><Metric label="Filled at depot" value={totals.filled} icon="◉"/><Metric label="With customers" value={totals.customer} icon="♙"/><Metric label="With delivery staff" value={totals.staff} icon="⌁"/></div>
  {itemForm&&<section className="panel form-panel"><div className="panel-head"><div><h2>Add inventory item</h2><p>Reusable jars, bottles and other trackable stock.</p></div><button className="close-small" onClick={()=>setItemForm(false)}>×</button></div><form className="inline-form" onSubmit={addItem}><label>Item name<input required value={itemName} onChange={e=>setItemName(e.target.value)} placeholder="20L Premium Jar"/></label><label>SKU<input required value={sku} onChange={e=>setSku(e.target.value.toUpperCase())} placeholder="JAR-20L"/></label><label>Unit<select value={unit} onChange={e=>setUnit(e.target.value)}><option value="jar">Jar</option><option value="bottle">Bottle</option><option value="can">Can</option><option value="piece">Piece</option></select></label><button className="primary" disabled={busy}>{busy?"Saving…":"Save item"}</button></form></section>}
  <section className="panel"><div className="panel-head"><div><h2>Stock by item</h2><p>Empty and filled units are separated by their current holder.</p></div><span className="tag">{rows.length} ITEMS</span></div>
   {loading?<div className="empty-state">Loading inventory balances…</div>:rows.length===0?<div className="empty-state">No inventory items yet. Add your first item.</div>:<div className="table-wrap"><table className="data-table"><thead><tr><th>ITEM</th><th>EMPTY · DEPOT</th><th>FILLED · DEPOT</th><th>WITH CUSTOMERS</th><th>WITH STAFF</th><th>IN REFILL</th><th>DAMAGED</th><th>TOTAL TRACKED</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><b>{r.name}</b><small>{r.sku} · {r.unit_label}</small></td><td>{moneyQty(r.empty)}</td><td>{moneyQty(r.filled)}</td><td>{moneyQty(r.customer)}</td><td>{moneyQty(r.staff)}</td><td>{moneyQty(r.refill)}</td><td>{moneyQty(r.damaged)}</td><td><b>{moneyQty(r.total)}</b></td></tr>)}</tbody></table></div>}
  </section>
  <div className="inventory-actions-grid">
   {canManage&&<ActionCard icon="▦" title="Opening stock" text="Enter the physical empty and filled quantity when you start tracking an item." onClick={()=>setMovementForm("opening")}/>}
   <ActionCard icon="↻" title="Record refilling" text={role==="delivery_staff"?"Submit the quantity you refilled for admin verification.":"Convert empty jars into filled stock at the depot."} onClick={()=>setMovementForm("refill")}/>
   <ActionCard icon="⇄" title="Delivery & returns" text="Record filled containers delivered and empty containers collected from a customer." onClick={()=>setMovementForm("delivery")}/>
  </div>
  {movementForm&&<section className="panel form-panel"><div className="panel-head"><div><h2>{movementForm==="opening"?"Opening stock count":movementForm==="refill"?"Record refill":"Delivery and empty returns"}</h2><p>{role==="delivery_staff"?"Your submission will be queued for admin verification.":"This action creates an auditable inventory movement."}</p></div><button className="close-small" onClick={()=>setMovementForm(null)}>×</button></div>
   <form className="inline-form movement-form" onSubmit={submitMovement}>
    <label>Inventory item<select required value={itemId} onChange={e=>setItemId(e.target.value)}><option value="">Select item</option>{data.items.map(i=><option value={i.id} key={i.id}>{i.name} · {i.sku}</option>)}</select></label>
    {movementForm==="opening"?<><label>Opening empty quantity<input type="number" min="0" value={emptyQty} onChange={e=>setEmptyQty(e.target.value)}/></label><label>Opening filled quantity<input type="number" min="0" value={filledQty} onChange={e=>setFilledQty(e.target.value)}/></label></>:movementForm==="refill"?<label>Quantity refilled<input type="number" min="1" required value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>:<><label>Customer ID<input required value={customerId} onChange={e=>setCustomerId(e.target.value)} placeholder="Customer UUID"/></label><label>Filled delivered<input type="number" min="0" value={filledQty} onChange={e=>setFilledQty(e.target.value)}/></label><label>Empty collected<input type="number" min="0" value={emptyQty} onChange={e=>setEmptyQty(e.target.value)}/></label></>}
    <button className="primary" disabled={busy}>{busy?"Submitting…":role==="delivery_staff"?"Submit for verification":"Post movement"}</button>
   </form>
  </section>}
  <section className="panel"><div className="panel-head"><div><h2>Movement register</h2><p>Every stock change is recorded with a reference and verification status.</p></div></div>
   {loading?<div className="empty-state">Loading movements…</div>:data.movements.length===0?<div className="empty-state">No stock movements recorded yet. Start with a physical opening count.</div>:<div className="table-wrap"><table className="data-table"><thead><tr><th>REFERENCE</th><th>MOVEMENT</th><th>CREATED</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>{data.movements.map(m=><tr key={m.id}><td><b>{m.reference}</b><small>{m.note||"—"}</small></td><td>{label(m.movement_type)}</td><td>{new Date(m.created_at).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"})}</td><td><span className={"status-pill "+(m.status==="posted"?"done":"pending")}>{label(m.status)}</span></td><td>{canVerify&&m.status==="pending"?<button className="small-primary" disabled={busy} onClick={()=>void verify(m.id)}>Verify & post</button>:"—"}</td></tr>)}</tbody></table></div>}
  </section>
 </div>;
}
function Metric({label,value,icon}:{label:string;value:number;icon:string}){return <div className="metric-card"><div className="metric-top"><span>{label}</span><i>{icon}</i></div><strong>{moneyQty(value)}</strong><small>Live ledger balance</small></div>}
function ActionCard({icon,title,text,onClick}:{icon:string;title:string;text:string;onClick:()=>void}){return <button className="action-card" onClick={onClick}><span>{icon}</span><b>{title}</b><small>{text}</small><em>Open form →</em></button>}
