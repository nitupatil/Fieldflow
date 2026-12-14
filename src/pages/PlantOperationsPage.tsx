import {useCallback,useEffect,useMemo,useState} from "react";
import type {FormEvent} from "react";
import {fieldflowApi} from "../lib/api";
type Item={id:string;sku:string;name:string;unit_label:string;is_returnable:boolean;active:boolean};
type Balance={item_id:string;condition:string;location_type:string;location_id:string|null;quantity_on_hand:number};
type Batch={id:string;batch_number:string;batch_date:string;quantity_filled:number;washed_filled:boolean;cap_sealed:boolean;label_applied:boolean;created_at:string;item?:{name:string;sku:string}};
const qty=(n:number)=>Number(n||0).toLocaleString("en-IN");
export default function PlantOperationsPage(){
 const [items,setItems]=useState<Item[]>([]),[balances,setBalances]=useState<Balance[]>([]),[batches,setBatches]=useState<Batch[]>([]);
 const [itemId,setItemId]=useState(""),[quantity,setQuantity]=useState(""),[batchDate,setBatchDate]=useState(new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"}));
 const [washed,setWashed]=useState(false),[sealed,setSealed]=useState(false),[labeled,setLabeled]=useState(false);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const refresh=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const [stock,batchData]=await Promise.all([fieldflowApi<{items:Item[];balances:Balance[]}>("list-inventory"),fieldflowApi<{batches:Batch[]}>("list-plant-batches")]);
   const jars=(stock.items||[]).filter(x=>x.active&&x.is_returnable);
   setItems(jars);setBalances(stock.balances||[]);setBatches(batchData.batches||[]);
   setItemId(current=>jars.some(x=>x.id===current)?current:jars[0]?.id||"");
  }catch(e){setError(e instanceof Error?e.message:"Could not load plant operations")}
  finally{setLoading(false)}
 },[]);
 useEffect(()=>{void refresh()},[refresh]);
 const selected=items.find(x=>x.id===itemId);
 const stockFor=(condition:string,location:string)=>balances.filter(x=>x.item_id===itemId&&x.condition===condition&&x.location_type===location).reduce((s,x)=>s+Number(x.quantity_on_hand||0),0);
 const depotEmpty=useMemo(()=>stockFor("empty","depot"),[balances,itemId]);
 const depotFilled=useMemo(()=>stockFor("filled","depot"),[balances,itemId]);
 const totalDamaged=useMemo(()=>balances.filter(x=>x.item_id===itemId&&x.condition==="damaged").reduce((s,x)=>s+Number(x.quantity_on_hand||0),0),[balances,itemId]);\n const withStaff=useMemo(()=>stockFor("filled","staff")+stockFor("empty","staff"),[balances,itemId]);\n const withCustomers=useMemo(()=>stockFor("filled","customer")+stockFor("empty","customer"),[balances,itemId]);
 async function submit(e:FormEvent){
  e.preventDefault();const n=Number(quantity);
  if(!itemId||!Number.isInteger(n)||n<=0){setError("Choose a jar item and enter a whole-number batch quantity.");return}
  if(!washed||!sealed||!labeled){setError("Complete all three plant quality checks before posting the batch.");return}
  setBusy(true);setError("");setNotice("");
  try{
   const result=await fieldflowApi<{batch_number:string;quantity_filled:number}>("log-plant-batch",{inventory_item_id:itemId,quantity:n,batch_date:batchDate,washed_filled:washed,cap_sealed:sealed,label_applied:labeled});
   setNotice("Batch "+result.batch_number+" posted. "+qty(result.quantity_filled)+" jars moved from empty to ready stock.");
   setQuantity("");setWashed(false);setSealed(false);setLabeled(false);await refresh();
  }catch(e){setError(e instanceof Error?e.message:"Could not post fill batch")}
  finally{setBusy(false)}
 }
 return <div className="module-page plant-page">
  <div className="module-toolbar"><div><span className="section-eyebrow">STAGE 01 · PLANT OPERATIONS</span><h2>Fill, seal & label</h2><p>Record completed batches and move verified jars into ready-to-dispatch stock.</p></div><button className="secondary" onClick={()=>void refresh()}>↻ Refresh</button></div>
  {error&&<div className="error inline-error" role="alert">{error}</div>}{notice&&<div className="success-note" role="status">{notice}</div>}
  {loading?<div className="panel empty-state">Loading plant stock…</div>:!selected?<div className="panel empty-state">No returnable jar item is configured. Add a returnable jar in inventory first.</div>:<>
   <div className="plant-stock-grid">
    <section className="plant-stock-card"><span>Depot empty jars</span><strong>{qty(depotEmpty)}</strong><small>Available for filling</small></section>
    <section className="plant-stock-card ready"><span>Ready filled jars</span><strong>{qty(depotFilled)}</strong><small>Available for dispatch</small></section>
    <section className="plant-stock-card damaged"><span>Damaged jars</span><strong>{qty(totalDamaged)}</strong><small>Quarantined / unusable</small></section><section className="plant-stock-card"><span>With delivery staff</span><strong>{qty(withStaff)}</strong><small>Filled + empty in field</small></section><section className="plant-stock-card"><span>With customers</span><strong>{qty(withCustomers)}</strong><small>Reusable jar custody</small></section>
   </div>
   <section className="panel plant-batch-panel">
    <div className="panel-head"><div><span className="section-eyebrow">NEW PRODUCTION BATCH</span><h2>Log a fill & label batch</h2><p>Example: 50 × 20L jars. Stock changes only after the server confirms the batch.</p></div><span className="tag">ATOMIC STOCK POSTING</span></div>
    <form onSubmit={submit} className="plant-batch-form">
     <label>Jar / inventory item<select value={itemId} onChange={e=>setItemId(e.target.value)}>{items.map(x=><option value={x.id} key={x.id}>{x.name} · {x.sku}</option>)}</select></label>
     <label>Batch date<input type="date" required value={batchDate} onChange={e=>setBatchDate(e.target.value)}/></label>
     <label>Quantity filled<input type="number" min="1" max="10000" step="1" required value={quantity} onChange={e=>setQuantity(e.target.value)} placeholder="e.g. 50"/></label>
     <div className="plant-quality-checks"><div><b>Quality checklist</b><small>All checks are required before stock is posted.</small></div>
      <label><input type="checkbox" checked={washed} onChange={e=>setWashed(e.target.checked)}/> Washed & filled</label>
      <label><input type="checkbox" checked={sealed} onChange={e=>setSealed(e.target.checked)}/> Cap sealed</label>
      <label><input type="checkbox" checked={labeled} onChange={e=>setLabeled(e.target.checked)}/> Aquanic label applied</label>
     </div>
     <div className="plant-batch-preview"><span>Stock movement</span><b>{qty(Number(quantity)||0)} empty jars <i>→</i> {qty(Number(quantity)||0)} ready filled jars</b><small>Depot empty stock decreases and depot filled stock increases by the same quantity.</small></div>
     <button className="primary plant-submit" disabled={busy||!quantity||!(washed&&sealed&&labeled)}>{busy?"Posting batch…":"Confirm batch & update stock →"}</button>
    </form>
   </section>
   <section className="panel">
    <div className="panel-head"><div><h2>Recent plant batches</h2><p>Batch history with quality checks and stock-posting references.</p></div><span className="tag">{batches.length} RECENT</span></div>
    {batches.length===0?<div className="empty-state">No fill batches recorded yet.</div>:<div className="table-wrap"><table className="data-table"><thead><tr><th>BATCH</th><th>DATE</th><th>ITEM</th><th className="num">FILLED</th><th>QUALITY CHECKS</th></tr></thead><tbody>{batches.map(b=><tr key={b.id}><td><b>{b.batch_number}</b></td><td>{new Date(b.batch_date+"T00:00:00").toLocaleDateString("en-IN")}</td><td>{b.item?.name||"Jar"}</td><td className="num"><b>{qty(b.quantity_filled)}</b></td><td><span className="status-pill done">Washed</span> <span className="status-pill done">Sealed</span> <span className="status-pill done">Labelled</span></td></tr>)}</tbody></table></div>}
   </section>
  </>}
 </div>;
}
