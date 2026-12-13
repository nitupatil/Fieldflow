import {useCallback,useEffect,useState} from "react";
import type {FieldflowRole} from "../lib/supabase";
import {fieldflowApi} from "../lib/api";
import {downloadInvoicePdf} from "../lib/pdf";
type Order={id:string;order_number:string;status:string;source:string;subtotal:number;delivery_fee:number;floor_handling_fee:number;coupon_discount:number;coupon_code:string|null;total_amount:number;jar_deposit_amount:number;payment_method:string;delivery_location_url:string|null;created_at:string;assigned_to:string|null;customer:any;address:any;items:any[]};
type Staff={user_id:string;full_name:string;phone:string|null;role:string};
const statuses=["received","confirmed","preparing","out_for_delivery","cancelled"];
const money=(n:number)=>"₹"+Number(n||0).toLocaleString("en-IN",{maximumFractionDigits:0});
const title=(s:string)=>s.replaceAll("_"," ").replace(/\b\w/g,x=>x.toUpperCase());

function downloadOrderInvoice(o:Order){
 const a=o.address||{},c=o.customer||{};
 const address=[a.flat_number,a.building_name,a.street_address,a.area,a.city].filter(Boolean).join(", ")||"Not recorded";
 const items=(o.items||[]).map(i=>{
  const quantity=Number(i.quantity||0),amount=Number(i.line_total||0);
  const rate=Number(i.unit_price??i.price??(quantity?amount/quantity:0));
  return {name:String(i.product_name_snapshot||i.product?.name||"Product"),detail:String(i.product?.size||i.variant_name||""),quantity,rate,amount};
 });
 const charges=[
  {label:"Delivery fee",amount:Number(o.delivery_fee||0),kind:"charge" as const},
  {label:"Floor handling charges",amount:Number(o.floor_handling_fee||0),kind:"charge" as const},
  {label:"Refundable jar deposit",amount:Number(o.jar_deposit_amount||0),kind:"charge" as const},
  ...(Number(o.coupon_discount||0)>0?[{label:"Coupon discount"+(o.coupon_code?" ("+o.coupon_code+")":""),amount:Number(o.coupon_discount||0),kind:"discount" as const}]:[])
 ].filter(x=>x.amount>0);
 downloadInvoicePdf({
  filename:"Aquanic-"+o.order_number,orderNumber:o.order_number,
  date:new Date(o.created_at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"}),
  status:title(o.status),customer:c.full_name||"Customer",phone:c.whatsapp_number||"Not recorded",address,
  floor:a.floor_number!=null?"Floor "+a.floor_number:"",
  lift:a.lift_available!=null?"Lift "+(a.lift_available?"Available":"Not available"):"",
  paymentMode:String(o.payment_method||"COD").toUpperCase(),items,subtotal:Number(o.subtotal||0),charges,total:Number(o.total_amount||0)
 });
}

export default function OrdersPage({role}:{role:FieldflowRole}){
 const [orders,setOrders]=useState<Order[]>([]),[staff,setStaff]=useState<Staff[]>([]),[filter,setFilter]=useState("all"),[search,setSearch]=useState(""),[loading,setLoading]=useState(true),[busy,setBusy]=useState(""),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const canAssign=["admin","manager","delivery_manager"].includes(role),canUpdate=["admin","manager","delivery_manager"].includes(role);
 const refresh=useCallback(async()=>{setLoading(true);setError("");try{const o=await fieldflowApi<{orders:Order[]}>("list-orders");setOrders(o.orders||[]);if(canAssign){const s=await fieldflowApi<{users:Staff[]}>("list-delivery-team");setStaff(s.users||[])}}catch(e){setError(e instanceof Error?e.message:"Could not load orders")}finally{setLoading(false)}},[canAssign]);
 useEffect(()=>{void refresh()},[refresh]);
 const statusCounts=orders.reduce<Record<string,number>>((acc,o)=>{acc[o.status]=(acc[o.status]||0)+1;return acc},{});
 const filtered=orders.filter(o=>(filter==="all"||o.status===filter)&&(!search||[o.order_number,o.customer?.full_name,o.customer?.whatsapp_number,o.address?.area].some(x=>String(x||"").toLowerCase().includes(search.toLowerCase()))));
 async function save(order:Order,card:HTMLDivElement){setBusy(order.id);setError("");setNotice("");try{const status=(card.querySelector(".order-status") as HTMLSelectElement)?.value||order.status;await fieldflowApi("update-order",{order_id:order.id,status});if(canAssign){const assigned=(card.querySelector(".order-assignee") as HTMLSelectElement)?.value||"";if(assigned!==String(order.assigned_to||""))await fieldflowApi("assign-order",{order_id:order.id,user_id:assigned})}setNotice("Order "+order.order_number+" updated. WhatsApp event queued where configured.");await refresh()}catch(e){setError(e instanceof Error?e.message:"Could not update order")}finally{setBusy("")}}
 return <div className="module-page"><div className="module-toolbar"><div><h2>Orders & dispatch</h2><p>Orders from WhatsApp and the Aquanic storefront.</p></div><button className="secondary" onClick={()=>void refresh()}>↻ Refresh</button></div>
 {error&&<div className="error inline-error">{error}</div>}{notice&&<div className="success-note">{notice}</div>}
 <div className="order-filters"><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search order, customer or area…"/><div className="filter-chips">{["all","received","confirmed","preparing","out_for_delivery","delivered","cancelled"].map(s=><button key={s} className={filter===s?"selected":""} onClick={()=>setFilter(s)}><span>{s==="all"?"All":title(s)}</span><b className="filter-count">{s==="all"?orders.length:(statusCounts[s]||0)}</b></button>)}</div></div>
 {loading?<div className="panel empty-state">Loading orders…</div>:filtered.length===0?<div className="panel empty-state">No orders found in this view.</div>:filtered.map(o=>{const address=o.address||{},customer=o.customer||{};const addressText=[address.flat_number,address.building_name,address.street_address,address.area,address.city].filter(Boolean).join(", ");const map=o.delivery_location_url||(address.latitude&&address.longitude?"https://www.google.com/maps?q="+address.latitude+","+address.longitude:"");return <div className="panel order-panel" key={o.id}><div className="order-panel-head"><div><b>{o.order_number}</b><small>{new Date(o.created_at).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"})} · {o.source||"storefront"}</small></div><span className={"status-pill "+(o.status==="delivered"?"done":"pending")}>{title(o.status)}</span></div><div className="order-detail-grid"><div><small>CUSTOMER</small><b>{customer.full_name||"Customer"}</b><span>{customer.whatsapp_number||"—"}</span>{customer.whatsapp_number&&<a href={"https://wa.me/"+String(customer.whatsapp_number).replace(/\D/g,"")} target="_blank" rel="noreferrer">Open WhatsApp ↗</a>}</div><div><small>DELIVERY ADDRESS</small><b>{addressText||"Address not available"}</b><span>Floor {address.floor_number??"—"} · Lift {address.lift_available?"Yes":"No"}</span>{map&&<a href={map} target="_blank" rel="noreferrer">Open map ↗</a>}</div><div><small>ORDER ITEMS</small>{(o.items||[]).map(i=><span className="order-item-image-line" key={i.id}>{i.product?.image_url&&<img src={i.product.image_url} alt={i.product_name_snapshot} onError={e=>{(e.currentTarget as HTMLImageElement).style.display="none";const f=e.currentTarget.parentElement?.querySelector(".order-item-image-placeholder") as HTMLElement|null;if(f)f.style.display="grid"}}/>}<span className="order-item-image-placeholder" style={{display:i.product?.image_url?"none":"grid"}}>💧</span><span>{i.product_name_snapshot} × {i.quantity} · {money(i.line_total)}</span></span>)}<div className="order-cost-breakdown"><span>Products {money(o.subtotal)}</span><span>Floor handling {money(o.floor_handling_fee||0)}</span><span>Jar deposit {money(o.jar_deposit_amount||0)}</span>{Number(o.coupon_discount||0)>0&&<span>Coupon −{money(o.coupon_discount)}</span>}</div><b className="order-grand-total">{money(o.total_amount)}</b></div></div><div className="order-control-row">{canUpdate&&<label>STATUS<select className="order-status" defaultValue={o.status} disabled={role==="delivery_staff"&&["received","confirmed","preparing","cancelled"].includes(o.status)}>{statuses.filter(s=>role!=="delivery_staff"||["out_for_delivery","delivered"].includes(s)).map(s=><option value={s} key={s}>{title(s)}</option>)}</select></label>}{canAssign&&<label>ASSIGN DELIVERY STAFF<select className="order-assignee" defaultValue={o.assigned_to||""}><option value="">Unassigned</option>{staff.map(s=><option key={s.user_id} value={s.user_id}>{s.full_name} · {s.role==="partner"?"Partner":"Delivery staff"}</option>)}</select></label>}{canUpdate&&<button className="small-primary" disabled={busy===o.id||o.status==="delivered"} onClick={e=>void save(o,(e.currentTarget.closest(".order-panel") as HTMLDivElement))}>{busy===o.id?"Saving…":"Save changes →"}</button>}<button type="button" className="secondary" onClick={()=>downloadOrderInvoice(o)}>Download invoice PDF</button></div></div>})}
 </div>;
}
