/* Notenpult – Klang: Instrumente, Abspielen, Üben, Metronom, Offline-Rendern, MP3 */
'use strict';
let actx=null,masterG=null,metroG=null;
const prac=Object.assign({factor:1,loop:false,from:1,to:4,metro:false,countIn:false,metroVol:0.7,master:1},(()=>{try{return JSON.parse(localStorage.getItem('notenpult.prac')||'{}')}catch(e){return{}}})());
function savePrac(){try{localStorage.setItem('notenpult.prac',JSON.stringify(prac))}catch(e){}}

function audio(){
  if(!actx){const C=window.AudioContext||window.webkitAudioContext;if(!C)return null;actx=new C({latencyHint:'interactive'})}
  if(actx.state==='suspended')actx.resume();
  if(!masterG){const g=buildChain(actx,actx.destination);masterG=g.master;metroG=g.metro;if(window.npMuted){masterG.gain.value=0;metroG.gain.value=0}}
  return actx;
}
function buildChain(ctx,dest){
  const master=ctx.createGain();master.gain.value=prac.master;
  const comp=ctx.createDynamicsCompressor();comp.threshold.value=-16;comp.knee.value=12;comp.ratio.value=5;comp.attack.value=0.004;comp.release.value=0.25;
  const make=ctx.createGain();make.gain.value=1.5;
  master.connect(comp);comp.connect(make);make.connect(dest);
  const metro=ctx.createGain();metro.gain.value=prac.metroVol;metro.connect(dest);
  return{master,metro};
}
function setMaster(v){prac.master=v;if(masterG)masterG.gain.setTargetAtTime(window.npMuted?0:v,actx.currentTime,0.03);savePrac()}
/* Stumm (Vollbild-Knopf): alles aus, Einstellungen bleiben */
function setMuted(m){window.npMuted=!!m;if(masterG&&actx){masterG.gain.setTargetAtTime(m?0:prac.master,actx.currentTime,0.03);metroG.gain.setTargetAtTime(m?0:prac.metroVol,actx.currentTime,0.03)}}

