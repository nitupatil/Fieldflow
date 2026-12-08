const SUPABASE_URL = "https://pldwrbjolcytodqedrqc.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_NvlCKo8LQFIi74V0FPgZ_Q_qT40YS77";
const SEND_FUNCTION = SUPABASE_URL + "/functions/v1/send-whatsapp";
const form=document.querySelector("#sendForm"),button=document.querySelector("#sendBtn"),result=document.querySelector("#result"),message=document.querySelector("#message"),count=document.querySelector("#count");
message.addEventListener("input",()=>count.textContent=message.value.length+" / 4096");
function show(text,ok){result.hidden=false;result.className="result "+(ok?"success":"error");result.textContent=text}
form.addEventListener("submit",async e=>{e.preventDefault();button.disabled=true;button.querySelector("span").textContent="Sending…";result.hidden=true;
const to=document.querySelector("#to").value.trim(),body=message.value.trim(),testKey=document.querySelector("#testKey").value;
try{const response=await fetch(SEND_FUNCTION,{method:"POST",headers:{"Content-Type":"application/json","apikey":SUPABASE_PUBLISHABLE_KEY,"x-test-key":testKey},body:JSON.stringify({to,message:body})});const data=await response.json().catch(()=>({}));
if(!response.ok)throw new Error(data.error||("Request failed ("+response.status+")"));
show("Accepted by Meta WhatsApp API. Message ID: "+(data.message_id||"not returned")+". Delivery confirmation may arrive separately.",true);message.value="";count.textContent="0 / 4096";
}catch(err){show(err.message||"Could not send message.",false)}finally{button.disabled=false;button.querySelector("span").textContent="Send WhatsApp message"} });