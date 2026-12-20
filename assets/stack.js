(() => {
  const header=document.querySelector("header");
  const scene = document.querySelector('#scene'), stack = document.querySelector('#stack');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  // Model the depth with individual bevels so the rim is visible at every angle.
  for (let i = -1; i <= 1; i++) {
    const plate = document.createElement('div');
    plate.className = 'plate ' + (i < 0 ? 'bottom' : i ? 'top' : 'core');
    const depth = i ? 17 : 10;
    for (let z=0; z<depth; z++) {
      const slice = document.createElement('div');
      slice.className = 'slice' + (z===depth-1?' face':z===depth-2||!z?' edge':'');
      slice.style.transform='translateZ('+z+'px)';
      plate.append(slice);
    }
    if(i===1) {
      for(let j=0;j<6;j++) {
        const badge=document.createElement('div');
        badge.className='stamp';badge.innerHTML=Velo.emblem;
        badge.style.transform='translateZ('+(depth+j)+ 'px) rotateZ(14deg)';
        plate.append(badge);
      }
    }
    stack.append(plate);
  }
  const plates=[...stack.children];
  const canvas=document.querySelector('#burst'), ctx=canvas.getContext('2d');
  const particles=Array.from({length:88},(_,i)=>{
    const radians=i*2.39996;
    const r=(i*47%89)/89;
    return {a:radians,speed:.24+.33*r,life:.56+.41*((i*31%37)/37),
      width:.65+1.45*r,drift:Math.cos(2.8*radians)*.14};
  });
  let start, frame, drag, angle=0, dest=0, tx=0,ty=0,x=0,y=0, visible=true, hover=0, targetHover=0;
  let previous, w, h, cw, ch, travel=0, targetTravel=0, armed=true, fired=-Infinity;
  let activeBurst=false;
  function measure(){
    w=scene.clientWidth;h=scene.clientHeight;
    const dpr=Math.min(2,devicePixelRatio||1);
    cw=canvas.clientWidth;ch=canvas.clientHeight;
    canvas.width=cw*dpr;canvas.height=ch*dpr;
    ctx?.setTransform(dpr,0,0,dpr,0,0);
    const bounds=scene.getBoundingClientRect();
    sceneTop=bounds.top+scrollY;
    track();
  }
  // Launch sparks from the luminous seam in perspective. They fade before the library.
  function sparks(time){
    if(!ctx)return;
    if(time>=1||time<0){
      if(activeBurst)ctx.clearRect(0,0,cw,ch);
      activeBurst=false;return;
    }
    activeBurst=true;
    ctx.clearRect(0,0,cw,ch);
    ctx.save();ctx.translate(cw/2,ch/2);
    ctx.globalCompositeOperation='lighter';
    const radius=w*(.27+.34*(1-(1-time)**3));
    ctx.strokeStyle='rgba(255,52,85,'+(.76*(1-time)**3)+')';
    ctx.lineWidth=1.5;ctx.beginPath();ctx.ellipse(0,4,radius,radius*.58,-.13,0,2*Math.PI);ctx.stroke();
    for(const p of particles){
      const t=time/p.life;
      if(t>=1)continue;
      const u=1-(1-t)**3, a=p.a+p.drift*u;
      const r=w*(.18+u*p.speed), dx=Math.cos(a), dy=.65*Math.sin(a)-.11*dx;
      const px=dx*r,py=dy*r+t*t*h*.15;
      const length=.06*w*(1-t)**4+1;
      ctx.lineWidth=p.width;
      ctx.strokeStyle=p.width>1.6?'#ff8d9c':'#ff193e';
      ctx.globalAlpha=Math.min(1,(1-t)*1.4);
      ctx.beginPath();ctx.moveTo(px-length*dx,py-length*dy);
      ctx.lineTo(px,py);ctx.stroke();
    }
    ctx.restore();
  }
  let sceneTop=0;
  function track(){
    const offset=scrollY-sceneTop+header.offsetHeight;
    targetTravel=Math.max(0,Math.min(1,offset/h));
    if(targetTravel<.04)armed=true;
    if(armed&&targetTravel>.12){
      if(visible&&!motion.matches&&targetTravel<.95)fired=performance.now();
      armed=false;
    }
    run();
  }
  function draw(t) {
    frame=0;start??=t;
    const still=motion.matches, dt=previous?Math.min(60,t-previous):16;
    previous=t;
    const follow=still?1:1-Math.exp(-dt/115);
    const progress=still||drag?1:Math.min(1,(t-start)/1450);
    const ease=1-(1-progress)**4;
    angle+=(dest-angle)*(drag ? .56 : follow);
    x+=(tx-x)*follow;y+=(ty-y)*follow;
    hover+=(targetHover-hover)*follow;
    travel+=((still?0:targetTravel)-travel)*follow;
    const wave=still?0:Math.sin((t-start)/1350);
    const elapsed=still?1:Math.max(0,(t-fired)/970);
    const pulse=elapsed>=1?0:Math.sin(Math.PI*elapsed**.52)*(1-elapsed);
    const spread=Math.sin(Math.min(1,travel*1.55)*Math.PI);
    const lift=still?0:hover*.024+spread*.044+pulse*.077;
    const gap=w*(.14+.009*wave+lift)*(1-.82*(1-ease));
    for(const [i,plate] of plates.entries()){
      const level=i-1;
      plate.style.transform='translateZ('+level*gap+'px) rotateZ('+(level*(11*spread+9*pulse))+'deg)';
    }
    const tilt=53+y+wave*1.8+travel*13;
    const spin=-31+angle+x+wave*3+(ease-1)*154+travel*61;
    stack.style.transform='translateY('+(wave*6+travel*h*.125)+'px) rotateX('+tilt+'deg) rotateZ('+spin+'deg)';
    sparks(elapsed);
    if(!still&&visible&&!document.hidden)run();
  }
  function run(){if(!frame)frame=requestAnimationFrame(draw)}
  scene.addEventListener('pointerdown',e=>{
    if(e.target.closest('button')||e.button!==0)return;
    drag={x:e.clientX,from:dest};scene.setPointerCapture(e.pointerId);
    scene.classList.add('held');
  });
  scene.addEventListener('pointermove',e=>{
    if(drag)dest=drag.from+(e.clientX-drag.x)*.65;
    else if(!motion.matches&&e.pointerType==='mouse'){
      const rect=scene.getBoundingClientRect();
      const dx=(e.clientX-rect.left)/rect.width,dy=(e.clientY-rect.top)/rect.height;
      tx=(dx-.5)*31;ty=(dy-.5)*-25;targetHover=1;
      scene.style.setProperty('--light-x',dx*100+'%');
      scene.style.setProperty('--light-y',dy*100+'%');
    }
    run();
  });
  scene.addEventListener('lostpointercapture',()=>{drag=null;scene.classList.remove('held');run()});
  scene.addEventListener('pointerleave',()=>{tx=ty=targetHover=0;run()});
  document.querySelector('#rotate').onclick=()=>{
    dest=motion.matches?dest+90:Math.round(dest/360)*360+360;
    if(!motion.matches)fired=performance.now();
    run();
  };
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;if(visible)run()}).observe(scene);
  new ResizeObserver(measure).observe(scene);
  motion.addEventListener('change',()=>{tx=ty=targetHover=0;run()});
  document.addEventListener('visibilitychange',run);
  window.addEventListener('scroll',track,{passive:true});
  window.addEventListener('resize',measure);
  measure();
})();
