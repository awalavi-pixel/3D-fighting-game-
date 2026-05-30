'use strict';
/* ============================================================
   WEBSTRIKE Ω  —  AAA Browser FPS
   Architecture: Game > Player > WeaponSystem > EnemyManager >
                 MapManager > ParticleSystem > AudioEngine > UIManager
   ============================================================ */

// ── Globals ──────────────────────────────────────────────────
const V3   = (x=0,y=0,z=0) => new THREE.Vector3(x,y,z);
const B3   = ()             => new THREE.Box3();
const clamp = (v,a,b)      => Math.max(a,Math.min(b,v));
const rand  = (a,b)        => a+Math.random()*(b-a);
const randI = (a,b)        => Math.floor(rand(a,b+1));
const lerp  = (a,b,t)      => a+(b-a)*t;

const GRAV      =  -22;
const PL_H      =   1.72;   // standing height
const PL_HC     =   1.0;    // crouch height
const PL_R      =   0.35;   // radius
const WALK_SPD  =   6.5;
const SPRINT_M  =   1.85;
const CROUCH_M  =   0.42;
const JUMP_V    =   9.2;
const SENS      =   0.0022;
const MAP_HALF  =   50;

// ── AudioEngine ───────────────────────────────────────────────
class AudioEngine {
  constructor() {
    this.ctx = null;
    try { this.ctx = new (window.AudioContext||window.webkitAudioContext)(); } catch(e){}
    this.masterGain = null;
    if (this.ctx) {
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.7;
      this.masterGain.connect(this.ctx.destination);
    }
  }
  resume() { if(this.ctx?.state==='suspended') this.ctx.resume(); }

  _osc(freq, dur, type='sine', vol=0.3, freqEnd=null) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.connect(g); g.connect(this.masterGain);
    o.type = type; o.frequency.value = freq;
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, this.ctx.currentTime+dur);
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime+dur);
    o.start(); o.stop(this.ctx.currentTime+dur);
  }

  _noise(dur, vol=0.3, fc=600, q=0.8) {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, Math.ceil(sr*dur), sr);
    const d   = buf.getChannelData(0);
    for (let i=0;i<d.length;i++) d[i]=Math.random()*2-1;
    const src=this.ctx.createBufferSource(); src.buffer=buf;
    const flt=this.ctx.createBiquadFilter(); flt.type='bandpass'; flt.frequency.value=fc; flt.Q.value=q;
    const g=this.ctx.createGain();
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime+dur);
    src.connect(flt); flt.connect(g); g.connect(this.masterGain);
    src.start(); src.stop(this.ctx.currentTime+dur);
  }

  rifle()    { this._noise(0.11,1.1,380,0.7); this._osc(75,0.12,'sawtooth',0.45,40); }
  pistol()   { this._noise(0.08,0.8,500,0.9); this._osc(110,0.09,'square',0.3); }
  reload()   {
    this._osc(420,0.07,'square',0.18);
    setTimeout(()=>this._osc(620,0.06,'square',0.15),280);
    setTimeout(()=>this._osc(820,0.1,'square',0.25),680);
  }
  hit()      { this._osc(1500,0.045,'sine',0.6); }
  headshot() { this._osc(2200,0.09,'sine',0.7); setTimeout(()=>this._osc(2800,0.06,'sine',0.5),35); }
  empty()    { this._osc(200,0.04,'square',0.5); }
  step(vol)  { this._noise(0.035,vol,130,1.5); }
  damage()   { this._noise(0.09,0.9,90,1.2); }
  explode()  { this._noise(0.4,1.4,80,0.5); this._osc(60,0.3,'sawtooth',0.6,30); }
  pickUp()   { this._osc(880,0.06,'sine',0.4); setTimeout(()=>this._osc(1200,0.08,'sine',0.35),60); }
  waveStart(){ this._osc(300,0.15,'square',0.3); setTimeout(()=>this._osc(500,0.2,'square',0.4),150); }
}

// ── ParticleSystem ────────────────────────────────────────────
class ParticleSystem {
  constructor(scene) {
    this.pool = [];
    const MAX = 800;
    this.MAX  = MAX;
    const geo = new THREE.BufferGeometry();
    this.pArr = new Float32Array(MAX*3);
    this.cArr = new Float32Array(MAX*3);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pArr,3));
    geo.setAttribute('color',    new THREE.BufferAttribute(this.cArr,3));
    const mat = new THREE.PointsMaterial({
      size:0.13, vertexColors:true, transparent:true,
      blending:THREE.AdditiveBlending, depthWrite:false, sizeAttenuation:true
    });
    this.pts = new THREE.Points(geo, mat);
    this.pts.frustumCulled = false;
    scene.add(this.pts);
  }

  emit(pos, n, o={}) {
    const {r=1,g=.5,b=.1,spd=5,life=.5,grav=-10,spread=1,up=0.4} = o;
    for (let i=0; i<n && this.pool.length<this.MAX; i++) {
      const a=Math.random()*Math.PI*2;
      const el=(Math.random()-.5)*Math.PI*spread;
      const s=rand(spd*.4,spd);
      this.pool.push({
        x:pos.x,y:pos.y,z:pos.z,
        vx:Math.cos(el)*Math.cos(a)*s,
        vy:Math.abs(Math.sin(el))*s*up+rand(0,spd*.2),
        vz:Math.cos(el)*Math.sin(a)*s,
        r,g,b,life,ml:life,grav
      });
    }
  }
  impact(pos)  { this.emit(pos,12,{r:1,g:.75,b:.2,spd:5,life:.4,grav:-14}); this.emit(pos,7,{r:.55,g:.48,b:.38,spd:2,life:.65,grav:-3,spread:.5}); }
  blood(pos)   { this.emit(pos,16,{r:.9,g:.04,b:.04,spd:6,life:.55,grav:-11,spread:1.2}); }
  muzzle(pos)  { this.emit(pos,10,{r:1,g:.88,b:.3,spd:7,life:.07,grav:0,spread:.35,up:.2}); }
  explosion(p) { this.emit(p,40,{r:1,g:.4,b:.05,spd:9,life:.8,grav:-6,spread:1.5}); this.emit(p,20,{r:.4,g:.35,b:.3,spd:3,life:1.5,grav:-.5,spread:2,up:.1}); }
  pickup(pos)  { this.emit(pos,12,{r:.3,g:1,b:.5,spd:3,life:.6,grav:-2,spread:1,up:.6}); }

  update(dt) {
    let n=[];
    for (const p of this.pool) {
      p.life-=dt; if(p.life<=0) continue;
      p.x+=p.vx*dt; p.y+=p.vy*dt; p.z+=p.vz*dt; p.vy+=p.grav*dt;
      if(p.y<0){p.y=0;p.vy*=-.15;p.vx*=.6;p.vz*=.6;}
      n.push(p);
    }
    this.pool=n;
    const cnt=Math.min(this.pool.length,this.MAX);
    for (let i=0;i<cnt;i++){
      const p=this.pool[i],t=p.life/p.ml;
      this.pArr[i*3]=p.x;this.pArr[i*3+1]=p.y;this.pArr[i*3+2]=p.z;
      this.cArr[i*3]=p.r*t;this.cArr[i*3+1]=p.g*t;this.cArr[i*3+2]=p.b*t;
    }
    for(let i=cnt;i<this.MAX;i++){this.pArr[i*3+1]=-9999;}
    this.pts.geometry.attributes.position.needsUpdate=true;
    this.pts.geometry.attributes.color.needsUpdate=true;
  }
}

// ── MapManager ────────────────────────────────────────────────
class MapManager {
  constructor(scene) {
    this.scene     = scene;
    this.colliders = [];   // {box:Box3, type:'wall'|'box'}
    this.covers    = [];   // Vector3 positions behind cover
    this.spawns    = [];   // player spawn points
    this.eSpawns   = [];   // enemy spawn points
    this.pickups   = [];   // {mesh, type:'health'|'ammo'|'armor', pos, active, respawn}
    this._build();
  }

  _mat(hex,emi=0x000000,eiInt=0){ return new THREE.MeshLambertMaterial({color:hex,emissive:emi,emissiveIntensity:eiInt}); }

