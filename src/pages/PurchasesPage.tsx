import {useCallback,useEffect,useState} from "react";
import type {FormEvent} from "react";
import {fieldflowApi} from "../lib/api";
import type {FieldflowRole} from "../lib/supabase";

type Item={id:string;sku:string;name:string;unit_label:string};
type Movement={id:string;reference:string;movement_type:string;status:string;note:string|null;created_at:string;proposed_entries:any[]};
const money=(n:number)=>"₹"+Number(n||0).toLocaleString("en-IN",{maximumFractionDigits:2});
const label=(s:string)=>s.replaceAll("_"," ").replace(/\b\w/g,x=>x.toUpperCase());

export default function PurchasesPage({role}:{role:FieldflowRole}){
 const [items,setItems]=useState<Item[]>([]),[movements,setMovements]=useState<Movement[]>([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [supplier,setSupplier]=useState(""),[itemId,setItemId]=useState(""),[condition,setCondition]=useState("filled"),[quantity,setQuantity]=useState(""),[unitCost,setUnitCost]=useState(""),[paymentStatus,setPaymentStatus]=useState("paid"),[paymentMode,setPaymentMode]=useState("cash"),[note,setNote]=useState("");
 const canManage=["admin","manager","inventory_manager"].includes(role);
 const refresh=useCallback(async()=>{setLoading(true);setError("");try{const d=await fieldflowApi<{items:Item[];movements:Movement[]}>("list-inventory");setItems(d.items||[]);setMovements((d.movements||[]).filter(m=>m.movement_type==="purchase"))}catch(e){setError(e instanceof Error?e.message:"Could not load purchases")}finally{setLoading(false)}},[]);
 useEffect(()=>{void refresh()},[refresh]);
 const total=Number(quantity||0)*Number(unitCost||0);
 async function submit(e:FormEvent){
  e.preventDefault();if(!canManage)return;setBusy(true);setError("");setNotice("");
  try{
   const item=items.find(x=>x.id===itemId);if(!item)throw new Error("Select an inventory item");
   const qty=Number(quantity),rate=Number(unitCost);
   if(!Number.isInteger(qty)||qty<=0)throw new Error("Enter a positive whole quantity");
   if(!Number.isFinite(rate)||rate<0)throw new Error("Enter a valid unit cost");
   const detail=["Supplier: "+(supplier.trim()||"Not specified"),"Quantity: "+qty+" "+item.unit_label,"Rate: "+money(rate),"Total: "+money(total),"Payment: "+paymentStatus+(paymentStatus==="paid"?" ("+paymentMode+")":""),note.trim()?"Note: "+note.trim():""].filter(Boolean).join(" | ");
   await fieldflowApi("create-inventory-movement",{movement_type:"purchase",note:detail,metadata:{supplier_name:supplier.trim()||null,unit_cost:rate,total_cost:total,payment_status:paymentStatus,payment_mode:paymentStatus==="paid"?paymentMode:null},entries:[{item_id:item.id,condition,location_type:"depot",location_id:null,quantity_delta:qty}]});
   setNotice("Purchase stock recorded. The jar inventory has been updated. Record/settle the supplier transaction in Accounts as applicable.");
   setSupplier("");setQuantity("");setUnitCost("");setNote("");await refresh();
  }catch(e){setError(e instanceof Error?e.message:"Could not record purchase")}finally{setBusy(false)}
 }
 return <div className="module-page">
  <div className="module-toolbar"><div><h2>Purchases</h2><p>Record incoming jars, bottles and stock received from suppliers.</p></div><button className="secondary" onClick={()=>void refresh()}>↻ Refresh</button></div>
  {error&&<div className="error inline-error">{error}</div>}{notice&&<div className="success-note">{notice}</div>}
  {!canManage&&<div className="callout">Your role can view purchase history but cannot record new purchases.</div>}
  {canManage&&<section className="panel form-panel"><div className="panel-head"><div><h2>Record a purchase</h2><p>Posting a purchase increases the selected depot stock and creates an audit record.</p></div></div>
   <form className="inline-form purchase-form" onSubmit={submit}>
    <label>Supplier name<input value={supplier} onChange={e=>setSupplier(e.target.value)} placeholder="Supplier / tanker operator"/></label>
    <label>Inventory item<select required value={itemId} onChange={e=>setItemId(e.target.value)}><option value="">Select item</option>{items.map(i=><option key={i.id} value={i.id}>{i.name} · {i.sku}</option>)}</select></label>
    <label>Stock condition<select value={condition} onChange={e=>setCondition(e.target.value)}><option value="filled">Filled</option><option value="empty">Empty</option></select></label>
    <label>Quantity<input required type="number" min="1" step="1" value={quantity} onChange={e=>setQuantity(e.target.value)} placeholder="0"/></label>
    <label>Cost per unit (₹)<input required type="number" min="0" step="0.01" value={unitCost} onChange={e=>setUnitCost(e.target.value)} placeholder="0.00"/></label>
    <label>Payment status<select value={paymentStatus} onChange={e=>setPaymentStatus(e.target.value)}><option value="paid">Paid</option><option value="credit">Credit / unpaid</option></select></label>
    {paymentStatus==="paid"&&<label>Paid through<select value={paymentMode} onChange={e=>setPaymentMode(e.target.value)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option><option value="other">Other</option></select></label>}
    <label className="wide-field">Notes<input value={note} onChange={e=>setNote(e.target.value)} placeholder="Invoice number, tanker details or other notes"/></label>
    <div className="purchase-total"><span>Purchase total</span><strong>{money(total)}</strong></div>
    <button className="primary" disabled={busy||!itemId}>{busy?"Saving purchase…":"＋ Record purchase"}</button>
   </form>
   <small className="helper-text">This records stock and purchase details. Supplier balances and actual payment settlement must be posted in Accounts; a credit purchase is not automatically posted as a supplier payable yet.</small>
  </section>}
  <section className="panel"><div className="panel-head"><div><h2>Purchase register</h2><p>Recent stock purchases recorded against depot inventory.</p></div><span className="tag">{movements.length} RECORDS</span></div>
   {loading?<div className="empty-state">Loading purchase history…</div>:movements.length===0?<div className="empty-state">No purchases recorded yet.</div>:<div className="table-wrap"><table className="data-table"><thead><tr><th>REFERENCE</th><th>DATE</th><th>SUPPLIER / DETAILS</th><th>STOCK ENTRY</th><th>STATUS</th></tr></thead><tbody>{movements.map(m=><tr key={m.id}><td><b>{m.reference}</b></td><td>{new Date(m.created_at).toLocaleDateString("en-IN")}</td><td>{m.note||"—"}</td><td>{(m.proposed_entries||[]).map((e:any)=>label(e.condition)+" +"+e.quantity_delta).join(", ")||"—"}</td><td><span className={"status-pill "+(m.status==="posted"?"done":"pending")}>{label(m.status)}</span></td></tr>)}</tbody></table></div>}
  </section>
 </div>;
}
