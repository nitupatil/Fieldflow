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
    setPanel("overview");
  }
  async function handleSession(session){
    if(!session){currentUser=null;currentMember=null;currentProfile=null;currentPermissions=[];showLogin();return;}
    try{
      await loadWorkspaceContext(session.user);
    }catch(error){
      await client.auth.signOut({scope:"local"});
      showDenied(error.message);
    }
  }
  function setPanel(name){
    const panels={overview:"#overviewPanel",profile:"#profilePanel",team:"#teamPanel"};
    if(!panels[name])name="overview";
    Object.entries(panels).forEach(([key,selector])=>$(selector).hidden=key!==name);
    $$(".foundation-nav").forEach(button=>button.classList.toggle("active",button.dataset.panel===name));
    $("#panelTitle").textContent={overview:"Workspace overview",profile:"My profile",team:"Team & access"}[name];
    if(name==="team")loadTeam();
  }
  function canManageTeam(){
    return currentMember?.role==="admin"||currentPermissions.includes("staff.permissions");
  }
  let teamRoles = [], teamRolePermissions = [], permissionCatalog = [];
  let selectedPermissionCodes = new Set();
  function hasPermission(code){return currentMember?.role==="admin"||currentPermissions.includes(code);}
  function canManageTeam(){return hasPermission("staff.view")||hasPermission("staff.create")||hasPermission("staff.update")||hasPermission("staff.permissions");}
  async function callStaffAdmin(action,payload={}){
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
        const roleCell=canEdit?'<select class="foundation-select" data-role="'+member.user_id+'">'+options+'</select>':escapeHtml(roleLabel(member.role));
        const actions=member.user_id===currentUser.id?'<span class="foundation-self">You</span>':(canEdit?'<button class="button button-light foundation-save" data-save="'+member.user_id+'">Save</button><button class="button button-light foundation-toggle" data-toggle="'+member.user_id+'" data-active="'+String(member.active)+'">'+(member.active?"Deactivate":"Activate")+'</button>':'—');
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
  async function signOut(){
    if(client)await client.auth.signOut();
    showLogin("You have been signed out.", "success");
  }

  async function init(){
    if(!window.supabase?.createClient||!cfg.supabaseUrl||!cfg.supabaseAnonKey){
      showLogin("The authentication service could not be initialized. Check the Supabase configuration and refresh.","error");return;
    }
    client=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{
      auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:"pkce"}
    });
    window.FieldflowSupabase=client;
    const {data}=client.auth.onAuthStateChange((event,session)=>{
      if(event==="PASSWORD_RECOVERY"){recoveryMode=true;authRoot.hidden=false;workspace.hidden=true;denied.hidden=true;setAuthView("recovery");return;}
      if(event==="SIGNED_OUT"){if(!recoveryMode)showLogin("Your session has ended. Sign in again.");return;}
      if(event==="TOKEN_REFRESHED"||event==="SIGNED_IN"||event==="INITIAL_SESSION"){
        if(session)setTimeout(()=>handleSession(session),0);
      }
    });
    authSubscription=data.subscription;
    const {data:sessionData,error}=await client.auth.getSession();
    if(error){showLogin("Could not restore your session: "+error.message,"error");return;}
    if(sessionData.session)await handleSession(sessionData.session);
    else showLogin();
  }

  $("#loginForm").addEventListener("submit",async event=>{
    event.preventDefault();
    const button=$("#loginForm button[type=submit]"),message=$("#loginMessage");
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
    event.preventDefault();const button=$("#forgotForm button[type=submit]");button.disabled=true;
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
    const button=$("#recoveryForm button[type=submit]");button.disabled=true;
    try{
      const {error}=await client.auth.updateUser({password});if(error)throw error;
      recoveryMode=false;showMessage($("#loginMessage"),"Password updated. Sign in with your new password.","success");await client.auth.signOut();
    }catch(error){showMessage($("#recoveryMessage"),error.message,"error");}
    finally{button.disabled=false;}
  });
  $("#profileForm").addEventListener("submit",async event=>{
    event.preventDefault();const button=$("#profileForm button[type=submit]");button.disabled=true;
    try{
      const {data,error}=await client.from("profiles").update({full_name:$("#profileName").value.trim(),phone:$("#profilePhone").value.trim()||null}).eq("id",currentUser.id).select("id,full_name,phone,status").single();
      if(error)throw error;currentProfile=data;showWorkspace();showMessage($("#profileMessage"),"Your profile has been updated.","success");
    }catch(error){showMessage($("#profileMessage"),"Could not update profile: "+error.message,"error");}
    finally{button.disabled=false;}
  });
  $$(".foundation-nav").forEach(button=>button.addEventListener("click",()=>setPanel(button.dataset.panel)));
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