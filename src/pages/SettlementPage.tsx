import {useCallback,useEffect,useMemo,useState} from "react";
import type {FormEvent} from "react";
import {fieldflowApi} from "../lib/api";
type JarItem={id:string;name:string;sku:string;unit_label:string;is_returnable:boolean};
type StaffBalance={item_id:string;condition:string;quantity_on_hand:number};
type Staff={user_id:string;full_name:string;phone:string|null;cash_expected:number;wallet_due:number;stock_by_item:StaffBalance[]};
type Settlement={id:string;settlement_ref:string;staff_user_id:string;cash_expected:number;cash_received:number;filled_returned:number;empty_returned:number;wallet_due_before:number;wallet_paid:number;status:string;created_at:string;settled_at:string|null;staff?:{full_name:string}};
type Summary={staff:Staff[];items:JarItem[]};
const money=(n:number)=>"₹"+Number(n||0).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
const qty=(n:number)=>Number(n||0).toLocaleString("en-IN");
export default function SettlementPage(){
 const [summary,setSummary]=useState<Summary>({staff:[],items:[]}),[history,setHistory]=useState<Settlement[]>([]);
 const [staffId,setStaffId]=useState(""),[itemId,setItemId]=useState(""),[cashReceived,setCashReceived]=useState(""),[filledReturned,setFilledReturned]=useState("0"),[emptyReturned,setEmptyReturned]=useState("0"),[walletPaid,setWalletPaid]=useState("0"),[note,setNote]=useState("");
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const refresh=useCallback(async()=>{
  setLoading(true);setError("");
  try{const [s,h]=await Promise.all([fieldflowApi<Summary>("get-staff-settlement-summary"),fieldflowApi<{settlements:Settlement[]}>("list-staff-settlements")]);setSummary(s);setHistory(h.settlements||[]);setStaffId(current=>s.staff.some(x=>x.user_id===current)?current:s.staff[0]?.user_id||"");setItemId(current=>s.items.some(x=>x.id===current)?current:s.items[0]?.id||"")}
  catch(e){setError(e instanceof Error?e.message:"Could not load EOD settlement workspace")}finally{setLoading(false)}
 },[]);
 useEffect(()=>{void refresh()},[refresh]);
 const staff=summary.staff.find(x=>x.user_id===staffId),selectedItem=summary.items.find(x=>x.id===itemId);
 const staffFilled=useMemo(()=>staff?.stock_by_item.filter(x=>x.item_id===itemId&&x.condition==="filled").reduce((n,x)=>n+Number(x.quantity_on_hand||0),0)||0,[staff,itemId]);
 const staffEmpty=useMemo(()=>staff?.stock_by_item.filter(x=>x.item_id===itemId&&x.condition==="empty").reduce((n,x)=>n+Number(x.quantity_on_hand||0),0)||0,[staff,itemId]);
 async function submit(e:FormEvent){
  e.preventDefault();if(!staff)return;
  const cash=Number(cashReceived||0),filled=Number(filledReturned||0),empty=Number(emptyReturned||0),wallet=Number(walletPaid||0);
  if(![cash,wallet].every(x=>Number.isFinite(x)&&x>=0)||![filled,empty].every(x=>Number.isInteger(x)&&x>=0)){setError("Enter valid cash, payout and whole-number jar quantities.");return}
  if(cash>staff.cash_expected||wallet>staff.wallet_due||filled>staffFilled||empty>staffEmpty){setError("One or more settlement values exceed the available cash, wallet or staff jar balance.");return}
  if(cash!==staff.cash_expected&&note.trim().length<3){setError("Add a note to explain the cash difference.");return}
  if((filled>0||empty>0)&&!itemId){setError("Choose the jar item being returned.");return}
  setBusy(true);setError("");setNotice("");
  try{const ref="EOD-"+crypto.randomUUID().slice(0,8).toUpperCase();const result=await fieldflowApi<any>("settle-staff-eod",{settlement_ref:ref,staff_user_id:staff.user_id,inventory_item_id:itemId,cash_received:cash,filled_returned:filled,empty_returned:empty,wallet_paid:wallet,note});setNotice("Settlement "+result.settlement_ref+" completed for "+staff.full_name+". Cash handover, jar returns and wallet payout have been recorded.");setCashReceived("");setFilledReturned("0");setEmptyReturned("0");setWalletPaid("0");setNote("");await refresh()}
  catch(e){setError(e instanceof Error?e.message:"Could not complete staff settlement")}finally{setBusy(false)}
 }
 return <div className="module-page settlement-page">
  <div className="module-toolbar"><div><span className="section-eyebrow">STAGE 04 · END-OF-DAY CLOSE</span><h2>Delivery staff settlement</h2><p>Reconcile cash, return depot stock and pay the delivery incentive wallet.</p></div><button className="secondary" onClick={()=>void refresh()}>↻ Refresh</button></div>
  {error&&<div className="error inline-error" role="alert">{error}</div>}{notice&&<div className="success-note" role="status">{notice}</div>}
  {loading?<div className="panel empty-state">Loading staff balances…</div>:summary.staff.length===0?<div className="panel empty-state">No active Delivery Boy accounts found. Add staff from Delivery Team first.</div>:<>
   <section className="panel settlement-select-panel"><label>Choose delivery boy<select value={staffId} onChange={e=>{setStaffId(e.target.value);setCashReceived("");setFilledReturned("0");setEmptyReturned("0");setWalletPaid("0")}}>{summary.staff.map(x=><option value={x.user_id} key={x.user_id}>{x.full_name}{x.phone?" · "+x.phone:""}</option>)}</select></label>
    {staff&&<div className="settlement-balance-grid"><div><small>Cash expected</small><b>{money(staff.cash_expected)}</b><span>Cash collected less prior handovers</span></div><div><small>Wallet payable</small><b>{money(staff.wallet_due)}</b><span>Unpaid floor incentives</span></div><div><small>Filled jars with staff</small><b>{qty(staffFilled)}</b><span>{selectedItem?.name||"Selected jar item"}</span></div><div><small>Empty jars with staff</small><b>{qty(staffEmpty)}</b><span>{selectedItem?.name||"Selected jar item"}</span></div></div>}
   </section>
   {staff&&<section className="panel"><div className="panel-head"><div><h2>Record end-of-day settlement</h2><p>Enter actual cash received, physical jar returns and optional wallet payout.</p></div><span className="tag">ADMIN ONLY</span></div>
    <form className="settlement-form" onSubmit={submit}>
     <label>Cash handed over (₹)<input type="number" min="0" max={staff.cash_expected} step="0.01" required value={cashReceived} onChange={e=>setCashReceived(e.target.value)} placeholder={String(staff.cash_expected)}/><small>Expected: {money(staff.cash_expected)}</small></label>
     <label>Incentive wallet payout (₹)<input type="number" min="0" max={staff.wallet_due} step="0.01" required value={walletPaid} onChange={e=>setWalletPaid(e.target.value)} placeholder="0.00"/><small>Available: {money(staff.wallet_due)}</small></label>
     <label>Jar item<select value={itemId} onChange={e=>setItemId(e.target.value)}>{summary.items.map(x=><option value={x.id} key={x.id}>{x.name} · {x.sku}</option>)}</select></label>
     <label>Filled jars returned<input type="number" min="0" max={staffFilled} step="1" required value={filledReturned} onChange={e=>setFilledReturned(e.target.value)}/><small>Staff balance: {qty(staffFilled)}</small></label>
     <label>Empty jars returned<input type="number" min="0" max={staffEmpty} step="1" required value={emptyReturned} onChange={e=>setEmptyReturned(e.target.value)}/><small>Staff balance: {qty(staffEmpty)}</small></label>
     <label className="settlement-note">Settlement note / cash difference<textarea rows={2} value={note} onChange={e=>setNote(e.target.value)} placeholder="Required if cash handed over differs from expected. Add any handover notes."/></label>
     <div className="settlement-summary"><div><span>Cash received</span><b>{money(Number(cashReceived||0))}</b></div><div><span>Wallet paid</span><b>{money(Number(walletPaid||0))}</b></div><div><span>Filled returned</span><b>{qty(Number(filledReturned||0))}</b></div><div><span>Empty returned</span><b>{qty(Number(emptyReturned||0))}</b></div></div>
     <button className="primary settlement-submit" disabled={busy}>{busy?"Posting settlement…":"Confirm EOD settlement →"}</button>
    </form>
   </section>}
  </>}
  <section className="panel"><div className="panel-head"><div><h2>Recent settlements</h2><p>Completed and failed end-of-day records.</p></div><span className="tag">{history.length} RECORDS</span></div>
   {history.length===0?<div className="empty-state">No EOD settlements recorded yet.</div>:<div className="table-wrap"><table className="data-table"><thead><tr><th>REFERENCE</th><th>DELIVERY BOY</th><th>DATE</th><th className="num">CASH</th><th className="num">WALLET PAYOUT</th><th>JAR RETURNS</th><th>STATUS</th></tr></thead><tbody>{history.map(x=><tr key={x.id}><td><b>{x.settlement_ref}</b></td><td>{x.staff?.full_name||"Delivery Boy"}</td><td>{new Date(x.created_at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"})}</td><td className="num">{money(x.cash_received)}</td><td className="num">{money(x.wallet_paid)}</td><td>{qty(x.filled_returned)} filled / {qty(x.empty_returned)} empty</td><td><span className={"status-pill "+(x.status==="settled"?"done":x.status==="failed"?"cancelled":"pending")}>{x.status}</span></td></tr>)}</tbody></table></div>}
  </section>
 </div>;
}
