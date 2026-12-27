// A small perspective renderer. All vertices are projected from world coordinates.
// Positive z points toward the viewer.
(() => {
  "use strict";
  const canvas = document.querySelector("#volume");
  const hero = document.querySelector(".hero3");

  const toggle = document.getElementById("rotate");
  const fallback = window.matchMedia("(prefers-reduced-motion: reduce)");
  const c = canvas.getContext("2d", { alpha: true });
  const PI = Math.PI, TAU = 2 * PI, sin = Math.sin, cos = Math.cos;
  const lens = 1120;
  const scale = Math.min(1.65, devicePixelRatio || 1, innerWidth < 650 ? 1 : 1.4);
  canvas.width = Math.round(940 * scale);
  canvas.height = Math.round(800 * scale);
  c.scale(scale, scale);
  let seed = 7129;
  function random() {
    seed = (Math.imul(1664525,seed) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  }
  let time = 0, previous = 0, raf = 0, paused = fallback.matches, visible = true;
  let tx = 0, ty = 0, px = 0, py = 0;
  const stars = Array.from({length: 920}, () => ({
    x: random()*1120-560, y: random()*950-475, z: random()*530-350,
    s: .3+random()**6*1.65, phase: random()*TAU
  }));
  function glow(x,y,r,colors) {
    const g = c.createRadialGradient(x,y,0,x,y,r);
    for(const [k,v] of colors) g.addColorStop(k,v);
    c.fillStyle = g; c.fillRect(x-r,y-r,2*r,2*r);
  }
  function starfield() {
    c.globalCompositeOperation = "lighter";
    glow(0,0,449,[[0,"#ff2906"],[.31,"#aa0700"],[.56,"#530006"],[1,"#24000000"]]);
    glow(173,75,340,[[0,"#b41000bb"],[1,"#3a000000"]]);
    for(const v of stars){
      const depth = lens/(lens-v.z);
      const x = (v.x-47*px)*depth;
      const y = (v.y-45*py+7*sin(.35*time+v.phase))*depth;
      const size = depth*v.s;
      c.fillStyle = "rgba(255,137,100,"+(.42+.32*sin(1.45*time+v.phase))+")";
      c.fillRect(x,y,size,size);
    }
  }
  function shell(side){
    const t=time, ax=side*(.73+.47*sin(.51*t))+.46*py;
    const ay=.5*t*side+.74*px+side*.87;
    const az=.48*side+.25*sin(.33*t);
    const cx=cos(ax), sx=sin(ax), cy=cos(ay), sy=sin(ay), cz=cos(az), sz=sin(az);
    const n=84, steps=146;
    for(let j=0;j<n;j++){
      const b=j*TAU/n;
      c.beginPath();
      let brightness=0;
      for(let i=0;i<=steps;i++){
        const a=i*TAU/steps;
        const v0=2*a+b+time*.3;
        const x=(204+75*cos(v0))*cos(a);
        const y=(204+75*cos(v0))*sin(a);
        const z=62*sin(v0)+37*sin(3*a-.6*t);
        const ry=y*cx-z*sx, rz=y*sx+z*cx;
        const rx=x*cy+rz*sy, depth=rz*cy-x*sy;
        const k=lens/(lens-depth);
        const u=(rx*cz-ry*sz+side*(64+16*sin(t*.76)))*k;
        const v=(rx*sz+ry*cz+side*23*sin(.62*t))*k;
        if(i===0)c.moveTo(u,v);else c.lineTo(u,v);
        brightness+=k;
        if((i+8*j)%41===0) {
          const dot=(.95+.82*sin(8*a-2.1*t+4*b))*k;
          c.fillStyle=side>0?"#ff9c55bd":"#ff5e41be";
          c.fillRect(u,v,dot,dot);
        }
      }
      const energy=(.13+.21*(.5+.5*sin(b*4-1.3*t))**3)*((brightness/(steps+1))**3);
      c.strokeStyle="rgba("+(side>0?"255,64,14,":"255,28,13,")+Math.min(.8,energy)+")";
      c.lineWidth=j%16===0?1.3:.65; c.stroke();
    }
  }
  function render(){
    c.clearRect(0,0,940,800);c.save();
    c.translate(470+15*px,396+12*py+6*sin(.8*time));
    starfield();
    {shell(-1);shell(1);glow(0,0,125,[[0,"#ff591dcc"],[1,"#ff000000"]]);}
    c.restore();
  }
  function frame(stamp){
    if(!previous)previous=stamp;
    if(stamp-previous>=31){
      time+=Math.min(.08,(stamp-previous)/1000); previous=stamp;
      px+=.11*(tx-px);py+=.11*(ty-py);
      render();
    }
    raf=requestAnimationFrame(frame);
  }
  function update(){
    cancelAnimationFrame(raf);
    previous=0;
    toggle.textContent=paused?"▶ Play motion":"Ⅱ Pause motion";
    toggle.setAttribute("aria-label",paused?"Play motion":"Pause motion");
    if(!paused && visible && !document.hidden)raf=requestAnimationFrame(frame);
  }
  toggle.onclick=()=>{paused=!paused;update()};
  fallback.addEventListener("change",e=>{paused=e.matches;update()});
  hero.addEventListener("pointermove",event=>{
    const rect=hero.getBoundingClientRect();
    tx=2*(event.clientX-rect.left)/rect.width-1;
    ty=2*(event.clientY-rect.top)/rect.height-1;
  });
  hero.addEventListener("pointerleave",()=>{tx=0;ty=0});
  document.addEventListener("visibilitychange",update);
  new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;update()}).observe(canvas);
  render();update();
})();