  _box(x,y,z,w,h,d,mat,rx=0,ry=0,rz=0){
    const geo = new THREE.BoxGeometry(w,h,d);
    const m   = new THREE.Mesh(geo,mat);
    m.position.set(x,y+h/2,z);
    m.rotation.set(rx,ry,rz);
    m.castShadow=true; m.receiveShadow=true;
    this.scene.add(m);
    const b=new THREE.Box3().setFromObject(m);
    this.colliders.push({box:b});
    return m;
  }

  _addCover(x,z,cx,cz){ this.covers.push(V3(cx,0,cz)); }

  _build() {
    const M = this._mat;

    // Ground
    {
      const geo=new THREE.PlaneGeometry(MAP_HALF*2,MAP_HALF*2,32,32);
      // Slightly vary vertex y for terrain feel
      const pos=geo.attributes.position;
      for(let i=0;i<pos.count;i++){
        const x=pos.getX(i),z=pos.getY(i);
        const d=Math.sqrt(x*x+z*z);
        if(d>5) pos.setZ(i,(Math.sin(x*.3)*Math.cos(z*.3))*.12);
      }
      geo.computeVertexNormals();
      const gnd=new THREE.Mesh(geo,new THREE.MeshLambertMaterial({color:0x1e2118}));
      gnd.rotation.x=-Math.PI/2; gnd.receiveShadow=true;
      this.scene.add(gnd);
    }

    // Grid accent
    this.scene.add(new THREE.GridHelper(MAP_HALF*2,60,0x1a2010,0x161c12));

    // Boundary walls (invisible colliders)
    const W=1,H=8,S=MAP_HALF;
    [
      [0,0,-S,S*2,H,W],[0,0,S,S*2,H,W],
      [-S,0,0,W,H,S*2],[S,0,0,W,H,S*2]
    ].forEach(([x,y,z,w,h,d])=>{
      const b=new THREE.Box3(V3(x-w/2,-1,z-d/2),V3(x+w/2,h,z+d/2));
      this.colliders.push({box:b});
    });

    // ── Central complex ──
    const matA=this._mat(0x2c3a4a);
    const matB=this._mat(0x394d5e);
    const matC=this._mat(0x1e2830);

    this._box(0,0,0,12,5,12,matA);
    this._box(0,5,0,10,3,10,matB);
    this._box(0,8,0,8,2,8,matC);
    // Ramps to central
    this._box(7,0,0,3,2.5,4,matA,0,0,-0.38);
    this._box(-7,0,0,3,2.5,4,matA,0,0,0.38);
    this.covers.push(V3(8,0,3),V3(-8,0,3),V3(8,0,-3),V3(-8,0,-3));

    // ── Buildings ──
    const bldgs = [
      {x:-22,z:-22,w:12,h:14,d:10},
      {x: 22,z:-22,w:10,h:18,d:12},
      {x:-22,z: 22,w:14,h:12,d:10},
      {x: 22,z: 22,w:10,h:16,d:14},
      {x: 0, z:-32,w:16,h:8, d:8},
      {x: 0, z: 32,w:16,h:10,d:8},
      {x:-34,z:  0,w:8, h:12,d:14},
      {x: 34,z:  0,w:8, h:14,d:12},
    ];
    bldgs.forEach(({x,z,w,h,d})=>{
      const col=new THREE.Color().setHSL(rand(.55,.65),.15,.12+rand(0,.06));
      const mat=new THREE.MeshLambertMaterial({color:col});
      this._box(x,0,z,w,h,d,mat);
      // Roof platform
      this.eSpawns.push(V3(x,h+.5,z));
      this.covers.push(V3(x+w*.4,0,z),V3(x-w*.4,0,z),V3(x,0,z+d*.4),V3(x,0,z-d*.4));
      // Windows (emissive)
      const floors=Math.floor(h/3);
      for(let f=0;f<floors;f++){
        for(let side=0;side<4;side++){
          const ang=side*Math.PI*.5;
          const wx=x+Math.sin(ang)*(w/2+.05), wz=z+Math.cos(ang)*(d/2+.05);
          const wm=new THREE.MeshLambertMaterial({color:0x88aadd,emissive:Math.random()<.3?0x002266:0x88aadd,emissiveIntensity:.4});
          const wg=new THREE.BoxGeometry(1.4,.9,.05);
          const win=new THREE.Mesh(wg,wm);
          win.position.set(wx,f*3+2.2,wz);
          win.rotation.y=ang; this.scene.add(win);
        }
      }
    });

    // ── Elevated walkways ──
    const walks=[
      {x:-12,z:0,w:6,h:4,d:18},{x:12,z:0,w:6,h:4,d:18},
      {x:0,z:-15,w:20,h:3,d:5},{x:0,z:15,w:20,h:3,d:5},
    ];
    walks.forEach(({x,z,w,h,d})=>{
      this._box(x,0,z,w,h,d,this._mat(0x2a3030));
      this.covers.push(V3(x,h,z-2),V3(x,h,z+2));
      this.eSpawns.push(V3(x,h+.5,z));
      // Support pillars
      [[x-w/2+.5,z-d/2+.5],[x+w/2-.5,z-d/2+.5],[x-w/2+.5,z+d/2-.5],[x+w/2-.5,z+d/2-.5]].forEach(([px,pz])=>{
        this._box(px,0,pz,.6,h,.6,this._mat(0x1a2020));
      });
    });

    // ── Cover objects ──
    const cData=[
      [-10,-10,1.8,1.2,.5],[ 10,-10,1.8,1.2,.5],[-10, 10,1.8,1.2,.5],[ 10, 10,1.8,1.2,.5],
      [-18,  0,  2,1.5,  1],[18,   0,  2,1.5,  1],[  0,-18,1.5,  2,  1],[  0, 18,1.5,  2,  1],
      [-28,-10,  2,1.2,.6],[28, -10,  2,1.2,.6],[-28, 10,  2,1.2,.6],[ 28, 10,  2,1.2,.6],
      [ -5, -8,1.4,1.4,1.4],[  5, -8,1.4,1.4,1.4],[ -5,  8,1.4,1.4,1.4],[  5,  8,1.4,1.4,1.4],
      [-38,-20,1.5,1.2,.5],[ 38,-20,1.5,1.2,.5],[-38, 20,1.5,1.2,.5],[ 38, 20,1.5,1.2,.5],
    ];
    cData.forEach(([x,z,w,h,d])=>{
      const mat=this._mat(0x3a4432+Math.random()*0x111111|0);
      this._box(x,0,z,w,h,d,mat);
      this.covers.push(V3(x,0,z));
    });

    // ── Concrete barriers (angled) ──
    for(let i=0;i<10;i++){
      const ang=rand(0,Math.PI*2), r=rand(14,35);
      const bx=Math.cos(ang)*r, bz=Math.sin(ang)*r;
      this._box(bx,0,bz,3.5,.9,.4,this._mat(0x4a5040),0,ang,0);
      this.covers.push(V3(bx,0,bz));
    }

    // ── Streetlights ──
    for(let i=0;i<14;i++){
      const ang=rand(0,Math.PI*2), r=rand(10,42);
      const lx=Math.cos(ang)*r, lz=Math.sin(ang)*r;
      this._box(lx,0,lz,.15,6,.15,this._mat(0x445544));
      const lGeo=new THREE.SphereGeometry(.25,8,8);
      const lMat=new THREE.MeshLambertMaterial({color:0xffffcc,emissive:0xffffcc,emissiveIntensity:1});
      const lm=new THREE.Mesh(lGeo,lMat); lm.position.set(lx,6.25,lz); this.scene.add(lm);
      const pl=new THREE.PointLight(0xffe8aa,.7,14); pl.position.set(lx,6,lz); this.scene.add(pl);
    }

    // ── Spawn / enemy spawn points ──
    this.spawns.push(V3(0,1,-12),V3(-8,1,-8),V3(8,1,-8),V3(0,1,12));
    this.eSpawns.push(
      V3(-45,1,-45),V3(45,1,-45),V3(-45,1,45),V3(45,1,45),
      V3(-45,1,0),V3(45,1,0),V3(0,1,-45),V3(0,1,45),
      V3(-30,1,-40),V3(30,1,-40),V3(-30,1,40),V3(30,1,40),
    );

    // ── Pickups ──
    this._buildPickups();
  }