/* ---------- Instrumente ---------- */
const bank={},bankP={};
function loadInst(name){
  if(name==='synth')return Promise.resolve(null);
  if(bank[name])return Promise.resolve(bank[name]);
  if(!bankP[name])bankP[name]=(async()=>{
    const a=audio();if(!a)throw new Error('Audio nicht verfügbar');
    let j;
    if(location.protocol==='file:'||window.NP_PWA){
      await new Promise((res,rej)=>{const sc=document.createElement('script');sc.src='sf2/'+name+'.js';sc.onload=res;sc.onerror=()=>{sc.remove();rej(new Error('Datei sf2\\'+name+'.js fehlt'))};document.head.appendChild(sc)});
      j=(window.NP_SF||{})[name];if(!j)throw new Error('leer');
    }else{const r=await fetch('sf2/'+name+'.json');if(!r.ok)throw new Error('HTTP '+r.status);j=await r.json()}
    const map=new Map();
    await Promise.all(Object.entries(j.notes||{}).map(async([k,b64])=>{
      const bin=atob(b64),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
      const buf=await new Promise((res,rej)=>a.decodeAudioData(u.buffer,res,rej));map.set(+k,buf)}));
    if(!map.size)throw new Error('leer');
    bank[name]={map,keys:[...map.keys()].sort((x,y)=>x-y),loop:j.loop||null};return bank[name];
  })().catch(e=>{delete bankP[name];throw e});
  return bankP[name];
}
function preload(){if(hq()){sfInit().catch(()=>{});return}song.voices.forEach(v=>loadInst(instOf(v)).catch(()=>{}))}
/* Einen Ton starten; liefert {end(t)} */
function voiceNote(ctx,dest,inst,m,t0,vel){
  vel=vel==null?0.7:Math.max(0.05,Math.min(1.2,vel));const b=bank[inst],g=ctx.createGain();g.connect(dest);
  if(b){
    let k=b.keys[0];for(const x of b.keys)if(Math.abs(x-m)<Math.abs(k-m))k=x;
    const src=ctx.createBufferSource();src.buffer=b.map.get(k);src.playbackRate.value=Math.pow(2,(m-k)/12);
    if(b.loop&&src.buffer.duration>b.loop[1]-0.01){src.loop=true;src.loopStart=b.loop[0];src.loopEnd=b.loop[1]}
    src.connect(g);
    g.gain.setValueAtTime(0,t0);g.gain.linearRampToValueAtTime(vel,t0+0.006);src.start(t0);
    return{end(t){t=Math.max(t,t0+0.02);g.gain.setTargetAtTime(0,t,b.loop?0.09:0.07);try{src.stop(t+0.7)}catch(e){}}};
  }
  const f=440*Math.pow(2,(m-69)/12),o=ctx.createOscillator(),o2=ctx.createOscillator(),g2=ctx.createGain();
  o.type='triangle';o.frequency.value=f;o2.type='sine';o2.frequency.value=f*2;g2.gain.value=0.22;
  o.connect(g);o2.connect(g2);g2.connect(g);
  g.gain.setValueAtTime(0,t0);g.gain.linearRampToValueAtTime(0.5*vel,t0+0.008);g.gain.setTargetAtTime(0.2*vel,t0+0.012,0.3);
  o.start(t0);o2.start(t0);
  return{end(t){t=Math.max(t,t0+0.05);g.gain.setTargetAtTime(0,t,0.035);try{o.stop(t+0.3);o2.stop(t+0.3)}catch(e){}}};
}
function click(ctx,dest,t,acc){
  const o=ctx.createOscillator(),g=ctx.createGain();o.type='square';o.frequency.value=acc?1760:1180;
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(acc?0.5:0.32,t+0.002);g.gain.exponentialRampToValueAtTime(0.0008,t+0.06);
  o.connect(g);g.connect(dest);o.start(t);o.stop(t+0.08);
}
let liveG=null;
function liveDest(){audio();if(!liveG){liveG=actx.createGain();liveG.connect(masterG)}liveG.gain.value=mixGain(cv);return liveG}
function beep(ms,inst){if(playing)return;const a=audio();if(!a)return;inst=inst||instOf(song.voices[cv]);const t=a.currentTime+0.01;
  if(sfOk()){sfMix();ms.forEach(m=>sfNote(15,inst,m,t,0.65).end(t+0.5));return}
  if(hq())sfInit().catch(()=>{});
  if(!bank[inst]){loadInst(inst).catch(()=>{});inst='synth'}ms.forEach(m=>voiceNote(a,liveDest(),inst,m,t,0.65).end(t+0.5))}
/* Live-Ton (MiniLab / Bildschirm-Klavier); liefert {end(t)} */
function liveNote(m,vel){const a=audio();if(!a)return{end(){}};let inst=instOf(song.voices[cv]);
  if(sfOk()){sfMix();return sfNote(15,inst,m,a.currentTime,vel)}
  if(hq())sfInit().catch(()=>{});
  if(!bank[inst]){loadInst(inst).catch(()=>{});inst='synth'}return voiceNote(a,liveDest(),inst,m,a.currentTime,vel)}

/* ---------- Mischpult ---------- */
function mixGain(vi){const v=song.voices[vi];if(!v)return 1;const solo=song.voices.some(x=>x.solo);if(v.mute||(solo&&!v.solo))return 0;return v.vol==null?1:v.vol}
let voiceG=[];
function updateMix(){voiceG.forEach((g,vi)=>{if(g&&actx)g.gain.setTargetAtTime(mixGain(vi),actx.currentTime,0.03)});if(liveG&&actx)liveG.gain.setTargetAtTime(mixGain(cv),actx.currentTime,0.03);if(typeof sfMix==='function')sfMix()}

