(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const key = 'velostaff-direct-admin-v3';
  const backup = window.KV_CATALOG || {plugins: [], settings: {}};
  let state, page = 'overview', editor = null, emergencyEditor = null, analyticsPeriod = 'day', dragMode = false, dragging = null;
  // Keep manual category collapse choices when add/edit triggers a re-render.
  const collapsedCategoriesKey = 'velostaff-admin-collapsed-categories-v1';
  let collapsedCategories = new Set();
  try { collapsedCategories = new Set(JSON.parse(localStorage.getItem(collapsedCategoriesKey) || '[]')); } catch (_) {}
  const categoryStateKey = (os, id) => `${os}:${id}`;
  const saveCollapsedCategories = () => localStorage.setItem(collapsedCategoriesKey, JSON.stringify([...collapsedCategories]));
  const online = location.protocol !== 'file:';
  const updates=online&&'BroadcastChannel' in window?new BroadcastChannel('velostaff-catalog'):null;
  let token = sessionStorage.getItem('velostaff-api-token') || '';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const title = os => os === 'mac' ? 'macOS' : 'Windows';

  async function api(path, method = 'GET', payload) {
    const headers = token ? { authorization: `Bearer ${token}` } : {};
    if (method!=='GET' && /^\/admin\/(plugins|layout)/.test(path) && state?.revision) headers['x-catalog-revision']=state.revision;
    if (payload !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(`/api${path}`, { method, headers, body: payload === undefined ? undefined : JSON.stringify(payload) });
    const data = await response.json().catch(() => null);
    if (!data) throw Error('No API response. Reload and try again.');
    if (response.ok && state && path.startsWith('/admin/layout') && data.revision){
      if(state.revision!==data.revision)state.canUndo=false;
      state.revision=data.revision;
    }
    if(response.status===401&&path!=='/login'){sessionStorage.removeItem('velostaff-api-token');location.reload();throw Error('Sign in again.')}
    if (!response.ok) throw new Error(data.error || 'Server error');
    if(method!=='GET' && /^\/admin\/(plugins|layout|organize|emergency|settings)/.test(path))updates?.postMessage('refresh');
    return data;
  }
  async function loadOnline() {
    const data = await api('/admin/bootstrap');
    state = { revision:data.revision,canUndo:data.canUndo, plugins:data.plugins || [], layout:data.layout || {mac:[],windows:[]}, settings:data.settings || {}, emergency:data.emergency || {enabled:false,plugins:[]}, requests:data.requests || [], moderators:data.moderators || [], actor:data.actor || {role:'admin',name:'Admin'}, analytics:data.analytics || {liveVisitors:0,pageViews24h:0} };
    analyticsPeriod='day';
    state.plugins.forEach(p => { p.platformCategories ??= {}; p.platformCategories.mac ??= p.category || 'General'; p.platformCategories.windows ??= p.category || 'General'; });
  }
  function load() {
    try { state = JSON.parse(localStorage.getItem(key) || ''); } catch (_) {}
    state ??= {plugins: backup.plugins || [], layout:{mac:[],windows:[]}, settings: backup.settings || {}, emergency: {enabled:false,plugins:[]}, requests:[], moderators:[], actor:{role:'admin',name:'Admin'},analytics:{liveVisitors:0,pageViews24h:0}};
    state.actor ??= {role:'admin',name:'Admin'}; state.plugins ??= []; state.requests ??= [];
    state.emergency ??= {enabled:false,plugins:[]}; state.emergency.plugins ??= [];
    // Old shared categories are copied once, then Mac and Windows stay independent.
    state.plugins.forEach(p => {
      p.platformCategories ??= {};
      p.platformCategories.mac ??= p.category || 'General';
      p.platformCategories.windows ??= p.category || 'General';
    });
    ensureLayout();
  }
  function save(keepUndo=false) { if (!online){if(!keepUndo){state.canUndo=false;delete state.undo}localStorage.setItem(key, JSON.stringify(state))} }
  function toast(msg) { const el = $('#toast'); if (!el) return; el.textContent = msg; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 2300); }
  function cat(p, os) { return p.platformCategories?.[os] || p.category || 'General'; }
  function ensureLayout() {
    state.layout ??= {mac:[],windows:[]};
    for (const os of ['mac','windows']) {
      const groups=new Map();
      state.plugins.filter(p=>p.platforms?.[os]?.url).forEach(p=>{const name=cat(p,os);if(!groups.has(name))groups.set(name,[]);groups.get(name).push(p.id)});
      const old=Array.isArray(state.layout[os])?state.layout[os]:[], used=new Set(), next=[];
      for(const entry of old){
        if(entry?.type==='spacer'&&entry.id){next.push({type:'spacer',id:entry.id});continue}
        if(entry?.type!=='category'||!entry.name||used.has(entry.name))continue;
        used.add(entry.name);const ids=groups.get(entry.name)||[], seen=new Set(), items=[];
        for(const item of Array.isArray(entry.items)?entry.items:[]){
          if(item?.type==='spacer'&&item.id&&!seen.has(item.id)){seen.add(item.id);items.push({type:'spacer',id:item.id})}
          if(item?.type==='plugin'&&ids.includes(item.id)&&!seen.has('p:'+item.id)){seen.add('p:'+item.id);items.push({type:'plugin',id:item.id})}
        }
        ids.forEach(id=>{if(!seen.has('p:'+id))items.push({type:'plugin',id})});next.push({type:'category',id:entry.id||crypto.randomUUID(),name:entry.name,items});
      }
      groups.forEach((ids,name)=>{if(!used.has(name))next.push({type:'category',id:crypto.randomUUID(),name,items:ids.map(id=>({type:'plugin',id}))})});
      state.layout[os]=next;
    }
  }
  function layoutFor(os){ensureLayout();return state.layout[os]}
  const {icon,emblem,pretty,folder,systems,has,find}=Velo;
  const localPreview=['127.0.0.1','localhost'].includes(location.hostname);
  const isOwner=()=>state.actor?.role==='admin';
  let libraryOS='windows', query='', chosenFolder='', organization, onlineSources=[], syncNote='', syncing=false;
  const pages={overview:'Overview',plugins:'Plugins',organize:'Organizer',messages:'Messages',emergency:'Emergency',settings:'Settings',security:'Security'};
  function nav(){
    const group=keys=>keys.map(id=>`<button data-page="${id}" class="${page===id?'active':''}">${icon(id)}${pages[id]}${id==='messages'&&state.requests.length?`<b>${state.requests.length}</b>`:''}</button>`).join('');
    return `<aside class="sidebar"><div class="side-brand"><span class="brand-square">${emblem}</span><span class="admin-type" role="img" aria-label="Velo Staff">${Velo.wordmark}</span></div>
      <nav class="side-nav"><span>Workspace</span>${group(isOwner()?['overview','plugins','organize','messages']:['plugins','messages'])}
        ${isOwner()?'<span>Management</span>'+group(['emergency','settings','security']):''}</nav>
      <div class="side-base"><a href="index.html" target="_blank" rel="noopener">${icon('out')} Open website</a>
       <div class="profile"><span>${esc(state.actor.name[0].toUpperCase())}</span><div>${esc(state.actor.name)}<small>${isOwner()?'Administrator':'Moderator'}</small></div>
       ${online?'<button id="signOut" aria-label="Sign out">'+icon('exit')+'</button>':''}</div></div></aside>`;
  }
  function alt(v='') {return `<div class="link-row"><input aria-label="Alternative link" type="url" value="${esc(v)}" placeholder="https://…" pattern="https?://.+"><button class="table-action danger" type="button" data-remove>Remove</button></div>`}
  function pluginRow(p,os){
    const n=1+(p.platforms?.[os]?.alternatives||[]).length;
    return `<div class="plugin-row" data-row="${esc(p.id)}"><div>${dragMode?'<span class="grab">⠿</span>':''}<strong>${esc(pretty(p.title))}</strong>
      <small>${esc(p.version||'1.0')} · ${n} link${n>1?'s':''}${p.platforms[os].fileName?' · '+esc(p.platforms[os].fileName):''}</small></div>
      <div><button class="table-action" data-edit="${esc(p.id)}" data-os="${os}">${icon('edit')} Edit</button>
      ${isOwner()?`<button class="table-action danger" data-delete="${esc(p.id)}">Delete</button>`:''}</div></div>`;
  }
  function categoriesV2(os) {
    const entries=layoutFor(os), pluginsById=new Map(state.plugins.map(p=>[p.id,p]));
    if (!entries.some(entry=>entry.type==='category')) return '<div class="empty">No plugins yet. Use Add plugin to create one.</div>';
    return entries.map(entry=>{
      if(entry.type==='spacer') return `<div class="admin-layout-space" data-layout-kind="top-spacer" data-layout-os="${os}" data-layout-id="${esc(entry.id)}"><span>SPACING</span>${state.actor?.role==='moderator'?'':`<button class="table-action danger" data-remove-spacing="${esc(entry.id)}" data-os="${os}">REMOVE</button>`}</div>`;
      const pluginIds=new Set(entry.items.filter(item=>item.type==='plugin').map(item=>item.id));
      const count=[...pluginIds].filter(id=>pluginsById.get(id)?.platforms?.[os]?.url).length;
      const children=entry.items.map(item=>{
        if(item.type==='spacer') return `<div class="admin-layout-space child-space" data-layout-kind="child-spacer" data-layout-os="${os}" data-layout-id="${esc(item.id)}" data-layout-parent="${esc(entry.id)}"><span>SPACING</span>${state.actor?.role==='moderator'?'':`<button class="table-action danger" data-remove-spacing="${esc(item.id)}" data-os="${os}">REMOVE</button>`}</div>`;
        const p=pluginsById.get(item.id); return p?pluginRow(p,os,entry.id):'';
      }).join('');
      const actions=state.actor?.role==='moderator'?'':`<button class="table-action" type="button" data-add-spacing="${os}" data-parent="${esc(entry.id)}">+ Gap</button><button class="category-pencil" type="button" title="Rename ${title(os)} category" data-rename-category-id="${esc(entry.id)}" data-os="${os}">Rename</button>`;
      const collapseKey=categoryStateKey(os,entry.id);
      return `<details class="plugin-category" data-name="${esc(entry.name)}" data-collapse-key="${esc(collapseKey)}" ${!dragMode&&collapsedCategories.has(collapseKey)?'':'open'} data-layout-kind="category" data-layout-os="${os}" data-layout-id="${esc(entry.id)}"><summary><span>${icon("folder")}${esc(folder(entry.name))}</span><b>${count}</b>${actions}${icon('expand')}</summary>${children}</details>`;
    }).join('');
  }
  function form(os){
    const p=editor.plugin||{title:'',version:'1.0'}, d=p.platforms?.[os]||{};
    const options=state.layout[os].filter(c=>c.name).map(c=>c.name).sort();
    return `<form class="inline-plugin-form" data-form data-os="${os}"><div class="inline-head"><h3>${editor.plugin?'Edit':'Add'} plugin</h3><button aria-label="Close" type="button" data-cancel>${icon('close')}</button></div>
      <div class="inline-fields">
      <label>Platform<select name="os" ${editor.plugin?'disabled':''}>${systems.map(k=>`<option value="${k}" ${k===os?'selected':''}>${title(k)}</option>`).join('')}</select></label>
      <label>Version<input name="version" required maxlength="40" value="${esc(p.version||'1.0')}"></label>
      <label class="wide">Plugin name<input name="pluginTitle" maxlength="120" required value="${esc(p.title)}" placeholder="e.g. Deep Glow 2"></label>
      <label class="wide">Primary download link<input name="url" type="url" required pattern="https?://.+" placeholder="https://…" value="${esc(d.url)}"></label>
      <div class="wide"><div class="link-heading">Alternative links<button class="table-action" type="button" data-add>+ Add link</button></div><div class="alternatives">${(d.alternatives||[]).map(alt).join('')}</div></div>
      <div class="wide"><label>Installer filename <small>Optional, only the name is read</small></label><div class="link-row"><input aria-label="Installer filename" name="fileName" maxlength="220" value="${esc(d.fileName)}" placeholder="Saber_v1.0.zip"><button type="button" id="browse" class="secondary">Choose file</button><input id="pick" type="file" hidden></div></div>
      <div class="wide"><label>Folder<input name="category" list="category-list" maxlength="80" value="${esc(cat(p,os))}"></label>
        <datalist id="category-list">${options.map(n=>`<option value="${esc(n)}">`).join('')}</datalist>
        <div id="suggestion"></div></div>
      <label class="wide">Description<textarea name="description" maxlength="1200" rows="2">${esc(p.description)}</textarea></label>
      </div>
      <div class="dialog-actions"><span role="alert" class="error"></span><button type="button" class="secondary" data-cancel>Cancel</button><button class="primary">${editor.plugin?'Save changes':'Add plugin'}</button></div></form>`;
  }
  function openEditor(os,plugin=null){
    editor={os,plugin};
    const dlg=$('#dialog');
    dlg.innerHTML=form(os);
    const f=dlg.querySelector('form'), fields=f.elements, model=VeloOrganizer.train(state,onlineSources);
    let manual=!!plugin;
    const suggest=()=>{
      const sys=fields.os.value;
      if(sys!==f.dataset.os){
        $('#category-list').innerHTML=state.layout[sys].filter(c=>c.name).map(c=>'<option value="'+esc(c.name)+'">').join('');
        manual=false;
      }
      f.dataset.os=sys;
      const item={...plugin,title:fields.pluginTitle.value,platforms:{[sys]:{url:fields.url.value,fileName:fields.fileName.value}}};
      const result=model.predict(item,sys);
      if(!manual)fields.category.value=result.status==='ready'?result.to:'General';
      $('#suggestion').textContent=result.to?'Suggested folder · '+result.to+' — '+result.reason:'Choose a folder or type a new name.';
    };
    fields.category.oninput=()=>{manual=true};
    for(const name of ['pluginTitle','url','fileName','os'])fields[name].oninput=suggest;
    $('#browse').onclick=()=>$('#pick').click();
    $('#pick').onchange=e=>{if(e.target.files[0]){fields.fileName.value=e.target.files[0].name;suggest()}};
    dlg.querySelectorAll('[data-cancel]').forEach(b=>b.onclick=()=>dlg.close());
    dlg.onclose=()=>{editor=null};dlg.showModal();fields.pluginTitle.focus();suggest();
  }
  function plugins(){
    const os=libraryOS, folders=layoutFor(os).filter(c=>c.name);
    if(!folders.some(c=>c.name===chosenFolder))chosenFolder='';
    return `<div class="library-bar"><div class="tabs">${systems.map(s=>`<button data-platform="${s}" class="${s===os?'active':''}">${icon(s)}${title(s)} <b>${state.plugins.filter(p=>has(p,s)).length}</b></button>`).join('')}</div>
      <div class="actions">${isOwner()?`<button data-add-spacing="${os}" class="secondary">+ Spacing</button><button id="dragModeToggle" class="secondary">${dragMode?'Finish sorting':'Reorder'}</button><button data-page="organize" class="secondary">${icon('organize')}Organize</button>`:''}</div></div>
      ${dragMode?'<p class="note">Drag folders and rows to reorder. Each drop saves automatically.</p>':''}
      <div class="filters"><label class="search">${icon('search')}<input type="search" id="filter" placeholder="Search by name, version or publisher" aria-label="Search plugins" value="${esc(query)}"></label>
      <select id="folderFilter" aria-label="Filter by folder"><option value="">All folders</option>${folders.map(c=>`<option value="${esc(c.name)}" ${c.name===chosenFolder?'selected':''}>${esc(folder(c.name))}</option>`).join('')}</select>
      <button class="secondary" id="collapse">Collapse all</button></div>
      <div class="categorized-list">${categoriesV2(os)}</div><div class="empty" id="noMatch" hidden>No matching plugins.</div>`;
  }
  function overview(){
    const a=state.analytics||{}, series=(a.series||[]).map((s,i,all)=>{
      if(a.period!=='day')return s;
      const date=new Date();date.setUTCDate(date.getUTCDate()-(all.length-i-1));
      return {...s,label:date.toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'})};
    }), peak=Math.max(1,...series.map(s=>s.value)),total=state.plugins.length;
    const stats=[['Library',total,'Total plugins','plugins'],['Windows',state.plugins.filter(p=>has(p,'windows')).length,'Plugins','windows'],['macOS',state.plugins.filter(p=>has(p,'mac')).length,'Plugins','mac'],['Live visitors',a.liveVisitors||0,'Last 90 seconds','overview']];
    return `<div class="stats">${stats.map(([name,value,caption,mark])=>`<article><span>${icon(mark)}${name}</span><strong>${value}</strong><small>${caption}</small></article>`).join('')}</div>
      <div class="overview-grid"><section class="content-box"><div class="analytics-head"><h3>Website traffic</h3><select id="analyticsPeriod" aria-label="Analytics period">
        ${Object.entries({day:'30 days',week:'12 weeks',month:'12 months',year:'5 years'}).map(([id,t])=>`<option value="${id}" ${analyticsPeriod===id?'selected':''}>${t}</option>`).join('')}</select></div>
        <p>${a.pageViews24h||0} ${a.pageViews24h===1?'view':'views'} in 24 hours · ${a.views30d||0} in 30 days</p>
        <div class="chart">${series.some(item=>item.value)?series.map(item=>`<div title="${esc(item.label)} · ${item.value}" style="height:${Math.max(1,item.value*100/peak)}%"><b>${item.value}</b></div>`).join(''):'<p>Traffic will appear here after the first visit.</p>'}</div>
        <div class="dates"><span>${esc(series[0]?.label)}</span><span>${esc(series.at(-1)?.label)}</span></div></section>
        <section class="content-box action-card"><h3>Quick actions</h3>${[['plugins','Browse library'],['organize','Organize folders'],['messages','Plugin requests · '+state.requests.length],['settings','Website settings']].map(([id,t])=>`<button data-page="${id}">${icon(id)}${t}${icon('arrow')}</button>`).join('')}</section></div>
      <section class="content-box recent"><h3>Recently updated</h3>${[...state.plugins].sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||''))).slice(0,5).map(p=>{
        const sys=systems.find(k=>has(p,k));if(!sys)return '';
        return `<button data-os="${sys}" data-edit="${esc(p.id)}">${icon(sys)}<strong>${esc(pretty(p.title))}</strong><small>${esc(p.version)}</small><small>${esc(folder(cat(p,sys)))}</small>${icon('edit')}</button>`;
      }).join('')||'<p>No plugins added yet.</p>'}</section>`;
  }
  function messages() {
    const rows=state.requests.map(r=>`<article class="message-row"><label class="message-check" title="Select message"><input type="checkbox" data-request-select value="${esc(r.id)}"><i></i></label><div class="message-copy"><strong>${esc(r.pluginName||r.name||'Untitled request')}</strong><small>${esc(r.platform||'')} ${r.email?`· ${esc(r.email)}`:''}${r.name?` · ${esc(r.name)}`:''}</small>${r.message?`<p>${esc(r.message)}</p>`:''}</div><time>${r.createdAt?esc(new Date(r.createdAt).toLocaleString()):''}</time><button class="table-action danger" type="button" data-delete-request="${esc(r.id)}">DELETE</button></article>`).join('');
    return `<div class="section-row"><div><div class="red-label">VISITOR REQUESTS</div><h3>MESSAGES<span>.</span></h3><p>${state.requests.length} saved request${state.requests.length===1?'':'s'}.</p></div></div><section class="content-box messages-box">${state.requests.length?`<div class="message-toolbar"><label class="select-all"><input id="selectAllRequests" type="checkbox"> SELECT ALL</label><span id="selectedRequestCount">0 SELECTED</span><button id="deleteSelectedRequests" class="secondary compact" type="button" disabled>DELETE SELECTED</button><button id="deleteAllRequests" class="table-action danger" type="button">DELETE ALL</button></div><div class="message-list">${rows}</div>`:'<div class="empty">No plugin requests yet.</div>'}</section>`;
  }
  function emergencyForm(os) {
    if (!emergencyEditor || emergencyEditor.os !== os) return '';
    const p=emergencyEditor.plugin, d=p.platforms[os]||{};
    return `<form class="inline-plugin-form" data-emergency-form data-os="${os}"><div class="inline-head">ADD ${title(os)} EMERGENCY PLUGIN</div><div class="inline-fields"><label>PLUGIN NAME<input name="title" required value="${esc(p.title)}"></label><label>VERSION<input name="version" required value="${esc(p.version||'1.0')}"></label><label>PRIMARY LINK<input name="url" type="url" required value="${esc(d.url||'')}"></label></div><label class="alt-title">ALTERNATIVE LINKS</label><div class="alternatives">${(d.alternatives||[]).map(alt).join('')}</div><button class="secondary compact" type="button" data-emergency-add>+ ADD MORE</button><button class="primary inline-save">ADD ${title(os)} EMERGENCY PLUGIN</button></form>`;
  }
  function emergencyPanel(os) {
    const items=(state.emergency.plugins||[]).filter(p=>p.platforms?.[os]?.url), links=items.reduce((sum,p)=>sum+1+(p.platforms[os].alternatives||[]).filter(Boolean).length,0);
    return `<section class="platform-card emergency-card"><div class="platform-title"><h4>${title(os)} EMERGENCY PLUGINS</h4><span>${links} LINK${links===1?'':'S'}</span></div><button class="primary" data-emergency-start="${os}">+ ADD ${title(os)} EMERGENCY PLUGIN</button>${emergencyForm(os)}<div class="plugin-list">${items.length?items.map(p=>`<div class="plugin-row"><div><strong>${esc(p.title)}</strong><small>v${esc(p.version||'1.0')} · ${1+(p.platforms[os].alternatives||[]).filter(Boolean).length} links</small></div><button class="table-action danger" data-emergency-delete="${esc(p.id)}">Delete</button></div>`).join(''):'<div class="empty">No emergency plugins</div>'}</div></section>`;
  }
  function emergency() { const e=state.emergency; return `<div class="section-row"><div><div class="red-label">ADMIN ONLY</div><h3>EMERGENCY<span>.</span></h3></div></div><div class="danger-box"><div class="red-label">CURRENT MODE</div><div class="emergency-state">${e.enabled?'ON':'OFF'}</div><p>Normal plugins are hidden only while this mode is active. Emergency plugins remain available.</p><button id="toggleEmergency" class="primary">${e.enabled?'DEACTIVATE':'ACTIVATE'} EMERGENCY MODE</button></div><div class="platform-columns emergency-panels">${emergencyPanel('mac')}${emergencyPanel('windows')}</div>`; }
  function settings() { const s=state.settings; return `<div class="section-row"><div><div class="red-label">PUBLIC WEBSITE</div><h3>SETTINGS<span>.</span></h3></div></div><form id="settingsForm" class="content-box admin-form"><label>SITE NAME<input name="siteName" value="${esc(s.siteName||'VELO STAFF')}"></label><label>DISCORD LINK<input name="discordUrl" value="${esc(s.discordUrl||'')}"></label><label>TAGLINE<input name="tagline" value="${esc(s.tagline||'')}"></label><label>HEADER ANNOUNCEMENT<input name="announcement" value="${esc(s.announcement||'')}"></label><button class="primary">SAVE SETTINGS</button></form>`; }
  function security() {
    const mods = state.moderators || [];
    return `<div class="section-row"><div><div class="red-label">ADMIN ACCESS CONTROL</div><h3>SECURITY<span>.</span></h3><p>Create moderator accounts for Plugins and Messages only. Settings, Emergency and Security stay admin-only.</p></div></div><section class="content-box security-box"><h4>RESET ADMIN PASSWORD</h4><p>Set a new 8+ character admin password. Your Cloudflare emergency password remains a recovery login.</p><form id="adminPasswordForm" class="admin-form"><label>NEW ADMIN PASSWORD<input name="password" type="password" minlength="8" required autocomplete="new-password"></label><button class="primary">SAVE ADMIN PASSWORD</button></form></section><section class="content-box security-box"><h4>ADD MODERATOR</h4><form id="moderatorForm" class="admin-form two-col"><label>USERNAME<input name="username" required minlength="3" maxlength="40" placeholder="e.g. shivam"></label><label>PASSWORD<input name="password" type="password" minlength="8" required autocomplete="new-password"></label><button class="primary">CREATE MODERATOR</button></form><div class="plugin-list">${mods.length ? mods.map(m=>`<div class="plugin-row"><div><strong>${esc(m.username)}</strong><small>Moderator · Plugins + Messages only</small></div><div><button class="table-action" data-reset-mod="${esc(m.id)}">RESET PASSWORD</button><button class="table-action danger" data-delete-mod="${esc(m.id)}">REMOVE</button></div></div>`).join('') : '<div class="empty">No moderators created yet.</div>'}</div></section>`;
  }
  async function saveLayout() {
    ensureLayout();
    if (online) state.layout=(await api('/admin/layout','POST',{layout:state.layout})).layout || state.layout;
    else save();
  }
  async function addSpacing(os, parentId='') {
    try {
      ensureLayout();
      if(online) state.layout=(await api('/admin/layout/spacers','POST',{platform:os,categoryId:parentId})).layout || state.layout;
      else { const item={type:'spacer',id:crypto.randomUUID()}; if(parentId){const c=layoutFor(os).find(x=>x.id===parentId);if(c)c.items.push(item)}else layoutFor(os).push(item);save(); }
      render();toast('Spacing added');
    } catch(error) { toast(error.message); }
  }
  async function removeSpacing(os, spacerId) {
    try {
      if(online) state.layout=(await api('/admin/layout/spacers','DELETE',{platform:os,spacerId})).layout || state.layout;
      else { state.layout[os]=layoutFor(os).filter(x=>x.id!==spacerId).map(x=>x.type==='category'?{...x,items:x.items.filter(i=>i.id!==spacerId)}:x);save(); }
      render();toast('Spacing removed');
    } catch(error) { toast(error.message); }
  }
  function moveItem(list, fromId, targetId) {
    const source=list.findIndex(item=>item.id===fromId), target=list.findIndex(item=>item.id===targetId);
    if(source<0||target<0||source===target)return false;
    const [item]=list.splice(source,1);list.splice(target,0,item);return true;
  }
  function enableDragAndDrop() {
    if(page!=='plugins'||!dragMode)return;
    document.querySelectorAll('.plugin-category,.plugin-row,.admin-layout-space').forEach(el=>{
      const category=el.closest('.plugin-category');
      if(el.classList.contains('plugin-row')) { const edit=el.querySelector('[data-edit]'); el.dataset.layoutKind='plugin';el.dataset.layoutOs=edit?.dataset.os||'';el.dataset.layoutId=edit?.dataset.edit||'';el.dataset.layoutParent=category?.dataset.layoutId||''; }
      el.draggable=true;el.classList.add('layout-draggable');
      el.addEventListener('dragstart',event=>{event.stopPropagation();dragging={kind:el.dataset.layoutKind,os:el.dataset.layoutOs,id:el.dataset.layoutId,parent:el.dataset.layoutParent||''};event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',dragging.id);el.classList.add('is-dragging')});
      el.addEventListener('dragend',()=>{dragging=null;document.querySelectorAll('.is-dragging,.is-drag-over').forEach(node=>node.classList.remove('is-dragging','is-drag-over'))});
      el.addEventListener('dragover',event=>{if(!dragging||dragging.os!==el.dataset.layoutOs)return;const sameLevel=(dragging.parent||'')===(el.dataset.layoutParent||'');const sourceTop=!dragging.parent,targetTop=!el.dataset.layoutParent;if((sourceTop&&targetTop)||(dragging.parent&&sameLevel)){event.preventDefault();event.dataTransfer.dropEffect='move';el.classList.add('is-drag-over')}});
      el.addEventListener('dragleave',()=>el.classList.remove('is-drag-over'));
      el.addEventListener('drop',async event=>{event.preventDefault();el.classList.remove('is-drag-over');if(!dragging||dragging.id===el.dataset.layoutId)return;const sameLevel=(dragging.parent||'')===(el.dataset.layoutParent||'');if(dragging.os!==el.dataset.layoutOs||!sameLevel)return;const list=dragging.parent?layoutFor(dragging.os).find(x=>x.id===dragging.parent)?.items:layoutFor(dragging.os);if(!list||!moveItem(list,dragging.id,el.dataset.layoutId))return;try{await saveLayout();render();toast('Order saved')}catch(error){toast(error.message);await loadOnline();render()}});
    });
  }
  function organize(){
    organization=VeloOrganizer.train(state,onlineSources).rows();
    const ready=organization.filter(r=>r.status==='ready').length;
    const review=organization.filter(r=>r.status==='review').length;
    const choices=new Set(organization.flatMap(r=>[r.from,r.to]).filter(Boolean));
    const line=(r,i)=>`<div class="move" data-index="${i}" data-status="${r.status}">
        <label><input type="checkbox" aria-label="Move ${esc(r.title)}" ${r.status==='ready'?'checked':''}>
        <span><strong>${esc(pretty(r.title))}</strong><small>${title(r.os)} · ${esc(r.version)} · ${esc(folder(r.from))}</small></span></label>
        <div class="to">${icon('arrow')}<input type="text" maxlength="80" list="destinations" aria-label="Destination for ${esc(r.title)}" value="${esc(r.to)}" placeholder="Choose or type a folder"></div>
        <small>${esc(r.reason)} ${r.source&&Velo.safe(r.source)?`<a href="${esc(r.source)}" target="_blank" rel="noopener noreferrer">Source ↗</a>`:''}</small></div>`;
    const group=(status,label,count,open)=>`<details class="batch" ${open&&count?'open':''}><summary>${label}<b>${count}</b>${icon('expand')}</summary>
      ${organization.map((r,i)=>r.status===status?line(r,i):'').join('')}</details>`;
    return `<section class="content-box org-intro"><div class="org-heading">${icon('organize')}<div><h3>Match by publisher</h3>
       <p>Checks installer names, titles, links and existing folders. Only selected rows will move.</p></div></div>
       <div class="org-options">${online?`<button id="sync" class="secondary" ${syncing?'disabled':''}>${icon('refresh')} ${syncing?'Checking…':'Sync publishers'}</button>`:''}
       <small>${esc(syncNote||'Local matching is ready. Online sync checks public product lists without sharing your files or links.')}</small></div></section>
       <datalist id="destinations">${[...choices].sort().map(n=>`<option value="${esc(n)}">`).join('')}</datalist>
       <div class="batch-toolbar"><label><input type="checkbox" id="selectReady" ${ready?'checked':''}> Select ready matches</label>
       <div class="actions">${state.canUndo?'<button class="secondary" id="undo">Undo last move</button>':''}<button id="applyMoves" class="primary">Apply moves</button></div></div>
       ${group('ready','Ready to move',ready,true)}${group('review','Needs review',review,!ready)}${group('kept','Already filed',organization.length-ready-review,false)}`;
  }
  function organizerEvents(){
    const rows=[...document.querySelectorAll('.move')], apply=$('#applyMoves'), select=$('#selectReady');
    if(syncing)for(const el of document.querySelectorAll('.batch-toolbar button,.batch-toolbar input,.move input'))el.disabled=true;
    let edited=false;
    const changes=()=>rows.flatMap(el=>{
      const {id,os,from}=organization[+el.dataset.index], value=el.querySelector('input[type=text]').value.trim();
      const to=state.layout[os].find(c=>c.name?.toLowerCase()===value.toLowerCase())?.name||value;
      return el.querySelector('input').checked && to && to!==from?[{id,os,from,to}]:[];
    });
    function count(){
      const n=changes().length;
      apply.disabled=!n||syncing;apply.textContent='Apply '+n+(n===1?' move':' moves');
      const ready=rows.filter(el=>el.dataset.status==='ready'), k=ready.filter(el=>el.querySelector('input').checked).length;
      select.disabled=syncing||!ready.length;select.checked=k>0&&k===ready.length;select.indeterminate=k>0&&k<ready.length;
    }
    count();
    select.onchange=()=>{edited=true;for(const el of rows)if(el.dataset.status==='ready')el.querySelector('input').checked=select.checked;count()};
    for(const el of rows)el.oninput=e=>{edited=true;if(e.target.type==='text')el.querySelector('input').checked=!!e.target.value.trim();count()};
    if($('#sync'))$('#sync').onclick=async()=>{
      if(edited&&!confirm('Reset this selection and check online directories?'))return;
      syncing=true;syncNote='Looking up publisher directories…';render();
      try{
        const {sources,total}=await api('/admin/publishers');
        onlineSources=sources;
        syncNote=sources.length+' of '+total+' directories responded. New online matches require review.';
      }catch{syncNote='Directories unavailable. Local matching still works.'}
      finally{syncing=false;if(page==='organize'&&!$('#dialog')?.open)render()}
    };
    async function commit(undo){
      const moves=changes();
      if(syncing||(!undo&&!moves.length))return;
      if(undo&&!confirm('Restore the folders and order from before the last move?'))return;
      apply.disabled=true;
      const controls=[...document.querySelectorAll('.batch-toolbar button,.batch-toolbar input,#sync,.move input')];
      controls.forEach(el=>el.disabled=true);
      try {
        if(online){
          const result=await api('/admin/organize','POST',{revision:state.revision,undo,moves:undo?[]:moves});
          Object.assign(state,result);
        }else{
          const before=structuredClone(state);
          try{
            if(undo){
              state.plugins=state.undo.plugins;state.layout=state.undo.layout;
              delete state.undo;state.canUndo=false;
            }else{
              state.undo={plugins:before.plugins,layout:before.layout};
              for(const row of moves)state.plugins.find(p=>p.id===row.id).platformCategories[row.os]=row.to;
              state.canUndo=true;ensureLayout();
            }
            save(true);
          }catch(error){state=before;throw error}
        }
        render();toast(undo?'Original folders restored':moves.length+' listings moved');
      }catch(error){controls.forEach(el=>el.disabled=false);count();toast(error.message)}
    }
    apply.onclick=()=>commit(false);
    if($('#undo'))$('#undo').onclick=()=>commit(true);
  }
  function libraryEvents(){
    const groups=[...document.querySelectorAll('details.plugin-category')];
    const index=new Map(state.plugins.map(p=>[p.id,p]));
    function applyFilters(){
      let matches=0;
      for(const group of groups){
        const name=group.dataset.name;
        let count=0;
        for(const row of group.querySelectorAll('[data-row]')){
          row.hidden=!!query&&!find(index.get(row.dataset.row),query);
          if(!row.hidden)count++;
        }
        group.hidden=!!((chosenFolder&&name!==chosenFolder)||(query&&!count));
        group.querySelector('summary b').textContent=count;
        if(!group.hidden){matches++;if(query||chosenFolder)group.open=true}
      }
      for(const space of document.querySelectorAll('.admin-layout-space'))space.hidden=!!(query||chosenFolder);
      $('#noMatch').hidden=!!matches||!groups.length;
      $('#collapse').textContent=groups.some(g=>!g.hidden&&g.open)?'Collapse all':'Expand all';
    }
    $('#filter').oninput=e=>{query=e.target.value;applyFilters()};
    $('#folderFilter').onchange=e=>{chosenFolder=e.target.value;applyFilters()};
    $('#collapse').onclick=()=>{
      const open=!groups.some(g=>!g.hidden&&g.open);
      groups.forEach(g=>{if(!g.hidden)g.open=open});
      $('#collapse').textContent=open?'Collapse all':'Expand all';
    };
    groups.forEach(g=>g.ontoggle=()=>{
      if(!query&&!chosenFolder&&!dragMode){
        if(g.open)collapsedCategories.delete(g.dataset.collapseKey);else collapsedCategories.add(g.dataset.collapseKey);
        saveCollapsedCategories();
      }
      $('#collapse').textContent=groups.some(row=>!row.hidden&&row.open)?'Collapse all':'Expand all';
    });
    document.querySelectorAll('[data-platform]').forEach(b=>b.onclick=()=>{libraryOS=b.dataset.platform;chosenFolder='';render()});
    if($('#dragModeToggle'))$('#dragModeToggle').onclick=()=>{dragMode=!dragMode;query=chosenFolder='';render()};
    applyFilters();enableDragAndDrop();
  }
  function render(){
    if(!isOwner()&&!['plugins','messages'].includes(page))page='plugins';
    const view={overview,plugins,organize,messages,emergency,settings,security}[page]();
    const status=!online?'Browser storage':localPreview?'Local preview':'Connected';
    $('#app').innerHTML=`${nav()}<div class="admin-main"><header class="admin-top"><div><small>${status}${state.emergency.enabled?' · Emergency mode':''}</small><h2>${pages[page]}</h2></div>
      <div class="actions"><button class="secondary" id="refresh" aria-label="Refresh">${icon('refresh')}</button><button id="quickAdd" class="primary">${icon('plus')} Add plugin</button></div></header>
      <div class="app-content">${view}</div><dialog id="dialog"></dialog></div>`;
    $('#app').classList.remove('hidden');$('#login').classList.add('hidden');
    const menu=$('.side-nav'),active=menu.querySelector('.active');if(active&&menu.scrollWidth>menu.clientWidth)menu.scrollLeft=active.offsetLeft-menu.offsetLeft-10;
    $('#quickAdd').onclick=()=>openEditor(libraryOS);
    if($('#signOut'))$('#signOut').onclick=async()=>{try{await api('/logout','POST',{})}catch{}finally{sessionStorage.removeItem('velostaff-api-token');location.reload()}};
    $('#refresh').onclick=async()=>{try{if(online)await loadOnline();else load();analyticsPeriod='day';render();toast('Library refreshed')}catch(err){toast(err.message)}};
    if(page==='plugins')libraryEvents();
    if(page==='organize')organizerEvents();
    if(page==='overview')$('#analyticsPeriod').onchange=async e=>{
      analyticsPeriod=e.target.value;
      if(!online)return;
      try{const a=await api('/admin/analytics?period='+analyticsPeriod);if(page==='overview'&&!$('#dialog')?.open&&analyticsPeriod===a.analytics.period){state.analytics=a.analytics;render()}}catch(error){toast(error.message)}
    };
    if(page==='messages'&&state.requests.length){
      const boxes=[...document.querySelectorAll('[data-request-select]')], all=$('#selectAllRequests'), selected=$('#selectedRequestCount'), removeSelected=$('#deleteSelectedRequests');
      const syncSelection=()=>{const count=boxes.filter(box=>box.checked).length;selected.textContent=`${count} SELECTED`;removeSelected.disabled=!count;all.checked=count===boxes.length;all.indeterminate=count>0&&count<boxes.length};
      all.onchange=()=>{boxes.forEach(box=>box.checked=all.checked);syncSelection()};boxes.forEach(box=>box.onchange=syncSelection);
      removeSelected.onclick=()=>deleteRequests(boxes.filter(box=>box.checked).map(box=>box.value),false);
      $('#deleteAllRequests').onclick=()=>deleteRequests([],true);
      document.querySelectorAll('[data-delete-request]').forEach(button=>button.onclick=()=>deleteRequests([button.dataset.deleteRequest],false));
    }
    if(page==='settings') $('#settingsForm').onsubmit=async e=>{e.preventDefault();const next={...state.settings,...Object.fromEntries(new FormData(e.currentTarget))};try{if(online){state.settings=(await api('/admin/settings','POST',next)).settings}else{state.settings=next;save()}toast('Settings saved')}catch(error){toast(error.message)}};
    if(page==='emergency') $('#toggleEmergency').onclick=async()=>{if(!confirm(state.emergency.enabled?"Restore the normal catalog?":"Switch the website to the emergency list?"))return;try{const enabled=!state.emergency.enabled;if(online){state.emergency=(await api('/admin/emergency/toggle','POST',{enabled})).emergency}else{state.emergency.enabled=enabled;save()}render();toast('Emergency Mode updated')}catch(error){toast(error.message)}};
    if(page==='security') {
      $('#adminPasswordForm').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget;try{await api('/admin/security/admin-password','POST',{password:new FormData(e.currentTarget).get('password')});form.reset();toast('Admin password updated')}catch(error){toast(error.message)}};
      $('#moderatorForm').onsubmit=async e=>{e.preventDefault();try{const data=await api('/admin/moderators','POST',Object.fromEntries(new FormData(e.currentTarget)));state.moderators=data.moderators||[];render();toast('Moderator created')}catch(error){toast(error.message)}};
    }
  }
  async function deleteRequests(ids, all) {
    const count=all?state.requests.length:ids.length;if(!count)return;
    if(!confirm(all?`Delete all ${count} messages permanently?`:`Delete ${count} selected message${count===1?'':'s'} permanently?`))return;
    try{
      if(online){const data=await api('/admin/requests','DELETE',{ids,all});state.requests=data.requests||[]}
      else{state.requests=all?[]:state.requests.filter(request=>!ids.includes(request.id));save()}
      render();toast(`${count} message${count===1?'':'s'} deleted`)
    }catch(error){toast(error.message)}
  }
  $('#app').addEventListener('click', async e => {
    const pageBtn=e.target.closest('[data-page]');
    if(pageBtn){page=pageBtn.dataset.page;editor=emergencyEditor=null;dragMode=false;render();window.scrollTo(0,0);return}
    const b=e.target.closest('[data-start],[data-add],[data-remove],[data-edit],[data-delete],[data-rename-category],[data-rename-category-id],[data-add-spacing],[data-remove-spacing],[data-reset-mod],[data-delete-mod],[data-emergency-start],[data-emergency-add],[data-emergency-delete]');
    if(!b)return;
    if(b.dataset.start){openEditor(b.dataset.start);return}
    if(b.dataset.addSpacing){e.preventDefault();e.stopPropagation();addSpacing(b.dataset.addSpacing,b.dataset.parent||'');return}
    if(b.dataset.removeSpacing){e.preventDefault();e.stopPropagation();removeSpacing(b.dataset.os,b.dataset.removeSpacing);return}
    if(b.dataset.emergencyStart){const os=b.dataset.emergencyStart;emergencyEditor={os,plugin:{title:'',version:'1.0',platforms:{mac:{},windows:{},[os]:{url:'',alternatives:[]}}}};render();return}
    if(b.hasAttribute('data-emergency-add')){b.previousElementSibling.insertAdjacentHTML('beforeend',alt());return}
    if(b.dataset.emergencyDelete){if(!confirm('Delete this emergency plugin?'))return;api(`/admin/emergency/plugins/${encodeURIComponent(b.dataset.emergencyDelete)}`,'DELETE').then(loadOnline).then(()=>{render();toast('Emergency plugin deleted')}).catch(error=>toast(error.message));return}
    if(b.hasAttribute('data-add')){b.closest('form').querySelector('.alternatives').insertAdjacentHTML('beforeend',alt());return}
    if(b.hasAttribute('data-remove')){b.closest('.link-row')?.remove();return}
    if(b.dataset.edit){openEditor(b.dataset.os,state.plugins.find(p=>p.id===b.dataset.edit));return}
    if(b.dataset.delete){if(!confirm('Delete this listing and all its links on both platforms? This cannot be undone.'))return;if(online){api(`/admin/plugins/${encodeURIComponent(b.dataset.delete)}`,'DELETE').then(loadOnline).then(()=>{render();toast('Plugin deleted')}).catch(error=>toast(error.message))}else{state.plugins=state.plugins.filter(p=>p.id!==b.dataset.delete);save();render();toast('Plugin deleted')}return}
    if(b.dataset.resetMod){const password=prompt('New moderator password (minimum 8 characters)');if(!password)return;if(password.length<8){toast('Password needs at least 8 characters');return}api(`/admin/moderators/${encodeURIComponent(b.dataset.resetMod)}`,'PUT',{password}).then(data=>{state.moderators=data.moderators||[];render();toast('Moderator password reset')}).catch(error=>toast(error.message));return}
    if(b.dataset.deleteMod){if(!confirm('Remove this moderator?'))return;api(`/admin/moderators/${encodeURIComponent(b.dataset.deleteMod)}`,'DELETE').then(()=>{state.moderators=state.moderators.filter(m=>m.id!==b.dataset.deleteMod);render();toast('Moderator removed')}).catch(error=>toast(error.message));return}
    if(b.dataset.renameCategoryId){
      e.preventDefault();e.stopPropagation();
      const os=b.dataset.os, entry=layoutFor(os).find(item=>item.id===b.dataset.renameCategoryId), old=entry?.name||'';
      const next=prompt(`Rename ${title(os)} category`,old)?.trim();if(!next||next===old)return;
      try {
        if(online){const data=await api('/admin/layout/categories/rename','POST',{platform:os,categoryId:entry.id,name:next});state.plugins=data.plugins||state.plugins;state.layout=data.layout||state.layout}
        else {state.plugins.forEach(p=>{if(p.platforms?.[os]?.url&&cat(p,os)===old){p.platformCategories??={};p.platformCategories[os]=next}});entry.name=next;save()}
        render();toast(`${title(os)} category renamed`);
      } catch(error){toast(error.message)}
      return;
    }
  });
  $('#app').addEventListener('submit', async e => {
    const f=e.target;if(!f.matches('[data-form],[data-emergency-form]'))return;e.preventDefault();
    if(f.matches('[data-emergency-form]')){
      const os=f.dataset.os, fd=new FormData(f), p={title:fd.get('title').trim(),version:fd.get('version').trim(),description:'',platforms:{mac:{},windows:{}}};
      p.platforms[os]={url:fd.get('url').trim(),alternatives:[...f.querySelectorAll('.alternatives input')].map(x=>x.value.trim()).filter(Boolean)};
      try{await api('/admin/emergency/plugins','POST',p);await loadOnline();emergencyEditor=null;render();toast('Emergency plugin saved')}catch(error){toast(error.message)}
      return;
    }
    const os=f.dataset.os, fd=new FormData(f), old=editor?.plugin;
    const p=old?structuredClone(old):{id:crypto.randomUUID(),platforms:{mac:{},windows:{}},createdAt:new Date().toISOString(),updatedBy:'Admin'};
    p.title=fd.get('pluginTitle').trim();p.version=fd.get('version').trim();p.description=fd.get('description').trim();
    p.platforms??={mac:{},windows:{}};p.platforms[os]={...p.platforms[os],fileName:fd.get('fileName').trim(),url:fd.get('url').trim(),alternatives:[...f.querySelectorAll('.alternatives input')].map(x=>x.value.trim()).filter(Boolean)};
    p.platformCategories??={};p.platformCategories[os]=fd.get('category').trim()||'General';p.category??=p.platformCategories[os];p.updatedAt=new Date().toISOString();
    const submit=f.querySelector('.primary');submit.disabled=true;
    try{
      if(!p.title||!p.version)throw Error('Enter the name and version.');
      if(!Velo.safe(p.platforms[os].url)||p.platforms[os].alternatives.some(link=>!Velo.safe(link)))throw Error('Check the download links.');
      if(online){
        const result=await api(old?'/admin/plugins/'+encodeURIComponent(old.id):'/admin/plugins',old?'PUT':'POST',p);
        if(old)state.plugins[state.plugins.findIndex(x=>x.id===old.id)]=result.plugin;
        else state.plugins.unshift(result.plugin);
        state.layout=result.layout;state.revision=result.revision;state.canUndo=false;
      }else{
        if(old)state.plugins[state.plugins.findIndex(x=>x.id===old.id)]=p;else state.plugins.unshift(p);
        ensureLayout();save();
      }
      libraryOS=os;page='plugins';query=chosenFolder='';
      const group=state.layout[os].find(c=>c.name===cat(p,os));
      if(group)collapsedCategories.delete(categoryStateKey(os,group.id));
      $('#dialog').close();editor=null;render();toast(old?'Changes saved':'Plugin added');
      const active=[...document.querySelectorAll('[data-row]')].find(x=>x.dataset.row===(old?.id||state.plugins[0].id));
      active?.scrollIntoView({block:'center'});active?.classList.add('saved');
    }catch(error){f.querySelector('.error').textContent=error.message;submit.disabled=false}
  });
  async function startOnline(){
    const login=$('#login'), app=$('#app'), form=$('#loginForm');
    const refreshAnalytics=()=>setInterval(async()=>{
      if(document.hidden||!token||page!=='overview'||!state||!isOwner()||$('#dialog')?.open)return;
      try{
        const {analytics}=await api('/admin/analytics?period='+analyticsPeriod);
        if(page==='overview'&&!$('#dialog')?.open&&analytics.period===analyticsPeriod){
          state.analytics=analytics;
          const fresh=document.createElement('div');
          fresh.innerHTML=overview();
          for(const selector of ['.stats','.chart','.dates','.analytics-head+p']){
            const current=$(selector), next=fresh.querySelector(selector);
            if(current&&next)current.replaceWith(next);
          }
        }
      }catch{/* retain last reading */}
    },15000);
    async function enter(){try{await loadOnline();render()}catch(_){app.classList.add('hidden');login.classList.remove('hidden')}}
    if(token){await enter();if(!app.classList.contains('hidden')){refreshAnalytics();return}}
    app.classList.add('hidden');login.classList.remove('hidden');
    form.addEventListener('submit',async event=>{event.preventDefault();const error=$('#loginError');error.textContent='';try{const data=await api('/login','POST',{username:$('#username').value.trim(),password:$('#password').value});token=data.token;sessionStorage.setItem('velostaff-api-token',token);await loadOnline();render();$('#password').value=''}catch(err){error.textContent=err.message}});
    refreshAnalytics();
  }
  $('#login .brand-square').innerHTML=emblem;
  $('#login .admin-type').innerHTML=Velo.wordmark;
  if(online)startOnline();else{load();render()}
})();