  _buildPickups() {
    const positions=[
      {x:-15,z:-15,type:'health'},{x:15,z:-15,type:'ammo'},
      {x:-15,z:15, type:'armor'},{x:15,z:15, type:'health'},
      {x:0,  z:-25,type:'ammo'},{x:0,  z:25, type:'armor'},
      {x:-25,z:0,  type:'health'},{x:25,z:0, type:'ammo'},
    ];
    positions.forEach(({x,z,type})=>{
      const col=type==='health'?0xff3344:type==='ammo'?0x44aaff:0x44ffaa;
      const geo=new THREE.BoxGeometry(.8,.8,.8);
      const mat=new THREE.MeshLambertMaterial({color:col,emissive:col,emissiveIntensity:.4});
      const mesh=new THREE.Mesh(geo,mat);
      mesh.position.set(x,.4,z);
      this.scene.add(mesh);
      this.pickups.push({mesh,type,pos:V3(x,.4,z),active:true,respawn:0});
    });
  }

  updatePickups(dt,playerPos,onPickup) {
    const now=performance.now()/1000;
    for(const p of this.pickups){
      if(!p.active){
        if(now>=p.respawn){p.active=true;p.mesh.visible=true;}
        continue;
      }
      p.mesh.rotation.y+=dt*1.5;
      p.mesh.position.y=p.pos.y+Math.sin(now*2)*.15;
      if(playerPos.distanceTo(p.mesh.position)<1.2){
        p.active=false; p.mesh.visible=false; p.respawn=now+20;
        onPickup(p.type);
      }
    }
  }

  getEnemySpawn(playerPos) {
    let best=null,bestD=0;
    for(let i=0;i<6;i++){
      const sp=this.eSpawns[randI(0,this.eSpawns.length-1)];
      const d=sp.distanceTo(playerPos);
      if(d>best&&d>18){best=sp;bestD=d;}
    }
    return best||this.eSpawns[0];
  }

  getCover(fromPos,awayFrom) {
    let best=null,bestScore=-Infinity;
    for(const c of this.covers){
      const d=fromPos.distanceTo(c);
      if(d>20) continue;
      const awayD=awayFrom?awayFrom.distanceTo(c):0;
      const score=awayD - d*.5 + rand(-2,2);
      if(score>bestScore){bestScore=score;best=c;}
    }
    return best||this.covers[randI(0,this.covers.length-1)];
  }

  // AABB push-out for a sphere
  pushOut(pos, radius, height) {
    const out=V3();
    for(const {box} of this.colliders){
      const mn=box.min, mx=box.max;
      if(pos.x+radius<=mn.x||pos.x-radius>=mx.x) continue;
      if(pos.y+height<=mn.y||pos.y>=mx.y) continue;
      if(pos.z+radius<=mn.z||pos.z-radius>=mx.z) continue;
      const ox=pos.x-clamp(pos.x,mn.x,mx.x);
      const oz=pos.z-clamp(pos.z,mn.z,mx.z);
      const dh=Math.sqrt(ox*ox+oz*oz);
      if(dh<.001){
        // inside, push to nearest face
        const pushX=Math.min(pos.x-mn.x,mx.x-pos.x)+radius;
        const pushZ=Math.min(pos.z-mn.z,mx.z-pos.z)+radius;
        if(pushX<pushZ) out.x+=pos.x<(mn.x+mx.x)/2?-pushX:pushX;
        else            out.z+=pos.z<(mn.z+mx.z)/2?-pushZ:pushZ;
      } else if(dh<radius){
        const push=(radius-dh)/dh;
        out.x+=ox*push; out.z+=oz*push;
      }
    }
    return out;
  }

  groundY(pos) {
    let gy=0;
    for(const {box} of this.colliders){
      if(pos.x<box.min.x-.1||pos.x>box.max.x+.1) continue;
      if(pos.z<box.min.z-.1||pos.z>box.max.z+.1) continue;
      if(box.max.y>gy && box.max.y<pos.y+1.5) gy=box.max.y;
    }
    return gy;
  }

  raycast(origin,dir,maxDist) {
    const ray=new THREE.Ray(origin,dir.clone().normalize());
    let minT=maxDist, hit=null;
    for(const {box} of this.colliders){
      const t=new THREE.Vector3();
      if(ray.intersectBox(box,t)){
        const d=t.distanceTo(origin);
        if(d<minT){minT=d;hit=t.clone();}
      }
    }
    return hit?{point:hit,dist:minT}:null;
  }
}

// ── Weapon ────────────────────────────────────────────────────
class Weapon {
  constructor(id,cfg) {
    Object.assign(this, {
      id, name:cfg.name, dmg:cfg.dmg, hsm:cfg.hsm||2.2,
      rof:cfg.rof, spread:cfg.spread, mag:cfg.mag, reserve:cfg.reserve,
      reloadT:cfg.reloadT, auto:cfg.auto!==false, range:cfg.range||180,
      ammo:cfg.mag, ammoRes:cfg.reserve,
      reloading:false, reloadTimer:0, fireTimer:0,
      recoilX:0,recoilY:0,recoilVX:0,recoilVY:0,
      swayX:0,swayY:0,bobT:0,
      muzzleTimer:0, adsTimer:0
    });
  }
  canFire(){ return !this.reloading && this.fireTimer<=0 && this.ammo>0; }
  startReload(audio){
    if(this.reloading||this.ammo===this.mag||this.ammoRes<=0) return;
    this.reloading=true; this.reloadTimer=this.reloadT; audio.reload();
  }
  update(dt,moving,sprinting,vel){
    this.fireTimer=Math.max(0,this.fireTimer-dt);
    this.muzzleTimer-=dt;
    if(this.reloading){
      this.reloadTimer-=dt;
      if(this.reloadTimer<=0){
        const need=this.mag-this.ammo;
        const take=Math.min(need,this.ammoRes);
        this.ammo+=take; this.ammoRes-=take; this.reloading=false;
      }
    }
    // Recoil recovery
    this.recoilVY*=.82; this.recoilVX*=.82;
    this.recoilY+=this.recoilVY; this.recoilX+=this.recoilVX;
    this.recoilY*=.88; this.recoilX*=.88;
    // Bob/sway
    const tSwX=-vel.x*.025, tSwY=-vel.z*.025;
    this.swayX+=(tSwX-this.swayX)*6*dt;
    this.swayY+=(tSwY-this.swayY)*6*dt;
    if(moving) this.bobT+=dt*(sprinting?13:8);
    else this.bobT*=.9;
  }
}

// ── WeaponSystem ──────────────────────────────────────────────
class WeaponSystem {
  constructor(camera, scene, audio, particles) {
    this.camera=camera; this.scene=scene; this.audio=audio; this.particles=particles;
    this.weapons=[
      new Weapon(0,{name:'M4A1',  dmg:28,hsm:2.2,rof:.095,spread:.012,mag:30,reserve:150,reloadT:2.3,auto:true,  range:200}),
      new Weapon(1,{name:'USP-S', dmg:42,hsm:3.0,rof:.22, spread:.018,mag:12,reserve:60, reloadT:1.6,auto:false, range:80}),
    ];
    this.cur=0;
    this.switchTimer=0;
    this.adsAmt=0;
    this.raycaster=new THREE.Raycaster();
    this.raycaster.far=220;
    this._buildModels();
  }

  get w(){ return this.weapons[this.cur]; }

