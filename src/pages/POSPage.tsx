import {useCallback,useEffect,useState} from "react";
import type {FormEvent} from "react";
import {fieldflowApi} from "../lib/api";
import {supabase,type FieldflowRole} from "../lib/supabase";
type Product={id:string;sku:string;name:string;size_ltr:number;ground_price:number;first_floor_price:number;extra_floor_fee:number;above_ground_lift_price:number;no_lift_above_first_floor_fee:number;image_url:string|null};
type Cart=Record<string,number>;
const money=(n:number)=>"₹"+Number(n||0).toLocaleString("en-IN",{maximumFractionDigits:2});
function coordinatesFromLink(value:string):[number,number]|null{
 const patterns=[/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,/[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d+)[,%2C+ ]+(-?\d{1,3}\.\d+)/i];
 for(const p of patterns){const m=value.match(p);if(m){const lat=Number(m[1]),lon=Number(m[2]);if(lat>=-90&&lat<=90&&lon>=-180&&lon<=180)return [lat,lon]}}
 return null;
}
export default function POSPage({role}:{role:FieldflowRole}){
 const [products,setProducts]=useState<Product[]>([]),[cart,setCart]=useState<Cart>({});
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[mirroring,setMirroring]=useState(false),[uploadingProduct,setUploadingProduct]=useState(""),[error,setError]=useState(""),[success,setSuccess]=useState<any>(null);
 const [name,setName]=useState(""),[phone,setPhone]=useState(""),[address,setAddress]=useState(""),[floor,setFloor]=useState("0"),[lift,setLift]=useState(false),[lat,setLat]=useState(""),[lon,setLon]=useState(""),[locationLink,setLocationLink]=useState("");
 const [couponCode,setCouponCode]=useState(""),[couponApplied,setCouponApplied]=useState<{code:string;discount:number;name:string}|null>(null),[couponError,setCouponError]=useState("");
 const [showAddressModal,setShowAddressModal]=useState(false),[showBillModal,setShowBillModal]=useState(false);
 const refresh=useCallback(async()=>{setLoading(true);setError("");try{const p=await fieldflowApi<{products:Product[]}>("list-products");setProducts(p.products||[])}catch(e){setError(e instanceof Error?e.message:"Could not load POS catalogue")}finally{setLoading(false)}},[]);
 useEffect(()=>{void refresh()},[refresh]);
 const floorNum=Math.max(0,Number(floor)||0);
 const cartLines=products.filter(p=>(cart[p.sku]||0)>0).map(p=>{
  const qty=cart[p.sku];let unitPrice=Number(p.ground_price),floorFee=0;
  if(p.size_ltr===20){
   if(floorNum===0)unitPrice=Number(p.ground_price);
   else if(lift)unitPrice=Number(p.above_ground_lift_price);
   else if(floorNum===1)unitPrice=Number(p.first_floor_price);
   else{unitPrice=Number(p.first_floor_price);floorFee=(floorNum-1)*Number(p.extra_floor_fee||5)*qty}
  }else if(floorNum>1&&!lift){floorFee=(floorNum-1)*Number(p.extra_floor_fee||5)*qty}
  return {...p,qty,unitPrice,lineTotal:unitPrice*qty,floorFee};
 });
 const subtotal=cartLines.reduce((s,p)=>s+p.lineTotal,0),floorHandling=cartLines.reduce((s,p)=>s+p.floorFee,0);
 const total20LQty=cartLines.filter(p=>p.size_ltr===20).reduce((s,p)=>s+p.qty,0);
 const expectedJars=0;
 const deposit=total20LQty*150;
 const discount=couponApplied?.discount||0,total=Math.max(0,subtotal+floorHandling+deposit-discount);
  async function uploadProductImage(product:Product,file:File){if(!file.type.startsWith("image/")||file.size>5*1024*1024){setError("Choose a JPG, PNG or WebP image under 5 MB.");return}setUploadingProduct(product.id);setError("");try{const ext=file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg";const path="products/"+product.sku.toLowerCase()+"-"+Date.now()+"."+ext;const {data,error:uploadError}=await supabase.storage.from("product-images").upload(path,file,{upsert:true,contentType:file.type,cacheControl:"31536000"});if(uploadError)throw uploadError;const url=supabase.storage.from("product-images").getPublicUrl(data.path).data.publicUrl;await fieldflowApi("update-product-image",{product_id:product.id,image_url:url});setProducts(current=>current.map(p=>p.id===product.id?{...p,image_url:url}:p));setSuccess({order_number:"Product image saved",total_amount:0,coupon_discount:0})}catch(e){setError(e instanceof Error?e.message:"Could not upload product image")}finally{setUploadingProduct("")}}
 async function mirrorImages(){setMirroring(true);setError("");try{const result=await fieldflowApi<any>("mirror-product-images");const failed=(result.results||[]).filter((x:any)=>x.status==="failed");if(failed.length)setError("Some images could not be copied: "+failed.map((x:any)=>x.sku+": "+x.reason).join("; "));else setSuccess({order_number:"Product images",total_amount:0,coupon_discount:0});await refresh()}catch(e){setError(e instanceof Error?e.message:"Could not store product images in Supabase")}finally{setMirroring(false)}}
 function change(sku:string,delta:number){setCart(v=>({...v,[sku]:Math.max(0,Math.min(50,(v[sku]||0)+delta))}));setCouponApplied(null);setCouponError("")}
 async function resolveLocation():Promise<[number,number]>{
  setError("");if(!locationLink.trim())throw new Error("Paste the Google Maps location link.");
  const direct=coordinatesFromLink(locationLink);
  if(direct){setLat(String(direct[0]));setLon(String(direct[1]));return direct}
  const result=await fieldflowApi<any>("resolve-map-link",{url:locationLink});
  const coords:[number,number]=[Number(result.latitude),Number(result.longitude)];
  if(!Number.isFinite(coords[0])||!Number.isFinite(coords[1]))throw new Error("Could not read coordinates from this Google Maps link.");
  setLat(String(coords[0]));setLon(String(coords[1]));setLocationLink(result.resolved_url||locationLink);return coords;
 }
 async function applyCoupon(){setCouponError("");setCouponApplied(null);if(!couponCode.trim())return setCouponError("Enter a coupon code.");if(!cartLines.length)return setCouponError("Add products before applying a coupon.");try{const result=await fieldflowApi<any>("validate-coupon",{code:couponCode,order_value:subtotal+floorHandling,customer_id:null});setCouponApplied({code:result.code,discount:Number(result.discount||0),name:result.name});setCouponError("")}catch(e){setCouponError(e instanceof Error?e.message:"Coupon could not be applied")}}
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError("");setSuccess(null);try{
   if(!cartLines.length)throw new Error("Add at least one product to the order");
   if(name.trim().length<2)throw new Error("Enter the customer name.");
   if(phone.replace(/\D/g,"").length<10)throw new Error("Enter a valid mobile number.");
   if(address.trim().length<3)throw new Error("Enter the delivery address.");
   const coords:[number,number]=lat&&lon?[Number(lat),Number(lon)]:await resolveLocation();
   const payload={customer_id:null,address_id:null,address_label:"Delivery address",whatsapp_number:phone,full_name:name,floor_number:floorNum,lift_available:lift,latitude:coords[0],longitude:coords[1],flat_number:"",building_name:address.trim().slice(0,120),street_address:address.trim().slice(0,500),area:"",landmark:"",city:"Pune",state:"Maharashtra",delivery_instructions:"",has_20l_jar:false,empty_jars_expected:0,coupon_code:couponApplied?.code||"",source:"pos",items:cartLines.map(p=>({sku:p.sku,quantity:p.qty})),delivery_location_url:locationLink||"https://www.google.com/maps?q="+coords[0]+","+coords[1],delivery_time_preference:"Anytime"};
   const result=await fieldflowApi<any>("create-order",{payload});setSuccess(result);setCart({});setCouponCode("");setCouponApplied(null);setCouponError("");setName("");setPhone("");setAddress("");setFloor("0");setLift(false);setLat("");setLon("");setLocationLink("");
  }catch(e){setError(e instanceof Error?e.message:"Could not create order")}finally{setBusy(false)}}
 return <div className="module-page pos-page">
  <div className="module-toolbar"><div><h2>Point of sale</h2><p>Select products first, then add the delivery address and review the live bill.</p></div><div className="toolbar-actions">{(role==="admin"||role==="manager")&&<button className="secondary" onClick={()=>void mirrorImages()} disabled={mirroring}>{mirroring?"Storing images…":"Store product images in Supabase"}</button>}<button className="secondary" onClick={()=>void refresh()}>↻ Refresh products</button></div></div>
  {error&&<div className="error inline-error">{error}</div>}{success&&<div className="success-note">Order {success.order_number} created · Total {money(success.total_amount)} · {success.coupon_discount?"Coupon saved "+money(success.coupon_discount)+" · ":""}Order is ready for confirmation.</div>}
  <form onSubmit={submit} className="pos-flow-form">
   <section className="panel pos-catalogue-panel">
    <div className="panel-head"><div><span className="pos-step-kicker">STEP 1 · BUILD YOUR ORDER</span><h2>Choose products</h2><p>Tap a product to add it. Adjust quantities with + and −. Product photos are shown in full.</p></div><span className="tag">{products.length} PRODUCTS</span></div>
    {loading?<div className="empty-state">Loading products…</div>:<div className="pos-product-grid">{products.map(p=><article className={"pos-product pos-product-large "+((cart[p.sku]||0)>0?"in-cart":"")} key={p.id}>
     <div className="pos-product-photo">{p.image_url&&<img src={p.image_url} alt={p.name} loading="lazy" onError={e=>{(e.currentTarget as HTMLImageElement).style.display="none";const fallback=e.currentTarget.parentElement?.querySelector(".pos-product-image-fallback") as HTMLElement|null;if(fallback)fallback.style.display="grid"}}/>}<span className="pos-product-image-fallback" style={{display:p.image_url?"none":"grid"}}>💧</span>{(cart[p.sku]||0)>0&&<span className="pos-selected-count">{cart[p.sku]} selected</span>}</div>
     <div className="pos-product-info"><b>{p.name}</b><small>{p.size_ltr}L · {p.sku}</small><strong>{money(p.ground_price)} <small>starting price</small></strong>{(role==="admin"||role==="manager")&&<label className="product-image-upload">{uploadingProduct===p.id?"Uploading photo…":"Upload / replace photo"}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={!!uploadingProduct} onChange={e=>{const file=e.target.files?.[0];if(file)void uploadProductImage(p,file);e.currentTarget.value=""}}/></label>}</div>
     <div className="quantity-stepper"><button type="button" aria-label={"Remove "+p.name} onClick={()=>change(p.sku,-1)}>−</button><b>{cart[p.sku]||0}</b><button type="button" aria-label={"Add "+p.name} onClick={()=>change(p.sku,1)}>＋</button></div>
    </article>)}</div>}
   </section>
   <div className="pos-flow-bottom">
    <div className="pos-flow-summary"><span className="pos-cart-bubble">🛒</span><div><b>{cartLines.reduce((s,p)=>s+p.qty,0)} items selected</b><small>{money(total)} estimated total · updates live</small></div></div>
    <button type="button" className="secondary pos-view-bill" onClick={()=>setShowBillModal(true)} disabled={!cartLines.length}>View live bill</button>
    <button type="button" className="primary pos-continue" onClick={()=>{setError("");setShowAddressModal(true)}} disabled={!cartLines.length}>Add delivery address <span>→</span></button>
   </div>

   {showAddressModal&&<div className="pos-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setShowAddressModal(false)}}><section className="pos-modal pos-address-modal" role="dialog" aria-modal="true" aria-labelledby="pos-address-title">
    <div className="pos-modal-head"><div><span className="pos-step-kicker">STEP 2 · DELIVERY DETAILS</span><h2 id="pos-address-title">Where should we deliver?</h2><p>Find a customer, choose a saved address or add a new location.</p></div><button type="button" className="pos-modal-close" onClick={()=>setShowAddressModal(false)} aria-label="Close">×</button></div>
    <div className="pos-modal-content">
     <div className="pos-form-grid order-address-simple">
       <label>Customer name<input required minLength={2} value={name} onChange={e=>setName(e.target.value)} placeholder="Full name"/></label>
       <label>Mobile number<input required type="tel" inputMode="tel" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="10-digit mobile number"/></label>
       <label>Floor number<input type="number" min="0" value={floor} onChange={e=>setFloor(e.target.value)}/></label>
       <label className="check-label"><input type="checkbox" checked={lift} onChange={e=>setLift(e.target.checked)}/> Lift available</label>
       <label className="wide-field">Address<textarea required rows={2} value={address} onChange={e=>setAddress(e.target.value)} placeholder="Flat, building, street and area"/></label>
       <label className="wide-field">Google Maps location link<input required type="url" value={locationLink} onChange={e=>{setLocationLink(e.target.value);setLat("");setLon("")}} onBlur={()=>{if(locationLink.trim())void resolveLocation().catch(err=>setError(err instanceof Error?err.message:"Could not read map link"))}} placeholder="Paste Google Maps / maps.app.goo.gl link"/></label>
      </div>
    </div>
    <div className="pos-modal-footer"><div className="pos-footer-total"><small>Estimated total</small><b>{money(total)}</b></div><button type="button" className="secondary" onClick={()=>setShowBillModal(true)} disabled={!cartLines.length}>Review bill</button><button type="submit" className="primary" disabled={busy||!cartLines.length}>{busy?"Creating order…":"Create order →"}</button></div>
   </section></div>}

   {showBillModal&&<div className="pos-modal-backdrop pos-bill-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setShowBillModal(false)}}><section className="pos-modal pos-live-bill-modal" role="dialog" aria-modal="true" aria-labelledby="pos-bill-title">
    <div className="pos-modal-head"><div><span className="pos-step-kicker">LIVE PRICE BREAKDOWN</span><h2 id="pos-bill-title">Your current bill</h2><p>Updates instantly when product quantity, floor or jar return changes.</p></div><button type="button" className="pos-modal-close" onClick={()=>setShowBillModal(false)} aria-label="Close">×</button></div>
    <div className="pos-modal-content pos-bill-content">
     <div className="pos-bill-brand"><div className="pos-bill-logo">A</div><div><b>AQUANIC</b><small>Freshness in Every Drop.</small></div><span>ORDER ESTIMATE</span></div>
     <div className="pos-bill-caption"><b>Order particulars</b><small>Live calculation · Amounts in INR</small></div>
     <div className="pos-bill-table-wrap"><table className="pos-bill-table"><thead><tr><th>Sr. No.</th><th>Particulars</th><th>Qty</th><th>Rate</th><th className="amount-col">Amount</th></tr></thead>
      <tbody>
       {cartLines.map((p,i)=><tr key={p.id}><td className="sr-col">{i+1}</td><td><b>{p.name}</b><small>{p.size_ltr}L · {p.sku}</small></td><td>{p.qty}</td><td>{money(p.unitPrice)}</td><td className="amount-col">{money(p.lineTotal)}</td></tr>)}
       <tr className="pos-bill-charge"><td>{cartLines.length+1}</td><td><b>Floor handling charges</b><small>₹5 per floor above first floor</small></td><td>—</td><td>—</td><td className="amount-col">{money(floorHandling)}</td></tr>
       <tr className="pos-bill-charge"><td>{cartLines.length+2}</td><td><b>Refundable jar deposit</b><small>{expectedJars} empty jars expected · ₹150 per missing jar</small></td><td>—</td><td>—</td><td className="amount-col">{money(deposit)}</td></tr>
       {couponApplied&&<tr className="pos-bill-discount"><td>{cartLines.length+3}</td><td><b>Coupon discount</b><small>{couponApplied.code}</small></td><td>—</td><td>—</td><td className="amount-col">−{money(discount)}</td></tr>}
      </tbody>
     </table></div>
     <div className="pos-bill-summary"><div><span>Product subtotal</span><b>{money(subtotal)}</b></div><div><span>Additional charges</span><b>{money(floorHandling+deposit)}</b></div>{couponApplied&&<div className="discount-total"><span>Coupon discount</span><b>−{money(discount)}</b></div>}<div className="grand-total"><span>Grand total</span><strong>{money(total)}</strong></div></div>
     <div className="coupon-apply"><label>Coupon code<input value={couponCode} onChange={e=>{setCouponCode(e.target.value.toUpperCase());setCouponApplied(null);setCouponError("")}} placeholder="Enter coupon code"/></label><button type="button" className="secondary" onClick={()=>void applyCoupon()} disabled={!couponCode||!cartLines.length}>Apply coupon</button>{couponApplied&&<div className="coupon-success">✓ {couponApplied.name} applied · −{money(couponApplied.discount)}</div>}{couponError&&<small className="error">{couponError}</small>}</div>
     <small className="bill-note">This is an order estimate. Final charges are verified by the server. First floor is excluded from the ₹5 per-floor handling charge.</small>
    </div>
    <div className="pos-modal-footer"><div className="pos-footer-total"><small>Total payable</small><b>{money(total)}</b></div><button type="button" className="secondary" onClick={()=>setShowBillModal(false)}>Back to order</button>{showAddressModal&&<button type="button" className="primary" onClick={()=>setShowBillModal(false)}>Continue address →</button>}</div>
   </section></div>}
  </form>
 </div>;
}
