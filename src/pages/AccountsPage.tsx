import {useCallback,useEffect,useState} from "react";
import type {FormEvent} from "react";
import {fieldflowApi} from "../lib/api";
import {downloadPdf} from "../lib/pdf";
import type {FieldflowRole} from "../lib/supabase";
type Payment={id:string;receipt_number:string;purpose:string;party_type:string;customer_id:string|null;staff_user_id:string|null;direction:string;payment_mode:string;amount:number;description:string;status:string;created_at:string;customer?:any};
type Customer={id:string;full_name:string;whatsapp_number:string};
type Staff={user_id:string;full_name:string;role:string;phone:string|null};
type Entry={line_id:string;journal_id:string;entry_date:string;reference:string;description:string;account_code:string;account_name:string;debit:number;credit:number;running_balance:number};
const money=(n:number)=>"₹"+Number(n||0).toLocaleString("en-IN",{maximumFractionDigits:2});
const purposes=[["order_payment","Customer order payment"],["jar_deposit","Customer jar deposit"],["staff_deposit","Staff cash deposit"],["supplier_payment","Supplier payment"],["expense","Operating expense"],["commission_accrual","Staff commission accrued"],["commission_paid","Staff commission paid"],["customer_refund","Customer deposit refund"]];

function downloadPaymentReceipt(p:Payment){
 downloadPdf({filename:"Aquanic-Receipt-"+p.receipt_number,title:"Payment Receipt",subtitle:p.receipt_number,lines:[
  "Receipt number: "+p.receipt_number,
  "Date: "+new Date(p.created_at).toLocaleString("en-IN"),
  "Party: "+(p.customer?.full_name||p.party_type),
  "Purpose: "+p.purpose.replaceAll("_"," "),
  "Payment mode: "+p.payment_mode.toUpperCase(),
  "Status: "+p.status.toUpperCase(),
  "Amount received: "+money(Number(p.amount||0)),
  "Description: "+(p.description||"-"),
  "",
  "This receipt reflects the current transaction status in Fieldflow."
 ]});
}
function downloadPartyLedger(ledgerKind:string,ledgerParty:string,ledger:Entry[]){
 const lines=[
  "Ledger type: "+(ledgerKind==="customer"?"Customer":"Delivery staff"),
  "Party: "+ledgerParty,
  "",
  "DATE | REFERENCE | DESCRIPTION | ACCOUNT | DEBIT | CREDIT | BALANCE",
  ...ledger.map(l=>[
   new Date(l.entry_date).toLocaleDateString("en-IN"),l.reference,l.description,l.account_code,
   money(Number(l.debit||0)),money(Number(l.credit||0)),money(Number(l.running_balance||0))
  ].join(" | ")),
  "",
  "Total debit: "+money(ledger.reduce((s,l)=>s+Number(l.debit||0),0)),
  "Total credit: "+money(ledger.reduce((s,l)=>s+Number(l.credit||0),0)),
  "Closing balance: "+money(Number(ledger[ledger.length-1]?.running_balance||0))
 ];
 downloadPdf({filename:"Aquanic-Ledger-Statement",title:"Account Ledger Statement",subtitle:"Fieldflow customer and staff accounts",lines});
}