  _buildModels(){
    this.models=[];
    // Rifle model
    {
      const g=new THREE.Group();
      const bm=new THREE.MeshLambertMaterial({color:0x1a1a1a});
      // Body
      const body=new THREE.Mesh(new THREE.BoxGeometry(.07,.09,.6),bm); g.add(body);
      // Barrel
      const bar=new THREE.Mesh(new THREE.CylinderGeometry(.018,.018,.52,8),bm);
      bar.rotation.x=Math.PI/2; bar.position.set(0,.01,-.57); g.add(bar);
      // Suppressor
      const sup=new THREE.Mesh(new THREE.CylinderGeometry(.025,.025,.15,8),new THREE.MeshLambertMaterial({color:0x2a2a2a}));
      sup.rotation.x=Math.PI/2; sup.position.set(0,.01,-.88); g.add(sup);
      // Stock
      const stk=new THREE.Mesh(new THREE.BoxGeometry(.055,.075,.22),new THREE.MeshLambertMaterial({color:0x2a1a0a}));
      stk.position.set(0,-.005,.28); g.add(stk);
      // Magazine
      const mag=new THREE.Mesh(new THREE.BoxGeometry(.045,.14,.07),bm);
      mag.position.set(0,-.11,.04); g.add(mag);
      // Scope
      const scp=new THREE.Mesh(new THREE.BoxGeometry(.028,.038,.18),new THREE.MeshLambertMaterial({color:0x333333}));
      scp.position.set(0,.075,-.12); g.add(scp);
      // Rail
      const rl=new THREE.Mesh(new THREE.BoxGeometry(.07,.015,.55),new THREE.MeshLambertMaterial({color:0x444444}));
      rl.position.set(0,.048,-.02); g.add(rl);
      // Handle
      const hnd=new THREE.Mesh(new THREE.BoxGeometry(.04,.1,.06),new THREE.MeshLambertMaterial({color:0x1a0a00}));
      hnd.position.set(0,-.08,.1); hnd.rotation.x=.18; g.add(hnd);
      // Muzzle flash
      const fl=new THREE.Mesh(new THREE.SphereGeometry(.07,6,6),new THREE.MeshBasicMaterial({color:0xffbb22,transparent:true,opacity:0,blending:THREE.AdditiveBlending}));
      fl.position.set(0,.01,-.96); g.add(fl);
      g.userData.flash=fl;
      const ml=new THREE.PointLight(0xffaa00,0,8); ml.position.set(0,.01,-.96); g.add(ml);
      g.userData.mLight=ml;
      g.traverse(c=>{if(c.isMesh){c.castShadow=false;}});
      g.position.set(.22,-.2,-.4);
      this.camera.add(g);
      this.models.push(g);
    }
    // Pistol model
    {
      const g=new THREE.Group();
      const bm=new THREE.MeshLambertMaterial({color:0x222222});
      const body=new THREE.Mesh(new THREE.BoxGeometry(.055,.11,.25),bm); g.add(body);
      const bar=new THREE.Mesh(new THREE.CylinderGeometry(.015,.015,.28,8),bm);
      bar.rotation.x=Math.PI/2; bar.position.set(0,.025,-.28); g.add(bar);
      const mag=new THREE.Mesh(new THREE.BoxGeometry(.038,.1,.05),bm);
      mag.position.set(0,-.085,.03); g.add(mag);
      const hnd=new THREE.Mesh(new THREE.BoxGeometry(.04,.1,.055),new THREE.MeshLambertMaterial({color:0x1a0a00}));
      hnd.position.set(0,-.085,.03); hnd.rotation.x=.15; g.add(hnd);
      const fl=new THREE.Mesh(new THREE.SphereGeometry(.06,6,6),new THREE.MeshBasicMaterial({color:0xffbb22,transparent:true,opacity:0,blending:THREE.AdditiveBlending}));
      fl.position.set(0,.025,-.44); g.add(fl);
      g.userData.flash=fl;
      const ml=new THREE.PointLight(0xffaa00,0,6); ml.position.set(0,.025,-.44); g.add(ml);
      g.userData.mLight=ml;
      g.position.set(.18,-.22,-.36);
      g.visible=false;
      this.camera.add(g);
      this.models.push(g);
    }
  }

  switchTo(idx){
    if(this.switchTimer>0||idx===this.cur) return;
    this.models[this.cur].visible=false;
    this.cur=idx;
    this.models[this.cur].visible=true;
    this.switchTimer=.4;
  }

  fire(enemies,map,onHit,ads){
    const w=this.w;
    if(!w.canFire()){
      if(w.ammo===0&&!w.reloading){ this.audio.empty(); if(w.ammoRes>0)w.startReload(this.audio); }
      return false;
    }
    if(!w.auto && w._lastFire) return false;
    w.ammo--; w.fireTimer=w.rof; w._lastFire=true;

    const spr=ads?w.spread*.4:w.spread;
    const sx=(Math.random()-.5)*spr*2, sy=(Math.random()-.5)*spr*2;
    this.raycaster.setFromCamera(new THREE.Vector2(sx,sy),this.camera);

    // Enemy hit detection
    let hit=false;
    let nearestD=Infinity, nearestE=null, nearestPt=null, nearestHead=false;
    for(const e of enemies){
      if(!e.alive) continue;
      const bpt=new THREE.Vector3(), hpt=new THREE.Vector3();
      const bHit=this.raycaster.ray.intersectBox(e.bodyBox,bpt);
      const hHit=this.raycaster.ray.intersectBox(e.headBox,hpt);
      if(hHit){
        const d=hpt.distanceTo(this.raycaster.ray.origin);
        if(d<nearestD){nearestD=d;nearestE=e;nearestPt=hpt.clone();nearestHead=true;}
      } else if(bHit){
        const d=bpt.distanceTo(this.raycaster.ray.origin);
        if(d<nearestD){nearestD=d;nearestE=e;nearestPt=bpt.clone();nearestHead=false;}
      }
    }
    if(nearestE){
      const dmg=nearestHead?w.dmg*w.hsm:w.dmg;
      onHit(nearestE,dmg,nearestHead,nearestPt);
      this.particles.blood(nearestPt);
      hit=true;
    } else {
      // Environment hit
      const mhit=map.raycast(this.raycaster.ray.origin,this.raycaster.ray.direction,w.range);
      if(mhit) this.particles.impact(mhit.point);
    }

    // Recoil
    w.recoilVY-=.018+Math.random()*.014;
    w.recoilVX+=(Math.random()-.5)*.008;

    // Muzzle flash
    const mdl=this.models[this.cur];
    mdl.userData.flash.material.opacity=1;
    mdl.userData.mLight.intensity=4;
    w.muzzleTimer=.055;

    // Muzzle particles
    const mwp=new THREE.Vector3();
    mdl.userData.flash.getWorldPosition(mwp);
    this.particles.muzzle(mwp);

    // Camera shake
    w.id===0?this.audio.rifle():this.audio.pistol();
    return {hit,head:nearestHead};
  }

  update(dt,moving,sprinting,vel,ads,fireHeld){
    this.switchTimer=Math.max(0,this.switchTimer-dt);
    const w=this.w;
    w.update(dt,moving,sprinting,vel);
    if(!fireHeld) w._lastFire=false;

    // Muzzle flash off
    const mdl=this.models[this.cur];
    if(w.muzzleTimer<=0){
      mdl.userData.flash.material.opacity=0;
      mdl.userData.mLight.intensity=0;
    }

    // ADS lerp
    this.adsAmt=lerp(this.adsAmt,ads?1:0,dt*12);

    // Model position with bob, sway, recoil, ADS
    const bob=Math.abs(Math.sin(w.bobT));
    const idleX=.22, idleY=-.2, idleZ=-.4;
    const adsX=0, adsY=-.16, adsZ=-.28;
    mdl.position.x=lerp(idleX,adsX,this.adsAmt)+w.swayX+Math.sin(w.bobT)*.006+w.recoilX;
    mdl.position.y=lerp(idleY,adsY,this.adsAmt)+w.swayY-bob*.01;
    mdl.position.z=lerp(idleZ,adsZ,this.adsAmt);
    mdl.rotation.x=w.recoilY*.6;
    mdl.rotation.z=w.swayX*.4;

    // Pistol offset tweak
    if(this.cur===1){
      mdl.position.x=lerp(.18,0,this.adsAmt)+w.swayX+w.recoilX;
      mdl.position.y=lerp(-.22,-.18,this.adsAmt)+w.swayY-bob*.01;
      mdl.position.z=lerp(-.36,-.25,this.adsAmt);
    }
  }
}

// ── Enemy AI ──────────────────────────────────────────────────
const S={PATROL:0,ALERT:1,CHASE:2,ATTACK:3,COVER:4,RETREAT:5};

class Enemy {
  constructor(scene,map,pos,cfg,id){
    this.scene=scene; this.map=map; this.id=id;
    this.pos=pos.clone(); this.pos.y=map.groundY(pos)+.01;
    this.vel=V3();
    this.yaw=rand(0,Math.PI*2);
    this.alive=true;
    this.hp=cfg.hp; this.maxHp=cfg.hp;
    this.spd=cfg.spd; this.acc=cfg.acc; this.fr=cfg.fr; this.dmg=cfg.dmg;
    this.range=cfg.range||22;
    this.state=S.PATROL;
    this.stateT=0;
    this.strafeDir=Math.random()<.5?1:-1; this.strafeT=0;
    this.fireT=rand(0,cfg.fr);
    this.alertT=0; this.coverT=0; this.coverTgt=null;
    this.patrolTgt=null; this._newPatrol();
    this.hitFlash=0;
    this.bodyBox=new THREE.Box3(); this.headBox=new THREE.Box3();
    this._buildModel();
    this._updateBoxes();
  }