/* ---------- Ablauf mit Wiederholungen ---------- */
function playOrder(s,nb){
  const order=[];let start=0,b=0,jumped=-1,guard=0;
  while(b<nb&&guard++<20000){
    const m=mk(s,b);
    if(m.rs&&jumped<b)start=b;
    if(m.vol===1&&jumped>=b){let j=b+1;while(j<nb&&mk(s,j).vol!==2)j++;if(j<nb){b=j;jumped=-1;start=j;continue}}
    order.push(b);
    if(m.re&&jumped<b){jumped=b;b=start;continue}
    if(m.re&&jumped===b){jumped=-1;start=b+1}
    b++;
  }
  return order;
}
/* Akkordsymbol -> MIDI-Töne */
function chordNotes(c){
  const m=/^([A-H])(#|b|is|es|s)?(.*?)(?:\/([A-H])(#|b)?)?$/.exec(String(c||'').trim());if(!m)return null;
  const R={C:0,D:2,E:4,F:5,G:7,A:9,B:11,H:11};let root=R[m[1]];if(m[1]==='B'&&!m[2])root=10;
  if(m[2]==='#'||m[2]==='is')root++;if(m[2]==='b'||m[2]==='es'||m[2]==='s')root--;
  const q=(m[3]||'').toLowerCase();let iv=[0,4,7];
  if(/^(m|min|-)(?!aj)/.test(q))iv=[0,3,7];
  if(/dim|°/.test(q))iv=[0,3,6];if(/aug|\+/.test(q))iv=[0,4,8];
  if(/sus4|sus$/.test(q))iv=[0,5,7];if(/sus2/.test(q))iv=[0,2,7];
  if(/maj7|j7|Δ/.test(q))iv.push(11);else if(/7/.test(q))iv.push(/dim7/.test(q)?9:10);
  if(/m7b5|ø/.test(q))iv=[0,3,6,10];
  if(/(^|[^1])6/.test(q))iv.push(9);if(/9/.test(q))iv.push(14);
  const base=48+((root%12)+12)%12;const out=iv.map(x=>base+x).map(x=>x>64?x-12:x);
  if(m[4]){let b=R[m[4]];if(m[4]==='B'&&!m[5])b=10;if(m[5]==='#')b++;if(m[5]==='b')b--;out.push(36+((b%12)+12)%12)}
  return out;
}
/* Baut die komplette Aufführung: Noten, Markierungen, Metronom-Klicks (in Ticks) */
function perfBuild(s,opt){
  opt=opt||{};const L=layout(s);const {nb,BI,barStart,evBar,evOn}=L;
  let order;
  if(opt.loop){const a=Math.max(0,Math.min(nb-1,opt.loop[0])),b=Math.max(a,Math.min(nb-1,opt.loop[1]));order=[];for(let k=a;k<=b;k++)order.push(k)}
  else order=playOrder(s,nb);
  const occStart=[];let acc=0;order.forEach((b,k)=>{occStart.push(acc);acc+=BI[b].cap});const total=acc;
  const occOf=new Map();order.forEach((b,k)=>{if(!occOf.has(b))occOf.set(b,[]);occOf.get(b).push(k)});
  const notes=[],marks=[],clicks=[];
  s.voices.forEach((vc,vi)=>{
    if(opt.exclude===vi)return;
    // Lautstärken
    const lv=[];let cur=DYNVEL.mf;vc.ev.forEach((e,i)=>{if(e.dyn&&DYNVEL[e.dyn])cur=DYNVEL[e.dyn];lv[i]=cur});
    vc.ev.forEach((e,i)=>{if(!e.hs)return;let j=i;while(j<vc.ev.length&&!vc.ev[j].he&&j<i+64)j++;if(j>=vc.ev.length)j=vc.ev.length-1;
      let tgt=null;for(let k=j;k<Math.min(vc.ev.length,j+2);k++)if(vc.ev[k].dyn&&k>i){tgt=DYNVEL[vc.ev[k].dyn];break}
      if(tgt==null)tgt=Math.max(.2,Math.min(1,lv[i]+(e.hs==='<'?.2:-.2)));
      for(let k=i;k<=j;k++)lv[k]=lv[i]+(tgt-lv[i])*((k-i)/Math.max(1,j-i))});
    let inSlur=false;
    vc.ev.forEach((e,i)=>{
      if(e.sl1)inSlur=true;const legato=inSlur;if(e.sl2)inSlur=false;
      const b=evBar[vi][i],within=evOn[vi][i]-barStart[b],occ=occOf.get(b)||[];
      const prev=vc.ev[i-1];
      const isCont=prev&&prev.t&&!prev.r&&!e.r&&prev.n.map(midi).sort().join()===e.n.map(midi).sort().join();
      let dur=ticksOf(e),j=i;
      while(vc.ev[j]&&vc.ev[j].t&&vc.ev[j+1]&&!vc.ev[j+1].r&&vc.ev[j+1].n.map(midi).sort().join()===e.n.map(midi).sort().join()){j++;dur+=ticksOf(vc.ev[j])}
      const art=e.art||[];
      let f=art.includes('stac')?0.45:(legato||e.t||art.includes('ten'))?1:0.9;if(art.includes('ferm'))f*=1.6;
      let vel=lv[i]*(art.includes('acc')?1.22:1);
      occ.forEach(k=>{
        const t=occStart[k]+within;marks.push({t,end:t+ticksOf(e),v:vi,i});
        if(e.r||isCont)return;
        e.n.forEach(n=>notes.push({m:midi(n),t,dur:Math.max(2,dur*f),vel,inst:instOf(vc),vi}));
      });
    });
  });
  if(s.chordPlay&&opt.exclude!==-2){
    const vi=s.voices.findIndex(v=>v.ev.some(e=>e.ch));
    if(vi>=0){const vc=s.voices[vi];const chs=[];vc.ev.forEach((e,i)=>{if(e.ch)chs.push({i,c:e.ch})});
      chs.forEach((c,k)=>{const nx=chs[k+1];const ms=chordNotes(c.c);if(!ms)return;
        const b=evBar[vi][c.i],within=evOn[vi][c.i]-barStart[b];
        const endAbs=nx?evOn[vi][nx.i]:evOn[vi][vc.ev.length-1]+ticksOf(vc.ev[vc.ev.length-1]);
        let rem=endAbs-evOn[vi][c.i];
        // über mehrere Takte: pro Takt neu anschlagen
        let bb=b,w=within;while(rem>0&&bb<nb){const seg=Math.min(rem,BI[bb].cap-w);(occOf.get(bb)||[]).forEach(k=>ms.forEach(m=>notes.push({m,t:occStart[k]+w,dur:seg*0.96,vel:.42,inst:'acoustic_grand_piano',vi:-1})));rem-=seg;bb++;w=0}
      })}
  }
  order.forEach((b,k)=>{const bi=BI[b],[mn,md]=bi.meter.split('/').map(Number);const bt=(md===8&&mn%3===0)?36:96/md;
    const off=bi.full-bi.cap;for(let x=Math.ceil(off/bt)*bt;x<bi.full;x+=bt)clicks.push({t:occStart[k]+x-off,acc:x===0})});
  notes.sort((a,b)=>a.t-b.t);
  return{notes,marks,clicks,total,order,occStart,L};
}
const secPerTick=f=>60/((+song.tempo||100)*(f||prac.factor))/TPQ;

/* ---------- Abspielen ---------- */
let playing=null,loadingPlay=false;
async function ensureInst(list){
  const need=[...new Set(list)].filter(n=>n!=='synth'&&!bank[n]);if(!need.length)return true;
  loadingPlay=true;setPlayUI('load');const r=await Promise.allSettled(need.map(loadInst));loadingPlay=false;
  if(r.some(x=>x.status==='rejected'))toast('Klang fehlt ('+r.map((x,i)=>x.status==='rejected'?(x.reason&&x.reason.message)||'?':null).filter(Boolean)[0]+') – spiele ersatzweise mit Synth');return true;
}
/* Abspielen / Pause / Stopp:
   Play während des Abspielens = Pause (Position bleibt stehen), nochmal Play = weiter ab der Stelle.
   Stopp = zurück auf Anfang. */
let paused=null;
function togglePlay(){if(playing&&!playing.opt.endless)pausePlay();else if(playing)stop();else if(paused)play({fromTick:paused.tick,countIn:0,resume:true});else play()}
function pausePlay(){if(!playing)return;const p=playing,a=actx;const vt=p.st.bTick+(a.currentTime-p.st.bTime)/p.st.spt;const tot=Math.max(1,p.P.total);
  const cur=Math.max(0,p.loop?(((vt%tot)+tot)%tot):Math.min(vt,p.P.total));paused={tick:cur};stop(true);drawCursor(cur,p.P.marks);setPlayUI('pause')}
function stopAll(){const was=!!(playing||paused);paused=null;if(playing)stop();else{hideCursor();setPlayUI('stop')}if(was){editSel=false;markSel();renderStat()}}
/* opt: {fromTick (Zeit im Stück), exclude, countIn, metro, onTick, noHighlight} */
async function play(opt){
  opt=opt||{};if(loadingPlay)return;const a=audio();if(!a){toast('Dein Browser kann keinen Klang erzeugen');return}
  const loop=prac.loop?[Math.max(0,(+prac.from||1)-1),Math.max(0,(+prac.to||1)-1)]:null;
  let P=perfBuild(song,{loop,exclude:opt.exclude});
  if(!P.notes.length&&!opt.allowEmpty){toast('Noch keine Noten zum Abspielen');return}
  const useSF=await sfEnsure();if(!useSF)await ensureInst(P.notes.map(n=>n.inst));if(!masterG)audio();if(useSF){sfStop();SF.vol=[];sfMix()}
  // Startpunkt
  let start=0;
  if(opt.fromTick!=null){start=opt.fromTick}
  else if(!loop&&editSel&&sel>=0&&build&&!opt.resume){const L=P.L,b=L.evBar[cv][sel];const k=P.order.indexOf(b);if(k>=0)start=P.occStart[k]+(L.evOn[cv][sel]-L.barStart[b])}
  const spt=secPerTick();
  if(opt.endless){const lb=P.L.BI[Math.max(0,P.L.nb-1)]||{meter:song.meter,full:96};const [mn,md]=lb.meter.split('/').map(Number);const bt=(md===8&&mn%3===0)?36:96/md;
    const base=Math.max(P.total,opt.fromTick||0);for(let x=Math.ceil(P.total/bt)*bt;x<base+lb.full*300;x+=bt)P.clicks.push({t:x,acc:((x-P.total)%lb.full)===0});}
  const ci=(opt.countIn!=null?opt.countIn:prac.countIn);
  const first=P.order.length?P.L.BI[P.order[0]]:{full:96,meter:'4/4'};
  const ciTicks=ci?first.full:0;
  voiceG=song.voices.map((_,vi)=>{const g=a.createGain();g.gain.value=mixGain(vi);g.connect(masterG);return g});
  const chordG=a.createGain();chordG.gain.value=0.8;chordG.connect(masterG);
  const t0=a.currentTime+0.15+ciTicks*spt;
  const metroOn=()=>opt.metro!=null?opt.metro:prac.metro;const metro=metroOn();paused=null;
  if(ci){const [mn,md]=first.meter.split('/').map(Number);const bt=(md===8&&mn%3===0)?36:96/md;for(let x=0;x<first.full;x+=bt)click(a,metroG,t0-ciTicks*spt+x*spt,x===0)}
  // Laufende Planung: Noten werden kurz vor ihrem Einsatz eingeplant, damit Tempoänderungen sofort wirken
  const st={bTime:t0,bTick:start,spt,sched:start,passBase:0,ni:0,ci:0};
  const tickAt=t=>st.bTick+(t-st.bTime)/st.spt,timeAt=k=>st.bTime+(k-st.bTick)*st.spt;
  const total=Math.max(1,P.total);
  const pump=()=>{
    if(!playing||playing.st!==st)return;const now=a.currentTime;
    if(!opt.fixedTempo){const ns=secPerTick();if(Math.abs(ns-st.spt)>1e-9){const t=Math.max(now,st.bTime);st.bTick=tickAt(t);st.bTime=t;st.spt=ns}}
    const horizon=tickAt(now+0.35);
    for(let guard=0;guard<4;guard++){
      const passEnd=st.passBase+total,lim=Math.min(horizon,passEnd);
      while(st.ni<P.notes.length&&st.passBase+P.notes[st.ni].t<lim){const n=P.notes[st.ni++];const vt=st.passBase+n.t;if(vt<st.sched-0.01)continue;
        const ts=Math.max(a.currentTime,timeAt(vt));let ins=n.vi>=0&&song.voices[n.vi]?instOf(song.voices[n.vi]):n.inst;
        if(useSF){sfNote(sfCh(n.vi),ins,n.m,ts,n.vel,true).end(ts+n.dur*st.spt);continue}
        if(!bank[ins]){loadInst(ins).catch(()=>{});ins=bank[n.inst]?n.inst:'synth'}voiceNote(a,n.vi<0?chordG:(voiceG[n.vi]||chordG),ins,n.m,ts,n.vel).end(ts+n.dur*st.spt)}
      while(st.ci<P.clicks.length&&st.passBase+P.clicks[st.ci].t<lim){const c=P.clicks[st.ci++];const vt=st.passBase+c.t;if(vt<st.sched-0.01||!metroOn())continue;click(a,metroG,Math.max(a.currentTime,timeAt(vt)),c.acc)}
      st.sched=Math.max(st.sched,lim);
      if(loop&&lim>=passEnd){st.passBase=passEnd;st.ni=0;st.ci=0;continue}
      break;
    }
  };
  if(opt.endless&&!P.notes.length)P.total=start;
  playing={t0,start,P,spt,loop:!!loop,on:[],opt,st};
  pump();const iv=setInterval(pump,40);playing.iv=iv;
  setPlayUI('play');scoreEl.querySelectorAll('.sel').forEach(x=>x.classList.remove('sel'));
  const tick=()=>{
    if(!playing||playing.st!==st)return;const now=a.currentTime;
    const vt=tickAt(now);const cur=loop?(((vt%total)+total)%total):vt;
    playing.on.forEach(x=>x.classList.remove('play'));playing.on=[];
    if(!loop&&!opt.endless&&vt>=P.total+0.1/st.spt){stop();return}
    if(opt.onTick)opt.onTick(cur,now);
    if(!opt.noHighlight&&now>=t0)drawCursor(cur,playing.P.marks);
    if(!opt.noHighlight&&now>=t0)playing.P.marks.forEach(m=>{if(cur>=m.t&&cur<m.end){const e=song.voices[m.v]&&song.voices[m.v].ev[m.i];if(e&&!e.r){const els=elsOf(m.v,m.i);els.forEach(x=>x.classList.add('play'));playing.on.push(...els)}}});
    requestAnimationFrame(tick)};
  requestAnimationFrame(tick);
  return playing;
}
function stop(keepPause){
  if(!playing)return;const p=playing;if(!keepPause)paused=null;clearInterval(p.iv);hideCursor();sfStop();p.on.forEach(x=>x.classList.remove('play'));playing=null;
  voiceG.forEach(g=>{try{g.gain.cancelScheduledValues(0);g.gain.setTargetAtTime(0,actx.currentTime,0.02);setTimeout(()=>g.disconnect(),200)}catch(e){}});voiceG=[];
  try{metroG.disconnect();}catch(e){}metroG=actx.createGain();metroG.gain.value=prac.metroVol;metroG.connect(actx.destination);
  setPlayUI('stop');markSel();if(p.opt&&p.opt.onStop)p.opt.onStop();
}
function setMetroVol(v){prac.metroVol=v;if(metroG&&actx)metroG.gain.setTargetAtTime(window.npMuted?0:v,actx.currentTime,0.03);savePrac()}

/* ---------- Offline rendern (für MP3) ---------- */
async function renderAudio(opt){
  opt=opt||{};const P=perfBuild(song,{});
  let useSF=false;if(hq()){try{await sfLoadBuf();useSF=true}catch(e){}}
  if(!useSF)await ensureInst(P.notes.map(n=>n.inst));
  const spt=secPerTick(opt.factor||prac.factor),sr=44100;
  const first=P.order.length?P.L.BI[P.order[0]]:{full:96,meter:'4/4'};const ciT=opt.countIn?first.full*spt:0;
  const dur=0.3+ciT+P.total*spt+2.2;
  const ctx=new OfflineAudioContext(2,Math.ceil(dur*sr),sr);
  const ch=buildChain(ctx,ctx.destination);ch.master.gain.value=1;
  const vg=song.voices.map((v,vi)=>{const g=ctx.createGain();
    let gain=opt.focus==null?mixGain(vi):(vi===opt.focus?1.15:0.3);if(opt.focus!=null&&opt.solo&&vi!==opt.focus)gain=0;
    g.gain.value=gain;
    if(ctx.createStereoPanner&&opt.focus!=null){const p=ctx.createStereoPanner();p.pan.value=vi===opt.focus?0:(vi%2?0.45:-0.45);g.connect(p);p.connect(ch.master)}else g.connect(ch.master);return g});
  const chordG=ctx.createGain();chordG.gain.value=opt.focus!=null?0.35:0.8;chordG.connect(ch.master);
  const t0=0.3+ciT;
  if(opt.countIn){const [mn,md]=first.meter.split('/').map(Number);const bt=(md===8&&mn%3===0)?36:96/md;for(let x=0;x<first.full;x+=bt)click(ctx,ch.metro,0.3+x*spt,x===0)}
  if(useSF){const r=await sfRender(P,opt,spt,t0,dur,sr,opt.onProg);const ab=ctx.createBuffer(2,r.L.length,sr);ab.getChannelData(0).set(r.L);ab.getChannelData(1).set(r.R);
    const src=ctx.createBufferSource();src.buffer=ab;const sg=ctx.createGain();sg.gain.value=SF_GAIN;src.connect(sg);sg.connect(ch.master);src.start(0);return await ctx.startRendering()}
  P.notes.forEach(n=>{const ts=t0+n.t*spt;voiceNote(ctx,n.vi<0?chordG:vg[n.vi],bank[n.inst]?n.inst:'synth',n.m,ts,n.vel).end(ts+n.dur*spt)});
  return await ctx.startRendering();
}
async function encodeMp3(buf,onProg){
  if(!window.lamejs)throw new Error('MP3-Baustein fehlt');
  const enc=new lamejs.Mp3Encoder(2,buf.sampleRate,160);const L=buf.getChannelData(0),R=buf.getChannelData(1);
  const out=[];const blk=1152*20;const l16=new Int16Array(blk),r16=new Int16Array(blk);
  for(let i=0;i<L.length;i+=blk){
    const n=Math.min(blk,L.length-i);
    for(let k=0;k<n;k++){const a=Math.max(-1,Math.min(1,L[i+k])),b=Math.max(-1,Math.min(1,R[i+k]));l16[k]=a*32767;r16[k]=b*32767}
    const d=enc.encodeBuffer(l16.subarray(0,n),r16.subarray(0,n));if(d.length)out.push(new Uint8Array(d));
    if((i/blk)%40===0){if(onProg)onProg(i/L.length);await new Promise(r=>setTimeout(r,0))}
  }
  const e=enc.flush();if(e.length)out.push(new Uint8Array(e));
  return new Blob(out,{type:'audio/mpeg'});
}

/* ---------- Handy: Wiedergabe als „Medien“ anmelden ----------
   Reiner Web-Audio-Ton bekommt auf Android keinen Audio-Fokus. Autoradio/Android Auto bleiben dann auf ihrer Quelle
   und es kommt nichts an. Ein stilles, laufendes <audio> holt den Fokus; dazu Titel und Tasten über die Media Session. */
const MEDIA={el:null};
function mediaEl(){
  if(MEDIA.el)return MEDIA.el;
  const sr=8000,n=sr*10,buf=new ArrayBuffer(44+n),d=new DataView(buf),w=(o,s)=>{for(let i=0;i<s.length;i++)d.setUint8(o+i,s.charCodeAt(i))};
  w(0,'RIFF');d.setUint32(4,36+n,true);w(8,'WAVE');w(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);
  d.setUint32(24,sr,true);d.setUint32(28,sr,true);d.setUint16(32,1,true);d.setUint16(34,8,true);w(36,'data');d.setUint32(40,n,true);
  for(let i=0;i<n;i++)d.setUint8(44+i,128);
  const el=new Audio(URL.createObjectURL(new Blob([buf],{type:'audio/wav'})));el.loop=true;el.preload='auto';el.setAttribute('playsinline','');
  MEDIA.el=el;
  if('mediaSession' in navigator){const ms=navigator.mediaSession,h=(a,f)=>{try{ms.setActionHandler(a,f)}catch(e){}};
    h('play',()=>{if(!playing)togglePlay()});h('pause',()=>{if(playing)togglePlay()});h('stop',()=>stopAll())}
  return el;
}
function mediaState(st){
  if(!window.NP_PWA)return;
  try{const el=mediaEl();
    if(st==='play'||st==='load'){if(el.paused)el.play().catch(()=>{});if(actx&&actx.state==='suspended')actx.resume()}
    else if(!el.paused)el.pause();
    if('mediaSession' in navigator){const ms=navigator.mediaSession;
      if(window.MediaMetadata)ms.metadata=new MediaMetadata({title:(song&&song.title)||'Noten',artist:window.NP_SINGER?'Hardchor Singer':'Hardchor-Notenpult',
        artwork:[{src:'icons/'+(window.NP_SINGER?'singer':'icon')+'-512.png',sizes:'512x512',type:'image/png'}]});
      ms.playbackState=st==='play'||st==='load'?'playing':st==='pause'?'paused':'none'}
  }catch(e){}
}