export default function AccountsPage({role}:{role:FieldflowRole}){
 const [payments,setPayments]=useState<Payment[]>([]),[customers,setCustomers]=useState<Customer[]>([]),[staff,setStaff]=useState<Staff[]>([]),[ledger,setLedger]=useState<Entry[]>([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [purpose,setPurpose]=useState("order_payment"),[customerId,setCustomerId]=useState(""),[staffId,setStaffId]=useState(""),[amount,setAmount]=useState(""),[mode,setMode]=useState("cash"),[description,setDescription]=useState("");
 const [ledgerKind,setLedgerKind]=useState("customer"),[ledgerParty,setLedgerParty]=useState("");
 const canPost=["admin","manager","accountant"].includes(role);
 const refresh=useCallback(async()=>{setLoading(true);setError("");try{const [p,c,s]=await Promise.all([fieldflowApi<{payments:Payment[]}>("list-payments"),fieldflowApi<{customers:Customer[]}>("list-customers"),fieldflowApi<{staff:Staff[]}>("list-account-staff")]);setPayments(p.payments||[]);setCustomers(c.customers||[]);setStaff(s.staff||[])}catch(e){setError(e instanceof Error?e.message:"Could not load accounts")}finally{setLoading(false)}},[]);
 useEffect(()=>{void refresh()},[refresh]);
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError("");setNotice("");try{await fieldflowApi("record-payment",{purpose,customer_id:customerId||null,staff_user_id:staffId||null,amount:Number(amount),payment_mode:mode,description:description||purpose});setNotice(role==="delivery_staff"?"Collection submitted for admin settlement verification.":"Payment recorded and journal posted.");setAmount("");setDescription("");await refresh()}catch(e){setError(e instanceof Error?e.message:"Could not record payment")}finally{setBusy(false)}}
 async function verify(id:string){setBusy(true);setError("");try{await fieldflowApi("verify-payment",{payment_id:id});setNotice("Payment verified and accounting journal posted.");await refresh()}catch(e){setError(e instanceof Error?e.message:"Payment verification failed")}finally{setBusy(false)}}
 async function loadLedger(){if(!ledgerParty){setError("Choose a customer or enter a staff user ID");return}setBusy(true);setError("");try{const d=await fieldflowApi<{entries:Entry[]}>("list-ledger",{kind:ledgerKind,party_id:ledgerParty});setLedger(d.entries||[])}catch(e){setError(e instanceof Error?e.message:"Could not load ledger")}finally{setBusy(false)}}
 const due=ledger.filter(l=>l.account_code===(ledgerKind==="customer"?"ACCOUNTS_RECEIVABLE":"STAFF_CASH_CUSTODY")).reduce((s,l)=>s+Number(l.debit||0)-Number(l.credit||0),0);const otherBalance=ledger.filter(l=>l.account_code===(ledgerKind==="customer"?"JAR_DEPOSIT_LIABILITY":"STAFF_PAYABLE")).reduce((s,l)=>s+Number(l.credit||0)-Number(l.debit||0),0);
 const customerPurpose=["order_payment","jar_deposit","customer_refund"].includes(purpose),staffPurpose=["staff_deposit","commission_accrual","commission_paid"].includes(purpose);
 return <div className="module-page"><div className="module-toolbar"><div><h2>Accounts & T-account ledger</h2><p>Receipts, customer dues, staff collections, deposits and expenses.</p></div><button className="secondary" onClick={()=>void refresh()}>↻ Refresh</button></div>
 {error&&<div className="error inline-error">{error}</div>}{notice&&<div className="success-note">{notice}</div>}
 <div className="inventory-metrics"><Metric label="Payments recorded" value={payments.length}/><Metric label="Pending verification" value={payments.filter(p=>p.status==="pending").length}/><Metric label="Posted receipts" value={payments.filter(p=>p.status==="posted").length}/><Metric label="Ledger lines loaded" value={ledger.length}/></div>
 {role!=="delivery_staff"&&<section className="panel form-panel"><div className="panel-head"><div><h2>Record receipt / payment</h2><p>Every posted transaction creates a balanced journal entry.</p></div></div><form className="inline-form accounts-form" onSubmit={submit}><label>Transaction type<select value={purpose} onChange={e=>setPurpose(e.target.value)}>{purposes.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>{customerPurpose&&<label>Customer<select value={customerId} onChange={e=>setCustomerId(e.target.value)} required><option value="">Select customer</option>{customers.map(c=><option value={c.id} key={c.id}>{c.full_name||c.whatsapp_number} · {c.whatsapp_number}</option>)}</select></label>}{staffPurpose&&<label>Staff member<select value={staffId} onChange={e=>setStaffId(e.target.value)} required><option value="">Select staff</option>{staff.map(s=><option key={s.user_id} value={s.user_id}>{s.full_name} · {s.role.replaceAll("_"," ")}</option>)}</select></label>}<label>Amount (₹)<input type="number" min="0.01" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} required/></label><label>Payment mode<select value={mode} onChange={e=>setMode(e.target.value)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option><option value="card">Card</option><option value="other">Other</option></select></label><label className="wide-field">Description / reference<input value={description} onChange={e=>setDescription(e.target.value)} placeholder="Order payment, jar deposit, fuel expense…"/></label><button className="primary" disabled={busy}>{busy?"Saving…":"Record transaction"}</button></form></section>}
 <section className="panel"><div className="panel-head"><div><h2>Payment register</h2><p>Pending delivery collections must be verified before they enter the ledger.</p></div></div>{loading?<div className="empty-state">Loading payments…</div>:payments.length===0?<div className="empty-state">No payments recorded yet.</div>:<div className="table-wrap"><table className="data-table"><thead><tr><th>RECEIPT</th><th>DATE</th><th>PARTY / PURPOSE</th><th>MODE</th><th>AMOUNT</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>{payments.map(p=><tr key={p.id}><td><b>{p.receipt_number}</b></td><td>{new Date(p.created_at).toLocaleDateString("en-IN")}</td><td>{p.customer?.full_name||p.party_type}<small>{p.purpose.replaceAll("_"," ")} · {p.description}</small></td><td>{p.payment_mode.toUpperCase()}</td><td><b>{money(p.amount)}</b></td><td><span className={"status-pill "+(p.status==="posted"?"done":"pending")}>{p.status}</span></td><td><div className="toolbar-actions">{canPost&&p.status==="pending"?<button className="small-primary" disabled={busy} onClick={()=>void verify(p.id)}>Verify & post</button>:null}<button className="secondary" type="button" onClick={()=>downloadPaymentReceipt(p)}>PDF</button></div></td></tr>)}</tbody></table></div>}</section>
 <section className="panel"><div className="panel-head"><div><h2>Party T-account</h2><p>Debit and credit statement with a running balance.</p></div></div><div className="ledger-select-row"><label>Ledger type<select value={ledgerKind} onChange={e=>{setLedgerKind(e.target.value);setLedger([]);setLedgerParty("")}}><option value="customer">Customer ledger</option><option value="staff">Delivery staff ledger</option></select></label>{ledgerKind==="customer"?<label>Customer<select value={ledgerParty} onChange={e=>setLedgerParty(e.target.value)}><option value="">Select customer</option>{customers.map(c=><option key={c.id} value={c.id}>{c.full_name||c.whatsapp_number}</option>)}</select></label>:<label>Staff member<select value={ledgerParty} onChange={e=>setLedgerParty(e.target.value)}><option value="">Select staff</option>{staff.map(s=><option key={s.user_id} value={s.user_id}>{s.full_name}</option>)}</select></label>}<button className="primary" disabled={busy} onClick={()=>void loadLedger()}>Load ledger</button><button className="secondary" type="button" disabled={!ledger.length} onClick={()=>downloadPartyLedger(ledgerKind,ledgerParty,ledger)}>Download statement PDF</button></div>{ledger.length>0&&<><div className="ledger-balance"><span>{ledgerKind==="customer"?"Customer receivable":"Staff cash held"}</span><strong>{money(Math.abs(due))}</strong><span>{ledgerKind==="customer"?"Jar deposit held":"Commission payable"}: {money(Math.abs(otherBalance))}</span></div><div className="t-account"><div><div className="t-account-title">DEBIT · CHARGES / AMOUNTS DUE</div>{ledger.filter(l=>Number(l.debit)>0).map(l=><div className="t-account-line" key={l.line_id}><span>{l.description}<small>{l.reference}</small></span><b>{money(l.debit)}</b></div>)}<div className="t-account-total"><span>Total debit</span><b>{money(ledger.reduce((s,l)=>s+Number(l.debit||0),0))}</b></div></div><div><div className="t-account-title">CREDIT · RECEIPTS / SETTLEMENTS</div>{ledger.filter(l=>Number(l.credit)>0).map(l=><div className="t-account-line" key={l.line_id}><span>{l.description}<small>{l.reference}</small></span><b>{money(l.credit)}</b></div>)}<div className="t-account-total"><span>Total credit</span><b>{money(ledger.reduce((s,l)=>s+Number(l.credit||0),0))}</b></div></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>DATE</th><th>REFERENCE</th><th>DESCRIPTION</th><th>ACCOUNT</th><th>DEBIT</th><th>CREDIT</th><th>BALANCE</th></tr></thead><tbody>{ledger.map(l=><tr key={l.line_id}><td>{new Date(l.entry_date).toLocaleDateString("en-IN")}</td><td>{l.reference}</td><td>{l.description}</td><td>{l.account_code}</td><td>{l.debit?money(l.debit):"—"}</td><td>{l.credit?money(l.credit):"—"}</td><td><b>{money(l.running_balance)}</b></td></tr>)}</tbody></table></div></>}</section>
 </div>;
}
function Metric({label,value}:{label:string;value:number}){return <div className="metric-card"><div className="metric-top"><span>{label}</span><i>₹</i></div><strong>{value}</strong><small>Live account records</small></div>}
