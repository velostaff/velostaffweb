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
  const library=document.querySelector('#plugins');
  const canvas=scene.querySelector('#burst'), ctx=canvas.getContext('2d');
  const clamp=(n,min=0,max=1)=>Math.max(min,Math.min(max,n));
  const mix=(a,b,t)=>a+(b-a)*t;
  const smooth=t=>{const u=clamp(t);return u*u*(3-2*u)};
  const rotationRate=360; // degrees per second
  const tau=Math.PI*2;
  let frame, previous, drag, angle=0, dest=0, spin=0, seconds=0;
  let tx=0, ty=0, x=0, y=0, hover=0, targetHover=0;
  let w,cw,ch,side,vw,vh,sceneBottom,impact=-Infinity;
  let lightStart,lightEnd,lightSpan;

  // Draw the side lights in narrow strips only. Reuse a tapered beam texture
  // for both the wide shafts and the hot filaments that travel along them.
  function sideLights(){
    const beam=document.createElement('canvas');
    beam.width=512;beam.height=96;
    const brush=beam.getContext('2d');
    if(!brush)return null;
    const glow=brush.createLinearGradient(0,0,0,96);
    for(const [stop,color] of [[0,'#ff001500'],[.29,'#ff00182e'],[.46,'#ff0b3566'],[.5,'#ff52649c'],[.54,'#ff0b3566'],[.71,'#ff00182e'],[1,'#ff001500']])glow.addColorStop(stop,color);
    brush.fillStyle=glow;brush.fillRect(0,0,512,96);
    brush.globalCompositeOperation='destination-in';
    const taper=brush.createLinearGradient(0,0,512,0);
    taper.addColorStop(0,'transparent');taper.addColorStop(.25,'#fff');taper.addColorStop(.58,'#fff9');taper.addColorStop(1,'transparent');
    brush.fillStyle=taper;brush.fillRect(0,0,512,96);

    const ember=document.createElement('canvas');
    ember.width=ember.height=72;
    const lightBrush=ember.getContext('2d');
    if(!lightBrush)return null;
    const core=lightBrush.createRadialGradient(36,36,0,36,36,36);
    core.addColorStop(0,'#fff3e9');core.addColorStop(.07,'#ff6d6c');
    core.addColorStop(.2,'#ff103973');core.addColorStop(1,'#ff002300');
    lightBrush.fillStyle=core;lightBrush.fillRect(0,0,72,72);

    const strips=[0,1].map(right=>{
      const el=document.createElement('canvas');
      el.className='light-rays '+(right?'right':'left');
      el.setAttribute('aria-hidden','true');
      document.querySelector('.hero').prepend(el);
      return {el,pen:el.getContext('2d'),right};
    });
    const bands=Array.from({length:28},(_,i)=>({
      offset:(i*.618034)%1,phase:i*2.39996,rate:.045+(i*17%31)/560,
      slope:[.43,.74,1.14][i%3]+Math.sin(i*54.4)*.12,
      width:1+(i*23%17),length:.45+(i*47%31)/43
    }));
    const motes=Array.from({length:56},(_,i)=>({
      x:((i+1)*.75488)%1,y:((i+1)*.56984)%1,size:4+i%7,
      rate:.02+.015*(i%5)
    }));
    let breadth=0, intensity=0, last=-Infinity, shift=0;
    let lastScroll=0, shine=0;
    function size(margin,dpr){
      breadth=motion.matches?0:clamp(Math.round(margin+Math.min(58,margin*.5)),62,620);
      intensity=clamp(margin/210,.31,1);
      last=-Infinity;
      lastScroll=Math.max(0,scrollY);
      shine=0;
      for(const {el,pen} of strips){
        el.style.width=breadth+'px';
        el.width=Math.round(breadth*dpr);el.height=Math.round(vh*dpr);
        pen?.setTransform(dpr,0,0,dpr,0,0);
      }
    }
    function light(t,dt,scroll){
      // Only the side lighting follows the scroll, independently of the hero.
      const px=mix(lightStart,lightEnd,smooth(scroll/lightSpan));
      const distance=Math.abs(scroll-lastScroll);
      lastScroll=scroll;
      shine=Math.max(shine*Math.exp(-dt/90),clamp(distance/(dt*1.15)));
      if(shine<.005)shine=0;
      shift+=shine*dt*.00048;
      if(!breadth||t-last<1/45)return;
      last=t;
      for(const {pen:c,right} of strips){
        if(!c)continue;
        const b=breadth;
        const focus=1-clamp((right?vw-px:px)/(b*1.8));
        const power=intensity*(.65+focus*.32+shine*.55);
        const phase=t*.38+right*3.1;
        c.clearRect(0,0,b,vh);
        c.save();
        c.globalCompositeOperation='lighter';
        // Slow, scattered points add depth between the brighter diagonal shafts.
        for(const m of motes){
          const y=(m.y+t*m.rate+shift*.16)%1;
          const size=m.size*(1+.9*shine);
          c.globalAlpha=clamp(power*(.5+.38*Math.sin(phase*4+m.x*33))*Math.sin(y*Math.PI));
          c.drawImage(ember,(m.x+.08*Math.sin(phase+m.y*9))*b,(right?1-y:y)*vh,size,size);
        }
        // Offset the vanishing points so the two sides never pulse in unison.
        c.translate(-.18*b,vh*((right ? .06 : -.075)+.055*Math.sin(phase*.68)));
        for(const [i,band] of bands.entries()){
          const theta=phase+band.phase;
          const slope=band.slope+.085*Math.sin(phase)+.026*Math.sin(theta);
          const length=Math.hypot(b*slope,vh);
          const flicker=.72+.28*Math.cos(theta*1.6);
          const step=(band.offset+t*band.rate+shift+right*.32)%1;
          const u=right?1-step:step;
          const envelope=Math.sin(Math.PI*u)**2;
          c.save();
          c.rotate(Math.atan2(vh,slope*b));
          const width=band.width*b/385;
          if(i<12){
            c.globalAlpha=power*flicker*.155;
            c.drawImage(beam,-length*.07,-width*6,length*1.28,width*12);
          }
          c.globalAlpha=power*flicker*.21;
          c.drawImage(beam,0,-width,length*band.length,width*2);
          if(!shine){c.restore();continue}
          const flash=power*envelope*shine;
          c.globalAlpha=clamp(flash*(i%4===0?1.2:.67));
          const line=Math.max(1.7,width*.26);
          c.drawImage(beam,length*(u-.21),-line,length*.58,line*2);
          c.globalAlpha=clamp(flash*.8);
          c.fillStyle=i%3?'#ff3453':'#ff947a';
          c.fillRect(length*u,0,1.8+shine*9,1.1);
          if(i%3===0){
            const glint=clamp(b/350,.3,1)*(1+.45*shine);
            c.globalAlpha=clamp(flash);
            c.drawImage(ember,length*u-48*glint,-20*glint,96*glint,40*glint);
            c.drawImage(beam,length*u-60*glint,-1.4,120*glint,2.8);
          }
          c.restore();
        }
        c.restore();
      }
    }
    return {size,light};
  }
  const lights=sideLights();

  function measure(){
    const box=scene.getBoundingClientRect(), list=library.getBoundingClientRect();
    w=box.width;
    side=stack.offsetWidth;
    sceneBottom=box.bottom+scrollY;
    vw=document.documentElement.clientWidth;
    vh=window.innerHeight;
    lightStart=box.left+w/2;
    lightEnd=list.left/2;
    lightSpan=Math.max(1,list.top+scrollY-header.offsetHeight);
    const dpr=Math.min(1.5,devicePixelRatio||1);
    lights?.size(list.left,dpr);
    cw=canvas.clientWidth;ch=canvas.clientHeight;
    canvas.width=Math.round(cw*dpr);canvas.height=Math.round(ch*dpr);
    ctx?.setTransform(dpr,0,0,dpr,0,0);
    run();
  }

  // Release embers from the four rotating corners. Each keeps its launch direction
  // as the plates turn underneath it, with a little outward drift and gravity.
  const particles=Array.from({length:96},(_,i)=>({
    corner:i%4, offset:(i*.618034)%1, width:.8+(i*13%23)/15,
    life:.39+.31*(i*37%97)/97, radial:.34+.36*(i*17%43)/43,
    tangent:.28+.38*(i*23%71)/71, height:(i*31%67)/67-.5,
    start:-1, dx:0, dy:0, power:0
  }));
  function sparks(rotation,tilt,pulse){
    if(!ctx)return;
    ctx.clearRect(0,0,cw,ch);
    const slope=Math.cos(tilt*Math.PI/180);
    const flare=(.5+.5*Math.cos(rotation*Math.PI/180))**5;
    const heat=Math.max(pulse,hover*.6,flare);
    ctx.save();
    ctx.translate(cw/2,ch/2);
    ctx.globalCompositeOperation='lighter';
    if(pulse>0){
      const radius=side*(.58+.49*(1-pulse));
      ctx.strokeStyle='rgba(255,57,81,'+(pulse*.42)+')';
      ctx.lineWidth=1.6;ctx.beginPath();
      ctx.ellipse(0,4,radius,radius*slope,0,0,tau);ctx.stroke();
    }
    for(const [i,p] of particles.entries()){
      if(seconds-p.start>=p.life){
        const age=p.start<0?p.offset*p.life:0;
        p.start=seconds-age;
        const a=(rotation-age*rotationRate)*Math.PI/180+tau*(p.corner+.5)/4+p.height*.55;
        p.dx=Math.cos(a);p.dy=Math.sin(a);
        p.power=i<56 ? .9+.1*heat : heat;
      }
      if(p.power<.05)continue;
      const age=(seconds-p.start)/p.life;
      const radius=.606+age*p.radial;
      const vx=p.dx*p.radial-p.dy*p.tangent;
      const vy=(p.dy*p.radial+p.dx*p.tangent)*slope;
      const px=side*(p.dx*radius-p.dy*p.tangent*age);
      const py=side*((p.dy*radius+p.dx*p.tangent*age)*slope+.12*age*age-.36*p.height*age);
      const edgeFade=clamp(Math.min(cw/2-Math.abs(px),ch/2-Math.abs(py))/(side*.13));
      const alpha=p.power*(1-age**1.5)*edgeFade;
      if(alpha<.025)continue;
      const tail=side*(.014+.055*(1-age)**2);
      ctx.globalAlpha=alpha;
      ctx.lineWidth=p.width;
      ctx.strokeStyle=p.width>2?'#ffc59c':p.width>1.4?'#ff442c':'#ff1a43';
      ctx.beginPath();ctx.moveTo(px-tail*vx,py-tail*(vy+.24*age-.36*p.height));
      ctx.lineTo(px,py);ctx.stroke();
      if(p.width>1.6){
        ctx.fillStyle='#ffe1b5';
        const size=ctx.lineWidth*1.16;
        ctx.fillRect(px-size/2,py-size/2,size,size);
      }
    }
    ctx.restore();
  }

  function draw(t){
    frame=0;
    if(document.hidden)return;
    const still=motion.matches, dt=previous===undefined?16:clamp(t-previous,1,40);
    previous=t;
    const follow=still?1:1-Math.exp(-dt/110);
    if(!still){
      const offset=Math.max(0,scrollY);
      lights?.light(seconds,dt,offset);
      seconds+=dt/1000;
      if(!drag)spin=(spin+rotationRate*dt/1000)%360;
      run();
      // Keep the spin clock running, but skip the hidden plates and sparks.
      if(offset>=sceneBottom)return;
    }else spin=0;
    angle=mix(angle,dest,drag ? .56 : follow);
    x=mix(x,tx,follow);y=mix(y,ty,follow);
    hover=mix(hover,targetHover,follow);
    const age=seconds-impact;
    const pulse=still?0:smooth(age/.14)*(1-smooth((age-.14)/.58));
    const gap=w*(.14+hover*.024);
    for(const [i,plate] of plates.entries()){
      const level=i-1;
      plate.style.transform='translateZ('+level*gap+'px) rotateZ('+(level*7*pulse)+'deg)';
    }
    const tilt=53+y;
    const rotation=-31+spin+angle+x;
    stack.style.transform='rotateX('+tilt+'deg) rotateZ('+rotation+'deg)';
    if(!still)sparks(rotation,tilt,pulse);
  }
  function run(){if(!frame&&!document.hidden)frame=requestAnimationFrame(draw)}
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
    if(!motion.matches)impact=seconds;
    run();
  };
  const resize=new ResizeObserver(measure);
  [scene,header,document.querySelector('#announcement'),document.querySelector('.hero')].forEach(el=>resize.observe(el));
  motion.addEventListener('change',()=>{tx=ty=targetHover=0;impact=-Infinity;measure()});
  document.addEventListener('visibilitychange',()=>{previous=undefined;run()});
  window.addEventListener('resize',measure);
  measure();
})();