  _buildModel(){
    this.grp=new THREE.Group();
    const bm=c=>new THREE.MeshLambertMaterial({color:c});
    this.bodyMat=bm(0x2d4a2d);
    this.headMat=bm(0xc0855e);

    // Torso
    const torso=new THREE.Mesh(new THREE.BoxGeometry(.58,.9,.38),this.bodyMat);
    torso.position.y=.55; torso.castShadow=true; this.grp.add(torso);
    // Head
    this.headMesh=new THREE.Mesh(new THREE.BoxGeometry(.38,.38,.38),this.headMat);
    this.headMesh.position.y=1.18; this.headMesh.castShadow=true; this.grp.add(this.headMesh);
    // Helmet
    const helm=new THREE.Mesh(new THREE.BoxGeometry(.42,.22,.42),bm(0x1e2e18));
    helm.position.y=1.36; this.grp.add(helm);
    // Arms
    const armG=new THREE.BoxGeometry(.16,.65,.16);
    const armL=new THREE.Mesh(armG,this.bodyMat); armL.position.set(-.42,.55,0); this.grp.add(armL);
    const armR=new THREE.Mesh(armG,this.bodyMat); armR.position.set(.42,.55,0); this.grp.add(armR);
    // Legs
    const legG=new THREE.BoxGeometry(.2,.65,.2);
    const legL=new THREE.Mesh(legG,bm(0x1e2e1e)); legL.position.set(-.16,-.25,0); this.grp.add(legL);
    const legR=new THREE.Mesh(legG,bm(0x1e2e1e)); legR.position.set(.16,-.25,0); this.grp.add(legR);
    // Gun
    const gun=new THREE.Mesh(new THREE.BoxGeometry(.05,.07,.45),bm(0x111111));
    gun.position.set(.32,.62,-.25); this.grp.add(gun);
    // Health bar bg
    this.hbBg=new THREE.Mesh(new THREE.PlaneGeometry(1,.1),new THREE.MeshBasicMaterial({color:0x222222,depthTest:false}));
    this.hbBg.position.y=1.85; this.hbBg.rotation.x=-.3; this.hbBg.renderOrder=999; this.grp.add(this.hbBg);
    // Health bar fg
    this.hbFg=new THREE.Mesh(new THREE.PlaneGeometry(1,.1),new THREE.MeshBasicMaterial({color:0x00ff44,depthTest:false}));
    this.hbFg.position.y=1.86; this.hbFg.rotation.x=-.3; this.hbFg.renderOrder=1000; this.grp.add(this.hbFg);

    this.grp.position.copy(this.pos);
    this.scene.add(this.grp);
  }

  _updateBoxes(){
    const p=this.pos;
    this.bodyBox.set(V3(p.x-.29,p.y,p.z-.19),V3(p.x+.29,p.y+.9,p.z+.19));
    this.headBox.set(V3(p.x-.19,p.y+.92,p.z-.19),V3(p.x+.19,p.y+1.56,p.z+.19));
  }

  _newPatrol(){
    const ang=rand(0,Math.PI*2), d=rand(6,18);
    this.patrolTgt=V3(
      clamp(this.pos.x+Math.cos(ang)*d,-MAP_HALF+3,MAP_HALF-3),
      0,
      clamp(this.pos.z+Math.sin(ang)*d,-MAP_HALF+3,MAP_HALF-3)
    );
  }

  takeDamage(dmg){
    if(!this.alive) return;
    this.hp-=dmg; this.hitFlash=.18;
    this.bodyMat.emissive.setRGB(.6,0,0);
    this.headMat.emissive.setRGB(.6,0,0);
    const ratio=clamp(this.hp/this.maxHp,0,1);
    this.hbFg.scale.x=ratio;
    this.hbFg.position.x=-(1-ratio)*.5;
    const col=ratio>.5?0x00ff44:ratio>.25?0xffaa00:0xff2200;
    this.hbFg.material.color.setHex(col);
    if(this.hp<=0) this.die();
    else if(this.hp<this.maxHp*.3&&this.state!==S.RETREAT){this.state=S.RETREAT;this.stateT=3.5;}
  }

  die(){
    this.alive=false;
    this.grp.rotation.x=Math.PI/2;
    this.grp.position.y=.18;
    this.hbBg.visible=false; this.hbFg.visible=false;
    setTimeout(()=>{ this.scene.remove(this.grp); },6000);
  }

  _los(playerPos,map){
    const from=V3(this.pos.x,this.pos.y+1,this.pos.z);
    const dir=playerPos.clone().sub(from).normalize();
    const dist=this.pos.distanceTo(playerPos);
    if(dist>this.range+5) return false;
    const hit=map.raycast(from,dir,dist-.5);
    return !hit;
  }

  _moveTo(tgt,spd,dt,map){
    const dx=tgt.x-this.pos.x, dz=tgt.z-this.pos.z;
    const d=Math.sqrt(dx*dx+dz*dz);
    if(d<.4) return true;
    const nx=dx/d, nz=dz/d;
    this.pos.x+=nx*spd*dt; this.pos.z+=nz*spd*dt;
    this.yaw=Math.atan2(nx,nz);
    const c=map.pushOut(this.pos,PL_R*.9,1.8);
    this.pos.x+=c.x; this.pos.z+=c.z;
    this.pos.x=clamp(this.pos.x,-MAP_HALF+1,MAP_HALF-1);
    this.pos.z=clamp(this.pos.z,-MAP_HALF+1,MAP_HALF-1);
    return false;
  }

