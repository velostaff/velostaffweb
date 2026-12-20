// On-device nearest-neighbour classifier. Publisher pages supply additional
// product labels, never a destination URL or a command to edit the catalog.
(() => {
  const {key,cat,has,systems,families,familyFor} = Velo;
  function filename(link){
    try {
      const url=new URL(link);
      for(const param of ['filename','fileName','name','file','download']){
        const s=url.searchParams.get(param);
        if(s && !s.includes('://') && s.includes('.'))return s.split(/[\\/]/).pop();
      }
      const path=decodeURIComponent(url.pathname).split('/').filter(Boolean);
      return path.reverse().find(t=>/\.(zip|7z|rar|pkg|dmg|exe|aex|zxp|plugin|msi|tar\.gz)$/i.test(t))||'';
    }catch{return ''}
  }
  const normalize = text => key(String(text||'').replace(/\.(rar|zip|7z|pkg|dmg|exe|aex|zxp|plugin|msi|tar\.gz)$/i,'')
    .replace(/(^|[\W_])(?:macos|mac|windows|win(?:dows)?(?:32|64)?|x64|arm64|intel|apple silicon|installer|install|setup|adobe|ae|osx|universal|plugin|update)(?=[\W_]|$)/gi,' ')
    .replace(/\b(?:for\s+)?after effects(?=.+)/i,m=>m.toLowerCase().startsWith('for')?' ':m)
    .replace(/(?:^|[\W_])v?\d+(?:[._-]\d+)*(?=[\W_]|$)/gi,' '));
  const unassigned = name => ['general','misc','uncategorized','other','unsorted','unassigned'].includes(key(name));
  function grams(value){
    const features = new Set(), word='^'+value+'$';
    for(let i=0;i+2<word.length;i++)features.add(word.slice(i,i+3));
    return features;
  }
  function train(state,sources=[]){
    const samples=[],platformFolders={windows:new Map(),mac:new Map()};
    function add(label,brand,kind,source,id){
      const value=normalize(label);
      if(value.length<3 || unassigned(brand))return;
      samples.push({value,label,brand,kind,source,id,features:grams(value)});
    }
    for(const [brand,names,link] of families)for(const label of names.split('|'))
      add(label,brand,'Publisher reference',link&&'https://'+link);
    for(const {publisher,names,url} of sources)for(const label of names)add(label,publisher,'Online directory',url);
    for(const os of systems){
      const folders=platformFolders[os];
      for(const group of state.layout?.[os]||[])if(group.type==='category')folders.set(familyFor(group.name),group.name);
      for(const p of state.plugins)if(has(p,os)){
        const brand=cat(p,os);
        folders.set(familyFor(brand),brand);
        if(!unassigned(brand)){
          add(p.title,brand,'Similar listing',null,p.id);
          const file=p.platforms[os].fileName;
          if(file)add(file,brand,'Similar file',null,p.id);
        }
      }
      for(const name of folders.values())if(!unassigned(name))add(name,name,'Folder name');
    }
    // Weight rare trigrams more heavily than common installer fragments.
    const df=new Map();
    for(const sample of samples)for(const g of sample.features)df.set(g,1+(df.get(g)||0));
    const weight=g=>1+Math.log((samples.length+1)/(1+(df.get(g)||0)));
    const sum=gs=>{let n=0;for(const g of gs)n+=weight(g);return n};
    for(const s of samples)s.norm=sum(s.features);
    function predict(p,os) {
      const info=p.platforms[os], folders=platformFolders[os], from=cat(p,os);
      const signals=[['Title',p.title],['File',info.fileName],['File',info.fileKey?.split('/').pop()],['File',p.fileName],
        ...[info.url,...(info.alternatives||[])].map(link=>['File',filename(link)]),['Description',p.description?.slice(0,300)]];
      const scores=new Map();
      for(const [field,raw] of signals){
        const text=normalize(raw);
        if(!text||text.length<3)continue;
        const features=grams(text),norm=sum(features),tokens=String(raw).split(/[\W_]+/).map(key);
        for(const s of samples){
          if(s.id&&s.id===p.id)continue;
          const exact=text===s.value;
          const suffix=text.slice(s.value.length);
          const prefix=text.startsWith(s.value)&&(/^(v?\d+|pro|plus|bundle|suite|mac|win|formac|full|fx)/.test(suffix));
          const inside=s.value.length>=5&&text.includes(s.value)&&tokens.some(w=>w===s.value||w.length>=3&&s.value.startsWith(w));
          const abbr=s.value==='bcc'&&/(^|[^a-z])bcc([^a-z]|$)/i.test(raw);
          const reference=s.kind==='Publisher reference';
          let score=0;
          if(exact||prefix||inside||abbr){
            score=exact?100:prefix||abbr?97:92;
            if(!reference)score-=s.kind==='Online directory'?6:4;
          }else if(s.value.length>=6&&field!=='Description'){
            let overlap=0;
            for(const g of s.features)if(features.has(g))overlap+=weight(g);
            score=Math.min(85,Math.round(105*overlap/Math.sqrt(norm*s.norm)));
          }
          if(field==='Description')score=Math.min(77,score);
          if(score<62)continue;
          // An Adobe host in the file name is not the plug-in publisher.
          if(['aftereffects','premierepro','mediaencoder'].includes(familyFor(s.brand))&&!exact&&!text.startsWith(s.value))continue;
          const family=familyFor(s.brand);
          const prev=scores.get(family);
          if(!prev||prev.score<score)scores.set(family,{score,field,source:s.source,kind:s.kind,label:s.label,name:folders.get(family)||s.brand});
        }
      }
      const [best,second]=[...scores.values()].sort((a,b)=>b.score-a.score);
      const conflict=!!(second&&second.score>=86&&best.score-second.score<13);
      const to=best?.score>=70?best.name:'';
      const same=!!to&&familyFor(to)===familyFor(from);
      const strong=!!best && !conflict && best.score>=90 && best.kind!=='Online directory';
      const ready=strong&&!same&&unassigned(from);
      const status=ready?'ready':(same&&strong||!best&&!unassigned(from))?'kept':'review';
      return {id:p.id,os,title:p.title,version:p.version,from,to,status,source:best?.source,
        reason:conflict?'Conflicting matches · '+best.name+' / '+second.name:
          !to?(unassigned(from)?'No reliable match':'Existing folder'):
          best.field+' · '+best.kind+' · '+best.label};
    }
    return {predict,rows:()=>state.plugins.flatMap(p=>systems.filter(os=>has(p,os)).map(os=>predict(p,os)))};
  }
  window.VeloOrganizer={train,filename,unassigned};
})();
