/* Notenpult – hochwertiger Klang: SoundFont-Player (SpessaSynth) mit GeneralUser GS und Raumhall
   Kanäle: Stimme 1–9 -> Kanal 0–8, ab Stimme 10 -> 10–13 (Kanal 9 = Schlagzeug wird übersprungen),
   14 = Akkordbegleitung, 15 = Live-Spiel (MiniLab / Bildschirm-Klavier) */
'use strict';
const SF={p:null,syn:null,out:null,prog:[],vol:[],bufP:null,bank:null,err:null};
const SF_GAIN=2.6,SF_FILE=(location.protocol==='file:'||window.NP_PWA)?'gs/GeneralUser-GS.sf2':'gs/GeneralUser-GS.sf3.json',SF_PROC='lib/spessasynth_processor.min.js';
if(prac.hq==null)prac.hq=!(window.matchMedia&&matchMedia('(max-width:700px)').matches);
if(prac.hall==null)prac.hall=0.45;
const hq=()=>!!(prac.hq&&window.Spessa&&window.AudioWorkletNode&&window.isSecureContext!==false);
const sfOk=()=>hq()&&!!SF.syn;
const sfCh=vi=>vi<0?14:vi<9?vi:Math.min(13,vi+1);
const sfProg=inst=>{const x=INSTR.find(i=>i[0]===inst);return x?x[2]-1:0};
const sfVel=v=>Math.max(1,Math.min(127,Math.round(38+82*Math.min(1.15,Math.max(0,v==null?0.7:v)))));
const sfCC7=g=>Math.max(0,Math.min(127,Math.round(100*g)));
function sfLoadBuf(){
  if(!SF.bufP)SF.bufP=fetch(SF_FILE).then(r=>{if(!r.ok)throw new Error('Datei '+SF_FILE+' fehlt');return /\.json$/.test(SF_FILE)?r.json().then(j=>{const bin=atob(j.b64),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return u.buffer}):r.arrayBuffer()}).catch(e=>{SF.bufP=null;throw e});
  return SF.bufP}
/* Startet den Player (einmalig); liefert Promise */
function sfInit(){
  if(SF.p)return SF.p;
  SF.p=(async()=>{
    const a=audio();if(!a)throw new Error('Audio nicht verfügbar');
    await a.audioWorklet.addModule(SF_PROC);
    const syn=new Spessa.WorkletSynthesizer(a);
    SF.out=a.createGain();SF.out.gain.value=SF_GAIN;syn.connect(SF.out);SF.out.connect(masterG);
    await syn.isReady;
    const buf=await sfLoadBuf();
    await syn.soundBankManager.addSoundBank(buf.slice(0),'gu');
    SF.syn=syn;SF.prog=[];SF.vol=[];sfHall();sfMix();if(typeof renderPrac==='function')try{renderPrac()}catch(e){}
    return syn;
  })().catch(e=>{SF.p=null;SF.err=e;throw e});
  return SF.p;
}
/* vor dem Abspielen: Player bereit machen (mit Anzeige), sonst einfacher Klang */
async function sfEnsure(){
  if(!hq())return false;if(SF.syn)return true;
  setPlayUI('load');toast('Hochwertige Klänge werden geladen …');
  try{await sfInit();return true}
  catch(e){toast('Hochwertiger Klang nicht verfügbar ('+(e&&e.message||e)+') – spiele mit einfachem Klang');prac.hq=false;savePrac();if(typeof renderPrac==='function')renderPrac();return false}
}
function sfSet(ch,inst){const pg=sfProg(inst);if(SF.prog[ch]!==pg){SF.syn.programChange(ch,pg);SF.prog[ch]=pg}}
/* einen Ton planen; liefert {end(t)} wie voiceNote */
function sfNote(ch,inst,m,t0,vel){
  const syn=SF.syn;sfSet(ch,inst);const now=actx.currentTime;
  syn.noteOn(ch,m,sfVel(vel),t0>now+0.002?{time:t0}:undefined);
  return{end(t){t=Math.max(t,t0+0.03);syn.noteOff(ch,m,t>actx.currentTime+0.002?{time:t}:undefined)}};
}
/* Lautstärken / Stumm / Solo -> CC7 */
function sfMix(){
  if(!SF.syn)return;const set=(ch,g)=>{const v=sfCC7(g);if(SF.vol[ch]!==v){SF.syn.controllerChange(ch,7,v);SF.vol[ch]=v}};
  song.voices.forEach((v,vi)=>set(sfCh(vi),mixGain(vi)));set(14,0.8);set(15,mixGain(cv));
}
/* Raumhall (0–1) -> CC91 auf allen Kanälen */
function sfHall(){if(!SF.syn)return;const v=Math.round(Math.max(0,Math.min(1,prac.hall))*127);for(let c=0;c<16;c++)if(c!==9)SF.syn.controllerChange(c,91,v)}
function setHall(v){prac.hall=v;savePrac();sfHall()}
function sfStop(){if(SF.syn)try{SF.syn.stopAll(false)}catch(e){}}

/* Offline rendern für MP3 (läuft ohne AudioWorklet direkt im Programm) */
async function sfRender(P,opt,spt,t0,dur,sr,onProg){
  const buf=await sfLoadBuf();
  if(!SF.bank)SF.bank=Spessa.SoundBankLoader.fromArrayBuffer(buf.slice(0));
  const pr=new Spessa.SpessaSynthProcessor(sr,{});
  pr.soundBankManager.addSoundBank(SF.bank,'gu');
  const hall=Math.round(Math.max(0,Math.min(1,prac.hall))*127);
  for(let c=0;c<16;c++)if(c!==9)pr.controllerChange(c,91,hall);
  song.voices.forEach((v,vi)=>{const ch=sfCh(vi);pr.programChange(ch,sfProg(instOf(v)));
    let g=opt.focus==null?mixGain(vi):(vi===opt.focus?1.15:0.3);if(opt.focus!=null&&opt.solo&&vi!==opt.focus)g=0;
    pr.controllerChange(ch,7,sfCC7(g));
    if(opt.focus!=null)pr.controllerChange(ch,10,vi===opt.focus?64:(vi%2?93:35))});
  pr.programChange(14,0);pr.controllerChange(14,7,sfCC7(opt.focus!=null?0.35:0.8));
  const ev=[];
  P.notes.forEach(n=>{const ch=sfCh(n.vi),ts=t0+n.t*spt;ev.push({t:ts,on:1,ch,m:n.m,v:sfVel(n.vel)});ev.push({t:ts+Math.max(0.03,n.dur*spt),on:0,ch,m:n.m})});
  ev.sort((a,b)=>a.t-b.t||a.on-b.on);
  const N=Math.ceil(dur*sr),L=new Float32Array(N),R=new Float32Array(N);let ei=0;
  for(let i=0,k=0;i<N;i+=128,k++){
    const tt=(i+128)/sr;
    while(ei<ev.length&&ev[ei].t<tt){const e=ev[ei++];if(e.on)pr.noteOn(e.ch,e.m,e.v);else pr.noteOff(e.ch,e.m)}
    pr.process(L,R,i,Math.min(128,N-i));
    if(k%1500===0){if(onProg)onProg(i/N);await new Promise(r=>setTimeout(r,0))}
  }
  return{L,R};
}
