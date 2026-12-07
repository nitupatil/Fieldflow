(() => {
  "use strict";
  const cfg = window.FIELDFLOW_CONFIG || {};
  const ORG_ID = "a43a7998-0649-4807-8b08-d62beb3e7a0a";
  const ROLE_LABELS = {
    admin:"Admin", manager:"Manager", sales:"Sales",
    delivery_manager:"Delivery Manager", delivery_staff:"Delivery Staff",
    inventory_manager:"Inventory Manager", accountant:"Accountant", viewer:"Viewer", accounts:"Accounts", delivery:"Delivery", order_manager:"Order Manager"
  };
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const authRoot=$("#authScreen"), workspace=$("#workspace"), denied=$("#accessDenied");
  const toastNode=$("#toast");
  let client=null, currentUser=null, currentProfile=null, currentMember=null, currentPermissions=[];
  let toastTimer=null, authSubscription=null, recoveryMode=false;

  function toast(message){
    toastNode.textContent=message;toastNode.classList.add("show");
    clearTimeout(toastTimer);toastTimer=setTimeout(()=>toastNode.classList.remove("show"),3200);
  }
  function showMessage(node,message,state="info"){
    node.textContent=message;node.dataset.state=state;node.classList.add("message-visible");
  }
  function roleLabel(role){return ROLE_LABELS[role]||String(role||"Member").replace(/_/g," ").replace(/\b\w/g,c=>c.toUpperCase());}
  function initials(name,email){
    const source=(name||email||"FF").trim();
    return source.split(/[\s@._-]+/).filter(Boolean).slice(0,2).map(x=>x[0].toUpperCase()).join("")||"FF";
  }
  function setAuthView(view){
    $("#loginView").hidden=view!=="login";
    $("#forgotView").hidden=view!=="forgot";
    $("#recoveryView").hidden=view!=="recovery";
  }
  function showLogin(message,state="info"){
    if(client&&dashboardChannel){client.removeChannel(dashboardChannel);dashboardChannel=null;}
    if(dashboardRefreshTimer){clearTimeout(dashboardRefreshTimer);dashboardRefreshTimer=null;}
    workspace.hidden=true;denied.hidden=true;authRoot.hidden=false;authRoot.classList.remove("auth-hidden");
    setAuthView("login");
    if(message)showMessage($("#loginMessage"),message,state);
  }
  function showDenied(message){
    authRoot.hidden=true;workspace.hidden=true;denied.hidden=false;
    $("#deniedMessage").textContent=message||"This account does not have active access to the Aquanic workspace.";
  }
  function showWorkspace(){
    authRoot.hidden=true;denied.hidden=true;workspace.hidden=false;
    $("#sideOrgName").textContent=cfg.workspaceName||"Aquanic";
    $("#overviewOrg").textContent=cfg.workspaceName||"Aquanic";
    $("#sideUserName").textContent=currentProfile.full_name||currentUser.email;
    $("#sideUserRole").textContent=roleLabel(currentMember.role);
    $("#sideAvatar").textContent=initials(currentProfile.full_name,currentUser.email);
    $("#overviewRole").textContent=roleLabel(currentMember.role);
    $("#overviewStatus").textContent="Active";
    $("#overviewPermissionCount").textContent=String(currentPermissions.length);
    $("#profileName").value=currentProfile.full_name||"";
    $("#profilePhone").value=currentProfile.phone||"";
    $("#profileEmail").value=currentUser.email||"";
    $("#profileRole").value=roleLabel(currentMember.role);
    $("#profileStatus").value="Active";
    $("#sessionStatus").innerHTML="<i></i> Session active";
  }
  async function loadWorkspaceContext(user){
    if(!user)throw new Error("Your session is no longer valid. Please sign in again.");
    const [orgResult,memberResult,profileResult,permissionsResult]=await Promise.all([
      client.from("organizations").select("id,name,slug").eq("id",ORG_ID).single(),
      client.from("organization_members").select("id,organization_id,user_id,role,active").eq("organization_id",ORG_ID).eq("user_id",user.id).maybeSingle(),
      client.from("profiles").select("id,full_name,phone,status").eq("id",user.id).maybeSingle(),
      client.rpc("fieldflow_permissions")
    ]);
    if(orgResult.error)throw orgResult.error;
    if(memberResult.error)throw memberResult.error;
    if(!memberResult.data||memberResult.data.active!==true)throw new Error("This account is not an active Aquanic team member. Ask an administrator to activate your membership.");
    if(profileResult.error)throw profileResult.error;
    if(profileResult.data?.status!=="active")throw new Error("Your staff profile is inactive. Contact the Aquanic administrator.");
    if(permissionsResult.error)throw permissionsResult.error;
    currentUser=user;
    currentMember=memberResult.data;
    currentProfile=profileResult.data||{id:user.id,full_name:user.email,phone:null,status:"active"};
    currentPermissions=(permissionsResult.data||[]).map(x=>x.permission_code);
    showWorkspace();
    const orgName=orgResult.data.name||"Aquanic";
    $("#sideOrgName").textContent=orgName;$("#overviewOrg").textContent=orgName;
    if(location.hash && location.hash!=="#foundation") location.hash="#foundation";
    $("#dashboardNav").hidden=!hasPermission("dashboard.view");
    $("#customersNav").hidden=!hasPermission("customers.view");
    $("#ordersNav").hidden=!hasPermission("orders.view");
    setPanel(hasPermission("dashboard.view")?"dashboard":(hasPermission("customers.view")?"customers":(hasPermission("orders.view")?"orders":"overview")));
    setupDashboardRealtime();
  }
  async function handleSession(session){
    if(!session){currentUser=null;currentMember=null;currentProfile=null;currentPermissions=[];showLogin();return;}
    try{
      await loadWorkspaceContext(session.user);
    }catch(error){
      if(client?.auth)await client.auth.signOut({scope:"local"});
      showDenied(error.message);
    }
  }
  function setPanel(name){
    const panels={dashboard:"#dashboardPanel",overview:"#overviewPanel",profile:"#profilePanel",team:"#teamPanel",customers:"#customersPanel",orders:"#ordersPanel"};
    if(!panels[name])name="overview";
    if(name==="dashboard"&&!hasPermission("dashboard.view"))name="overview";
    if(name==="orders"&&!hasPermission("orders.view"))name="overview";
    Object.entries(panels).forEach(([key,selector])=>$(selector).hidden=key!==name);
    $$(".foundation-nav").forEach(button=>button.classList.toggle("active",button.dataset.panel===name));
    $("#panelTitle").textContent={dashboard:"Business dashboard",overview:"Foundation overview",profile:"My profile",team:"Team & access",customers:"Customer management",orders:"Orders & sales"}[name];
    if(name==="dashboard")loadDashboard();
    if(name==="team")loadTeam();
    if(name==="customers")loadCustomers();
    if(name==="orders")loadOrders();
  }

  let dashboardPayload=null, dashboardPreset="today", dashboardChannel=null, dashboardRefreshTimer=null, dashboardActive=false;
  const dashboardCurrency=new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2});
  function localISODate(date){
    const y=date.getFullYear(),m=String(date.getMonth()+1).padStart(2,"0"),d=String(date.getDate()).padStart(2,"0");
    return y+"-"+m+"-"+d;
  }
  function dashboardRange(preset){
    const now=new Date(),today=new Date(now.getFullYear(),now.getMonth(),now.getDate());
    let start=new Date(today),end=new Date(today);
    if(preset==="yesterday"){start.setDate(start.getDate()-1);end=new Date(start);}
    else if(preset==="week"){start.setDate(start.getDate()-((start.getDay()+6)%7));}
    else if(preset==="month"){start.setDate(1);}
    return {start:localISODate(start),end:localISODate(end)};
  }
  function setDashboardPreset(preset){
    dashboardPreset=preset;
    $$(".dashboard-range").forEach(button=>button.classList.toggle("active",button.dataset.range===preset));
    $("#dashboardCustomRange").hidden=preset!=="custom";
    if(preset!=="custom"){
      const range=dashboardRange(preset);
      $("#dashboardStartDate").value=range.start;$("#dashboardEndDate").value=range.end;
      loadDashboard();
    }
  }
  function dashboardEmpty(message){return '<div class="dashboard-empty">'+escapeHtml(message)+'</div>';}
  function formatDashboardMoney(value){return dashboardCurrency.format(Number(value)||0);}
  function formatDashboardDate(value,options={day:"2-digit",month:"short"}){
    if(!value)return "—";
    const date=new Date(value);
    return Number.isNaN(date.getTime())?"—":new Intl.DateTimeFormat("en-IN",options).format(date);
  }
  function statusClass(value){return String(value||"unknown").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"unknown";}
  function renderDashboard(payload){
    const permissions=payload.permissions||{},k=payload.kpis||{};
    $$("[data-kpi-permission]").forEach(node=>node.hidden=!permissions[node.dataset.kpiPermission]);
    $$("[data-section-permission]").forEach(node=>{
      const key=node.dataset.sectionPermission;
      node.hidden=key==="customers-orders"?!(permissions.customers&&permissions.orders):!permissions[key];
    });
    const values={Sales:k.total_sales,Orders:k.total_orders,Customers:k.total_customers,ActiveCustomers:k.active_customers,Deliveries:k.pending_deliveries,Collections:k.total_collections,Outstanding:k.outstanding_payments,Expenses:k.total_expenses};
    const mapping={Sales:"kpiSales",Orders:"kpiOrders",Customers:"kpiCustomers",ActiveCustomers:"kpiActiveCustomers",Deliveries:"kpiDeliveries",Collections:"kpiCollections",Outstanding:"kpiOutstanding",Expenses:"kpiExpenses"};
    Object.keys(mapping).forEach(key=>{
      const node=$("#"+mapping[key]),value=values[key];
      node.textContent=value===null||value===undefined?"—":(["Sales","Collections","Outstanding","Expenses"].includes(key)?formatDashboardMoney(value):Number(value).toLocaleString("en-IN"));
    });
    renderSalesChart(payload.sales_overview||[]);
    renderOrderStatuses(payload.orders_by_status||[]);
    renderRecentOrders(payload.recent_orders||[]);
    renderRecentPayments(payload.recent_payments||[]);
    renderDeliverySummary(payload.pending_delivery_summary||[]);
    renderTopCustomers(payload.top_customers||[]);
    renderProductSales(payload.product_sales||[]);
    renderDashboardActivity(payload.recent_activity||[]);
    $("#dashboardDateLabel").textContent=formatDashboardDate(payload.start_date,{day:"2-digit",month:"short",year:"numeric"})+" – "+formatDashboardDate(payload.end_date,{day:"2-digit",month:"short",year:"numeric"});
    $("#dashboardError").hidden=true;
  }
  function renderSalesChart(rows){
    const node=$("#salesChart");
    if(!rows.length||!rows.some(x=>Number(x.sales)>0)){node.innerHTML=dashboardEmpty("No sales records for this period.");return;}
    const max=Math.max(...rows.map(x=>Number(x.sales)||0),1);
    const labelEvery=Math.max(1,Math.ceil(rows.length/8));
    node.innerHTML='<div class="dashboard-bars">'+rows.map((row,index)=>{
      const height=Math.max(2,Math.round((Number(row.sales)||0)/max*100));
      return '<div class="dashboard-bar-column" title="'+escapeHtml(row.date)+' · '+escapeHtml(formatDashboardMoney(row.sales))+'"><div class="dashboard-bar-track"><i style="height:'+height+'%"></i></div><small>'+(index%labelEvery===0?escapeHtml(formatDashboardDate(row.date,{day:"2-digit",month:"short"})):"")+'</small></div>';
    }).join("")+'</div><div class="dashboard-chart-total"><span>Sales in selected period</span><strong>'+formatDashboardMoney(rows.reduce((sum,row)=>sum+(Number(row.sales)||0),0))+'</strong></div>';
  }
  function renderOrderStatuses(rows){
    const node=$("#ordersStatusChart"),total=rows.reduce((sum,row)=>sum+Number(row.count||0),0);
    if(!total){node.innerHTML=dashboardEmpty("No orders for this period.");return;}
    node.innerHTML=rows.map(row=>'<div class="dashboard-status-row"><div><span>'+escapeHtml(roleLabel(row.status))+'</span><b>'+Number(row.count).toLocaleString("en-IN")+'</b></div><div class="dashboard-progress"><i style="width:'+Math.max(0,Math.min(100,Number(row.count)/total*100))+'%"></i></div></div>').join("");
  }
  function renderRecentOrders(rows){
    const node=$("#dashboardRecentOrders");
    if(!rows.length){node.innerHTML=dashboardEmpty("No orders found for this period.");return;}
    node.innerHTML='<table class="dashboard-table"><thead><tr><th>ORDER</th><th>CUSTOMER</th><th>STATUS</th><th>AMOUNT</th></tr></thead><tbody>'+rows.map(row=>'<tr><td><b>'+escapeHtml(row.order_number||"—")+'</b><small>'+escapeHtml(formatDashboardDate(row.ordered_at,{day:"2-digit",month:"short",year:"numeric"}))+'</small></td><td>'+escapeHtml(row.customer_name||"Walk-in")+'</td><td><span class="dashboard-status-pill '+statusClass(row.status)+'">'+escapeHtml(roleLabel(row.status))+'</span></td><td><b>'+formatDashboardMoney(row.grand_total)+'</b></td></tr>').join("")+'</tbody></table>';
  }
  function renderRecentPayments(rows){
    const node=$("#dashboardRecentPayments");
    if(!rows.length){node.innerHTML=dashboardEmpty("No customer payments found for this period.");return;}
    node.innerHTML='<table class="dashboard-table"><thead><tr><th>RECEIPT</th><th>CUSTOMER</th><th>METHOD</th><th>AMOUNT</th></tr></thead><tbody>'+rows.map(row=>'<tr><td><b>'+escapeHtml(row.receipt_number||"—")+'</b><small>'+escapeHtml(formatDashboardDate(row.paid_at,{day:"2-digit",month:"short",year:"numeric"}))+'</small></td><td>'+escapeHtml(row.customer_name||"Customer")+'</td><td>'+escapeHtml(roleLabel(row.method))+'</td><td><b>'+formatDashboardMoney(row.amount)+'</b></td></tr>').join("")+'</tbody></table>';
  }
  function renderDeliverySummary(rows){
    const node=$("#dashboardDeliverySummary");
    if(!rows.length){node.innerHTML=dashboardEmpty("No delivery runs found for this period.");return;}
    node.innerHTML=rows.map(row=>'<div class="dashboard-list-row"><div><b>'+escapeHtml(row.run_number||"Delivery run")+'</b><small>'+escapeHtml(formatDashboardDate(row.run_date,{day:"2-digit",month:"short",year:"numeric"}))+' · '+escapeHtml(roleLabel(row.status))+'</small></div><strong>'+Number(row.pending_stops||0)+' <small>/ '+Number(row.total_stops||0)+' pending</small></strong></div>').join("");
  }
  function renderTopCustomers(rows){
    const node=$("#dashboardTopCustomers");
    if(!rows.length){node.innerHTML=dashboardEmpty("No customer sales found for this period.");return;}
    node.innerHTML=rows.map((row,index)=>'<div class="dashboard-list-row"><div class="dashboard-rank"><i>'+(index+1)+'</i><span><b>'+escapeHtml(row.name||"Customer")+'</b><small>'+escapeHtml(row.phone||"")+' · '+Number(row.orders||0)+' orders</small></span></div><strong>'+formatDashboardMoney(row.sales)+'</strong></div>').join("");
  }
  function renderProductSales(rows){
    const node=$("#dashboardProductSales");
    if(!rows.length){node.innerHTML=dashboardEmpty("No product sales found for this period.");return;}
    node.innerHTML=rows.map(row=>'<div class="dashboard-list-row"><div><b>'+escapeHtml(row.name||"Product")+'</b><small>'+escapeHtml(row.sku||"")+' · '+Number(row.quantity||0).toLocaleString("en-IN")+' units</small></div><strong>'+formatDashboardMoney(row.sales)+'</strong></div>').join("");
  }
  function renderDashboardActivity(rows){
    const node=$("#dashboardActivity");
    if(!rows.length){node.innerHTML=dashboardEmpty("No business activity recorded for this period.");return;}
    node.innerHTML=rows.map(row=>'<div class="dashboard-activity-row"><i></i><div><b>'+escapeHtml(String(row.action||"Activity").replace(/_/g," "))+'</b><small>'+escapeHtml(row.entity_type||"Workspace")+' · '+escapeHtml(row.actor_name||"Team member")+'</small><time>'+escapeHtml(formatDashboardDate(row.created_at,{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}))+'</time></div></div>').join("");
  }
  async function loadDashboard(){
    if(!client||!currentUser||!hasPermission("dashboard.view"))return;
    const start=$("#dashboardStartDate").value||dashboardRange(dashboardPreset).start;
    const end=$("#dashboardEndDate").value||dashboardRange(dashboardPreset).end;
    if(start>end){showMessage($("#dashboardError"),"The start date must be on or before the end date.","error");$("#dashboardError").hidden=false;return;}
    $("#refreshDashboard").disabled=true;
    $("#refreshDashboard").textContent="Loading…";
    try{
      const {data,error}=await client.rpc("fieldflow_dashboard",{p_start_date:start,p_end_date:end});
      if(error)throw error;
      dashboardPayload=data;
      renderDashboard(data||{});
    }catch(error){
      $("#dashboardError").textContent="Dashboard could not be loaded: "+(error.message||"Unknown error");
      $("#dashboardError").hidden=false;
    }finally{$("#refreshDashboard").disabled=false;$("#refreshDashboard").textContent="↻ Refresh";}
  }
  function setupDashboardRealtime(){
    if(!client||dashboardChannel)return;
    const tables=["orders","order_items","customers","payments","expenses","delivery_runs","delivery_stops","products","activity_logs"];
    const orgScoped=new Set(["orders","customers","payments","expenses","delivery_runs","products","activity_logs"]);
    let channel=client.channel("fieldflow-dashboard-live");
    tables.forEach(table=>{
      const config={event:"*",schema:"public",table};
      if(orgScoped.has(table))config.filter="organization_id=eq."+ORG_ID;
      channel=channel.on("postgres_changes",config,()=>{
        if(dashboardRefreshTimer)clearTimeout(dashboardRefreshTimer);
        dashboardRefreshTimer=setTimeout(()=>{if(!$("#dashboardPanel").hidden)loadDashboard();},650);
      });
    });
    dashboardChannel=channel.subscribe();
  }
  
  let teamRoles = [], teamRolePermissions = [], permissionCatalog = [];
  let selectedPermissionCodes = new Set();
  function hasPermission(code){return currentMember?.role==="admin"||currentPermissions.includes(code);}
  function canManageTeam(){return hasPermission("staff.view")||hasPermission("staff.create")||hasPermission("staff.update")||hasPermission("staff.permissions");}
  async function callStaffAdmin(action,payload={}){
    if(!client)throw new Error("Authentication client is unavailable. Refresh Fieldflow and sign in again.");
    const {data,error}=await client.functions.invoke("fieldflow-admin",{body:{action,...payload}});
    if(error){
      let message=error.message||"Staff administration request failed.";
      try{const response=error.context;if(response?.json){const detail=await response.json();message=detail.error||message;}}catch(_){}
      throw new Error(message);
    }
    if(data?.error)throw new Error(data.error);
    return data||{};
  }
  async function loadTeam(){
    const body=$("#teamRows"),matrix=$("#rolePermissionEditor"),notice=$("#teamNotice");
    if(!client){body.innerHTML='<tr><td colspan="5">Authentication is not ready. Refresh Fieldflow and sign in again.</td></tr>';return;}
    body.innerHTML='<tr><td colspan="5">Loading team members…</td></tr>';
    notice.hidden=true;
    $("#inviteStaffToggle").hidden=!hasPermission("staff.create");
    $("#permissionEditorCard").hidden=!hasPermission("staff.permissions");
    if(!canManageTeam()){
      body.innerHTML='<tr><td colspan="5">You do not have permission to view or manage team access.</td></tr>';
      return;
    }
    try{
      const [teamData,rolesResult,permissionsResult]=await Promise.all([
        callStaffAdmin("list-team"),
        client.from("role_permissions").select("role,permission_code").order("role").order("permission_code"),
        client.from("permissions").select("code,module,action,description").order("module").order("action")
      ]);
      if(rolesResult.error)throw rolesResult.error;
      if(permissionsResult.error)throw permissionsResult.error;
      teamRolePermissions=rolesResult.data||[];
      permissionCatalog=permissionsResult.data||[];
      const roleMap={};
      teamRolePermissions.forEach(row=>(roleMap[row.role]||(roleMap[row.role]=[])).push(row.permission_code));
      teamRoles=Object.keys(roleMap).filter(role=>role!=="admin"&&role!=="super_admin").sort((a,b)=>roleLabel(a).localeCompare(roleLabel(b)));
      const ownCodes=new Set(currentPermissions);
      const assignableRoles=teamRoles.filter(role=>{
        const codes=roleMap[role]||[];
        return currentMember.role==="admin"||codes.every(code=>ownCodes.has(code));
      });
      const members=teamData.members||[];
      body.innerHTML=members.map(member=>{
        const active=member.active&&member.profile_status==="active";
        const options=assignableRoles.map(role=>'<option value="'+escapeHtml(role)+'" '+(member.role===role?"selected":"")+'>'+escapeHtml(roleLabel(role))+'</option>').join("");
        const canEdit=hasPermission("staff.update")&&member.user_id!==currentUser.id;
        const canEditRole=canEdit&&assignableRoles.includes(member.role);
        const roleCell=canEditRole?'<select class="foundation-select" data-role="'+member.user_id+'">'+options+'</select>':escapeHtml(roleLabel(member.role));
        const actions=member.user_id===currentUser.id?'<span class="foundation-self">You</span>':(canEdit?((canEditRole?'<button class="button button-light foundation-save" data-save="'+member.user_id+'">Save</button>':'')+'<button class="button button-light foundation-toggle" data-toggle="'+member.user_id+'" data-active="'+String(member.active)+'">'+(member.active?"Deactivate":"Activate")+'</button>'):'—');
        return '<tr><td><strong>'+escapeHtml(member.full_name)+'</strong><small>'+escapeHtml(member.email||"No email available")+'</small></td><td>'+roleCell+'</td><td><span class="foundation-pill '+(active?"active":"inactive")+'">'+(active?(member.invited?"Invitation pending":"Active"):"Inactive")+'</span></td><td>'+((roleMap[member.role]||[]).length)+' permissions</td><td>'+actions+'</td></tr>';
      }).join("")||'<tr><td colspan="5">No team members found.</td></tr>';
      const inviteRoleOptions=assignableRoles.map(role=>'<option value="'+escapeHtml(role)+'">'+escapeHtml(roleLabel(role))+'</option>').join("");
      $("#inviteRole").innerHTML=inviteRoleOptions;
      $("#inviteStaffToggle").hidden=!hasPermission("staff.create")||!assignableRoles.length;
      const permissionRoleSelect=$("#permissionRoleSelect");
      permissionRoleSelect.innerHTML=teamRoles.map(role=>'<option value="'+escapeHtml(role)+'">'+escapeHtml(roleLabel(role))+'</option>').join("");
      if(hasPermission("staff.permissions")){
        renderPermissionEditor(roleMap);
      }else{
        matrix.innerHTML="";
      }
      bindTeamActions();
    }catch(error){
      body.innerHTML='<tr><td colspan="5">Could not load team: '+escapeHtml(error.message)+'</td></tr>';
      notice.textContent=error.message;notice.hidden=false;
    }
  }
  function renderPermissionEditor(roleMap){
    const role=$("#permissionRoleSelect").value||teamRoles[0];
    if(!role){$("#rolePermissionEditor").textContent="No editable roles are configured.";return;}
    const current=new Set((roleMap[role]||[]));
    selectedPermissionCodes=current;
    const grouped={};
    permissionCatalog.forEach(permission=>(grouped[permission.module]||(grouped[permission.module]=[])).push(permission));
    $("#rolePermissionEditor").innerHTML=Object.keys(grouped).sort().map(module=>{
      const items=grouped[module];
      return '<section class="foundation-permission-group"><h4>'+escapeHtml(moduleLabel(module))+'</h4><div>'+items.map(permission=>{
        const checked=current.has(permission.code);
        return '<label class="foundation-permission-item"><input type="checkbox" data-permission="'+escapeHtml(permission.code)+'" '+(checked?"checked":"")+'><span><b>'+escapeHtml(actionLabel(permission.action))+'</b><small>'+escapeHtml(permission.description||permission.code)+'</small></span></label>';
      }).join("")+'</div></section>';
    }).join("");
    updatePermissionCount();
    $$("[data-permission]").forEach(input=>input.addEventListener("change",()=>{
      if(input.checked)selectedPermissionCodes.add(input.dataset.permission);
      else selectedPermissionCodes.delete(input.dataset.permission);
      updatePermissionCount();
    }));
  }
  function moduleLabel(value){return String(value||"").replace(/_/g," ").replace(/\b\w/g,c=>c.toUpperCase());}
  function actionLabel(value){return String(value||"").replace(/_/g," ").replace(/\b\w/g,c=>c.toUpperCase());}
  function updatePermissionCount(){$("#permissionCount").textContent=selectedPermissionCodes.size+" permissions";}
  function bindTeamActions(){
    $$("[data-save]").forEach(button=>button.addEventListener("click",async()=>{
      const userId=button.dataset.save,role=$('[data-role="'+userId+'"]')?.value;
      if(!role)return;
      button.disabled=true;button.textContent="Saving…";
      try{await callStaffAdmin("update-member",{userId,role});toast("Staff role updated.");await loadTeam();}
      catch(error){toast(error.message);button.disabled=false;button.textContent="Save";}
    }));
    $$("[data-toggle]").forEach(button=>button.addEventListener("click",async()=>{
      const userId=button.dataset.toggle,active=button.dataset.active!=="true";
      button.disabled=true;
      try{await callStaffAdmin("update-member",{userId,active});toast(active?"Staff access activated.":"Staff access deactivated.");await loadTeam();}
      catch(error){toast(error.message);button.disabled=false;}
    }));
  }
  function escapeHtml(value){
    return String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  }

  // Module 03 — Customer CRM
  let customerRowsCache=[], activeCustomer=null, activeCustomerAddress=null, activeCustomerTab="overview";
  const customerTypes={individual:"Individual",shop:"Shop",hotel:"Hotel",office:"Office",society:"Society",distributor:"Distributor",business:"Business"};
  const crmMoney=value=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(Number(value)||0);
  const crmDate=value=>value?new Intl.DateTimeFormat("en-IN",{day:"2-digit",month:"short",year:"numeric"}).format(new Date(value)):"—";
  const digits=value=>String(value||"").replace(/\D/g,"");
  function validMobile(value){const d=digits(value);return d.length>=10&&d.length<=13;}
  function crmNotice(message,isError=false){const n=$("#customerNotice");n.textContent=message;n.hidden=!message;n.dataset.state=isError?"error":"success";}
  function setCustomerView(view){
    $("#customersListView").hidden=view!=="list";
    $("#customerEditor").hidden=view!=="editor";
    $("#customerProfile").hidden=view!=="profile";
  }
  async function loadCustomers(){
    if(!client||!hasPermission("customers.view"))return;
    const body=$("#customerRows");body.innerHTML='<tr><td colspan="7">Loading customer records…</td></tr>';
    try{
      const {data,error}=await client.from("customers").select("id,code,name,customer_type,phone,alternate_phone,whatsapp_phone,email,status,opening_balance,billing_address,notes,created_at,customer_addresses(id,label,address_line1,address_line2,area,landmark,is_default)").eq("organization_id",ORG_ID).order("created_at",{ascending:false});
      if(error)throw error;
      customerRowsCache=data||[];
      const areas=[...new Set(customerRowsCache.flatMap(c=>(c.customer_addresses||[]).map(a=>a.area).filter(Boolean)))].sort((a,b)=>a.localeCompare(b));
      const areaSelect=$("#customerAreaFilter"),oldArea=areaSelect.value;
      areaSelect.innerHTML='<option value="">All areas</option>'+areas.map(a=>'<option value="'+escapeHtml(a)+'">'+escapeHtml(a)+'</option>').join("");
      if(areas.includes(oldArea))areaSelect.value=oldArea;
      renderCustomerRows();
      $("#crmTotal").textContent=customerRowsCache.length.toLocaleString("en-IN");
      $("#crmActive").textContent=customerRowsCache.filter(c=>c.status==="active").length.toLocaleString("en-IN");
      const outstanding=await customerOutstandingTotals(customerRowsCache.map(c=>c.id));
      $("#crmOutstanding").textContent=crmMoney(outstanding);
      crmNotice("");
    }catch(error){
      body.innerHTML='<tr><td colspan="7">Could not load customers: '+escapeHtml(error.message)+'</td></tr>';
      crmNotice(error.message,true);
    }
  }
  async function customerOutstandingTotals(ids){
    if(!ids.length||!hasPermission("orders.view"))return 0;
    const {data,error}=await client.from("orders").select("customer_id,grand_total").eq("organization_id",ORG_ID).in("customer_id",ids);
    if(error)return 0;
    const {data:payments}=await client.from("payments").select("customer_id,amount").eq("organization_id",ORG_ID).eq("payment_type","customer").in("customer_id",ids);
    const totalOrders=(data||[]).reduce((n,r)=>n+Number(r.grand_total||0),0);
    const totalPayments=(payments||[]).reduce((n,r)=>n+Number(r.amount||0),0);
    return Math.max(0,totalOrders-totalPayments);
  }
  function renderCustomerRows(){
    const q=$("#customerSearch").value.trim().toLowerCase(),area=$("#customerAreaFilter").value,type=$("#customerTypeFilter").value,status=$("#customerStatusFilter").value;
    const rows=customerRowsCache.filter(c=>{
      const address=(c.customer_addresses||[]).find(a=>a.is_default)||(c.customer_addresses||[])[0]||{};
      const hay=[c.name,c.phone,c.alternate_phone,c.code,c.email].join(" ").toLowerCase();
      return (!q||hay.includes(q))&&(!area||address.area===area)&&(!type||c.customer_type===type)&&(!status||c.status===status);
    });
    $("#customerRows").innerHTML=rows.map(c=>{
      const a=(c.customer_addresses||[]).find(x=>x.is_default)||(c.customer_addresses||[])[0]||{};
      return '<tr><td><button class="crm-customer-link" type="button" data-customer-open="'+c.id+'"><strong>'+escapeHtml(c.name)+'</strong><small>'+escapeHtml(c.email||"No email")+'</small></button></td><td><span class="crm-code">'+escapeHtml(c.code)+'</span></td><td>'+escapeHtml(customerTypes[c.customer_type]||c.customer_type)+'</td><td>'+escapeHtml(a.area||"—")+'</td><td><a href="tel:'+escapeHtml(c.phone)+'">'+escapeHtml(c.phone)+'</a></td><td><span class="foundation-pill '+(c.status==="active"?"active":"inactive")+'">'+escapeHtml(c.status)+'</span></td><td><button class="button button-light crm-view-button" data-customer-open="'+c.id+'" type="button">View ↗</button></td></tr>';
    }).join("")||'<tr><td colspan="7" class="crm-empty">No customers match these filters.</td></tr>';
    $("[data-customer-open]").forEach(b=>b.addEventListener("click",()=>openCustomerProfile(b.dataset.customerOpen)));
  }
  function clearCustomerForm(){
    $("#customerForm").reset();$("#customerOpeningBalance").value="0";$("#customerFormMessage").textContent="";
    $("#customerType").value="individual";$("#customerStatus").value="active";
  }
  function openCustomerEditor(customer=null,address=null){
    if(customer&&!hasPermission("customers.update")){toast("You do not have permission to edit customers.");return;}
    if(!customer&&!hasPermission("customers.create")){toast("You do not have permission to add customers.");return;}
    activeCustomer=customer;activeCustomerAddress=address;
    clearCustomerForm();
    $("#customerEditorTitle").textContent=customer?"Edit customer":"Add customer";
    if(customer){
      $("#customerType").value=customer.customer_type||"individual";$("#customerName").value=customer.name||"";
      $("#customerPhone").value=customer.phone||"";$("#customerAlternate").value=customer.alternate_phone||"";
      $("#customerWhatsapp").value=customer.whatsapp_phone||"";$("#customerEmail").value=customer.email||"";
      $("#customerStatus").value=customer.status||"active";$("#customerOpeningBalance").value=customer.opening_balance||0;
      $("#customerBilling").value=customer.billing_address||"";$("#customerNotes").value=customer.notes||"";
      $("#customerAddress").value=address?.address_line1||"";$("#customerAddress2").value=address?.address_line2||"";
      $("#customerArea").value=address?.area||"";$("#customerLandmark").value=address?.landmark||"";
      $("#customerPostal").value=address?.postal_code||"";$("#customerLatitude").value=address?.latitude??"";
      $("#customerLongitude").value=address?.longitude??"";
    }
    setCustomerView("editor");$("#customerName").focus();
  }
  function closeCustomerEditor(){setCustomerView(activeCustomer?"profile":"list");}
  async function saveCustomer(event){
    event.preventDefault();
    if(!requireClient($("#customerFormMessage")))return;
    const name=$("#customerName").value.trim(),phone=$("#customerPhone").value.trim(),area=$("#customerArea").value.trim(),line1=$("#customerAddress").value.trim();
    if(!name||!phone||!line1||!area){showMessage($("#customerFormMessage"),"Name, primary mobile and a complete delivery address are required.","error");return;}
    if(!validMobile(phone)){showMessage($("#customerFormMessage"),"Enter a valid mobile number (10–13 digits including country code).","error");return;}
    for(const [label,value] of [["Alternate mobile",$("#customerAlternate").value],["WhatsApp number",$("#customerWhatsapp").value]]){
      if(value.trim()&&!validMobile(value)){showMessage($("#customerFormMessage"),label+" is not a valid mobile number.","error");return;}
    }
    const email=$("#customerEmail").value.trim();
    if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){showMessage($("#customerFormMessage"),"Enter a valid email address.","error");return;}
    const postal=$("#customerPostal").value.trim();
    if(postal&& !/^\d{6}$/.test(postal)){showMessage($("#customerFormMessage"),"PIN code must contain 6 digits.","error");return;}
    const lat=$("#customerLatitude").value.trim(),lon=$("#customerLongitude").value.trim();
    if((lat&&!lon)||(!lat&&lon)){showMessage($("#customerFormMessage"),"Enter both latitude and longitude, or leave both blank.","error");return;}
    const button=$("#saveCustomer");button.disabled=true;button.textContent="Saving…";
    try{
      let duplicate=client.from("customers").select("id,name,phone,code").eq("organization_id",ORG_ID).eq("phone",phone);
      if(activeCustomer)duplicate=duplicate.neq("id",activeCustomer.id);
      const {data:matches,error:duplicateError}=await duplicate.limit(5);
      if(duplicateError)throw duplicateError;
      if(matches?.length){showMessage($("#customerFormMessage"),"Possible duplicate: "+matches.map(m=>m.name+" ("+m.code+")").join(", ")+". Check the existing record before saving.","error");return;}
      const payload={
        organization_id:ORG_ID,name,customer_type:$("#customerType").value,phone,
        alternate_phone:$("#customerAlternate").value.trim()||null,
        whatsapp_phone:$("#customerWhatsapp").value.trim()||null,email:email||null,
        status:$("#customerStatus").value,opening_balance:Number($("#customerOpeningBalance").value)||0,
        billing_address:$("#customerBilling").value.trim()||null,notes:$("#customerNotes").value.trim()||null
      };
      let saved;
      if(activeCustomer){
        const {data,error}=await client.from("customers").update(payload).eq("id",activeCustomer.id).select("*").single();
        if(error)throw error;saved=data;
      }else{
        payload.created_by=currentUser.id;
        const {data,error}=await client.from("customers").insert(payload).select("*").single();
        if(error)throw error;saved=data;
      }
      const addressPayload={
        customer_id:saved.id,label:"Primary",contact_name:name,phone,
        address_line1:line1,address_line2:$("#customerAddress2").value.trim()||null,
        area,landmark:$("#customerLandmark").value.trim()||null,
        postal_code:postal||null,latitude:lat?Number(lat):null,longitude:lon?Number(lon):null,
        city:"Pune",district:"Pune",state:"Maharashtra",is_default:true
      };
      if(activeCustomerAddress){
        const {error}=await client.from("customer_addresses").update(addressPayload).eq("id",activeCustomerAddress.id);
        if(error)throw error;
      }else{
        await client.from("customer_addresses").update({is_default:false}).eq("customer_id",saved.id);
        const {error}=await client.from("customer_addresses").insert(addressPayload);
        if(error)throw error;
      }
      activeCustomer=saved;activeCustomerAddress=null;
      toast(activeCustomer?"Customer saved successfully.":"Customer created successfully.");
      await loadCustomers();await openCustomerProfile(saved.id);
    }catch(error){showMessage($("#customerFormMessage"),"Could not save customer: "+error.message,"error");}
    finally{button.disabled=false;button.textContent="Save customer";}
  }
  async function openCustomerProfile(id){
    if(!hasPermission("customers.view"))return;
    try{
      const {data,error}=await client.from("customers").select("*").eq("id",id).eq("organization_id",ORG_ID).single();
      if(error)throw error;
      activeCustomer=data;activeCustomerAddress=null;activeCustomerTab="overview";
      const [addresses,orders,payments,notes,jars,prices]=await Promise.all([
        client.from("customer_addresses").select("*").eq("customer_id",id).order("is_default",{ascending:false}).order("created_at",{ascending:true}),
        hasPermission("orders.view")?client.from("orders").select("id,order_number,status,payment_status,ordered_at,grand_total,delivery_date").eq("customer_id",id).order("ordered_at",{ascending:false}):Promise.resolve({data:[],error:null}),
        hasPermission("payments.view")?client.from("payments").select("id,receipt_number,payment_type,method,amount,paid_at,reference_number,order_id").eq("customer_id",id).order("paid_at",{ascending:false}):Promise.resolve({data:[],error:null}),
        client.from("customer_notes").select("id,note,created_at,created_by").eq("customer_id",id).order("created_at",{ascending:false}),
        hasPermission("jars.view")?client.from("jar_balances").select("id,jar_type_id,condition,quantity,holder_type,holder_id").eq("holder_id",id):Promise.resolve({data:[],error:null}),
        client.from("customer_product_prices").select("id,product_id,unit_price,valid_from,valid_until,products(name,sku)").eq("customer_id",id).order("valid_from",{ascending:false})
      ]);
      for(const r of [addresses,orders,payments,notes,jars,prices])if(r.error)throw r.error;
      activeCustomer._addresses=addresses.data||[];activeCustomer._orders=orders.data||[];
      activeCustomer._payments=payments.data||[];activeCustomer._notes=notes.data||[];
      activeCustomer._jars=jars.data||[];activeCustomer._prices=prices.data||[];
      activeCustomer._jarTypes={};
      if(activeCustomer._jars.length){
        const {data:types}=await client.from("jar_types").select("id,name,code").in("id",activeCustomer._jars.map(j=>j.jar_type_id));
        (types||[]).forEach(t=>activeCustomer._jarTypes[t.id]=t);
      }
      const {data:productList}=await client.from("products").select("id,name,sku").eq("organization_id",ORG_ID).eq("status","active").order("name");
      activeCustomer._productList=productList||[];
      renderCustomerProfile();setCustomerView("profile");
    }catch(error){crmNotice("Could not open customer profile: "+error.message,true);setCustomerView("list");}
  }
  function renderCustomerProfile(){
    const c=activeCustomer,a=c._addresses.find(x=>x.is_default)||c._addresses[0]||{};
    $("#customerProfileHeader").innerHTML='<div class="crm-avatar">'+escapeHtml(initials(c.name,c.phone))+'</div><div><span class="eyebrow">'+escapeHtml(c.code)+'</span><h2>'+escapeHtml(c.name)+'</h2><p>'+escapeHtml(customerTypes[c.customer_type]||c.customer_type)+' · '+escapeHtml(a.area||"Area not added")+' · <span class="foundation-pill '+(c.status==="active"?"active":"inactive")+'">'+escapeHtml(c.status)+'</span></p><div class="crm-contact-links"><a href="tel:'+escapeHtml(c.phone)+'">Call '+escapeHtml(c.phone)+'</a>'+(c.whatsapp_phone?'<a target="_blank" rel="noopener" href="https://wa.me/'+digits(c.whatsapp_phone)+'">WhatsApp</a>':"")+(c.email?'<a href="mailto:'+escapeHtml(c.email)+'">'+escapeHtml(c.email)+'</a>':"")+'</div></div>';
    const orderTotal=c._orders.reduce((n,o)=>n+Number(o.grand_total||0),0),paymentTotal=c._payments.filter(p=>p.payment_type==="customer").reduce((n,p)=>n+Number(p.amount||0),0);
    const due=Math.max(0,Number(c.opening_balance||0)+orderTotal-paymentTotal);
    const jarTotal=c._jars.reduce((n,j)=>n+Number(j.quantity||0),0);
    $("#customerProfileMetrics").innerHTML='<article><span>Outstanding</span><strong>'+crmMoney(due)+'</strong></article><article><span>Total orders</span><strong>'+c._orders.length+'</strong></article><article><span>Payments received</span><strong>'+crmMoney(paymentTotal)+'</strong></article><article><span>Jar balance</span><strong>'+jarTotal+'</strong></article>';
    $("#editCustomer").hidden=!hasPermission("customers.update");
    $("[data-customer-tab]").forEach(b=>b.classList.toggle("active",b.dataset.customerTab===activeCustomerTab));
    renderCustomerTab();
  }
  function renderCustomerTab(){
    const c=activeCustomer,n=$("#customerTabContent");
    if(activeCustomerTab==="overview"){
      const a=c._addresses.find(x=>x.is_default)||c._addresses[0]||{};
      n.innerHTML='<div class="crm-overview-grid"><article><h4>Contact information</h4><p><b>Primary:</b> '+escapeHtml(c.phone)+'</p><p><b>Alternate:</b> '+escapeHtml(c.alternate_phone||"—")+'</p><p><b>WhatsApp:</b> '+escapeHtml(c.whatsapp_phone||"—")+'</p><p><b>Email:</b> '+escapeHtml(c.email||"—")+'</p></article><article><h4>Primary delivery address</h4><p>'+escapeHtml([a.address_line1,a.address_line2,a.area,a.landmark,a.postal_code].filter(Boolean).join(", ")||"No delivery address")+'</p><p><b>Billing:</b> '+escapeHtml(c.billing_address||"Same as delivery / not provided")+'</p><p><b>Coordinates:</b> '+(a.latitude&&a.longitude?escapeHtml(a.latitude+", "+a.longitude):"Not provided")+'</p></article><article><h4>Account</h4><p><b>Opening balance:</b> '+crmMoney(c.opening_balance)+'</p><p><b>Customer since:</b> '+crmDate(c.created_at)+'</p><p><b>Internal note:</b> '+escapeHtml(c.notes||"No internal notes")+'</p></article></div>';
    }else if(activeCustomerTab==="orders"){
      n.innerHTML=crmTable(["ORDER","DATE","STATUS","PAYMENT","TOTAL"],c._orders.map(o=>[o.order_number,crmDate(o.ordered_at),o.status,o.payment_status,crmMoney(o.grand_total)]),"No order history yet.");
    }else if(activeCustomerTab==="payments"){
      n.innerHTML=crmTable(["RECEIPT","DATE","METHOD","REFERENCE","AMOUNT"],c._payments.map(p=>[p.receipt_number,crmDate(p.paid_at),p.method,p.reference_number||"—",crmMoney(p.amount)]),"No payment history yet.");
    }else if(activeCustomerTab==="ledger"){
      const entries=[...c._orders.map(o=>({date:o.ordered_at,ref:o.order_number,detail:"Order · "+o.status,debit:Number(o.grand_total),credit:0})),...c._payments.map(p=>({date:p.paid_at,ref:p.receipt_number,detail:"Payment · "+p.method,debit:0,credit:Number(p.amount)}))].sort((a,b)=>new Date(a.date)-new Date(b.date));
      let balance=Number(c.opening_balance||0);
      const rows=[{date:"",ref:"Opening",detail:"Opening balance",debit:balance>0?balance:0,credit:balance<0?Math.abs(balance):0,balance},...entries.map(e=>{balance+=e.debit-e.credit;return {...e,balance};})];
      n.innerHTML='<div class="crm-ledger-summary"><span>Current balance</span><strong>'+crmMoney(balance)+'</strong></div>'+crmTable(["DATE","REFERENCE","DETAIL","DEBIT","CREDIT","BALANCE"],rows.map(r=>[r.date?crmDate(r.date):"—",r.ref,r.detail,crmMoney(r.debit),crmMoney(r.credit),crmMoney(r.balance)]),"No ledger entries.");
    }else if(activeCustomerTab==="addresses"){
      n.innerHTML='<div class="crm-tab-toolbar"><h4>Saved delivery addresses</h4>'+(hasPermission("customers.update")?'<button class="button button-primary" id="addCustomerAddress" type="button">+ Add address</button>':"")+'</div><div class="crm-address-grid">'+c._addresses.map(a=>'<article><div><b>'+escapeHtml(a.label)+'</b>'+(a.is_default?'<span class="foundation-tag">DEFAULT</span>':"")+'</div><p>'+escapeHtml([a.address_line1,a.address_line2,a.area,a.landmark,a.city,a.postal_code].filter(Boolean).join(", "))+'</p><small>'+escapeHtml(a.contact_name||c.name)+' · '+escapeHtml(a.phone||c.phone)+'</small></article>').join("")+'</div><div id="crmAddressFormWrap"></div>';
      $("#addCustomerAddress")?.addEventListener("click",renderNewAddressForm);
    }else if(activeCustomerTab==="jars"){
      n.innerHTML=crmTable(["JAR TYPE","CONDITION","QUANTITY"],c._jars.map(j=>[c._jarTypes[j.jar_type_id]?.name||"Jar",j.condition,j.quantity]),"No jar balance recorded for this customer.")+'<p class="crm-muted">Jar movements are maintained in the jar ledger. This tab shows the current balance by jar type and condition.</p>';
    }else if(activeCustomerTab==="notes"){
      n.innerHTML='<div class="crm-notes-add"><textarea id="newCustomerNote" class="foundation-input" rows="3" maxlength="2000" placeholder="Add an internal note for your team…"></textarea><button id="saveCustomerNote" class="button button-primary" type="button">Add note</button></div><div class="crm-notes-list">'+c._notes.map(note=>'<article><p>'+escapeHtml(note.note)+'</p><small>'+crmDate(note.created_at)+' · Internal team note</small></article>').join("")+'</div>';
      $("#saveCustomerNote").addEventListener("click",saveCustomerNote);
    }else if(activeCustomerTab==="pricing"){
      n.innerHTML='<div class="crm-tab-toolbar"><h4>Customer-specific product prices</h4></div>'+(hasPermission("customers.update")?'<form id="customerPriceForm" class="crm-inline-form"><select id="customerPriceProduct" class="foundation-select" required><option value="">Select product</option>'+c._productList.map(p=>'<option value="'+p.id+'">'+escapeHtml(p.name+' · '+p.sku)+'</option>').join("")+'</select><input id="customerPriceAmount" class="foundation-input" type="number" min="0.01" step="0.01" placeholder="Unit price ₹" required><input id="customerPriceFrom" class="foundation-input" type="date" required value="'+localISODate(new Date())+'"><button class="button button-primary" type="submit">Save price</button></form>':"") + crmTable(["PRODUCT","SKU","UNIT PRICE","VALID FROM","VALID UNTIL"],c._prices.map(p=>[p.products?.name||"Product",p.products?.sku||"—",crmMoney(p.unit_price),crmDate(p.valid_from),p.valid_until?crmDate(p.valid_until):"Open-ended"]),"No customer-specific prices.") ;
      $("#customerPriceForm")?.addEventListener("submit",saveCustomerPrice);
    }
  }
  function crmTable(headers,rows,empty){
    return '<div class="foundation-table-wrap"><table class="foundation-table crm-data-table"><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join("")+'</tr></thead><tbody>'+(rows.length?rows.map(row=>'<tr>'+row.map(v=>'<td>'+escapeHtml(v)+'</td>').join("")+'</tr>').join(""):'<tr><td colspan="'+headers.length+'" class="crm-empty">'+empty+'</td></tr>')+'</tbody></table></div>';
  }
  function renderNewAddressForm(){
    $("#crmAddressFormWrap").innerHTML='<form id="crmAddressForm" class="crm-address-form"><h4>Add delivery address</h4><div class="crm-form-grid"><input name="label" class="foundation-input" placeholder="Label (Home / Shop)" required><input name="contact_name" class="foundation-input" placeholder="Contact person"><input name="phone" class="foundation-input" placeholder="Mobile number"><input name="address_line1" class="foundation-input" placeholder="Address line 1" required><input name="address_line2" class="foundation-input" placeholder="Address line 2"><input name="area" class="foundation-input" placeholder="Area / locality" required><input name="landmark" class="foundation-input" placeholder="Landmark"><input name="postal_code" class="foundation-input" placeholder="PIN code" maxlength="6"></div><label class="crm-check"><input name="is_default" type="checkbox"> Set as default delivery address</label><button class="button button-primary" type="submit">Save address</button></form>';
    $("#crmAddressForm").addEventListener("submit",async e=>{
      e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget).entries());
      if(data.phone&&!validMobile(data.phone)){toast("Enter a valid contact mobile number.");return;}
      try{
        if(data.is_default)await client.from("customer_addresses").update({is_default:false}).eq("customer_id",activeCustomer.id);
        const {error}=await client.from("customer_addresses").insert({customer_id:activeCustomer.id,label:data.label,contact_name:data.contact_name||activeCustomer.name,phone:data.phone||activeCustomer.phone,address_line1:data.address_line1,address_line2:data.address_line2||null,area:data.area,landmark:data.landmark||null,postal_code:data.postal_code||null,is_default:data.is_default==="on",city:"Pune",district:"Pune",state:"Maharashtra"});
        if(error)throw error;await openCustomerProfile(activeCustomer.id);activeCustomerTab="addresses";renderCustomerTab();toast("Delivery address added.");
      }catch(error){toast("Address could not be saved: "+error.message);}
    });
  }
  async function saveCustomerNote(){
    const note=$("#newCustomerNote").value.trim();if(!note){toast("Enter a note first.");return;}
    if(!hasPermission("customers.update")){toast("You do not have permission to add notes.");return;}
    const {error}=await client.from("customer_notes").insert({organization_id:ORG_ID,customer_id:activeCustomer.id,note,created_by:currentUser.id});
    if(error){toast("Note could not be saved: "+error.message);return;}
    await openCustomerProfile(activeCustomer.id);activeCustomerTab="notes";renderCustomerTab();toast("Internal note added.");
  }
  async function saveCustomerPrice(event){
    event.preventDefault();const product=$("#customerPriceProduct").value,price=Number($("#customerPriceAmount").value),date=$("#customerPriceFrom").value;
    if(!product||price<=0||!date)return;
    try{
      const {error}=await client.from("customer_product_prices").upsert({customer_id:activeCustomer.id,product_id:product,unit_price:price,valid_from:date},{onConflict:"customer_id,product_id,valid_from"});
      if(error)throw error;await openCustomerProfile(activeCustomer.id);activeCustomerTab="pricing";renderCustomerTab();toast("Customer-specific price saved.");
    }catch(error){toast("Price could not be saved: "+error.message);}
  }
  function parseCsv(text){
    const rows=[];let row=[],field="",quoted=false;
    for(let i=0;i<text.length;i++){const ch=text[i];if(ch==='"'&&quoted&&text[i+1]==='"'){field+='"';i++;}else if(ch==='"'){quoted=!quoted;}else if(ch===","&&!quoted){row.push(field);field="";}else if((ch==="\n"||ch==="\r")&&!quoted){if(ch==="\r"&&text[i+1]==="\n")i++;row.push(field);if(row.some(v=>v.trim()))rows.push(row);row=[];field="";}else field+=ch;}
    row.push(field);if(row.some(v=>v.trim()))rows.push(row);return rows;
  }
  function csvCell(v){return '"'+String(v??"").replace(/"/g,'""')+'"';}
  function downloadCsv(filename,content){
    const blob=new Blob(["\ufeff"+content],{type:"text/csv;charset=utf-8;"}),url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download=filename;a.click();URL.revokeObjectURL(url);
  }
  function exportCustomerCsv(){
    const headers=["Customer ID","Name","Type","Primary Mobile","Alternate Mobile","WhatsApp","Email","Status","Opening Balance","Billing Address","Delivery Address","Area","Landmark","PIN Code","Notes"];
    const rows=customerRowsCache.map(c=>{const a=(c.customer_addresses||[]).find(x=>x.is_default)||(c.customer_addresses||[])[0]||{};return [c.code,c.name,c.customer_type,c.phone,c.alternate_phone,c.whatsapp_phone,c.email,c.status,c.opening_balance,c.billing_address,a.address_line1,a.area,a.landmark,a.postal_code,c.notes];});
    downloadCsv("aquanic-customers.csv",[headers,...rows].map(r=>r.map(csvCell).join(",")).join("\r\n"));
  }
  async function importCustomerCsv(file){
    const text=await file.text(),rows=parseCsv(text);if(rows.length<2){toast("CSV has no customer rows.");return;}
    const headers=rows[0].map(h=>h.trim().toLowerCase().replace(/[^a-z0-9]+/g,"_"));
    const index=(...names)=>headers.findIndex(h=>names.includes(h));
    const ix={name:index("name","customer_name","business_name"),phone:index("phone","primary_mobile","mobile"),type:index("type","customer_type"),email:index("email"),address:index("delivery_address","address","address_line1"),area:index("area","locality"),landmark:index("landmark"),status:index("status")};
    if(ix.name<0||ix.phone<0){toast("CSV must include Name and Primary Mobile columns.");return;}
    let imported=0,skipped=0;
    for(const row of rows.slice(1)){
      const value=k=>ix[k]>=0?(row[ix[k]]||"").trim():"";
      const name=value("name"),phone=value("phone");
      if(!name||!validMobile(phone)){skipped++;continue;}
      const {data:dupes}=await client.from("customers").select("id").eq("organization_id",ORG_ID).eq("phone",phone).limit(1);
      if(dupes?.length){skipped++;continue;}
      const {data:c,error}=await client.from("customers").insert({organization_id:ORG_ID,name,phone,customer_type:Object.keys(customerTypes).includes(value("type").toLowerCase())?value("type").toLowerCase():"individual",email:value("email")||null,status:["active","inactive","blocked"].includes(value("status").toLowerCase())?value("status").toLowerCase():"active",created_by:currentUser.id}).select("*").single();
      if(error){skipped++;continue;}
      if(value("address")&&value("area")){
        const {error:addressError}=await client.from("customer_addresses").insert({customer_id:c.id,label:"Primary",address_line1:value("address"),area:value("area"),landmark:value("landmark")||null,phone,contact_name:name,is_default:true,city:"Pune",district:"Pune",state:"Maharashtra"});
        if(addressError)skipped++;
      }
      imported++;
    }
    toast("Import complete: "+imported+" added, "+skipped+" skipped.");await loadCustomers();
  }

  async function signOut(){
    if(client?.auth)await client.auth.signOut();
    showLogin("You have been signed out.", "success");
  }

  async function loadSupabaseLibrary(){
    if(window.supabase?.createClient)return window.supabase;
    const urls=[
      "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2",
      "https://unpkg.com/@supabase/supabase-js@2"
    ];
    for(const url of urls){
      try{
        await new Promise((resolve,reject)=>{
          const script=document.createElement("script");
          script.src=url;script.async=true;
          script.onload=resolve;script.onerror=()=>reject(new Error("Could not load "+url));
          document.head.appendChild(script);
        });
        if(window.supabase?.createClient)return window.supabase;
      }catch(error){console.warn("Supabase library load attempt failed:",error.message);}
    }
    throw new Error("The Supabase JavaScript library could not be loaded. Check your internet connection or browser content blockers, then refresh.");
  }
  function requireClient(messageNode){
    if(client?.auth)return true;
    const message="Authentication is not ready. Refresh the page; if this continues, check whether your browser or network is blocking the Supabase library.";
    if(messageNode)showMessage(messageNode,message,"error");
    else toast(message);
    return false;
  }
  function setAuthControlsReady(ready){
    ["#loginForm","#forgotForm","#recoveryForm"].forEach(selector=>{
      const button=$(selector+" button[type=submit]");
      if(button)button.disabled=!ready;
    });
    if(ready){
      const message=$("#loginMessage");
      message.textContent="";
      message.classList.remove("message-visible");
      delete message.dataset.state;
    }
  }
  async function init(){
    setAuthControlsReady(false);
    showMessage($("#loginMessage"),"Connecting securely to Aquanic…","info");
    try{
      if(!cfg.supabaseUrl||!cfg.supabaseAnonKey)throw new Error("Supabase configuration is missing. Check frontend/config.js.");
      const library=await loadSupabaseLibrary();
      if(!library?.createClient)throw new Error("The Supabase library loaded but its createClient function is unavailable.");
      client=library.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{
        auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:"pkce"}
      });
      if(!client?.auth)throw new Error("Supabase client creation did not return an authentication client.");
      window.FieldflowSupabase=client;
      const {data}=client.auth.onAuthStateChange((event,session)=>{
        if(event==="PASSWORD_RECOVERY"){recoveryMode=true;authRoot.hidden=false;workspace.hidden=true;denied.hidden=true;setAuthView("recovery");return;}
        if(event==="SIGNED_OUT"){if(!recoveryMode)showLogin("Your session has ended. Sign in again.");return;}
        if(event==="TOKEN_REFRESHED"||event==="SIGNED_IN"||event==="INITIAL_SESSION"){
          if(session)setTimeout(()=>handleSession(session),0);
        }
      });
      authSubscription=data.subscription;
      setAuthControlsReady(true);
      const {data:sessionData,error}=await client.auth.getSession();
      if(error){showLogin("Could not restore your session: "+error.message,"error");return;}
      if(sessionData.session)await handleSession(sessionData.session);
      else showLogin();
    }catch(error){
      console.error("Fieldflow authentication initialization failed:",error);
      client=null;
      setAuthControlsReady(false);
      showLogin("Authentication could not be initialized: "+(error?.message||"Unknown initialization error"),"error");
    }
  }



  // Module 04 — Orders & Sales
  let orderRowsCache=[], activeOrder=null, orderCustomers=[], orderProducts=[], orderCustomerPriceMap={};
  const orderStatuses={draft:"Draft",confirmed:"Confirmed",partially_dispatched:"Partially dispatched",dispatched:"Dispatched",delivered:"Delivered",cancelled:"Cancelled"};
  const orderCurrency=new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2});
  function setOrderView(view){
    $("#ordersListView").hidden=view!=="list";
    $("#orderEditor").hidden=view!=="editor";
    $("#orderDetailView").hidden=view!=="detail";
  }
  function orderNotice(message,error=false){
    const node=$("#ordersNotice");node.textContent=message;node.hidden=!message;node.dataset.state=error?"error":"info";
  }
  function orderDate(value){return value?new Intl.DateTimeFormat("en-IN",{day:"2-digit",month:"short",year:"numeric"}).format(new Date(value)):"—";}
  function orderStatusPill(status){return '<span class="foundation-pill '+(status==="confirmed"||status==="delivered"?"active":status==="cancelled"?"inactive":"pending")+'">'+escapeHtml(orderStatuses[status]||status||"—")+'</span>';}
  async function loadOrders(){
    if(!client||!hasPermission("orders.view"))return;
    $("#newOrder").hidden=!hasPermission("orders.create");
    const body=$("#orderRows");body.innerHTML='<tr><td colspan="8">Loading orders…</td></tr>';
    try{
      const {data,error}=await client.from("orders").select("id,order_number,customer_id,status,payment_status,ordered_at,delivery_date,grand_total,assigned_to,customers(name,phone)").eq("organization_id",ORG_ID).order("ordered_at",{ascending:false}).limit(500);
      if(error)throw error;
      orderRowsCache=data||[];
      $("#ordersTotal").textContent=orderRowsCache.length.toLocaleString("en-IN");
      $("#ordersDraft").textContent=orderRowsCache.filter(o=>o.status==="draft").length.toLocaleString("en-IN");
      $("#ordersConfirmedValue").textContent=orderCurrency.format(orderRowsCache.filter(o=>["confirmed","partially_dispatched","dispatched","delivered"].includes(o.status)).reduce((n,o)=>n+Number(o.grand_total||0),0));
      renderOrderRows();orderNotice("");
    }catch(error){
      body.innerHTML='<tr><td colspan="8" class="crm-empty">Could not load orders: '+escapeHtml(error.message)+'</td></tr>';
      orderNotice(error.message,true);
    }
  }
  function renderOrderRows(){
    const q=$("#orderSearch").value.trim().toLowerCase(),status=$("#orderStatusFilter").value,from=$("#orderFromDate").value,to=$("#orderToDate").value;
    const rows=orderRowsCache.filter(o=>{
      const customer=o.customers||{},hay=[o.order_number,customer.name,customer.phone].join(" ").toLowerCase();
      const day=String(o.ordered_at||"").slice(0,10);
      return (!q||hay.includes(q))&&(!status||o.status===status)&&(!from||day>=from)&&(!to||day<=to);
    });
    $("#orderRows").innerHTML=rows.map(o=>{
      const c=o.customers||{};
      return '<tr><td><button class="crm-customer-link" type="button" data-order-open="'+o.id+'"><strong>'+escapeHtml(o.order_number)+'</strong><small>'+escapeHtml(o.payment_status.replace(/_/g," "))+'</small></button></td><td><strong>'+escapeHtml(c.name||"Customer")+'</strong><small class="crm-muted">'+escapeHtml(c.phone||"")+'</small></td><td>'+orderDate(o.ordered_at)+'</td><td>'+orderDate(o.delivery_date)+'</td><td>'+orderStatusPill(o.status)+'</td><td>'+escapeHtml((o.payment_status||"unpaid").replace(/_/g," "))+'</td><td><strong>'+orderCurrency.format(Number(o.grand_total||0))+'</strong></td><td><button class="button button-light crm-view-button" type="button" data-order-open="'+o.id+'">View ↗</button></td></tr>';
    }).join("")||'<tr><td colspan="8" class="crm-empty">No orders match these filters.</td></tr>';
    $("[data-order-open]").forEach(b=>b.addEventListener("click",()=>openOrderDetail(b.dataset.orderOpen)));
  }
  async function loadOrderOptions(selectedCustomerId=""){
    const [customersResult,productsResult]=await Promise.all([
      client.from("customers").select("id,code,name,phone,status,customer_addresses(id,label,address_line1,address_line2,area,landmark,city,postal_code,is_default)").eq("organization_id",ORG_ID).eq("status","active").order("name"),
      client.from("products").select("id,sku,name,track_inventory,units(name,symbol),product_prices(price,valid_from,valid_until)").eq("organization_id",ORG_ID).eq("status","active").order("name")
    ]);
    if(customersResult.error)throw customersResult.error;
    if(productsResult.error)throw productsResult.error;
    orderCustomers=customersResult.data||[];orderProducts=productsResult.data||[];
    $("#orderCustomer").innerHTML='<option value="">Select customer</option>'+orderCustomers.map(c=>'<option value="'+c.id+'">'+escapeHtml(c.name)+' · '+escapeHtml(c.code)+'</option>').join("");
    $("#orderCustomer").value=selectedCustomerId||"";
    await loadOrderAddresses(selectedCustomerId);
    await loadOrderCustomerPrices(selectedCustomerId);
  }
  async function loadOrderAddresses(customerId){
    const customer=orderCustomers.find(c=>c.id===customerId),addresses=customer?.customer_addresses||[];
    $("#orderAddress").innerHTML='<option value="">Select delivery address</option>'+addresses.map(a=>'<option value="'+a.id+'">'+escapeHtml((a.label||"Address")+" — "+[a.address_line1,a.area].filter(Boolean).join(", ")+(a.is_default?" (Default)":""))+'</option>').join("");
    const preferred=addresses.find(a=>a.is_default)||addresses[0];
    if(preferred)$("#orderAddress").value=preferred.id;
  }
  async function loadOrderCustomerPrices(customerId){
    orderCustomerPriceMap={};
    if(customerId){
      const {data,error}=await client.from("customer_product_prices").select("product_id,unit_price,valid_from,valid_until").eq("customer_id",customerId);
      if(error)throw error;
      const today=localISODate(new Date());
      (data||[]).filter(p=>p.valid_from<=today&&(!p.valid_until||p.valid_until>=today)).forEach(p=>{
        if(!orderCustomerPriceMap[p.product_id]||p.valid_from>orderCustomerPriceMap[p.product_id].valid_from)orderCustomerPriceMap[p.product_id]=p;
      });
    }
    refreshOrderLineProducts();calculateOrderTotals();
  }
  function getOrderProductPrice(product){
    if(!product)return null;
    const custom=orderCustomerPriceMap[product.id];
    if(custom)return Number(custom.unit_price);
    const today=localISODate(new Date()),prices=(product.product_prices||[]).filter(p=>p.valid_from<=today&&(!p.valid_until||p.valid_until>=today)).sort((a,b)=>String(b.valid_from).localeCompare(String(a.valid_from)));
    return prices.length?Number(prices[0].price):null;
  }
  function orderProductOptions(selected=""){
    return '<option value="">Select product</option>'+orderProducts.map(p=>{
      const price=getOrderProductPrice(p),unit=p.units?.symbol||p.units?.name||"unit";
      return '<option value="'+p.id+'" '+(p.id===selected?"selected":"")+'>'+escapeHtml(p.name)+' · '+escapeHtml(p.sku)+' · '+(price===null?"Price not set":orderCurrency.format(price)+"/"+escapeHtml(unit))+'</option>';
    }).join("");
  }
  function refreshOrderLineProducts(){
    $(".orders-line-product").forEach(select=>{
      const selected=select.value;select.innerHTML=orderProductOptions(selected);
    });
  }
  function addOrderLine(item=null){
    const row=document.createElement("div");row.className="orders-line";
    row.innerHTML='<select class="foundation-select orders-line-product" required>'+orderProductOptions(item?.product_id||"")+'</select><input class="foundation-input orders-line-qty" type="number" min="0.01" step="0.01" value="'+(item?.quantity??1)+'" aria-label="Quantity"><span class="orders-line-price">—</span><input class="foundation-input orders-line-discount" type="number" min="0" step="0.01" value="'+(item?.discount_amount??0)+'" aria-label="Discount amount"><strong class="orders-line-total">₹0.00</strong><button class="orders-line-remove" type="button" aria-label="Remove product">×</button>';
    $("#orderLines").appendChild(row);
    row.querySelectorAll("select,input").forEach(input=>input.addEventListener("change",calculateOrderTotals));
    row.querySelector(".orders-line-remove").addEventListener("click",()=>{row.remove();calculateOrderTotals();});
    calculateOrderTotals();
  }
  function calculateOrderTotals(){
    let subtotal=0,discount=0,valid=true;
    $(".orders-line").forEach(row=>{
      const product=orderProducts.find(p=>p.id===row.querySelector(".orders-line-product").value),qty=Number(row.querySelector(".orders-line-qty").value)||0,disc=Number(row.querySelector(".orders-line-discount").value)||0,price=getOrderProductPrice(product);
      if(!product||price===null||qty<=0){valid=false;row.querySelector(".orders-line-price").textContent=price===null?"No price":"—";row.querySelector(".orders-line-total").textContent="—";return;}
      const gross=qty*price,lineDiscount=Math.min(disc,gross),lineTotal=gross-lineDiscount;
      subtotal+=gross;discount+=lineDiscount;
      row.querySelector(".orders-line-price").textContent=orderCurrency.format(price);
      row.querySelector(".orders-line-total").textContent=orderCurrency.format(lineTotal);
    });
    $("#orderSubtotal").textContent=orderCurrency.format(subtotal);
    $("#orderDiscount").textContent=orderCurrency.format(discount);
    $("#orderGrandTotal").textContent=orderCurrency.format(subtotal-discount);
    $("#orderPriceHint").textContent=valid?"Prices are based on the active customer-specific rate where available, otherwise the active product price.":"Choose products with an active price and enter a positive quantity.";
    return {subtotal,discount,total:subtotal-discount,valid};
  }
  function setOrderFormMessage(message,state="info"){showMessage($("#orderFormMessage"),message,state);}
  async function openOrderEditor(order=null){
    if(!hasPermission("orders.create")){toast("You do not have permission to create orders.");return;}
    if(order&&order.status!=="draft"){toast("Only draft orders can be edited.");return;}
    activeOrder=order;
    $("#orderForm").reset();$("#orderLines").innerHTML="";$("#orderFormMessage").textContent="";
    $("#orderEditorTitle").textContent=order?"Edit "+order.order_number:"Create order";
    await loadOrderOptions(order?.customer_id||"");
    $("#orderDeliveryDate").value=order?.delivery_date||"";
    $("#orderSource").value=order?.source||"admin";
    $("#orderCustomerNote").value=order?.customer_note||"";
    $("#orderInternalNote").value=order?.internal_note||"";
    if(order?.customer_address_id)$("#orderAddress").value=order.customer_address_id;
    if(order?.order_items?.length)order.order_items.forEach(i=>addOrderLine({product_id:i.product_id,quantity:i.quantity,discount_amount:i.discount_amount}));
    else addOrderLine();
    setOrderView("editor");
  }
  async function saveOrderForm(event){
    event.preventDefault();
    if(!requireClient($("#orderFormMessage")))return;
    const customerId=$("#orderCustomer").value,lines=$(".orders-line").map(row=>({product_id:row.querySelector(".orders-line-product").value,quantity:Number(row.querySelector(".orders-line-qty").value),discount_amount:Number(row.querySelector(".orders-line-discount").value)||0}));
    if(!customerId){setOrderFormMessage("Select a customer before saving.","error");return;}
    if(!lines.length||lines.some(i=>!i.product_id||!Number.isFinite(i.quantity)||i.quantity<=0||i.discount_amount<0)){setOrderFormMessage("Add valid products, positive quantities and non-negative discounts.","error");return;}
    const totals=calculateOrderTotals();if(!totals.valid){setOrderFormMessage("One or more products have no active price. Add a price in the product master before creating the order.","error");return;}
    const button=$("#saveOrder");button.disabled=true;button.textContent="Saving order…";
    try{
      const {data,error}=await client.rpc("save_aquanic_order",{
        p_order_id:activeOrder?.id||null,p_customer_id:customerId,p_customer_address_id:$("#orderAddress").value||null,
        p_delivery_date:$("#orderDeliveryDate").value||null,p_source:$("#orderSource").value,
        p_customer_note:$("#orderCustomerNote").value.trim()||null,p_internal_note:$("#orderInternalNote").value.trim()||null,p_items:lines
      });
      if(error)throw error;
      const result=Array.isArray(data)?data[0]:data;
      toast((activeOrder?"Order updated: ":"Order created: ")+(result.order_number||""));
      await loadOrders();await openOrderDetail(result.id);
    }catch(error){setOrderFormMessage("Could not save order: "+error.message,"error");}
    finally{button.disabled=false;button.textContent="Save draft order";}
  }
  async function openOrderDetail(id){
    if(!hasPermission("orders.view"))return;
    try{
      const {data,error}=await client.from("orders").select("*,customers(id,code,name,phone,whatsapp_phone,email),customer_addresses(id,label,address_line1,address_line2,area,landmark,city,postal_code,phone),order_items(id,product_id,quantity,dispatched_quantity,unit_price,tax_rate,discount_amount,line_total,products(name,sku,units(symbol,name)))").eq("id",id).eq("organization_id",ORG_ID).single();
      if(error)throw error;
      activeOrder=data;
      const [historyResult,assignedResult]=await Promise.all([
        client.from("order_status_history").select("id,from_status,to_status,note,changed_at,changed_by").eq("order_id",id).order("changed_at",{ascending:true}),
        data.assigned_to?client.from("profiles").select("id,full_name,status").eq("id",data.assigned_to).maybeSingle():Promise.resolve({data:null,error:null})
      ]);
      if(historyResult.error)throw historyResult.error;
      if(assignedResult.error)throw assignedResult.error;
      activeOrder.history=historyResult.data||[];activeOrder.assignee=assignedResult.data||null;
      renderOrderDetail();setOrderView("detail");
    }catch(error){orderNotice("Could not open order: "+error.message,true);setOrderView("list");}
  }
  async function loadOrderStaff(){
    const {data,error}=await client.from("organization_members").select("user_id,role,profiles(full_name,status)").eq("organization_id",ORG_ID).eq("active",true).order("role");
    if(error)throw error;
    return (data||[]).filter(m=>["delivery_staff","delivery","delivery_manager"].includes(m.role)&&m.profiles?.status==="active");
  }
  function renderOrderDetail(){
    const o=activeOrder,c=o.customers||{},a=o.customer_addresses||{};
    $("#orderDetailHeader").innerHTML='<div><span class="eyebrow">'+escapeHtml(o.order_number)+'</span><h2>'+escapeHtml(c.name||"Customer")+'</h2><p>'+orderStatusPill(o.status)+' <span class="crm-muted">· '+orderDate(o.ordered_at)+'</span></p></div><div class="orders-detail-total"><span>Order total</span><strong>'+orderCurrency.format(Number(o.grand_total||0))+'</strong></div>';
    $("#orderDetailMetrics").innerHTML='<article><span>Subtotal</span><strong>'+orderCurrency.format(o.subtotal)+'</strong></article><article><span>Discount</span><strong>'+orderCurrency.format(o.discount_total)+'</strong></article><article><span>Payment status</span><strong>'+escapeHtml((o.payment_status||"unpaid").replace(/_/g," "))+'</strong></article><article><span>Delivery date</span><strong>'+orderDate(o.delivery_date)+'</strong></article>';
    $("#orderDetailCustomer").innerHTML='<p><b>'+escapeHtml(c.name||"")+'</b></p><p>'+escapeHtml(c.phone||"")+'</p><p>'+escapeHtml([a.address_line1,a.address_line2,a.area,a.landmark,a.city,a.postal_code].filter(Boolean).join(", ")||"No delivery address selected")+'</p><p><span class="crm-muted">Source:</span> '+escapeHtml(o.source||"admin")+'</p><p><span class="crm-muted">Customer note:</span> '+escapeHtml(o.customer_note||"—")+'</p>';
    $("#orderDetailItems").innerHTML=crmTable(["PRODUCT","SKU","QTY","UNIT PRICE","DISCOUNT","LINE TOTAL"],(o.order_items||[]).map(i=>[i.products?.name||"Product",i.products?.sku||"—",i.quantity,orderCurrency.format(i.unit_price),orderCurrency.format(i.discount_amount),orderCurrency.format(i.line_total)]),"No order lines.");
    $("#orderStatusTimeline").innerHTML=(o.history||[]).map(h=>'<div class="orders-timeline-item"><i></i><div><b>'+escapeHtml(orderStatuses[h.to_status]||h.to_status)+'</b><p>'+escapeHtml(h.note||"Status updated")+'</p><small>'+orderDate(h.changed_at)+'</small></div></div>').join("")||'<p class="crm-muted">No status history.</p>';
    $("#editOrder").hidden=!(o.status==="draft"&&hasPermission("orders.create"));
    $("#confirmOrder").hidden=!(o.status==="draft"&&hasPermission("orders.confirm"));
    $("#cancelOrder").hidden=!(["draft","confirmed"].includes(o.status)&&hasPermission("orders.cancel"));
    $("#printOrder").hidden=false;
    renderOrderAssignment();
  }
  async function renderOrderAssignment(){
    const node=$("#orderAssignment"),o=activeOrder;
    node.innerHTML='<p><b>Assigned to:</b> '+escapeHtml(o.assignee?.full_name||"Not assigned")+'</p>';
    if(!hasPermission("orders.assign")||["cancelled","delivered"].includes(o.status))return;
    try{
      const staff=await loadOrderStaff();
      node.innerHTML='<p><b>Assigned to:</b> '+escapeHtml(o.assignee?.full_name||"Not assigned")+'</p><div class="orders-assignment-row"><select id="orderAssignStaff" class="foundation-select"><option value="">Unassigned</option>'+staff.map(m=>'<option value="'+m.user_id+'" '+(m.user_id===o.assigned_to?"selected":"")+'>'+escapeHtml(m.profiles?.full_name||m.user_id)+' · '+escapeHtml(m.role)+'</option>').join("")+'</select><button id="saveOrderAssignment" class="button button-light" type="button">Save</button></div>';
      $("#saveOrderAssignment").addEventListener("click",async()=>{
        const button=$("#saveOrderAssignment");button.disabled=true;
        try{const {error}=await client.rpc("assign_aquanic_order",{p_order_id:o.id,p_staff_id:$("#orderAssignStaff").value||null});if(error)throw error;toast("Order assignment updated.");await openOrderDetail(o.id);await loadOrders();}
        catch(error){toast("Could not assign order: "+error.message);}finally{button.disabled=false;}
      });
    }catch(error){node.innerHTML+='<p class="crm-muted">Staff list unavailable: '+escapeHtml(error.message)+'</p>';}
  }
  async function confirmCurrentOrder(){
    if(!activeOrder)return;
    const button=$("#confirmOrder");button.disabled=true;
    try{const {error}=await client.rpc("confirm_aquanic_order",{p_order_id:activeOrder.id});if(error)throw error;toast("Order confirmed and warehouse stock reserved.");await loadOrders();await openOrderDetail(activeOrder.id);}
    catch(error){toast("Could not confirm order: "+error.message);}
    finally{button.disabled=false;}
  }
  async function cancelCurrentOrder(){
    if(!activeOrder||!window.confirm("Cancel this order? Any active stock reservation will be released."))return;
    const button=$("#cancelOrder");button.disabled=true;
    try{const {error}=await client.rpc("cancel_aquanic_order",{p_order_id:activeOrder.id,p_reason:"Cancelled from Fieldflow"});if(error)throw error;toast("Order cancelled and reservations released.");await loadOrders();await openOrderDetail(activeOrder.id);}
    catch(error){toast("Could not cancel order: "+error.message);}
    finally{button.disabled=false;}
  }
  function printCurrentOrder(){
    if(!activeOrder)return;
    const o=activeOrder,c=o.customers||{},a=o.customer_addresses||{},win=window.open("","_blank","width=820,height=900");
    if(!win){toast("Allow pop-ups to print this order.");return;}
    const rows=(o.order_items||[]).map(i=>'<tr><td>'+escapeHtml(i.products?.name||"Product")+'</td><td>'+escapeHtml(i.products?.sku||"—")+'</td><td>'+escapeHtml(i.quantity)+'</td><td>'+orderCurrency.format(i.unit_price)+'</td><td>'+orderCurrency.format(i.discount_amount)+'</td><td>'+orderCurrency.format(i.line_total)+'</td></tr>').join("");
    win.document.write('<!doctype html><html><head><title>'+escapeHtml(o.order_number)+'</title><style>body{font:14px Arial,sans-serif;color:#17233b;padding:32px}header{display:flex;justify-content:space-between;border-bottom:2px solid #7256c8;padding-bottom:16px}h1{font-size:24px;margin:0}small{color:#65718a}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{padding:10px;border-bottom:1px solid #ddd;text-align:left}th{font-size:11px}tfoot td{font-weight:bold}.total{text-align:right;font-size:20px;margin-top:20px}.note{margin-top:28px;color:#65718a;font-size:12px}@media print{button{display:none}}</style></head><body><header><div><h1>AQUANIC</h1><p>Freshness in Every Drop.</p></div><div><h2>Sales Order</h2><b>'+escapeHtml(o.order_number)+'</b><p>'+orderDate(o.ordered_at)+'</p></div></header><h3>Customer</h3><p><b>'+escapeHtml(c.name||"")+'</b><br>'+escapeHtml(c.phone||"")+'<br>'+escapeHtml([a.address_line1,a.address_line2,a.area,a.landmark,a.city,a.postal_code].filter(Boolean).join(", "))+'</p><table><thead><tr><th>Product</th><th>SKU</th><th>Qty</th><th>Rate</th><th>Discount</th><th>Amount</th></tr></thead><tbody>'+rows+'</tbody></table><div class="total">Total: '+orderCurrency.format(o.grand_total)+'</div><p class="note">Order copy only — not a GST tax invoice. Tax calculation is not configured in this module.</p><script>window.onload=()=>window.print();<\/script></body></html>');
    win.document.close();
  }


  // Orders & Sales event handlers
  $("#newOrder").addEventListener("click",()=>openOrderEditor().catch(error=>toast("Could not open order form: "+error.message)));
  $("#refreshOrders").addEventListener("click",loadOrders);
  $("#orderSearch").addEventListener("input",renderOrderRows);
  ["#orderStatusFilter","#orderFromDate","#orderToDate"].forEach(selector=>$(selector).addEventListener("change",renderOrderRows));
  $("#orderCustomer").addEventListener("change",async()=>{
    try{await loadOrderAddresses($("#orderCustomer").value);await loadOrderCustomerPrices($("#orderCustomer").value);}
    catch(error){setOrderFormMessage("Could not load customer pricing: "+error.message,"error");}
  });
  $("#addOrderLine").addEventListener("click",()=>addOrderLine());
  $("#orderForm").addEventListener("submit",saveOrderForm);
  $("#cancelOrderEdit").addEventListener("click",()=>setOrderView(activeOrder?"detail":"list"));
  $("#cancelOrderEditBottom").addEventListener("click",()=>setOrderView(activeOrder?"detail":"list"));
  $("#backToOrders").addEventListener("click",()=>{setOrderView("list");loadOrders();});
  $("#editOrder").addEventListener("click",()=>openOrderEditor(activeOrder).catch(error=>toast("Could not edit order: "+error.message)));
  $("#confirmOrder").addEventListener("click",confirmCurrentOrder);
  $("#cancelOrder").addEventListener("click",cancelCurrentOrder);
  $("#printOrder").addEventListener("click",printCurrentOrder);

  // Customer CRM event handlers
  $("#addCustomer").addEventListener("click",()=>openCustomerEditor());
  $("#cancelCustomerEdit").addEventListener("click",closeCustomerEditor);
  $("#cancelCustomerEditBottom").addEventListener("click",closeCustomerEditor);
  $("#customerForm").addEventListener("submit",saveCustomer);
  $("#customerSearch").addEventListener("input",renderCustomerRows);
  $("#customerAreaFilter").addEventListener("change",renderCustomerRows);
  $("#customerTypeFilter").addEventListener("change",renderCustomerRows);
  $("#customerStatusFilter").addEventListener("change",renderCustomerRows);
  $("#backToCustomers").addEventListener("click",()=>{setCustomerView("list");loadCustomers();});
  $("#editCustomer").addEventListener("click",()=>openCustomerEditor(activeCustomer,activeCustomer._addresses.find(a=>a.is_default)||activeCustomer._addresses[0]||null));
  $("[data-customer-tab]").forEach(button=>button.addEventListener("click",()=>{activeCustomerTab=button.dataset.customerTab;renderCustomerProfile();}));
  $("#exportCustomers").addEventListener("click",exportCustomerCsv);
  $("#importCustomers").addEventListener("change",async e=>{const file=e.target.files?.[0];if(file)await importCustomerCsv(file);e.target.value="";});

  $("#loginForm").addEventListener("submit",async event=>{
    event.preventDefault();
    const button=$("#loginForm button[type=submit]"),message=$("#loginMessage");
    if(!requireClient(message))return;
    button.disabled=true;button.querySelector("span").textContent="Signing in…";
    try{
      const {data,error}=await client.auth.signInWithPassword({email:$("#loginEmail").value.trim(),password:$("#loginPassword").value});
      if(error)throw error;
      await handleSession(data.session);
    }catch(error){
      if(client)await client.auth.signOut({scope:"local"});
      showMessage(message,error.message||"Unable to sign in. Check your email and password.","error");
    }finally{button.disabled=false;button.querySelector("span").textContent="Sign in to Fieldflow";}
  });
  $("#togglePassword").addEventListener("click",()=>{
    const input=$("#loginPassword"),show=input.type==="password";input.type=show?"text":"password";$("#togglePassword").textContent=show?"Hide":"Show";
  });
  $("#showForgot").addEventListener("click",()=>{
    $("#forgotEmail").value=$("#loginEmail").value.trim();setAuthView("forgot");$("#forgotEmail").focus();
  });
  $("#backToLogin").addEventListener("click",()=>setAuthView("login"));
  $("#forgotForm").addEventListener("submit",async event=>{
    event.preventDefault();const button=$("#forgotForm button[type=submit]");if(!requireClient($("#forgotMessage")))return;button.disabled=true;
    try{
      const {error}=await client.auth.resetPasswordForEmail($("#forgotEmail").value.trim(),{redirectTo:window.location.origin+window.location.pathname});
      if(error)throw error;
      showMessage($("#forgotMessage"),"If this address is registered, a password reset link has been sent. Check your inbox and spam folder.","success");
    }catch(error){showMessage($("#forgotMessage"),error.message,"error");}
    finally{button.disabled=false;}
  });
  $("#recoveryForm").addEventListener("submit",async event=>{
    event.preventDefault();const password=$("#newPassword").value,confirm=$("#confirmPassword").value;
    if(password.length<8){showMessage($("#recoveryMessage"),"Use at least 8 characters.","error");return;}
    if(password!==confirm){showMessage($("#recoveryMessage"),"The passwords do not match.","error");return;}
    const button=$("#recoveryForm button[type=submit]");if(!requireClient($("#recoveryMessage")))return;button.disabled=true;
    try{
      const {error}=await client.auth.updateUser({password});if(error)throw error;
      recoveryMode=false;showMessage($("#loginMessage"),"Password updated. Sign in with your new password.","success");await client.auth.signOut();
    }catch(error){showMessage($("#recoveryMessage"),error.message,"error");}
    finally{button.disabled=false;}
  });
  $("#profileForm").addEventListener("submit",async event=>{
    event.preventDefault();const button=$("#profileForm button[type=submit]");if(!requireClient($("#profileMessage")))return;button.disabled=true;
    try{
      const {data,error}=await client.from("profiles").update({full_name:$("#profileName").value.trim(),phone:$("#profilePhone").value.trim()||null}).eq("id",currentUser.id).select("id,full_name,phone,status").single();
      if(error)throw error;currentProfile=data;showWorkspace();showMessage($("#profileMessage"),"Your profile has been updated.","success");
    }catch(error){showMessage($("#profileMessage"),"Could not update profile: "+error.message,"error");}
    finally{button.disabled=false;}
  });
  $$(".foundation-nav").forEach(button=>button.addEventListener("click",()=>setPanel(button.dataset.panel)));
  $$(".dashboard-range").forEach(button=>button.addEventListener("click",()=>setDashboardPreset(button.dataset.range)));
  $("#applyDashboardRange").addEventListener("click",()=>{
    dashboardPreset="custom";
    $$(".dashboard-range").forEach(button=>button.classList.toggle("active",button.dataset.range==="custom"));
    loadDashboard();
  });
  $("#refreshDashboard").addEventListener("click",loadDashboard);
  setDashboardPreset("today");
    $("#inviteStaffToggle").addEventListener("click",()=>{$("#inviteStaffForm").hidden=false;$("#inviteName").focus();});
  $("#cancelInvite").addEventListener("click",()=>{$("#inviteStaffForm").hidden=true;$("#inviteStaffForm").reset();$("#inviteMessage").textContent="";});
  $("#inviteStaffForm").addEventListener("submit",async event=>{
    event.preventDefault();
    const button=$("#inviteStaffForm button[type=submit]");button.disabled=true;button.textContent="Sending invitation…";
    try{
      const result=await callStaffAdmin("invite-staff",{
        name:$("#inviteName").value.trim(),
        email:$("#inviteEmail").value.trim(),
        role:$("#inviteRole").value,
        redirectTo:window.location.origin+window.location.pathname
      });
      showMessage($("#inviteMessage"),"Invitation sent to "+result.member.email+". They must accept the email invitation before signing in.","success");
      $("#inviteStaffForm").reset();await loadTeam();
    }catch(error){showMessage($("#inviteMessage"),error.message,"error");}
    finally{button.disabled=false;button.textContent="Send invitation ↗";}
  });
  $("#permissionRoleSelect").addEventListener("change",()=>{
    const role=$("#permissionRoleSelect").value;
    const roleMap={};teamRolePermissions.forEach(row=>(roleMap[row.role]||(roleMap[row.role]=[])).push(row.permission_code));
    renderPermissionEditor(roleMap);
    $("#permissionMessage").textContent="";
  });
  $("#saveRolePermissions").addEventListener("click",async()=>{
    const button=$("#saveRolePermissions");button.disabled=true;button.textContent="Saving…";
    try{
      const role=$("#permissionRoleSelect").value;
      const result=await callStaffAdmin("save-role-permissions",{role,permissions:[...selectedPermissionCodes]});
      showMessage($("#permissionMessage"),"Saved "+result.permissionCount+" permissions for "+roleLabel(role)+".","success");
      toast("Role permissions saved.");
      await loadTeam();
    }catch(error){showMessage($("#permissionMessage"),error.message,"error");}
    finally{button.disabled=false;button.textContent="Save role permissions";}
  });
  $("#refreshTeam").addEventListener("click",loadTeam);
  $("#logoutButton").addEventListener("click",signOut);
  $("#topLogout").addEventListener("click",signOut);
  $("#deniedSignOut").addEventListener("click",signOut);
  window.addEventListener("hashchange",()=>{
    if(!currentUser)return;
    if(location.hash!=="#foundation")location.hash="#foundation";
  });
  document.addEventListener("visibilitychange",async()=>{
    if(document.visibilityState!=="visible"||!client)return;
    const {data}=await client.auth.getSession();
    if(!data.session)showLogin("Your session expired. Please sign in again.","warning");
  });
  init();
})();