import {useEffect,useState} from "react";
import {fieldflowApi} from "../lib/api";
type Month={month_start:string;total_income:number;total_expenses:number;net_profit:number;estimated_share:number};
type Data={share_percent:number;monthly:Month[];settlements:any[]};
const money=(v:number)=>"₹"+Number(v||0).toLocaleString("en-IN",{maximumFractionDigits:2});
const monthLabel=(v:string)=>new Date(v+"T00:00:00").toLocaleDateString("en-IN",{month:"long",year:"numeric"});
export default function PartnerDashboard(){
 const [data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState("");
 useEffect(()=>{fieldflowApi<Data>("partner-summary").then(setData).catch(e=>setError(e instanceof Error?e.message:"Could not load partner statement")).finally(()=>setLoading(false))},[]);
 const current=data?.monthly?.[0];
 const totalShare=(data?.monthly||[]).reduce((n,m)=>n+Number(m.estimated_share||0),0);
 return <div className="module-page partner-dashboard">
  <div className="module-toolbar"><div><h2>Partner statement</h2><p>Your ownership, business performance and estimated monthly share.</p></div><span className="tag">PERSONAL ACCOUNT</span></div>
  {error&&<div className="error inline-error">{error}</div>}
  {loading?<div className="panel empty-state">Loading your partner statement…</div>:<>
   <section className="metric-grid">
    <div className="metric-card"><div className="metric-top">Your ownership share</div><strong>{Number(data?.share_percent||0).toFixed(2)}%</strong><small>Current approved partner share</small></div>
    <div className="metric-card"><div className="metric-top">Current month income</div><strong>{money(Number(current?.total_income||0))}</strong><small>Posted business income</small></div>
    <div className="metric-card"><div className="metric-top">Current month expenses</div><strong>{money(Number(current?.total_expenses||0))}</strong><small>Posted business expenses</small></div>
    <div className="metric-card"><div className="metric-top">Estimated share this month</div><strong>{money(Number(current?.estimated_share||0))}</strong><small>Calculated from net profit × your share</small></div>
   </section>
   <section className="panel"><div className="panel-head"><div><h2>Monthly business performance</h2><p>All active partners share the same business figures; each account only displays its own percentage and estimated share.</p></div></div>
    <div className="table-wrap"><table className="data-table"><thead><tr><th>MONTH</th><th className="num">TOTAL INCOME</th><th className="num">EXPENSES</th><th className="num">NET PROFIT</th><th className="num">YOUR SHARE</th></tr></thead><tbody>{(data?.monthly||[]).map(m=><tr key={m.month_start}><td><b>{monthLabel(m.month_start)}</b></td><td className="num">{money(m.total_income)}</td><td className="num">{money(m.total_expenses)}</td><td className="num">{money(m.net_profit)}</td><td className="num"><b>{money(m.estimated_share)}</b></td></tr>)}</tbody></table>{!data?.monthly?.length&&<div className="empty-state">No posted income or expense entries for the selected period.</div>}</div>
   </section>
   <section className="panel"><div className="panel-head"><div><h2>Settlements</h2><p>Payments recorded against your partner share.</p></div></div>{!data?.settlements?.length?<div className="empty-state">No partner settlements recorded yet.</div>:<div className="table-wrap"><table className="data-table"><thead><tr><th>DATE</th><th>REFERENCE</th><th>MODE</th><th className="num">AMOUNT</th></tr></thead><tbody>{data.settlements.map(s=><tr key={s.id}><td>{s.settlement_date}</td><td>{s.reference||"—"}</td><td>{String(s.payment_mode).toUpperCase()}</td><td className="num">{money(s.amount)}</td></tr>)}</tbody></table></div>}</section>
   <p className="helper-text">Estimated share is not a confirmed payout. Final settlement requires administrator approval and a recorded payment.</p>
  </>}
 </div>;
}