  update(dt,playerPos,map,onHit,diff){
    if(!this.alive) return;
    this.stateT=Math.max(0,this.stateT-dt);
    this.strafeT-=dt; this.fireT=Math.max(0,this.fireT-dt);

    // Hit flash recovery
    if(this.hitFlash>0){
      this.hitFlash-=dt;
      if(this.hitFlash<=0){this.bodyMat.emissive.setRGB(0,0,0);this.headMat.emissive.setRGB(0,0,0);}
    }

    const dist=this.pos.distanceTo(playerPos);
    const see=this._los(playerPos,map);
    if(see) this.lastSeen=playerPos.clone();

    switch(this.state){
      case S.PATROL:
        this._moveTo(this.patrolTgt,this.spd*.55,dt,map);
        if(this.pos.distanceTo(this.patrolTgt)<2) this._newPatrol();
        if(see&&dist<this.range){this.state=S.ALERT;this.stateT=.4;this.alertT=.4;}
        break;

      case S.ALERT:
        if(this.stateT<=0) this.state=dist<this.attackRange?S.ATTACK:S.CHASE;
        break;

      case S.CHASE:
        if(see&&dist<(this.attackRange||this.range*.8)){this.state=S.ATTACK;break;}
        if(this.lastSeen) this._moveTo(this.lastSeen,this.spd*diff,dt,map);
        if(this.lastSeen&&this.pos.distanceTo(this.lastSeen)<3&&!see){this.state=S.PATROL;this._newPatrol();}
        break;

      case S.ATTACK: {
        if(!see&&dist>this.range*1.3){this.state=S.CHASE;break;}
        // Strafe
        if(this.strafeT<=0){this.strafeDir*=-1;this.strafeT=rand(.7,1.8);}
        const td=V3(playerPos.x-this.pos.x,0,playerPos.z-this.pos.z);
        const tl=td.length(); if(tl>.01) td.divideScalar(tl);
        const perp=V3(-td.z,0,td.x);
        const mv=perp.clone().multiplyScalar(this.strafeDir*this.spd*.75*dt*diff);
        if(tl>this.range*.5) mv.add(td.clone().multiplyScalar(this.spd*.55*dt*diff));
        else if(tl<6)        mv.add(td.clone().multiplyScalar(-this.spd*.3*dt));
        this.pos.add(mv);
        const c=map.pushOut(this.pos,PL_R*.9,1.8);
        this.pos.add(c);
        this.pos.x=clamp(this.pos.x,-MAP_HALF+1,MAP_HALF-1);
        this.pos.z=clamp(this.pos.z,-MAP_HALF+1,MAP_HALF-1);
        this.yaw=Math.atan2(td.x,td.z);
        // Shoot
        if(see&&dist<this.range&&this.fireT<=0){
          this.fireT=this.fr/diff;
          if(Math.random()<this.acc) onHit(this.dmg*diff);
          // Enemy muzzle flash
          const fl=new THREE.PointLight(0xff8800,4,8);
          fl.position.copy(this.pos).setY(this.pos.y+.8);
          this.scene.add(fl); setTimeout(()=>this.scene.remove(fl),70);
        }
        // Occasional cover seek
        if(this.hp<this.maxHp*.45&&Math.random()<.004){
          this.state=S.COVER;
          this.coverTgt=map.getCover(this.pos,playerPos);
          this.coverT=rand(2,4);
        }
        break;
      }

      case S.COVER:
        if(this.coverTgt){
          this._moveTo(this.coverTgt,this.spd*1.3*diff,dt,map);
          if(this.pos.distanceTo(this.coverTgt)<2||this.stateT<=0||this.coverT<=0){
            this.state=S.ATTACK;
          }
          this.coverT-=dt;
          if(see&&this.fireT<=0){
            this.fireT=this.fr*1.4;
            if(Math.random()<this.acc*.6) onHit(this.dmg*.6);
          }
        } else this.state=S.ATTACK;
        break;

      case S.RETREAT: {
        const away=V3(this.pos.x-playerPos.x,0,this.pos.z-playerPos.z).normalize();
        this.pos.add(away.multiplyScalar(this.spd*1.6*dt));
        this.pos.x=clamp(this.pos.x,-MAP_HALF+1,MAP_HALF-1);
        this.pos.z=clamp(this.pos.z,-MAP_HALF+1,MAP_HALF-1);
        this.yaw=Math.atan2(-away.x,-away.z);
        if(this.stateT<=0){this.hp=Math.min(this.maxHp,this.hp+20);this.state=S.CHASE;}
        break;
      }
    }

    this.pos.y=map.groundY(this.pos);
    this.grp.position.copy(this.pos);
    this.grp.rotation.y=this.yaw;
    // Bob walk
    if(this.state===S.PATROL||this.state===S.CHASE){
      this._bt=(this._bt||0)+dt*9;
      this.grp.position.y+=Math.abs(Math.sin(this._bt))*.05;
    }
    // Always face camera with health bar
    this._updateBoxes();
  }

  get attackRange(){ return this.range*.75; }
}

// ── Player ────────────────────────────────────────────────────
class Player {
  constructor(camera,map){
    this.cam=camera; this.map=map;
    this.pos=V3(0,2,-12);
    this.vel=V3();
    this.yaw=0; this.pitch=0;
    this.onGround=false;
    this.moving=false; this.sprinting=false; this.crouching=false;
    this.hp=100; this.maxHp=100;
    this.armor=0; this.maxArmor=100;
    this.alive=true; this.respT=0;
    this.height=PL_H; this.curH=PL_H;
    this.shakeX=0; this.shakeY=0; this.shakeAmt=0;
    this.stepT=0; this.stepV=0;
    this.ads=false;
  }

  respawn(spawns){
    const sp=spawns[randI(0,spawns.length-1)];
    this.pos.copy(sp); this.vel.set(0,0,0);
    this.hp=this.maxHp; this.armor=0;
    this.alive=true; this.yaw=0; this.pitch=0;
    this.shakeAmt=0;
  }

  damage(amt){
    if(!this.alive) return;
    let rem=amt;
    if(this.armor>0){
      const ab=Math.min(this.armor,amt*.6);
      this.armor-=ab; rem=amt-ab;
    }
    this.hp=Math.max(0,this.hp-rem);
    this.shakeAmt=.35;
    if(this.hp<=0&&this.alive){this.alive=false;this.respT=3.5;}
  }

  shake(i){ this.shakeAmt=Math.max(this.shakeAmt,i); }

  update(dt,keys,dx,dy,audio){
    if(!this.alive) return;

    // Look
    const adsM=this.ads?.6:1;
    this.yaw  -=dx*SENS*adsM;
    this.pitch -=dy*SENS*adsM;
    this.pitch  =clamp(this.pitch,-Math.PI/2.05,Math.PI/2.05);

    // Screen shake
    if(this.shakeAmt>0){
      this.shakeX=(Math.random()-.5)*this.shakeAmt*.12;
      this.shakeY=(Math.random()-.5)*this.shakeAmt*.12;
      this.shakeAmt*=.8; if(this.shakeAmt<.01) this.shakeAmt=0;
    } else {this.shakeX=0;this.shakeY=0;}

    // States
    this.crouching=keys['ControlLeft']||keys['ControlRight'];
    this.sprinting=keys['ShiftLeft']&&!this.crouching&&(keys['KeyW']||keys['ArrowUp']);

    const spd=this.crouching?WALK_SPD*CROUCH_M:this.sprinting?WALK_SPD*SPRINT_M:WALK_SPD;

    // Movement
    const fwd=V3(-Math.sin(this.yaw),0,-Math.cos(this.yaw));
    const rgt=V3( Math.cos(this.yaw),0,-Math.sin(this.yaw));
    const mv=V3();
    if(keys['KeyW']||keys['ArrowUp'])   mv.add(fwd);
    if(keys['KeyS']||keys['ArrowDown']) mv.sub(fwd);
    if(keys['KeyA']||keys['ArrowLeft']) mv.sub(rgt);
    if(keys['KeyD']||keys['ArrowRight'])mv.add(rgt);
    this.moving=mv.length()>.01;
    if(this.moving){mv.normalize();}

    const acc=18, fric=.82;
    this.vel.x=this.vel.x*fric+mv.x*spd*(1-fric)*acc*dt*8;
    this.vel.z=this.vel.z*fric+mv.z*spd*(1-fric)*acc*dt*8;

    // Jump
    if((keys['Space'])&&this.onGround){this.vel.y=JUMP_V;this.onGround=false;}
    if(!this.onGround) this.vel.y+=GRAV*dt;

    // Move
    this.pos.x+=this.vel.x*dt;
    this.pos.z+=this.vel.z*dt;
    this.pos.y+=this.vel.y*dt;

    // Collide
    const push=this.map.pushOut(this.pos,PL_R,this.curH);
    this.pos.x+=push.x; this.pos.z+=push.z;
    this.pos.x=clamp(this.pos.x,-MAP_HALF+.5,MAP_HALF-.5);
    this.pos.z=clamp(this.pos.z,-MAP_HALF+.5,MAP_HALF-.5);

    // Ground
    const gy=this.map.groundY(this.pos);
    const th=this.crouching?PL_HC:PL_H;
    this.curH+=(th-this.curH)*12*dt;
    if(this.pos.y<=gy+.01){this.pos.y=gy;this.vel.y=0;this.onGround=true;}
    else this.onGround=false;

    // Footsteps
    if(this.moving&&this.onGround){
      this.stepT+=dt; const sr=this.sprinting?.22:this.crouching?.65:.38;
      if(this.stepT>=sr){this.stepT=0;audio.step(this.sprinting?.14:.07);}
    }

    // Camera
    this.cam.position.set(this.pos.x+this.shakeX,this.pos.y+this.curH+this.shakeY,this.pos.z);
    this.cam.rotation.order='YXZ';
    this.cam.rotation.y=this.yaw;
    this.cam.rotation.x=this.pitch;
  }
}

