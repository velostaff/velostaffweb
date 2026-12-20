(() => {
  const {icon,esc,emblem,key,cat,folder,has,safe,pretty,platform,systems,words,familyFor}=Velo;
  const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
  const hosted = location.protocol!=='file:', grid=$('#pluginGrid'), search=$('#searchInput'), select=$('#folder');
  let os='all', view='list', entries=[], catalog, payload='', toastTimer, loading=false;
  const closed=new Set();
  function toast(message){$('#toast').textContent=message;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').textContent='',3200)}
  for(const el of all('[data-icon]'))el.innerHTML=icon(el.dataset.icon);
  all('.mark').forEach(el=>el.innerHTML=emblem);
  $('#year').textContent=new Date().getFullYear();
  function setBrand(brand){
    for(const target of all('#brandName,#footerBrand,.home-feature strong')){
      if(brand==='Velo Staff')target.innerHTML='<span class="sr-only">Velo Staff</span>'+Velo.wordmark;
      else target.textContent=brand;
    }
  }
  setBrand('Velo Staff');
  function applySettings(s={},limited=false){
    const brand=/^velo\s?staff$/i.test(s.siteName)||!s.siteName?'Velo Staff':s.siteName;
    setBrand(brand);
    $('#heroSubtitle').textContent=s.tagline||'Discover free plugins, effects and creative tools for Windows and macOS.';
    const message=[limited?'Limited selection available':null,s.announcement].filter(Boolean).join(' · ');
    $('#announcement').textContent=message;$('#announcement').hidden=!message;
    if(safe(s.discordUrl))$('#community').href=$('#discordLink').href=s.discordUrl;
    if(/^#[0-9a-f]{6}$/i.test(s.accent||''))document.documentElement.style.setProperty('--red',s.accent);
  }
  function groupRows(data) {
    const map=new Map(), byId=new Map(data.plugins.map(p=>[p.id,p]));
    for(const system of (os==='all'?systems:[os])){
      const seen=new Set();
      function add(p,space=false){
        if(!p||seen.has(p.id)||!has(p,system))return;
        seen.add(p.id);
        const name=cat(p,system), id=familyFor(name)||name;
        if(!map.has(id))map.set(id,{id,name:folder(name),rows:new Map(),gap:false});
        const g=map.get(id);
        if(!g.rows.has(p.id))g.rows.set(p.id,{p,search:words(p),platforms:[],gap:false});
        const row=g.rows.get(p.id);
        row.platforms.push(system);row.gap||=space;
        return g;
      }
      let gap=false;
      if(!data.emergency)for(const group of data.layout?.[system]||[]){
        if(group.type==='spacer'){gap=true;continue}
        let space=false;
        for(const item of group.items||[]){
          if(item.type==='spacer'){space=true;continue}
          const g=add(byId.get(item.id),space);
          if(g){g.gap||=gap;gap=space=false}
        }
      }
      data.plugins.forEach(p=>add(p));
    }
    return Array.from(map.values(),g=>({...g,rows:[...g.rows.values()]}));
  }
  const badges={aftereffects:['Ae','violet'],premierepro:['Pr','violet'],mediaencoder:['Me','blue'],borisfx:['B','orange'],maxon:['M','blue'],revisionfx:['Re','orange'],videocopilot:['Vc','blue'],plugineverything:['Pe','pink'],productioncrate:['Pc','green'],elementsupplyco:['Es','orange']};
  function card(row, group, index){
    const {p}=row, list=row.platforms.filter(sys=>os==='all'||sys===os);
    const [initials,color]=badges[group.id]||[group.name.slice(0,2),'grey'];
    const label=pretty(p.title);
    return '<article class="tile'+(row.gap?' spaced':'')+'" style="--delay:'+Math.min(index,5)*30+'ms"><div class="tile-main"><span class="app-icon '+color+'">'+esc(p.icon||initials)+'</span><div><h3>'+esc(label)+'</h3><small>'+esc(p.version?'v'+String(p.version).replace(/^v/i,''):'')+'</small></div></div>'+
      (p.description?'<p>'+esc(p.description)+'</p>':'')+'<div class="downloads">'+list.map(sys=>{
        const info=p.platforms[sys], urls=[info.url,...(info.alternatives||[])].map(safe).filter(Boolean);
        const title=esc('Download '+label+' for '+platform(sys));
        const attr=' aria-label="'+title+'" data-os="'+sys+'"';
        const text=icon(sys)+platform(sys)+icon('download');
        if(urls.length===1)return '<a href="'+esc(urls[0])+'" target="_blank" rel="noopener noreferrer"'+attr+'>'+text+'</a>';
        return '<button data-links="'+esc(p.id)+'"'+attr+(!urls.length?' disabled':'')+'>'+text+'</button>';
      }).join('')+'</div></article>';
  }
  const reveal = new IntersectionObserver(changes=>{
    for(const {target,isIntersecting} of changes)if(isIntersecting){target.classList.add('visible');reveal.unobserve(target)}
  },{rootMargin:'80px'});
  function show(resetFolders=false) {
    const terms=search.value.trim().split(/\s+/).map(key).filter(Boolean);
    const groups=entries;
    if(resetFolders){
      const selected=select.value;
      select.innerHTML='<option value="">All categories</option>'+groups.map(g=>'<option value="'+esc(g.id)+'">'+esc(g.name)+' ('+g.rows.length+')</option>').join('');
      if(groups.some(g=>g.id===selected))select.value=selected;
    }
    all('[data-platform]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.platform===os));
    all('[data-view]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.view===view));
    const hits=new Set();
    grid.className=view;
    reveal.disconnect();
    const filtered=terms.length||select.value;
    grid.innerHTML=groups.map(g=>{
      if(select.value&&select.value!==g.id)return '';
      const rows=g.rows.filter(r=>terms.every(t=>r.search.includes(t)||key(g.name).includes(t)));
      if(!rows.length)return '';
      rows.forEach(r=>hits.add(r.p.id));
      return '<details class="collection'+(g.gap&&!filtered?' space-before':'')+'" data-group="'+esc(g.id)+'" '+(filtered||!closed.has(g.id)?'open':'')+'><summary>'+esc(g.name)+'<small>'+rows.length+'</small>'+icon('expand')+'</summary><div class="tiles">'+rows.map((r,i)=>card(r,g,i)).join('')+'</div></details>';
    }).join('')||'<div class="loading">'+(entries.length?'No matching plugins. <button data-clear>Clear filters</button>':'No plugins available yet.')+'</div>';
    $('#totalPlugins').textContent=hits.size;
    $('#querySummary').innerHTML=filtered?hits.size+' matching plugin'+(hits.size===1?'':'s')+' <button data-clear>Clear filters</button>':'';
    all('.collection').forEach(g=>{reveal.observe(g);g.ontoggle=()=>{if(!filtered)g.open?closed.delete(g.dataset.group):closed.add(g.dataset.group)}});
    grid.setAttribute('aria-busy','false');
  }
  async function load(){
    if(loading)return;
    loading=true;
    try{
      let data;
      if(hosted){
        const r=await fetch('/api/state',{cache:'no-store',signal:AbortSignal.timeout(15000)});
        if(!r.ok)throw Error();
        data=await r.json();
      }else{
        const saved=JSON.parse(localStorage.getItem('velostaff-direct-admin-v3')||'null')||window.KV_CATALOG||{};
        data={...saved,emergency:!!saved.emergency?.enabled,plugins:(saved.emergency?.enabled?saved.emergency.plugins:saved.plugins)||[]};
      }
      if(!Array.isArray(data.plugins))throw Error();
      const next=JSON.stringify(data);
      if(next!==payload){
        catalog=data;entries=groupRows(data);applySettings(data.settings,data.emergency);previewContent();show(true);payload=next;
      }
    }catch{
      if(!payload){grid.innerHTML='<div class="loading">Couldn’t load the library. <button data-retry>Try again</button></div>';grid.setAttribute('aria-busy','false')}
    }finally{loading=false}
  }
  // One picker for the header and hero, accessible by pointer, touch and keyboard.
  const header=$('header'), layer=$('.menu-layer'), finder=$('#finderInput');
  const triggers=all('nav [aria-controls]');
  const home=triggers[0], plugins=triggers[1];
  let current=null, returnTo, timeout, pinned=false;
  const counts={windows:[],mac:[]};
  const parseQuery=value=>{
    const systemsFound=new Set();
    const name=value.replace(/(?:^|\s)(?:for\s+)?(mac(?:\s?os)?|windows?|win)\b/ig,(_,term)=>{
      systemsFound.add(term.toLowerCase().startsWith('m')?'mac':'windows');return ' ';
    }).trim();
    return {name,system:systemsFound.size===1?[...systemsFound][0]:null};
  };
  function updateCounts(){
    const {name}=parseQuery(finder.value);
    const terms=name.split(/\s+/).map(key).filter(Boolean);
    for(const sys of systems){
      const total=counts[sys].filter(value=>terms.every(term=>value.includes(term))).length;
      $('[data-count="'+sys+'"]').textContent=catalog?total+(total===1?' plugin':' plugins'):'';
    }
  }
  function previewContent(){
    for(const sys of systems)counts[sys]=catalog.plugins.filter(p=>has(p,sys)).map(words);
    updateCounts();
    const latest=[...catalog.plugins].filter(p=>systems.some(sys=>has(p,sys)))
      .sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||''))).slice(0,2);
    $('#recent').innerHTML=latest.map(p=>'<button data-lookup="'+esc(p.title)+'"><span>'+esc(pretty(p.title))+'</span>'+icon('arrow')+'</button>').join('');
    $('#recent').parentElement.hidden=!latest.length;
  }
  function closeMenu(restore=false){
    clearTimeout(timeout);
    if(!current)return;
    current.setAttribute('aria-expanded','false');
    layer.hidden=true;document.body.classList.remove('menu-open');
    current=null;pinned=false;
    if(restore)returnTo?.focus({preventScroll:true});
  }
  function openMenu(trigger,origin){
    clearTimeout(timeout);
    if(current!==trigger){
      current?.setAttribute('aria-expanded','false');
      current=trigger;
      current.setAttribute('aria-expanded','true');
      for(const item of layer.children)item.hidden=item.id!==trigger.getAttribute('aria-controls');
      layer.hidden=false;document.body.classList.add('menu-open');
      if(current===plugins){finder.value='';updateCounts()}
      pinned=false;
    }
    returnTo=origin||trigger;
    if(origin)pinned=true;
  }
  function leaveMenu(){
    clearTimeout(timeout);
    if(!pinned&&!layer.contains(document.activeElement))timeout=setTimeout(()=>closeMenu(),200);
  }
  for(const trigger of triggers){
    trigger.addEventListener('pointerenter',e=>{
      if(e.pointerType==='mouse')openMenu(trigger);
    });
    trigger.onkeydown=e=>{
      if(e.key!=='ArrowDown'&&e.key!==' ')return;
      e.preventDefault();openMenu(trigger,trigger);
      (trigger===plugins?finder:$('.home-feature')).focus({preventScroll:true});
    };
  }
  header.addEventListener('pointerleave',leaveMenu);
  header.addEventListener('pointerenter',()=>clearTimeout(timeout));
  layer.addEventListener('pointerenter',()=>clearTimeout(timeout));
  layer.addEventListener('pointerleave',e=>{if(!header.contains(e.relatedTarget))leaveMenu()});
  for(const el of all('.bar .brand,.bar .request,#discordLink'))el.addEventListener('pointerenter',()=>closeMenu());
  home.addEventListener('click',()=>closeMenu());
  $('.home-feature').addEventListener('click',()=>closeMenu());
  for(const el of [plugins,$('.actions .cta')])el.addEventListener('click',e=>{
    e.preventDefault();
    if(current===plugins&&pinned&&el===plugins){closeMenu(true);return}
    openMenu(plugins,el);
    if(matchMedia('(hover:hover)').matches||e.detail===0)finder.focus({preventScroll:true});
  });
  $('.scrim').onclick=()=>closeMenu(true);
  document.addEventListener('focusin',e=>{if(current&&!header.contains(e.target)&&e.target!==returnTo)closeMenu()});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&current){e.preventDefault();closeMenu(true)}});
  document.addEventListener('wheel',e=>{if(current&&!layer.contains(e.target))closeMenu()},{passive:true});
  function browse(system,text){
    closeMenu();
    os=system;view='list';select.value='';search.value=text;closed.clear();
    if(catalog){entries=groupRows(catalog);show(true)}
    else all('[data-platform]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.platform===os));
    if(location.hash!=='#plugins')history.pushState(null,'','#plugins');
    $('#plugins h2').focus({preventScroll:true});
    $('#plugins').scrollIntoView({block:'start'});
  }
  $('#plugins h2').tabIndex=-1;

  // Ask once per page load. A choice made before the catalog arrives also sets the initial filter.
  const picker=$('#devicePicker');
  picker.oncancel=e=>e.preventDefault();
  picker.onclick=e=>{
    const choice=e.target.closest('[data-device]');
    if(!choice)return;
    picker.close();
    picker.remove();
    browse(choice.dataset.device,'');
  };
  picker.showModal();
  finder.oninput=updateCounts;
  $('#finder').onsubmit=e=>{
    e.preventDefault();const {name,system}=parseQuery(finder.value);
    browse(system||'all',name);
  };
  layer.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if(!b)return;
    if(b.dataset.browse)browse(b.dataset.browse,b.dataset.browse==='all'?'':parseQuery(finder.value).name);
    if(b.dataset.lookup)browse('all',b.dataset.lookup);
    if(b.hasAttribute('data-request'))closeMenu();
  });
  let lit;
  document.addEventListener('pointermove',e=>{
    if(e.pointerType!=='mouse'||motion.matches)return;
    const next=e.target.closest('.tile,.shine');
    if(lit!==next){lit?.classList.remove('lit');lit=next}
    if(!lit)return;
    const rect=lit.getBoundingClientRect();
    lit.style.setProperty('--mx',e.clientX-rect.left+'px');
    lit.style.setProperty('--my',e.clientY-rect.top+'px');
    lit.classList.add('lit');
  },{passive:true});
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  select.onchange=()=>catalog&&show();search.oninput=()=>catalog&&show();
  search.addEventListener('keydown',e=>{
    if(e.key!=='Enter'||e.isComposing)return;
    const {name,system}=parseQuery(search.value);
    if(system){e.preventDefault();browse(system,name)}
  });
  document.addEventListener('keydown',e=>{if(e.key==='/'&&!e.metaKey&&!e.ctrlKey&&!$('dialog[open]')&&e.target!==search&&e.target!==finder){e.preventDefault();closeMenu();$('#plugins').scrollIntoView();search.focus({preventScroll:true})}});
  document.addEventListener('click',e=>{
    const b=e.target.closest('button,dialog');
    if(!b)return;
    const d=b.dataset;
    if('request' in d&&current)closeMenu();
    if(d.platform){os=d.platform;if(catalog){entries=groupRows(catalog);show(true)}}
    if(d.view){view=d.view;if(catalog)show();}
    if('clear' in d){os='all';entries=groupRows(catalog);search.value=select.value='';show(true)}
    if('retry' in d)load();
    if('request' in d){
      $('#requestResult').textContent='';
      if(os!=='all')$('#feedbackPlatform').value=os;
      if(!$('#feedbackPlugin').value)$('#feedbackPlugin').value=search.value;
      $('#request').showModal();$('#feedbackPlugin').focus();
    }
    if('close' in d)b.closest('dialog').close();
    if(d.links){
      const p=entries.flatMap(g=>g.rows).find(r=>r.p.id===d.links)?.p;
      if(!p)return;
      const links=p.platforms[d.os];
      $('#links').innerHTML='<h2 id="linkTitle">'+esc(pretty(p.title))+'</h2><p>'+platform(d.os)+' · '+esc(p.version)+'</p>'+[links.url,...links.alternatives].map(safe).filter(Boolean).map((url,i)=>'<a class="mirror" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+(i?'Mirror '+i:'Primary download')+icon('out')+'</a>').join('');
      $('#choices').showModal();
    }
  });
  $('#feedbackNotify').onchange=e=>{$('#feedbackEmail').required=e.target.checked};
  $('#feedbackForm').onsubmit=async e=>{
    e.preventDefault();const form=e.currentTarget,button=form.querySelector('[type=submit]');
    const data={pluginName:$('#feedbackPlugin').value.trim(),platform:$('#feedbackPlatform').value,email:$('#feedbackEmail').value.trim(),name:$('#feedbackName').value.trim(),message:$('#feedbackMessage').value.trim(),notify:$('#feedbackNotify').checked};
    button.disabled=true;
    try{
      if(!hosted)throw Error('Requests need the online site.');
      if(!data.pluginName)throw Error('Enter a plugin name.');
      const r=await fetch('/api/requests',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
      if(!r.ok||!(await r.json()).ok)throw Error('Couldn’t send. Please try again.');
      form.reset();$('#feedbackEmail').required=false;$('#request').close();toast('Request received. Thank you!');
    }catch(err){$('#requestResult').textContent=err.message}finally{button.disabled=false}
  };
  function scroll(){
    $('#progress').style.transform='scaleX('+scrollY/Math.max(1,document.documentElement.scrollHeight-innerHeight)+')';
    all('nav a[href^="#"]').forEach(el=>el.setAttribute('aria-current',($('#plugins').getBoundingClientRect().top<120)===(el.hash==='#plugins')?'location':'false'));
  }
  window.addEventListener('scroll',scroll,{passive:true});
  scroll();load();
  const visitorKey='velostaff-visitor-id';let visitorId;
  try{visitorId=localStorage.getItem(visitorKey);if(!/^[a-z0-9-]{16,80}$/i.test(visitorId||'')){visitorId=crypto.randomUUID();localStorage.setItem(visitorKey,visitorId)}}catch{}
  if(hosted&&visitorId){
    const track=event=>fetch('/api/track',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({event,visitorId}),keepalive:true}).catch(()=>{});
    track('pageview');setInterval(()=>{if(!document.hidden)track('heartbeat')},30000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)track('heartbeat')});
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)load()});
  window.addEventListener('focus',load);
  // Reflect editor saves immediately in the website tab on this same origin.
  if(hosted&&'BroadcastChannel' in window){
    const updates=new BroadcastChannel('velostaff-catalog');
    updates.onmessage=()=>load();
  }
  if(!hosted)window.addEventListener('storage',event=>{if(event.key==='velostaff-direct-admin-v3')load()});
})();
