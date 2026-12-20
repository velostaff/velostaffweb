// Shared catalog conventions. Display labels never replace stored titles or folder names.
(() => {
  const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const key = s => String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const pretty = s => String(s||'').replace(/[_]+|(?<=\w)-(?=[a-z])/gi,' ').replace(/\s+/g,' ').trim()
    .replace(/^BorisFX\b/i,'Boris FX').replace(/^RedGiant\b/i,'Red Giant').replace(/^premier pro$/i,'Premiere Pro')
    .replace(/^VCColorVibrance$/i,'VC Color Vibrance').replace(/^HeatDistortion$/i,'Heat Distortion')
    .replace(/^FilmConvertNitrate$/i,'FilmConvert Nitrate').replace(/^OminoSuiteForMacOSAndWindows$/i,'Omino Suite for macOS and Windows')
    .replace(/^OminoSuiteMac$/i,'Omino Suite for macOS').replace(/^OminoLua$/i,'Omino Lua')
    .replace(/^REVisionFX\b/i,'RE:Vision FX').replace(/^Aescripts\b/i,'aescripts').replace(/^DepthScanner\b/i,'Depth Scanner');
  const cat = (p, os) => p.platformCategories?.[os] || p.category || 'General';
  const has = (p,os) => !!(p.platforms?.[os]?.url || p.platforms?.[os]?.fileKey);
  const safe = link => {try {return /^https?:$/.test(new URL(link).protocol)?link:''}catch{return ''}};
  const systems = ['windows','mac'];
  const platform = os => os==='mac'?'macOS':'Windows';
  const paths = {
    down:'M12 4v14m-6-6 6 6 6-6', up:'M12 20V4m-6 6 6-6 6 6', download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
    arrow:'M5 12h14m-6-6 6 6-6 6', out:'M5 19 19 5M6 5h13v13', plus:'M12 4v16M4 12h16', close:'M5 5l14 14M5 19 19 5',
    search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
    folder:'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18',
    overview:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    plugins:'m12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5',
    organize:'m10 4 2.4 7 6.6 2-6.6 2.3L10 22l-2.4-6.7L1 13l6.6-2zM19 2v6m-3-3h6',
    messages:'M3 5h18v14H3zM3 6l9 7 9-7', emergency:'M12 3 2 20h20zM12 9v4m0 3v.3',
    settings:'M4 7h6m4 0h6M4 17h9m4 0h3M14 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM17 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
    security:'M12 2 4 5v6c0 5 3 8 8 11 5-3 8-6 8-11V5zM9 12l2 2 4-5', exit:'M11 4H4v16h7m-1-8h11m-5-5 5 5-5 5',
    edit:'M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4', refresh:'M20 10a8 8 0 1 0-1 7M20 4v6h-6',
    list:'M4 5h1m4 0h11M4 12h1m4 0h11M4 19h1m4 0h11', check:'M4 12l5 5L20 6', expand:'M6 9l6 6 6-6',
    windows:'M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z',
    mac:'M17.3 1c.1 2-1.6 5-4.7 5.1C12.4 4 14.7 1.2 17.3 1Zm3.8 15.6c-.5 2-2.9 6.3-5 6.3-1.4 0-2.3-1-4-1s-2.5 1-3.8 1C6 23 2.6 17.6 2.6 12.7c0-3.9 2.7-6.4 5.8-6.4 1.5 0 2.8 1.1 3.8 1.1 1.2 0 2.6-1.2 4.4-1.2 1.8 0 3.3.7 4.3 2.2-3.4 2-3.9 6.2.2 8.2Z',
    discord:'M5 4.5 9 3l.7 1.5a17 17 0 0 1 4.6 0L15 3l4 1.5c2.8 3.5 4 8.2 4 13-2 1.6-4 2.4-6 3l-1.2-2a10 10 0 0 0 2.2-1.2l-.6-.5c-3.3 1.7-7.5 1.7-10.8 0l-.6.5a10 10 0 0 0 2.2 1.2L7 20.5c-2-.6-4-1.4-6-3 0-4.8 1.2-9.5 4-13Zm5 8a1.8 2.1 0 1 0-3.6 0 1.8 2.1 0 0 0 3.6 0Zm7.6 0a1.8 2.1 0 1 0-3.6 0 1.8 2.1 0 0 0 3.6 0Z'
  };
  const icon = name => '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" '+(['windows','mac','discord'].includes(name)?'fill="currentColor" fill-rule="evenodd"':'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"')+'><path d="'+paths[name]+'"/></svg>';
  // Frame the same VS artwork as the favicon. The contour hides the black surround on the 3D plate.
  if(typeof document!=='undefined'){
    document.body.insertAdjacentHTML('afterbegin',`<svg aria-hidden="true" width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden;pointer-events:none">
      <defs><clipPath id="vs-contour"><path d="
        M88 287H319Q351 287 364 318L471 586 557 399Q609 286 727 286H1167L1078 409Q1070 419 1052 419H760Q657 419 609 524L524 710 622 525Q635 501 664 501H715V578H778C805 578 805 617 778 617H715V658H778C805 658 805 697 778 697H715V745H620L515 948H421Z
        M735 498H891C1003 498 1093 590 1093 718C1093 848 991 946 853 946H544L630 785H855C911 785 939 759 939 724Q939 659 843 669C862 593 820 556 780 556H735Z"/></clipPath></defs>
    </svg>`);
  }
  const emblem = '<svg class="vs-icon" viewBox="80 278 1095 678" aria-hidden="true"><image clip-path="url(#vs-contour)" href="assets/velostaff-favicon.png" width="1254" height="1254"/></svg>';
  // Straight sans lettering alongside a continuous handwritten Staff signature.
  const wordmark = `<svg class="wordmark" aria-hidden="true" viewBox="0 0 414 116" fill="currentColor">
    <path fill-rule="evenodd" d="
      M0 18H16L34 72 52 18H68L43 87H25Z
      M112 65H75C76 81 95 81 98 73H112C107 96 60 95 60 61C60 24 115 23 112 65Z
      M75 56H98C97 42 76 41 75 56Z
      M119 16H133V87H119Z
      M166 34C202 34 202 88 166 88S130 34 166 34Z
      M166 46C149 46 149 76 166 76S183 46 166 46Z"/>
    <g class="signature" fill="none" stroke="var(--signature,#ff3954)" stroke-linecap="round" stroke-linejoin="round" transform="rotate(-4 306 54)">
      <path stroke-width="8" d="M269 28C285 3 226 17 220 37C215 54 266 51 263 66C260 82 204 94 207 78Q208 71 229 66"/>
      <path stroke-width="7" d="M306 23C288 44 271 85 284 82Q291 81 305 64M337 52C324 36 291 80 305 82Q314 84 335 53C319 87 328 91 355 62"/>
      <path stroke-width="5.5" d="M273 46Q304 39 322 41"/>
      <path stroke-width="7" d="M355 59C375 45 394 10 381 11C366 12 327 111 343 108C353 106 356 73 352 64Q365 72 385 54C406 34 414 9 404 11C387 14 354 110 369 108C378 107 383 75 378 65Q391 74 410 56"/>
      <path stroke-width="5.5" d="M344 50Q374 45 407 47"/>
    </g>
  </svg>`;
  const folder = name => ({aftereffects:'After Effects',premierpro:'Premiere Pro',premierepro:'Premiere Pro',mediaencoder:'Media Encoder',borisfx:'Boris FX',revision:'RE:Vision',revisionfx:'RE:Vision FX',bao:'BAO',plugineverything:'Plugin Everything',ominosuite:'Omino Suite',filmconvert:'FilmConvert',productioncrate:'ProductionCrate',crossphere:'Crossphere'}[key(name)] || (/^[A-Z0-9 ]+$/.test(name)?name.toLowerCase().replace(/\b\w/g,c=>c.toUpperCase()):name));
  const families = [
    ['After Effects','Adobe After Effects|After Effects'],['Premiere Pro','Adobe Premiere Pro|Premiere Pro|Premier Pro'],['Media Encoder','Adobe Media Encoder|Media Encoder'],
    ['Boris FX','BorisFX|BCC|Sapphire|Continuum|Mocha Pro|Silhouette|Particle Illusion','borisfx.com/products/compare-products/'],
    ['Video Copilot','Video Copilot|Saber|Element 3D|Optical Flares|Heat Distortion|VC Color Vibrance|Color Vibrance|Pro Shaders|Twitch','www.videocopilot.net/products/'],
    ['Plugin Everything','Plugin Everything|Deep Glow|TextBox|TextDelay|Shadow Studio|AutoFill|Discotext|Displacer Pro|Cartoon Moblur|QCA|Quick Chromatic Aberration|Extrude','www.plugineverything.com/products'],
    ['Maxon','Maxon|Red Giant|Trapcode|Magic Bullet|Universe|PluralEyes','www.maxon.net/en/red-giant'],
    ['RE:Vision FX','REVisionFX|RE:Vision|Twixtor|Effections|ReelSmart Motion Blur|RSMB','revisionfx.com/products/effections/'],
    ['ProductionCrate','ProductionCrate|LaForge|Crates Godrays|Crates Easy Godrays','www.productioncrate.com/laforge/'],
    ['Autokroma','Autokroma|AfterCodecs|Influx|BRAW Studio|PlumePack|Vizual','www.autokroma.com/Download'],
    ['Blace Plugins','Blace Plugins|Depth Scanner|I Ate Mushrooms','blaceplugins.com/product/depth-scanner-2/'],
    ['irrealix','irrealix|Gaussian Splatting|Nebulosity|Volna|LoopFlow','irrealix.com/'],
    ['Element Supply Co','Element Supply Co|Glitchify|Polytrace'],['Mettle','Mettle|ShapeShifter|FreeForm Pro','www.mettle.com/dld/'],['BAO','BAO Boa|BAO Bones|BAO Dynamic Comp|BAO Layer Sculptor|BAO Mask Brush'],
    ['Crossphere','Crossphere'],['Omino Suite','Omino Suite|OminoLua'],['FilmConvert','FilmConvert|FilmConvert Nitrate'],['Zaebects','Zaebects|Physarum|Modulation 2'],
    ['Superluminal','Superluminal|Stardust'],['Rowbyte','Rowbyte|Plexus|Aura|Fast Bokeh|TV Distortion Bundle','www.rowbyte.com/'],['Dehancer','Dehancer Pro'],['Motion Boutique','Motion Boutique|Newton','www.motionboutique.com/files/newton4/'],['Pixel Sorter Studio','Pixel Sorter|Pixel Galactic|Motion Mosh|Hydrochrome|Glasswork','www.pixelsorter.studio/'],
    ['Chris Vranos','Lockdown|Composite Brush','www.chrisvranos.com/plugins'],
    ['The Waenderer','Diopter','thewaenderer.com/diopter/'],['Animatable','Bendio','bendio.docs.animatable.co/'],
    ['Satori FX','Satori FX|Block Swap|Pixel Melt|Time Bend|Curve Tracer|Pixel Stretch|Pixelocybe|Recursive Mosaic','satorifx.com/'],
    ['Wunkolo','PixDither','wunkolo.itch.io/pixdither'],
    ['Baskl','AI Color Match','baskl.ai/ai-color-match']
  ];
  const familyFor = name => key(name)==='revision'?'revisionfx':key(name)==='premierpro'?'premierepro':key(name);
  const words = p => {
    const categories = systems.filter(os=>has(p,os)).map(os=>cat(p,os));
    const label = key(p.title);
    const matches = families.filter(([brand,items])=>categories.some(c=>familyFor(c)===key(brand))||items.split('|').some(alias=>label.includes(key(alias))));
    return [p.title,p.description,p.version,...categories,...matches.map(([brand])=>brand),...(label.includes('continuum')?['BCC']:[])].map(key).join(' ');
  };
  const find = (p,query) => {const search=words(p);return query.trim().split(/\s+/).every(w=>search.includes(key(w)))};
  window.Velo = {esc,key,pretty,cat,has,safe,systems,platform,icon,emblem,wordmark,folder,families,familyFor,words,find};
})();