// ── UIManager ─────────────────────────────────────────────────
class UIManager {
  constructor(){
    this.$=id=>document.getElementById(id);
    this.hpBar=this.$('hp-bar'); this.hpVal=this.$('hp-val'); this.hpTrack=this.$('hp-track');
    this.armorBar=this.$('armor-bar');
    this.ammoMag=this.$('ammo-mag'); this.ammoRes=this.$('ammo-res');
    this.reloadBar=this.$('reload-bar');
    this.scorEl=this.$('score'); this.killsEl=this.$('kills');
    this.waveEl=this.$('wave'); this.enemiesEl=this.$('enemies');
    this.timerEl=this.$('timer');
    this.wepName=this.$('wep-name'); this.secName=this.$('secondary-name');
    this.secAmmo=this.$('secondary-ammo');
    this.reloadFlash=this.$('reload-flash'); this.emptyFlash=this.$('empty-flash');
    this.damageVig=this.$('damage-vignette'); this.sprintVig=this.$('sprint-vignette');
    this.hitMarker=this.$('hit-marker');
    this.killFeed=this.$('kill-feed');
    this.waveAnn=this.$('wave-announce');
    this.compassNeedle=this.$('compass-needle');
    this.deathScreen=this.$('death-screen'); this.respawnCount=this.$('respawn-count');
    this.pauseScreen=this.$('pause-screen');
    this.miniCtx=this.$('minimap').getContext('2d');
    this.adsOverlay=document.createElement('div'); this.adsOverlay.id='ads-overlay'; document.getElementById('container').appendChild(this.adsOverlay);
    this.score=0; this.kills=0;
    this.hmT=0; this.dmgT=0; this.waveAnnT=0;
    this.elapsed=0;
  }

  hitMarkerShow(hs){
    this.hmT=.28;
    this.hitMarker.className=hs?'hs show':'show';
    setTimeout(()=>{this.hitMarker.className='';},300);
  }
  damageFlash(){ this.dmgT=.35; this.damageVig.classList.add('flash'); }

  addKill(hs){
    this.kills++; this.score+=hs?200:100;
    this.scorEl.textContent=this.score.toLocaleString();
    this.killsEl.textContent=this.kills;
    const d=document.createElement('div');
    d.className=hs?'kf hs':'kf';
    d.textContent=hs?'☠ HEADSHOT  +200':'⚡ KILL  +100';
    this.killFeed.prepend(d);
    while(this.killFeed.children.length>6) this.killFeed.lastChild.remove();
    setTimeout(()=>{d.style.transition='opacity .4s';d.style.opacity='0';setTimeout(()=>d.remove(),400);},3500);
  }

  waveAnnounce(w,msg){
    this.waveEl.textContent=w;
    this.waveAnn.textContent=msg||`WAVE ${w}`;
    this.waveAnn.style.opacity='1';
    clearTimeout(this._waT);
    this._waT=setTimeout(()=>this.waveAnn.style.opacity='0',3000);
  }

  update(dt,player,ws,enemies,map){
    this.elapsed+=dt;
    this.hmT=Math.max(0,this.hmT-dt);
    this.dmgT=Math.max(0,this.dmgT-dt);
    if(this.dmgT<=0) this.damageVig.classList.remove('flash');

    const w=ws.w;
    // HP
    const hpPct=player.hp/player.maxHp*100;
    this.hpBar.style.width=hpPct+'%';
    this.hpVal.textContent=Math.ceil(player.hp);
    if(hpPct<30){ this.hpBar.style.background='linear-gradient(90deg,#ff1010,#ff3010)'; document.body.classList.add('low-hp'); }
    else{ this.hpBar.style.background='linear-gradient(90deg,#ff2020,#ff6040)'; document.body.classList.remove('low-hp'); }
    this.armorBar.style.width=(player.armor/player.maxArmor*100)+'%';

    // Ammo
    this.ammoMag.textContent=w.ammo;
    this.ammoRes.textContent=w.ammoRes;
    this.ammoMag.style.color=w.ammo===0?'#ff3333':w.ammo<w.mag*.3?'#ffaa00':'#fff';

    // Reload bar
    if(w.reloading){
      const prog=(1-(w.reloadTimer/w.reloadT))*100;
      this.reloadBar.style.width=prog+'%';
      this.reloadBar.style.transition='width linear '+dt+'s';
      this.reloadFlash.classList.add('vis'); this.emptyFlash.classList.remove('vis');
    } else {
      this.reloadBar.style.width='0%';
      this.reloadFlash.classList.remove('vis');
      if(w.ammo===0) this.emptyFlash.classList.add('vis');
      else this.emptyFlash.classList.remove('vis');
    }

    // Weapon names
    this.wepName.textContent=w.name;
    const ow=ws.weapons[ws.cur===0?1:0];
    this.secName.textContent=ow.name;
    this.secAmmo.textContent=`${ow.ammo} / ${ow.ammoRes}`;

    // Sprint vignette
    if(player.sprinting) this.sprintVig.classList.add('vis');
    else this.sprintVig.classList.remove('vis');

    // ADS overlay
    if(player.ads) this.adsOverlay.classList.add('vis');
    else this.adsOverlay.classList.remove('vis');

    // Enemies alive
    const alive=enemies.filter(e=>e.alive).length;
    this.enemiesEl.textContent=alive;

    // Timer
    const m=Math.floor(this.elapsed/60), s=Math.floor(this.elapsed%60);
    this.timerEl.textContent=m+':'+(s<10?'0':'')+s;

    // Compass
    const yaw=player.yaw%(Math.PI*2);
    const pct=((yaw/(Math.PI*2))+1)%1;
    this.compassNeedle.style.left=(pct*200-15)+'px';

    // Death/pause
    if(!player.alive){
      this.deathScreen.classList.remove('hidden');
      this.respawnCount.textContent=Math.ceil(player.respT);
    } else this.deathScreen.classList.add('hidden');

    // Minimap
    this._drawMinimap(player,enemies,map);
  }

  _drawMinimap(player,enemies,map){
    const ctx=this.miniCtx, sz=120, half=MAP_HALF;
    ctx.clearRect(0,0,sz,sz);
    ctx.fillStyle='rgba(0,0,0,.7)'; ctx.fillRect(0,0,sz,sz);
    const toMM=(x,z)=>({
      mx:(x+half)/(half*2)*sz,
      mz:(z+half)/(half*2)*sz
    });
    // Cover dots
    ctx.fillStyle='rgba(255,255,255,.1)';
    for(const c of map.covers){const{mx,mz}=toMM(c.x,c.z);ctx.fillRect(mx-1,mz-1,2,2);}
    // Enemies
    for(const e of enemies){
      if(!e.alive) continue;
      const{mx,mz}=toMM(e.pos.x,e.pos.z);
      ctx.fillStyle=e.state===S.ATTACK||e.state===S.CHASE?'#ff4444':'#ff8844';
      ctx.beginPath();ctx.arc(mx,mz,2.5,0,Math.PI*2);ctx.fill();
    }
    // Player
    const{mx,mz}=toMM(player.pos.x,player.pos.z);
    ctx.fillStyle='#44ff88';
    ctx.beginPath();ctx.arc(mx,mz,3.5,0,Math.PI*2);ctx.fill();
    // Player direction
    ctx.strokeStyle='#44ff88'; ctx.lineWidth=1.5;
    ctx.beginPath();ctx.moveTo(mx,mz);
    ctx.lineTo(mx-Math.sin(player.yaw)*8,mz-Math.cos(player.yaw)*8);ctx.stroke();
    // Border
    ctx.strokeStyle='rgba(255,255,255,.2)';ctx.lineWidth=1;ctx.strokeRect(0,0,sz,sz);
  }

  showMenu(){ document.getElementById('menu').style.display='flex'; }
  hideMenu(){ document.getElementById('menu').style.display='none'; }
  showPause(){ this.pauseScreen.classList.remove('hidden'); }
  hidePause(){ this.pauseScreen.classList.add('hidden'); }
}

// ── Main Game ─────────────────────────────────────────────────
class Game {
  constructor(){
    this.running=false; this.paused=false;
    this.keys={}; this.mdx=0; this.mdy=0; this.mbtns={};
    this.enemies=[]; this.wave=1; this.waveSpawning=false;
    this.between=false; this.betweenT=0;
    this.diff=1;
    this.clock=new THREE.Clock(false);
    this._init();
  }

  _init(){
    // Renderer
    const canvas=document.getElementById('c');
    this.renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    this.renderer.setSize(innerWidth,innerHeight);
    this.renderer.shadowMap.enabled=true;
    this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure=1.15;

    window.addEventListener('resize',()=>{
      this.camera.aspect=innerWidth/innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth,innerHeight);
    });

    // Scene
    this.scene=new THREE.Scene();
    this.scene.background=new THREE.Color(0x080c10);
    this.scene.fog=new THREE.FogExp2(0x080c10,.013);

    // Camera
    this.camera=new THREE.PerspectiveCamera(75,innerWidth/innerHeight,.04,350);
    this.scene.add(this.camera);

    // Lighting
    const amb=new THREE.AmbientLight(0x203040,.5); this.scene.add(amb);
    const sun=new THREE.DirectionalLight(0xd8e8ff,1.1);
    sun.position.set(35,70,25); sun.castShadow=true;
    sun.shadow.mapSize.set(2048,2048);
    sun.shadow.camera.near=.5; sun.shadow.camera.far=250;
    sun.shadow.camera.left=-65; sun.shadow.camera.right=65;
    sun.shadow.camera.top=65; sun.shadow.camera.bottom=-65;
    sun.shadow.bias=-.0008;
    this.scene.add(sun);
    const fill=new THREE.DirectionalLight(0x203050,.3); fill.position.set(-20,20,-30); this.scene.add(fill);
    const hemi=new THREE.HemisphereLight(0x1a2840,0x0d1408,.35); this.scene.add(hemi);

    // Moon / secondary light
    const moon=new THREE.DirectionalLight(0x8899bb,.25); moon.position.set(-40,50,-30); this.scene.add(moon);

    // Stars
    {
      const sg=new THREE.BufferGeometry();
      const sv=new Float32Array(3000*3);
      for(let i=0;i<sv.length;){
        sv[i++]=(Math.random()-.5)*600;
        sv[i++]=50+Math.random()*120;
        sv[i++]=(Math.random()-.5)*600;
      }
      sg.setAttribute('position',new THREE.BufferAttribute(sv,3));
      this.scene.add(new THREE.Points(sg,new THREE.PointsMaterial({color:0xffffff,size:.25,sizeAttenuation:true})));
    }

    // Systems
    this.audio=new AudioEngine();
    this.map=new MapManager(this.scene);
    this.particles=new ParticleSystem(this.scene);
    this.player=new Player(this.camera,this.map);
    this.weapons=new WeaponSystem(this.camera,this.scene,this.audio,this.particles);
    this.ui=new UIManager();

    this._initInput();
    this._loop();
  }

  _initInput(){
    document.addEventListener('keydown',e=>{
      this.keys[e.code]=true;
      if(!this.running) return;
      if(e.code==='KeyR') this.weapons.w.startReload(this.audio);
      if(e.code==='Digit1') this.weapons.switchTo(0);
      if(e.code==='Digit2') this.weapons.switchTo(1);
      if(e.code==='Escape') this._togglePause();
      if(['Space','KeyW','KeyS','KeyA','KeyD','KeyR','ShiftLeft','ControlLeft','Digit1','Digit2'].includes(e.code)) e.preventDefault();
    });
    document.addEventListener('keyup',e=>{ this.keys[e.code]=false; });
    document.addEventListener('mousemove',e=>{
      if(this.running&&!this.paused&&document.pointerLockElement){
        this.mdx+=e.movementX; this.mdy+=e.movementY;
      }
    });
    document.addEventListener('mousedown',e=>{ this.mbtns[e.button]=true; });
    document.addEventListener('mouseup',  e=>{ this.mbtns[e.button]=false; });
    document.addEventListener('click',()=>{
      if(this.running&&!document.pointerLockElement) document.getElementById('c').requestPointerLock();
    });
    document.addEventListener('pointerlockchange',()=>{
      if(!document.pointerLockElement&&this.running&&!this.paused){
        this.paused=true; this.ui.showPause();
      }
    });
  }

  _togglePause(){
    if(!this.running) return;
    this.paused=!this.paused;
    if(this.paused){ document.exitPointerLock(); this.ui.showPause(); }
    else{ document.getElementById('c').requestPointerLock(); this.ui.hidePause(); }
  }

  start(){
    this.running=true;
    this.audio.resume();
    this.ui.hideMenu();
    document.getElementById('c').requestPointerLock();
    this.clock.start();
    this._spawnWave();
  }

  _enemyCfg(){
    return {
      hp:  clamp(60+this.wave*18,60,280),
      spd: clamp(3.2+this.wave*.25,3.2,6.5),
      acc: clamp(.45+this.wave*.04,.45,.88),
      fr:  clamp(1.8-this.wave*.08,.7,1.8),
      dmg: clamp(6+this.wave*1.5,6,28),
      range: clamp(20+this.wave*1,20,35),
    };
  }

  _spawnWave(){
    this.between=false;
    const count=Math.min(4+this.wave*2,18);
    const cfg=this._enemyCfg();
    this.ui.waveAnnounce(this.wave,`WAVE ${this.wave} — ${count} ENEMIES`);
    this.audio.waveStart();
    let i=0;
    const spawnNext=()=>{
      if(i>=count) return;
      const sp=this.map.getEnemySpawn(this.player.pos);
      this.enemies.push(new Enemy(this.scene,this.map,sp,cfg,this.enemies.length));
      i++;
      setTimeout(spawnNext,rand(300,700));
    };
    spawnNext();
  }

  _checkWave(){
    const alive=this.enemies.filter(e=>e.alive);
    if(alive.length===0&&!this.between&&this.running){
      this.between=true; this.betweenT=6; this.wave++;
      this.diff=1+Math.log(this.wave)*.25;
      this.ui.waveAnnounce(this.wave,`WAVE ${this.wave-1} CLEARED — NEXT IN 6s`);
    }
    if(this.between){
      this.betweenT-=this._dt;
      if(this.betweenT<=0){
        this.enemies=this.enemies.filter(e=>!e.alive||true); // keep dead refs for cleanup
        this.enemies=[];
        this._spawnWave();
      }
    }
  }

  _loop(){
    requestAnimationFrame(()=>this._loop());
    const dt=Math.min(this.clock.getDelta(),.05);
    this._dt=dt;
    if(!this.running||this.paused){ this.renderer.render(this.scene,this.camera); return; }

    // Player respawn
    if(!this.player.alive){
      this.player.respT-=dt;
      if(this.player.respT<=0){
        this.player.respawn(this.map.spawns);
        this.weapons.w.ammo=this.weapons.w.mag;
      }
    }

    // Input
    const dx=this.mdx, dy=this.mdy; this.mdx=0; this.mdy=0;
    this.player.ads=(this.mbtns[2]||false)&&this.weapons.switchTimer<=0;
    this.player.update(dt,this.keys,dx,dy,this.audio);

    // Shoot
    if(this.mbtns[0]&&this.player.alive&&!this.weapons.w.reloading){
      const result=this.weapons.fire(
        this.enemies,this.map,
        (e,dmg,hs,pt)=>{
          e.takeDamage(dmg);
          this.ui.hitMarkerShow(hs);
          if(hs) this.audio.headshot(); else this.audio.hit();
          this.player.shake(hs?.18:.1);
          if(!e.alive){ this.ui.addKill(hs); }
        },
        this.player.ads
      );
    }

    // Weapon update
    this.weapons.update(dt,this.player.moving,this.player.sprinting,this.player.vel,this.player.ads,!!this.mbtns[0]);

    // Enemies
    for(const e of this.enemies){
      e.update(dt,this.player.pos,this.map,(dmg)=>{
        if(!this.player.alive) return;
        this.player.damage(dmg);
        this.ui.damageFlash();
        this.audio.damage();
      },this.diff);
    }

    // Pickups
    this.map.updatePickups(dt,this.player.pos,(type)=>{
      if(type==='health'&&this.player.hp<this.player.maxHp){
        this.player.hp=Math.min(this.player.maxHp,this.player.hp+40);
        this.audio.pickUp();
        this.particles.pickup(this.player.pos);
      } else if(type==='ammo'){
        this.weapons.w.ammoRes=Math.min(this.weapons.w.reserve,this.weapons.w.ammoRes+this.weapons.w.mag);
        this.audio.pickUp();
      } else if(type==='armor'){
        this.player.armor=Math.min(this.player.maxArmor,this.player.armor+50);
        this.audio.pickUp();
        this.particles.pickup(this.player.pos);
      }
    });

    // Particles
    this.particles.update(dt);

    // Wave logic
    this._checkWave();

    // UI
    this.ui.update(dt,this.player,this.weapons,this.enemies,this.map);

    this.renderer.render(this.scene,this.camera);
  }
}

// ── Bootstrap ─────────────────────────────────────────────────
const GAME=new Game();
window.GAME=GAME;
