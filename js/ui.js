/* Notenpult – Oberfläche und Bearbeitung */
'use strict';
const LS=window.NP_SINGER?'notenpult.singer.v1':'notenpult.v1';
let store={songs:{},current:null};
let song=null,cv=0,sel=-1,editSel=false,selA=null;
let inDur=8,inDot=false,chord=false,kOct=4,curVerse=0;
let undo=[],redo=[];
let build=null,elsByStart=new Map();
const scoreEl=$('score');
let toastT;function toast(t){$('toast').textContent=t;$('toast').classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>$('toast').classList.remove('on'),3400)}
const barNo=b=>b+1;               // angezeigte Taktnummer (wie im Notenbild)
const barIdx=n=>n-1;

/* ---------- Darstellung ---------- */
const lyrAdj=()=>{const z=(song.lay&&song.lay.lyr)||13;return z>=22?2:z>=16?1:0};
/* Takte pro Zeile: Geräte-Einstellung (Reiter Üben → Anzeige) vor der Einstellung im Stück, sonst automatisch */
let viewPer=0,zoomF=1;try{viewPer=+localStorage.getItem('notenpult.viewPer')||0;zoomF=+localStorage.getItem('notenpult.zoom')||1}catch(e){}
const perLineNow=()=>viewPer||song.perLine||Math.max(1,(scoreEl.clientWidth<560?2:scoreEl.clientWidth<900?3:4)-lyrAdj());
/* Zeilen, die trotz Schätzung zu breit werden (z. B. viel Liedtext), werden nach dem Zeichnen geteilt */
let brkCache={key:'',set:new Set()};
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(()=>{try{if(build)render()}catch(e){}});
function lineOverflow(sw){
  const sv=scoreEl.querySelector('svg');if(!sv||!build)return[];const vb=sv.viewBox&&sv.viewBox.baseVal;const cw=sv.getBoundingClientRect().width;if(!vb||!vb.width||!cw)return[];
  const sc=vb.width/cw,out=[];
  /* abcjs zählt auch Titel-/Textzeilen mit: Notenzeilen = Zeilennummern, die Notenlinien haben */
  const W=new Map();sv.querySelectorAll('.abcjs-staff').forEach(e=>{const m=/abcjs-l(\d+)/.exec(e.getAttribute('class')||'');if(!m)return;const q=e.getBoundingClientRect();const o=W.get(+m[1])||{l:1e9,r:-1e9};o.l=Math.min(o.l,q.left);o.r=Math.max(o.r,q.right);W.set(+m[1],o)});
  const ks=[...W.keys()].sort((a,b)=>a-b);
  /* Liedtext, der sich überlappt, zählt auch als zu eng */
  const LY=new Map();sv.querySelectorAll('.abcjs-lyric').forEach(e=>{const m=/abcjs-l(\d+)/.exec(e.getAttribute('class')||'');if(!m)return;const q=e.getBoundingClientRect();if(!q.width)return;(LY.get(+m[1])||LY.set(+m[1],[]).get(+m[1])).push({top:q.top,left:q.left,right:q.right,hy:/[-–]\s*$/.test(e.textContent||'')})});
  const crowded=k=>{const a=(LY.get(k)||[]).slice().sort((x,y)=>Math.round(x.top)-Math.round(y.top)||x.left-y.left);for(let i=1;i<a.length;i++)if(Math.abs(a[i].top-a[i-1].top)<3&&!a[i-1].hy&&(a[i].left-a[i-1].right)*sc<0.5)return true;return false};
  /* rechter Rand aller Zeichen einer Zeile (Noten, Text, Taktstriche) */
  const R=new Map();sv.querySelectorAll('[class*="abcjs-l"]').forEach(e=>{const c=e.getAttribute('class')||'';if(c.indexOf('abcjs-staff')>=0)return;const m=/abcjs-l(\d+)/.exec(c);if(!m)return;const q=e.getBoundingClientRect();if(!q.width)return;R.set(+m[1],Math.max(R.get(+m[1])||-1e9,q.right))});
  build.lines.forEach((lb,li)=>{const k=ks[li],o=W.get(k);if(!o||(lb.length<2&&!viewPer))return;const wd=(o.r-o.l)*sc,rr=R.get(k)||o.r,over=(rr-o.r)*sc;
    if(wd>sw*1.03+8||over>4)out.push({lb,wd:Math.max(wd,sw+over)});else if(crowded(k))out.push({lb,wd:viewPer?sw*1.12:lb.length>1?sw*lb.length/(lb.length-1):sw*1.3})});
  return out}
function render(scroll){
  /* Zoom (Gerät): automatisch = Noten größer/kleiner mit neuem Zeilenumbruch; feste Taktzahl = Blatt breiter, seitlich schieben */
  const pap0=scoreEl.parentElement,cs=getComputedStyle(pap0),pw=(pap0.clientWidth-parseFloat(cs.paddingLeft||0)-parseFloat(cs.paddingRight||0))||scoreEl.clientWidth||700;
  const zf=zoomF||1;scoreEl.style.minWidth=(viewPer&&zf>1)?Math.round(zf*100)+'%':'';
  const w=pw;let sw=Math.max(420,Math.min(1000,w-30));sw=Math.round(viewPer?(zf<1?sw/zf:sw):Math.max(200,Math.min(3000,sw/zf)));let vis;
  const per=perLineNow();brkCache={key:'',set:new Set()};
  const opts={add_classes:true,responsive:'resize',staffwidth:sw,clickListener:onClick,selectionColor:'#d1204f',paddingtop:6,paddingbottom:14,paddingleft:8,paddingright:8,
    format:{titlefont:'"DM Serif Display",Georgia,serif 22',subtitlefont:'Inter 12',composerfont:'Inter 12',vocalfont:'Inter '+(song.lay.lyr||13),voicefont:'Inter 11',partsfont:'Inter 13',measurefont:'Inter 10',annotationfont:'Inter 12',gchordfont:'Inter '+(song.lay.ch||13)}};
  /* feste Taktzahl (Reiter Üben → Anzeige): genau so viele Takte, bei Bedarf wird alles kleiner gezeichnet.
     automatisch: zu volle Zeilen werden geteilt */
  try{for(let it=0;it<(viewPer?8:5);it++){
      build=makeABC(song,{perLine:per,maxW:viewPer?0:sw,brk:brkCache.set});
      opts.staffwidth=sw;vis=ABCJS.renderAbc(scoreEl,build.abc,opts)[0];
      const ov=lineOverflow(sw);if(!ov.length)break;
      if(viewPer){const need=Math.max(...ov.map(o=>o.wd));if(need<=sw+4||sw>=3000)break;sw=Math.min(3000,Math.ceil(need*1.06));continue}
      ov.forEach(o=>{const keep=Math.max(1,Math.min(o.lb.length-1,Math.floor(o.lb.length*sw/o.wd)));brkCache.set.add(o.lb[keep])})}}
  catch(err){scoreEl.textContent='Darstellung fehlgeschlagen: '+err.message;return}
  /* breiteres Blatt (Zoom bei fester Taktzahl): abcjs rechnet die Höhe vom normalen Rahmen – anpassen */
  if(viewPer&&zf>1){const sv=scoreEl.querySelector('svg'),vb=sv&&sv.viewBox&&sv.viewBox.baseVal;if(vb&&vb.width)scoreEl.style.paddingBottom=(vb.height/vb.width*100*zf)+'%'}
  elsByStart=new Map();elRanges=[];
  (vis.lines||[]).forEach(l=>(l.staff||[]).forEach(st=>(st.voices||[]).forEach(vo=>vo.forEach(e=>{if(e.el_type==='note'&&e.abselem&&e.abselem.elemset){elsByStart.set(e.startChar,e.abselem.elemset);elRanges.push([e.startChar,e.endChar,e.abselem.elemset])}}))));
  elRanges.sort((a,b)=>a[0]-b[0]);
  song.voices.forEach((v,vi)=>v.ev.forEach((e,i)=>{if(e.gap)elsOf(vi,i).forEach(x=>x.classList.add('gap'))}));
  markSel(scroll);renderStat();renderPianoOn();renderBarForm();
  if(lyOn)requestAnimationFrame(lyPlace);
}
let elRanges=[];
function elsAt(at){let lo=0,hi=elRanges.length-1,f=-1;while(lo<=hi){const m=(lo+hi)>>1;if(elRanges[m][0]<=at){f=m;lo=m+1}else hi=m-1}
  if(f>=0&&at<elRanges[f][1])return elRanges[f][2];return elsByStart.get(at)||null}
function elsOf(v,i){if(!build)return[];const t=(build.L.evToks[v]||[])[i]||[];return t.flatMap(x=>elsAt(x.at)||[])}
function markSel(scroll){
  scoreEl.querySelectorAll('.sel').forEach(x=>x.classList.remove('sel'));
  if(sel<0)return;rng().forEach(i=>elsOf(cv,i).forEach(x=>x.classList.add('sel')));const els=elsOf(cv,sel);
  if(scroll&&els[0]&&els[0].getBoundingClientRect){const p=scoreEl.parentElement,r=els[0].getBoundingClientRect(),pr=p.getBoundingClientRect();if(r.top<pr.top+10||r.bottom>pr.bottom-10)p.scrollTop+=r.top-pr.top-pr.height/2}
}
const curBar=()=>(build&&sel>=0&&build.L.evBar[cv]&&build.L.evBar[cv][sel]!=null)?build.L.evBar[cv][sel]:null;
function renderStat(){
  const v=song.voices[cv],e=v.ev[sel];
  let h='<span><b>'+esc(v.name||'Stimme')+'</b></span>';const R=rng();
  if(R.length>1){h+='<span><b>'+R.length+' Noten</b> markiert · Takt '+barNo(build.L.evBar[cv][R[0]])+'–'+barNo(build.L.evBar[cv][R[R.length-1]])+'</span>'}
  else if(e&&e.gap){const dn=(DURS.find(d=>d[0]===e.d)||[0,''])[1]+(e.dot?' punktiert':'')+(e.tp?' (Triole)':'');h+='<span>Takt <b>'+barNo(build.L.evBar[cv][sel])+'</b></span><span style="color:var(--sel)"><b>Lücke: '+dn+' fehlt</b> – Note eingeben füllt sie, ⌫ nochmal schließt sie</span>'}
  else if(e){const dn=(DURS.find(d=>d[0]===e.d)||[0,''])[1]+(e.dot?' punktiert':'')+(e.tp?' (Triole)':'');
    h+='<span>Takt <b>'+barNo(build.L.evBar[cv][sel])+'</b></span><span><b>'+(e.r?'Pause':e.n.map(deName).join(' + '))+'</b> · '+dn+(e.t?' · Haltebogen':'')+(e.dyn?' · '+e.dyn:'')+(e.ch?' · '+esc(e.ch):'')+'</span>'}
  else h+='<span>Eingabe am Anfang der Stimme – tippe eine Taste der Klaviatur</span>';
  if(rec)h+='<span style="margin-left:auto;color:#c4162f"><b>● Aufnahme läuft</b> – Stopp mit ● oder Leertaste</span>';
  else if(jamOn())h+='<span style="margin-left:auto;color:#2e7d4f"><b>Mitspielen</b> – Tasten klingen, es wird nichts eingetragen · aus mit <kbd>M</kbd></span>';
  else if(lyOn)h+='<span style="margin-left:auto"><b>'+(lyMode==='ch'?'Akkordsymbole':'Text-Modus')+'</b> · Leertaste nächste Note'+(lyMode==='ly'?' · <kbd>-</kbd> nächste Silbe':'')+' · Enter fertig</span>';
  else h+='<span style="margin-left:auto">'+(editSel&&e?'Notenwert-Knöpfe ändern <b>'+(R.length>1?'die Markierung':'diese Note')+'</b> · <kbd>Esc</kbd> beendet':'Neue Note: <b>'+DURS.find(d=>d[0]===inDur)[1]+(inDot?' punktiert':'')+'</b>')+(chord?' · <b>Akkord-Modus</b>':'')+(midiIn?' · Pads: <b>'+(padMode==='cmd'?'Befehle':'Notenwerte')+'</b>':'')+'</span>';
  $('stat').innerHTML=h;
  const ad=editSel&&e?e.d:inDur;document.querySelectorAll('#durs .ib').forEach(b=>b.classList.toggle('on',+b.dataset.d===ad));
  $('bDot').classList.toggle('on',editSel&&e?!!e.dot:inDot);$('durs').classList.toggle('edit',!!(editSel&&e));$('bChord').classList.toggle('on',chord);
  $('bTie').classList.toggle('on',!!(e&&e.t));$('bSlur').classList.toggle('on',!!(e&&(e.sl1||e.sl2)));$('bTrip').classList.toggle('on',!!(e&&e.tp));
  document.querySelectorAll('[data-art]').forEach(b=>b.classList.toggle('on',!!(e&&(e.art||[]).includes(b.dataset.art))));
  $('bDyn').value=e&&e.dyn?e.dyn:'';$('bCresc').classList.toggle('on',!!(e&&e.hs==='<'));$('bDim').classList.toggle('on',!!(e&&e.hs==='>'));
}
function renderTabs(){$('vtabs').innerHTML=song.voices.map((v,i)=>'<button data-v="'+i+'" class="'+(i===cv?'on':'')+'">'+esc(v.name||('Stimme '+(i+1)))+'</button>').join('')}
function renderForm(){
  $('title').value=song.title;$('fSub').value=song.sub;$('fComp').value=song.comp;$('fFoot').value=song.foot;$('fMeter').value=song.meter;$('fKey').value=song.key;
  $('fTempo').value=song.tempo;$('fPick').value=song.pickup;$('fPer').value=song.perLine;$('fNum').value=song.lay.num;$('fScale').value=String(song.lay.scale);$('fLand').value=song.lay.land?'1':'0';$('fLyrSz').value=String(song.lay.lyr||13);$('fChSz').value=String(song.lay.ch||13);
  $('fChordPlay').checked=!!song.chordPlay;
  const v=song.voices[cv];$('vName').value=v.name;$('vClef').value=v.clef;$('vInst').value=instOf(v);$('vGrp').value=v.grp||'';$('vJoin').value=v.join?'1':'0';$('vJoin').disabled=cv===0;
  if(curVerse>=v.verses.length)curVerse=0;
  $('vVerse').innerHTML=v.verses.map((_,i)=>'<option value="'+i+'">Strophe '+(i+1)+'</option>').join('');$('vVerse').value=String(curVerse);
  if(document.activeElement!==$('vLyr'))$('vLyr').value=v.verses[curVerse]||'';
  $('vDel').disabled=song.voices.length<2;$('vVerseDel').disabled=v.verses.length<2;
  renderMixer();renderPrac();
}
function renderAll(){renderTabs();renderForm();render()}

/* ---------- Klaviatur ---------- */
function buildPiano(){
  const wk=[],bk=[];let w=0;
  for(let o=kOct;o<=kOct+1;o++)for(const s of STEPS){wk.push({s,o});if('CDFGA'.includes(s))bk.push({s,o,w});w++}
  wk.push({s:'C',o:kOct+2});const n=wk.length,bw=100/n*0.62;
  $('piano').innerHTML=wk.map(k=>'<div class="wk" data-m="'+midi({s:k.s,o:k.o,a:0})+'" data-s="'+k.s+'" data-o="'+k.o+'">'+(k.s==='C'?'C'+k.o:DE[k.s])+'</div>').join('')+
    bk.map(k=>'<div class="bk" style="left:'+((k.w+1)/n*100-bw/2)+'%;width:'+bw+'%" data-m="'+(midi({s:k.s,o:k.o,a:0})+1)+'" data-s="'+k.s+'" data-o="'+k.o+'" data-b="1"></div>').join('');
  $('kLbl').textContent='C'+kOct;renderPianoOn();
}
function renderPianoOn(){const e=song.voices[cv].ev[sel];const ms=e&&!e.r?e.n.map(midi):[];document.querySelectorAll('#piano [data-m]').forEach(k=>k.classList.toggle('on',ms.includes(+k.dataset.m)))}
$('piano').addEventListener('pointerdown',ev=>{
  const k=ev.target.closest('[data-m]');if(!k)return;ev.preventDefault();
  let n;const s=k.dataset.s,o=+k.dataset.o;
  if(k.dataset.b){if(keyN(song.key)<0){const i=STEPS.indexOf(s)+1;n=i>6?{s:'C',o:o+1,a:-1}:{s:STEPS[i],o,a:-1}}else n={s,o,a:1}}
  else n={s,o,a:0};
  if(rec){recNoteOn(midi(n),0.8);setTimeout(()=>recNoteOff(midi(n)),250);return}
  if(jamOn()){const h=liveNote(midi(n),0.8);k.classList.add('on');const up=()=>{h.end(actx?actx.currentTime:0);k.classList.remove('on');removeEventListener('pointerup',up);removeEventListener('pointercancel',up)};addEventListener('pointerup',up);addEventListener('pointercancel',up);return}
  enterNote(n,ev.shiftKey);
});
let uiT=null;
$('kUp').onclick=()=>{if(kOct<6){kOct++;buildPiano();saveUi()}};
$('kDn').onclick=()=>{if(kOct>1){kOct--;buildPiano();saveUi()}};

/* ---------- Bearbeiten ---------- */
let pendLy=new Map();
function mutate(fn,scroll){
  undo.push(JSON.stringify(song));if(undo.length>150)undo.shift();redo=[];
  const keep=song.voices.map(v=>{const sl=slots(v);return{v,verses:v.verses.map(t=>{const tk=syllables(t),m=new Map();sl.forEach((i,k)=>{if(k<tk.length)m.set(v.ev[i],tk[k])});return{m,tk,lyr:t,extra:tk.slice(sl.length)}})}});
  fn();
  keep.forEach(o=>{const v=o.v;if(!song.voices.includes(v))return;
    o.verses.forEach((q,vn)=>{if(v.verses[vn]!==q.lyr)return;if(!q.tk.length&&!pendLy.size)return;
      const nt=slots(v).map(i=>q.m.get(v.ev[i])||(pendLy.get(v.ev[i])||[])[vn]||'*').concat(q.extra);
      if(nt.join('\u0001')!==q.tk.join('\u0001')){const j=joinTok(nt);if(j!==joinTok(q.tk))v.verses[vn]=j}})});
  pendLy=new Map();changed(scroll);
  if(document.activeElement!==$('vLyr')&&song.voices[cv])$('vLyr').value=song.voices[cv].verses[curVerse]||'';
}
function changed(scroll){song.updated=Date.now();render(scroll);saveSoon()}
const curEv=()=>song.voices[cv].ev[sel];
function rng(){if(sel<0)return[];const a=selA==null?sel:selA,lo=Math.min(a,sel),hi=Math.max(a,sel),r=[];for(let i=lo;i<=hi;i++)r.push(i);return r}
const rngEv=()=>rng().map(i=>song.voices[cv].ev[i]).filter(Boolean);
const rngNotes=()=>rngEv().filter(e=>!e.r);
function collapse(){if(selA!=null){sel=Math.max(sel,selA);selA=null}}
const gapEvs=L32=>decompose(L32).map(p=>{const dot=[48,24,12,6,3].includes(p);return{r:true,n:[],d:dot?p/1.5:p,dot,t:false,gap:true}});
/* Neues Ereignis setzen: füllt eine Lücke an der Stelle, sonst wird eingefügt */
/* Regel: bereits gesetzte Noten verrutschen nie.
   - in eine rote Lücke (oder markierte Pause): Note füllt sie, der Rest bleibt rote Lücke
   - zu lang für die Lücke: Fehlermeldung, nichts passiert
   - mitten zwischen Noten ohne Lücke: Fehlermeldung
   - am Ende der Stimme: wird einfach angehängt */
const isHole=e=>e&&e.r&&!e.tp;
function place(ne){
  const v=song.voices[cv].ev,ce=v[sel];
  const p=(editSel&&isHole(ce))?sel:sel+1;
  let j=p,tot=0;if(p===sel){tot=len(ce);j=p+1}
  while(j<v.length&&v[j].gap&&!v[j].tp){tot+=len(v[j]);j++}
  const L=len(ne);
  if(j>=v.length&&p<=v.length){v.splice(p,j-p,ne);return p}            // Ende der Stimme: frei
  if(tot===0){toast('Hier ist kein Platz – dahinter stehen schon Noten. Erst eine Note löschen (dann entsteht eine rote Lücke) oder per Rechtsklick einen leeren Takt einfügen.');flashErr(v[p]);return null}
  if(L>tot){toast('Zu lang für die Lücke ('+lenName(tot)+'). Es fehlen: '+lenName(L-tot)+'. Kürzeren Notenwert wählen.');flashErr(v[p]);return null}
  v.splice(p,j-p,ne,...gapEvs(tot-L));return p;
}
function enterNote(n,addChord,silent){
  collapse();const e=curEv();
  if((chord||addChord)&&e&&!e.r){if(!e.n.some(x=>midi(x)===midi(n)))mutate(()=>e.n.push(n),true)}
  else{let ok=true;mutate(()=>{const r=place({r:false,n:[n],d:inDur,dot:inDot&&inDur>1,t:false});if(r==null){ok=false;return}sel=r;editSel=false},true);if(!ok)return}
  if(!silent)beep([midi(n)]);
}
function letter(s,addChord){
  const v=song.voices[cv],ks=ksOf(song.key);
  let ref=null;for(let i=sel;i>=0;i--){const e=v.ev[i];if(e&&!e.r){ref=midi(e.n[e.n.length-1]);break}}
  if(ref===null)ref=midi({s:'C',o:CLEFOCT[v.clef]||4,a:0})+5;
  let best=null;for(let o=1;o<=7;o++){const n={s,o,a:ks[s]};const d=Math.abs(midi(n)-ref);if(!best||d<best.d)best={n,d}}
  enterNote(best.n,addChord);
}
function rest(){collapse();mutate(()=>{const r=place({r:true,n:[],d:inDur,dot:inDot&&inDur>1,t:false});if(r!=null){sel=r;editSel=false}},true)}
const LNAME={48:'punktierte Ganze',32:'Ganze',24:'punktierte Halbe',16:'Halbe',12:'punktierte Viertel',8:'Viertel',6:'punktierte Achtel',4:'Achtel',3:'punktierte Sechzehntel',2:'Sechzehntel',1:'Zweiunddreißigstel'};
const lenName=L32=>decompose(L32).map(p=>LNAME[p]).join(' + ');
/* Notenlängen ändern, ohne dass nachfolgende Noten verrutschen:
   kürzer -> Rest wird rote Lücke, länger -> nur wenn dahinter Lücke frei ist */
function resizeSel(newOf){
  const v=song.voices[cv].ev,E=rngEv().filter(e=>!e.gap);if(!E.length)return false;
  if(E.some(e=>e.tp)){toast('Triolen-Noten bitte über den Triolen-Knopf ändern');return true}
  for(const e of E){const i=v.indexOf(e),nw=newOf(e),delta=(nw.dot?nw.d*1.5:nw.d)-len(e);
    if(delta>0){let j=i+1,tot=0;while(j<v.length&&v[j].gap&&!v[j].tp&&tot<delta){tot+=len(v[j]);j++}
      if(tot<delta&&j<v.length){toast('Zu lang – dahinter ist kein Platz. Es fehlt: '+lenName(delta-tot)+'. Erst die Note dahinter löschen.');flashErr(e);return true}}}
  mutate(()=>{E.forEach(e=>{const i=v.indexOf(e),nw=newOf(e),delta=(nw.dot?nw.d*1.5:nw.d)-len(e);e.d=nw.d;e.dot=nw.dot;
    if(delta<0)v.splice(i+1,0,...gapEvs(-delta));
    else if(delta>0){let tot=0;while(v[i+1]&&v[i+1].gap&&!v[i+1].tp&&tot<delta){tot+=len(v[i+1]);v.splice(i+1,1)}if(tot>delta)v.splice(i+1,0,...gapEvs(tot-delta))}});
    while(v.length&&v[v.length-1].gap)v.pop()});
  return true;
}
function flashErr(e){const i=song.voices[cv].ev.indexOf(e);elsOf(cv,i).forEach(x=>{x.classList.add('err');setTimeout(()=>x.classList.remove('err'),900)})}
function setDur(d){inDur=d;inDot=false;clearTimeout(uiT);uiT=setTimeout(saveUi,500);if(editSel&&resizeSel(()=>({d,dot:false})))return;renderStat()}
function toggleDot(){const E=rngEv().filter(e=>e.d>1&&!e.gap);if(editSel&&E.length){const nd=!E[0].dot;resizeSel(e=>({d:e.d,dot:e.d>1?nd:false}))}else{inDot=!inDot&&inDur>1;renderStat()}}
function tie(){const E=rngNotes();if(!E.length)return;const nt=!E[0].t;mutate(()=>E.forEach(e=>e.t=nt))}
function setAcc(a){const E=rngNotes();if(!E.length)return;mutate(()=>E.forEach(e=>{e.n[e.n.length-1].a=a}));if(E.length===1)beep(E[0].n.map(midi))}
function stepMove(dir){const E=rngNotes();if(!E.length)return;const ks=ksOf(song.key);mutate(()=>E.forEach(e=>e.n.forEach(n=>{let i=STEPS.indexOf(n.s)+dir;if(i>6){i=0;n.o++}if(i<0){i=6;n.o--}n.s=STEPS[i];n.a=ks[n.s]})),true);if(E.length===1)beep(E[0].n.map(midi))}
function octMove(dir){const E=rngNotes();if(!E.length||E.some(e=>e.n.some(n=>n.o+dir<0||n.o+dir>8)))return;mutate(()=>E.forEach(e=>e.n.forEach(n=>n.o+=dir)),true);if(E.length===1)beep(E[0].n.map(midi))}
/* Löschen lässt eine Lücke (Pause mit gleicher Länge); eine Lücke nochmal löschen schließt sie */
function del(){const v=song.voices[cv];if(sel<0||!v.ev.length)return;const R=rng();const allGap=R.every(i=>v.ev[i]&&v.ev[i].gap);
  mutate(()=>{
    if(allGap){v.ev.splice(R[0],R.length);sel=R[0]-1;editSel=sel>=0}
    else{R.forEach(i=>{const e=v.ev[i];const g={r:true,n:[],d:e.d,dot:e.dot,t:false,gap:true};if(e.tp){g.tp=e.tp;if(e.tpS)g.tpS=true}v.ev[i]=g});
      if(R[0]>0&&v.ev[R[0]-1].t&&!v.ev[R[0]-1].r)v.ev[R[0]-1].t=false;
      while(v.ev.length&&v.ev[v.ev.length-1].gap)v.ev.pop();
      if(R[0]<v.ev.length){sel=R[0];editSel=true}else{sel=v.ev.length-1;editSel=false}}
    selA=null},true)}
function nav(d,ext){const v=song.voices[cv];if(ext&&sel>=0){if(selA==null)selA=sel}else selA=null;sel=Math.max(ext?0:-1,Math.min(v.ev.length-1,sel+d));editSel=sel>=0;markSel(true);renderStat();renderPianoOn();renderBarForm();const e=curEv();if(e&&!e.r&&!ext)beep(e.n.map(midi))}
function doUndo(){if(!undo.length)return;redo.push(JSON.stringify(song));song=JSON.parse(undo.pop());store.songs[song.id]=song;fixSel();renderAll();saveSoon()}
function doRedo(){if(!redo.length)return;undo.push(JSON.stringify(song));song=JSON.parse(redo.pop());store.songs[song.id]=song;fixSel();renderAll();saveSoon()}
function fixSel(){selA=null;if(cv>=song.voices.length)cv=0;const L=song.voices[cv].ev.length;if(sel>L-1)sel=L-1}
function selectVoice(v,i){const sw=v!==cv;cv=v;sel=i;if(sw){renderTabs();renderForm()}}
function scoreLocked(){return document.body.classList.contains('muted')}
function onClick(el,tn,cls,an,drag,mev){if(scoreLocked())return;
  if(!build||el==null||el.startChar==null)return;const T=build.L.evToks;
  const ec=el.endChar!=null?el.endChar:el.startChar+3;
  for(let v=0;v<T.length;v++)for(let i=0;i<T[v].length;i++)if((T[v][i]||[]).some(t=>t.at>=el.startChar&&t.at<ec)){
    if(lyOn){lyCommit();if(v!==cv)lyEnd();else{const k=lySlots().indexOf(i);if(k>=0){lyGo(k);return}}}
    const ext=mev&&mev.shiftKey&&v===cv&&sel>=0;if(ext){if(selA==null)selA=sel}else selA=null;
    if(paused&&!playing){paused=null;hideCursor();setPlayUI('stop')}selectVoice(v,i);editSel=true;const e=curEv();if(e&&!ext){inDur=e.d;inDot=e.dot}
    markSel();renderStat();renderPianoOn();renderBarForm();if(e&&!e.r)beep(e.n.map(midi));return;
  }
}

/* ---------- Notationszeichen ---------- */
function needSel(){if(sel<0||!editSel&&!rngEv().length){toast('Erst eine Note auswählen');return false}return true}
function setDyn(d){if(!needSel())return;const e=curEv();if(!e)return;mutate(()=>{rngEv().forEach((x,k)=>{if(k===0){if(d&&d!=='-')x.dyn=d;else delete x.dyn}})})}
function hairpin(type){
  if(!needSel())return;const R=rng();const v=song.voices[cv];
  if(R.length<2){toast('Für eine Gabel mehrere Noten markieren (Umschalt + Klick)');return}
  const a=v.ev[R[0]],b=v.ev[R[R.length-1]];
  mutate(()=>{if(a.hs===type&&b.he){delete a.hs;delete b.he}else{R.forEach(i=>{delete v.ev[i].hs;delete v.ev[i].he});a.hs=type;b.he=true}});
}
function slur(){
  if(!needSel())return;const R=rng();const v=song.voices[cv];
  const a=v.ev[R[0]],b=v.ev[R[R.length-1]];
  if(R.length<2&&!(a.sl1||a.sl2)){toast('Für einen Bogen mehrere Noten markieren');return}
  mutate(()=>{if(a.sl1&&b.sl2){delete a.sl1;delete b.sl2}else{R.forEach(i=>{delete v.ev[i].sl1;delete v.ev[i].sl2});if(R.length>1){a.sl1=true;b.sl2=true}}});
}
function triplet(){
  if(!needSel())return;const R=rng();const v=song.voices[cv];const E=R.map(i=>v.ev[i]);
  if(E.length===1&&E[0].tp){const s0=R[0];let a=s0;while(a>0&&!v.ev[a].tpS&&v.ev[a-1].tp)a--;mutate(()=>{for(let i=a;i<a+3&&v.ev[i]&&v.ev[i].tp;i++){delete v.ev[i].tp;delete v.ev[i].tpS}});return}
  if(E.length===3){if(E.some(e=>e.dot)){toast('Triolen gehen nur mit Noten ohne Punkt');return}
    mutate(()=>{E.forEach((e,k)=>{e.tp=3;if(k===0)e.tpS=true;else delete e.tpS})});return}
  if(E.length===1){const e=E[0];const nd=e.d/2;if(nd<1||e.dot){toast('Diese Note lässt sich nicht als Triole teilen');return}
    mutate(()=>{const wasT=e.t;const mk2=()=>{const x=clone(e);['dyn','ch','art','hs','sl1','tpS'].forEach(k=>delete x[k]);return Object.assign(x,{d:nd,dot:false,tp:3,t:false})};
      const p2=mk2(),p3=mk2();if(e.sl2){delete p2.sl2;delete e.sl2;p3.sl2=true}else{delete p2.sl2;delete p3.sl2}if(e.he){delete e.he;p3.he=true}
      Object.assign(e,{d:nd,dot:false,tp:3,tpS:true,t:false});if(wasT)p3.t=true;v.ev.splice(R[0]+1,0,p2,p3);selA=R[0];sel=R[0]+2;editSel=true});toast('Triole erstellt – mit ↑ ↓ die Töne ändern');return}
  toast('Für eine Triole genau 3 Noten oder 1 Note markieren');
}
function toggleArt(a){if(!needSel())return;const E=rngEv().filter(e=>!e.r);if(!E.length)return;const on=!(E[0].art||[]).includes(a);
  mutate(()=>E.forEach(e=>{const s=new Set(e.art||[]);on?s.add(a):s.delete(a);if(s.size)e.art=[...s];else delete e.art}))}

/* ---------- Takte ---------- */
function setMark(b,k,val){const m=Object.assign({},song.marks[b]||{});if(val===''||val==null||val===false)delete m[k];else m[k]=val;if(Object.keys(m).length)song.marks[b]=m;else delete song.marks[b]}
function shiftMarks(from,d){const nm={};Object.keys(song.marks).forEach(k=>{const b=+k;if(b>=from)nm[b+d]=song.marks[k];else nm[b]=song.marks[k]});if(d<0)delete nm[from-1+0];song.marks=nm}
function renderBarForm(){
  const b=curBar();const on=b!=null;$('barForm').style.opacity=on?1:.45;$('barForm').querySelectorAll('input,select,button').forEach(x=>x.disabled=!on);
  $('barHint').innerHTML=on?'Einstellungen für <b>Takt '+barNo(b)+'</b>':'Wähle eine Note – die Einstellungen gelten für ihren Takt.';
  if(!on)return;const m=mk(song,b);
  $('bRs').checked=!!m.rs;$('bRe').checked=!!m.re;$('bVol').value=m.vol?String(m.vol):'';
  if(document.activeElement!==$('bReh'))$('bReh').value=m.reh||'';
  $('bKey').value=m.key||'';$('bMeter').value=m.meter||'';$('bBrk').checked=!!m.brk;$('bPg').checked=!!m.pg;
  $('bKey').disabled=$('bMeter').disabled=b===0;
}
function insertBar(b){
  const L=build.L;const cap=(b===0&&song.pickup)?L.BI[0].full:(L.BI[b]||L.BI[L.BI.length-1]).full;
  mutate(()=>{song.voices.forEach((v,vi)=>{let idx=L.evBar[vi].findIndex(x=>x>=b);if(idx<0){if(L.evBar[vi].length&&L.evBar[vi][L.evBar[vi].length-1]===b-1)idx=v.ev.length;else return}
    const r=gapEvs(cap/3);if(idx>=v.ev.length)r.forEach(x=>delete x.gap);v.ev.splice(idx,0,...r)});
    if(b===0&&song.pickup)song.pickup=0;
    const nm={};Object.keys(song.marks).forEach(k=>{const x=+k;nm[x>=b&&x>0?x+1:x]=song.marks[k]});song.marks=nm;
  },true);toast('Leerer Takt eingefügt');
}
function deleteBar(b){
  const L=build.L;
  mutate(()=>{song.voices.forEach((v,vi)=>{const keep=[];v.ev.forEach((e,i)=>{if(L.evBar[vi][i]!==b)keep.push(e)});v.ev=keep});
    const nm={};Object.keys(song.marks).forEach(k=>{const x=+k;if(x===b)return;nm[x>b?x-1:x]=song.marks[k]});song.marks=nm;
    if(b===0&&song.pickup)song.pickup=0;sel=Math.min(sel,song.voices[cv].ev.length-1);selA=null},true);
  toast('Takt '+barNo(b)+' gelöscht');
}

/* ---------- Transponieren ---------- */
const IVN=['Prime','kleine Sekunde','große Sekunde','kleine Terz','große Terz','Quarte','Tritonus','Quinte','kleine Sexte','große Sexte','kleine Septime','große Septime','Oktave'];
const STEPMAP=[0,1,1,2,2,3,3,4,5,5,6,6,7];
function spellPc(m,preferFlat){const pc=((m%12)+12)%12,o=Math.floor(m/12)-1,W={0:'C',2:'D',4:'E',5:'F',7:'G',9:'A',11:'B'};
  if(W[pc])return{s:W[pc],o,a:0};if(preferFlat){const F={1:'D',3:'E',6:'G',8:'A',10:'B'};return{s:F[pc],o,a:-1}}const S={1:'C',3:'D',6:'F',8:'G',10:'A'};return{s:S[pc],o,a:1}}
function trNote(n,semi,ds,flat){const tot=midi(n)+semi;let si=STEPS.indexOf(n.s)+ds;const o=n.o+Math.floor(si/7);si=((si%7)+7)%7;const s=STEPS[si];const a=tot-(12*(o+1)+SEMI[s]);if(Math.abs(a)>2)return spellPc(tot,flat);return{s,o,a}}
function trKey(k,semi){const t=(KEYS.find(x=>x[0]===k)||KEYS[0]);const pc=((SEMI[t[0][0]]+(t[0][1]==='#'?1:t[0][1]==='b'?-1:0)+semi)%12+12)%12;
  const c=KEYS.filter(x=>((SEMI[x[0][0]]+(x[0][1]==='#'?1:x[0][1]==='b'?-1:0))%12+12)%12===pc).sort((a,b)=>Math.abs(a[1])-Math.abs(b[1]));return c.length?c[0][0]:k}
function trChord(c,semi,flat){return String(c).replace(/^([A-H])(#|b)?/,(m0,r,a)=>{let p={C:0,D:2,E:4,F:5,G:7,A:9,B:11,H:11}[r];if(r==='B'&&!a)p=10;if(a==='#')p++;if(a==='b')p--;const n=spellPc(p+semi+120,flat);let s=n.s==='B'?(n.a===-1?'B':'H'):n.s;if(n.s==='B'&&n.a===-1)return'B';return s+(n.a===1?'#':n.a===-1?'b':'')}).replace(/\/([A-H])(#|b)?$/,(m0,r,a)=>'/'+trChord(r+(a||''),semi,flat))}
function transpose(semi,range,withKey){
  if(!semi)return;
  mutate(()=>{
    let ds=Math.sign(semi)*STEPMAP[Math.abs(semi)];let newKey=song.key;
    if(range==='all'&&withKey){newKey=trKey(song.key,semi);const oi=STEPS.indexOf(song.key[0]),ni=STEPS.indexOf(newKey[0]);let d=((ni-oi)%7+7)%7;if(semi<0&&d>0)d-=7;if(Math.abs(semi)===12)d=7*Math.sign(semi);ds=d}
    const flat=keyN(newKey)<0;
    const evs=range==='sel'?rngEv():range==='voice'?song.voices[cv].ev:song.voices.flatMap(v=>v.ev);
    evs.forEach(e=>{if(!e.r)e.n=e.n.map(n=>trNote(n,semi,ds,flat));if(e.ch)e.ch=trChord(e.ch,semi,flat)});
    if(range==='all'&&withKey){song.key=newKey;Object.values(song.marks).forEach(m=>{if(m.key)m.key=trKey(m.key,semi)})}
  });renderForm();toast('Transponiert um '+(semi>0?'+':'')+semi+' Halbtöne');
}

/* ---------- Stimmen ---------- */
function moveVoice(d){const j=cv+d;if(j<0||j>=song.voices.length)return;mutate(()=>{const a=song.voices;[a[cv],a[j]]=[a[j],a[cv]];cv=j});renderAll()}
function splitLower(){
  const v=song.voices[cv];if(!v.ev.some(e=>!e.r&&e.n.length>1)){toast('Diese Stimme hat keine Akkorde zum Aufteilen');return}
  mutate(()=>{const nv=newVoice({name:(v.name||'Stimme')+' unten',clef:v.clef,instr:v.instr,grp:v.grp,ev:[]});
    v.ev.forEach(e=>{const ne=clone(e);delete ne.ch;delete ne.dyn;
      if(!e.r&&e.n.length>1){const sorted=[...e.n].sort((a,b)=>midi(a)-midi(b));ne.n=[sorted[0]];e.n=sorted.slice(1)}else{ne.r=true;ne.n=[];ne.t=false;delete ne.sl1;delete ne.sl2;delete ne.art}
      nv.ev.push(ne)});
    song.voices.splice(cv+1,0,nv)});renderAll();toast('Untere Töne in neue Stimme verschoben');
}
function mergeNext(){
  const a=song.voices[cv],b=song.voices[cv+1];if(!b){toast('Es gibt keine nächste Stimme');return}
  if(a.ev.length!==b.ev.length||a.ev.some((e,i)=>ticksOf(e)!==ticksOf(b.ev[i]))){toast('Zusammenführen geht nur bei gleichem Rhythmus');return}
  mutate(()=>{a.ev.forEach((e,i)=>{const f=b.ev[i];if(f.r)return;if(e.r){e.r=false;e.n=[]}f.n.forEach(n=>{if(!e.n.some(x=>midi(x)===midi(n)))e.n.push(n)})});song.voices.splice(cv+1,1)});renderAll();toast('Stimmen zusammengeführt');
}

/* ---------- Kopieren & Einfügen ---------- */
let clip=null;try{clip=JSON.parse(localStorage.getItem('notenpult.clip')||'null')}catch(e){}
function copySel(silent){
  const R=rng();if(!R.length){toast('Erst Noten auswählen: anklicken, mit Umschalt + Klick erweitern');return false}
  const v=song.voices[cv],sl=slots(v),vtk=v.verses.map(syllables);
  clip={ev:R.map(i=>clone(v.ev[i])),ly:R.map(i=>{const k=sl.indexOf(i);return vtk.map(tk=>k>=0&&k<tk.length&&tk[k]!=='*'?tk[k]:null)})};
  try{localStorage.setItem('notenpult.clip',JSON.stringify(clip))}catch(e){}
  if(!silent)toast(R.length+(R.length>1?' Noten':' Note')+' kopiert');return true;
}
function pasteClip(after){
  if(!clip||!clip.ev||!clip.ev.length){toast('Nichts zum Einfügen – erst Noten kopieren');return}
  if(after==null){collapse();after=sel}
  const v=song.voices[cv],cl=clip.ev.map(e=>clone(e));
  cl.forEach((e,k)=>{const l=clip.ly&&clip.ly[k];if(l)pendLy.set(e,Array.isArray(l)?l.map(x=>x||'*'):[l])});
  mutate(()=>{v.ev.splice(after+1,0,...cl);selA=after+1;sel=after+cl.length;editSel=true},true);
  toast(cl.length+(cl.length>1?' Noten':' Note')+' eingefügt – mit ↑ ↓ verschieben');
}
function cutSel(){if(copySel(true)){toast(clip.ev.length+(clip.ev.length>1?' Noten':' Note')+' ausgeschnitten');del()}}
function dupSel(){const R=rng();if(!R.length){toast('Erst Noten auswählen');return}if(copySel(true))pasteClip(R[R.length-1])}

/* ---------- Leiste ---------- */
function noteIcon(d){
  const filled=d<=8,stem=d<=16,fl=d===4?1:d===2?2:d===1?3:0;
  let s='<svg viewBox="0 0 24 32" width="20" height="28" aria-hidden="true"><ellipse cx="9" cy="25" rx="5.6" ry="4" transform="rotate(-22 9 25)" fill="'+(filled?'currentColor':'none')+'" stroke="currentColor" stroke-width="1.8"/>';
  if(stem)s+='<path d="M14.2 23.5V3" stroke="currentColor" stroke-width="1.8"/>';
  for(let k=0;k<fl;k++)s+='<path d="M14.2 '+(3+k*5.5)+'c1 4 7 5 5 11" fill="none" stroke="currentColor" stroke-width="1.8"/>';
  return s+'</svg>';
}
$('durs').innerHTML=DURS.map(d=>'<button class="ib" data-d="'+d[0]+'" title="'+d[1]+' ('+d[2]+')">'+noteIcon(d[0])+'</button>').join('');
$('durs').onclick=e=>{const b=e.target.closest('[data-d]');if(b)setDur(+b.dataset.d)};
$('bDot').onclick=toggleDot;$('bRest').onclick=rest;$('bTie').onclick=tie;
$('bChord').onclick=()=>{chord=!chord;renderStat()};
document.querySelectorAll('[data-acc]').forEach(b=>b.onclick=()=>setAcc(+b.dataset.acc));
document.querySelectorAll('[data-art]').forEach(b=>b.onclick=()=>toggleArt(b.dataset.art));
$('bUp').onclick=()=>stepMove(1);$('bDown').onclick=()=>stepMove(-1);$('bOU').onclick=()=>octMove(1);$('bOD').onclick=()=>octMove(-1);
$('bCopy').onclick=()=>copySel();$('bCut').onclick=cutSel;$('bPaste').onclick=()=>pasteClip();$('bDup').onclick=dupSel;
$('bPrev').onclick=()=>nav(-1);$('bNext').onclick=()=>nav(1);$('bDel').onclick=del;$('bUndo').onclick=doUndo;$('bRedo').onclick=doRedo;
$('bDyn').onchange=()=>{const v=$('bDyn').value;if(v)setDyn(v);renderStat()};
$('bCresc').onclick=()=>hairpin('<');$('bDim').onclick=()=>hairpin('>');$('bSlur').onclick=slur;$('bTrip').onclick=triplet;
$('vtabs').onclick=e=>{const b=e.target.closest('[data-v]');if(!b)return;lyEnd();cv=+b.dataset.v;sel=song.voices[cv].ev.length-1;editSel=false;selA=null;curVerse=0;
  const oc=CLEFOCT[song.voices[cv].clef]||4;kOct=oc===3?3:4;buildPiano();renderTabs();renderForm();markSel();renderStat();renderBarForm()};

/* ---------- Formulare ---------- */
$('fMeter').innerHTML=METERS.map(m=>'<option>'+m+'</option>').join('');
$('bMeter').innerHTML='<option value="">unverändert</option>'+METERS.map(m=>'<option>'+m+'</option>').join('');
$('fKey').innerHTML=KEYS.map(k=>'<option value="'+k[0]+'">'+k[2]+'</option>').join('');
$('bKey').innerHTML='<option value="">unverändert</option>'+KEYS.map(k=>'<option value="'+k[0]+'">'+k[2]+'</option>').join('');
$('fPick').innerHTML=PICKS.map(p=>'<option value="'+p[0]+'">'+p[1]+'</option>').join('');
$('fPer').innerHTML='<option value="0">automatisch</option>'+[1,2,3,4,5,6,8].map(n=>'<option value="'+n+'">'+n+'</option>').join('');
$('vInst').innerHTML=INSTR.map(i=>'<option value="'+i[0]+'">'+i[1]+'</option>').join('');
$('trInt').innerHTML=[...Array(25)].map((_,k)=>{const s=k-12;return'<option value="'+s+'"'+(s===0?' selected':'')+'>'+(s>0?'+':s<0?'−':'±')+Math.abs(s)+' – '+(s===0?'keine Änderung':IVN[Math.abs(s)]+(s>0?' höher':' tiefer'))+'</option>'}).join('');
let typing=null;
function field(id,fn,ev){$(id).addEventListener(ev||'change',()=>{if(ev==='input'){if(!typing){undo.push(JSON.stringify(song));redo=[]}clearTimeout(typing);typing=setTimeout(()=>typing=null,1200);fn($(id).value);changed()}else mutate(()=>fn($(id).value))})}
field('title',x=>song.title=x,'input');field('fSub',x=>song.sub=x,'input');field('fComp',x=>song.comp=x,'input');field('fFoot',x=>song.foot=x,'input');
field('fMeter',x=>song.meter=x);field('fKey',x=>song.key=x);field('fPick',x=>song.pickup=+x);field('fPer',x=>song.perLine=+x);
field('fNum',x=>song.lay.num=x);field('fLyrSz',x=>song.lay.lyr=+x);field('fChSz',x=>song.lay.ch=+x);field('fScale',x=>song.lay.scale=+x);field('fLand',x=>song.lay.land=x==='1');
$('fChordPlay').onchange=()=>{song.chordPlay=$('fChordPlay').checked;saveSoon()};
field('fTempo',x=>song.tempo=Math.max(20,Math.min(300,+x||100)));
field('vInst',x=>{song.voices[cv].instr=x;loadInst(x).then(()=>beep([60,64,67],x)).catch(e=>toast('Klang „'+x+'“ konnte nicht geladen werden ('+((e&&e.message)||'?')+')'))});
field('vName',x=>{song.voices[cv].name=x;renderTabs();renderMixer()},'input');field('vClef',x=>song.voices[cv].clef=x);
field('vGrp',x=>song.voices[cv].grp=x);field('vJoin',x=>song.voices[cv].join=x==='1');
field('vLyr',x=>song.voices[cv].verses[curVerse]=x,'input');
$('vVerse').onchange=()=>{curVerse=+$('vVerse').value;$('vLyr').value=song.voices[cv].verses[curVerse]||''};
$('vVerseAdd').onclick=()=>{const v=song.voices[cv];if(v.verses.length>=6){toast('Höchstens 6 Strophen');return}mutate(()=>v.verses.push(''));curVerse=v.verses.length-1;renderForm();toast('Strophe '+(curVerse+1)+' angelegt – mit „Text“ direkt unter die Noten schreiben')};
$('vVerseDel').onclick=()=>{const v=song.voices[cv];if(v.verses.length<2)return;ask('Strophe löschen?','Strophe '+(curVerse+1)+' der Stimme „'+(v.name||'Stimme')+'“ wird entfernt.','Löschen',()=>{mutate(()=>v.verses.splice(curVerse,1));curVerse=0;renderForm()})};
$('vAdd').onclick=()=>{if(song.voices.length>=10){toast('Höchstens 10 Stimmen');return}mutate(()=>{song.voices.push(newVoice({name:'Stimme '+(song.voices.length+1)}));cv=song.voices.length-1;sel=-1});renderAll()};
$('vDel').onclick=()=>{if(song.voices.length<2)return;const v=song.voices[cv];ask('Stimme entfernen?','„'+(v.name||'Stimme')+'“ mit '+v.ev.length+' Noten wird entfernt. Mit Rückgängig holst du sie zurück.','Entfernen',()=>{mutate(()=>{song.voices.splice(cv,1);cv=0;sel=song.voices[0].ev.length-1});renderAll()})};
$('vUpB').onclick=()=>moveVoice(-1);$('vDnB').onclick=()=>moveVoice(1);$('vSplit').onclick=splitLower;$('vMerge').onclick=mergeNext;
document.querySelectorAll('.tabs button').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tabs button').forEach(x=>{x.classList.toggle('on',x===b);$(x.dataset.tab).hidden=x!==b})});
// Takt-Reiter
const barSet=(k,val)=>{const b=curBar();if(b==null)return;mutate(()=>setMark(b,k,val))};
$('bRs').onchange=()=>barSet('rs',$('bRs').checked);$('bRe').onchange=()=>barSet('re',$('bRe').checked);
$('bVol').onchange=()=>barSet('vol',$('bVol').value?+$('bVol').value:'');
$('bReh').addEventListener('change',()=>barSet('reh',clean($('bReh').value).replace(/[\[\]]/g,'').slice(0,4)));
$('bKey').onchange=()=>barSet('key',$('bKey').value);$('bMeter').onchange=()=>barSet('meter',$('bMeter').value);
$('bBrk').onchange=()=>barSet('brk',$('bBrk').checked);$('bPg').onchange=()=>barSet('pg',$('bPg').checked);
$('bInsB').onclick=()=>{const b=curBar();if(b!=null)insertBar(b)};$('bInsA').onclick=()=>{const b=curBar();if(b!=null)insertBar(b+1)};
$('bDelBar').onclick=()=>{const b=curBar();if(b==null)return;ask('Takt '+barNo(b)+' löschen?','Alle Noten dieses Takts werden in allen Stimmen gelöscht. Mit Rückgängig holst du sie zurück.','Löschen',()=>deleteBar(b))};
// Transponieren
$('bTransp').onclick=()=>openTransp();
function openTransp(){$('trRange').value=rng().length>1?'sel':'all';$('ovTransp').classList.add('on')}
$('trGo').onclick=()=>{const s=+$('trInt').value,r=$('trRange').value;close();if(r==='sel'&&!rng().length){toast('Keine Noten markiert');return}transpose(s,r,$('trKey').checked)};
$('bAbc').onclick=async()=>{try{await navigator.clipboard.writeText(makeABC(song,{perLine:song.perLine||4}).abc);toast('ABC-Text kopiert')}catch(e){toast('Kopieren nicht erlaubt')}};

/* ---------- Üben ---------- */
function renderPrac(){
  $('pFac').value=Math.round(prac.factor*100);$('pFacV').textContent=Math.round(prac.factor*100)+' % = '+Math.round(song.tempo*prac.factor)+' Viertel/min';
  $('pMetro').checked=!!prac.metro;$('pCount').checked=!!prac.countIn;$('pMetroV').value=Math.round(prac.metroVol*100);
  $('pLoop').checked=!!prac.loop;$('pFrom').value=prac.from;$('pTo').value=prac.to;
  $('pHq').value=prac.hq?'1':'0';$('pHall').value=Math.round(prac.hall*100);$('pHallV').textContent=Math.round(prac.hall*100)+' %';$('pHall').disabled=!prac.hq;
  $('pHqInfo').textContent=prac.hq?(SF.syn?'GeneralUser GS geladen.':SF.err?'Konnte nicht geladen werden – einfacher Klang aktiv.':'Wird beim ersten Abspielen geladen (ca. 30 MB).'):'Einfache Klänge: lädt schneller, klingt flacher.';
  $('pMaster').value=Math.round(prac.master*100);$('pMasterV').textContent=Math.round(prac.master*100)+' %';
}
function renderMixer(){
  $('mixer').innerHTML=song.voices.map((v,i)=>'<span>'+esc(v.name||('Stimme '+(i+1)))+'</span><input type="range" min="0" max="150" value="'+Math.round((v.vol==null?1:v.vol)*100)+'" data-mv="'+i+'" title="Lautstärke"><button class="ib m'+(v.mute?' on':'')+'" data-mm="'+i+'" title="Stumm">M</button><button class="ib'+(v.solo?' on':'')+'" data-ms="'+i+'" title="Solo">S</button>'+(window.NP_SINGER?'<select data-mi="'+i+'" title="Instrument">'+INSTR.map(x=>'<option value="'+esc(x[0])+'"'+(x[0]===instOf(v)?' selected':'')+'>'+esc(x[1])+'</option>').join('')+'</select>':'')).join('');
}
$('mixer').addEventListener('change',e=>{const r=e.target.closest('[data-mi]');if(!r)return;const x=r.value;song.voices[+r.dataset.mi].instr=x;if(typeof hq==='function'&&!hq())loadInst(x).catch(()=>toast('Klang „'+x+'“ konnte nicht geladen werden'));updateMix();saveSoon()});
$('mixer').addEventListener('input',e=>{const r=e.target.closest('[data-mv]');if(!r)return;song.voices[+r.dataset.mv].vol=+r.value/100;updateMix();saveSoon()});
$('mixer').addEventListener('click',e=>{const m=e.target.closest('[data-mm]'),s=e.target.closest('[data-ms]');
  if(m){const v=song.voices[+m.dataset.mm];v.mute=!v.mute}if(s){const v=song.voices[+s.dataset.ms];v.solo=!v.solo}
  if(m||s){renderMixer();updateMix();saveSoon()}});
/* ---------- Zoom: Zwei-Finger-Geste im Notenblatt, Knöpfe im Vollbild, Regler unter Üben → Anzeige ---------- */
function showZoom(){const p=Math.round(zoomF*100);if($('pZoom')){$('pZoom').value=p;$('pZoomV').textContent=p+' %'}}
function setZoom(z,keep){z=Math.max(0.5,Math.min(3,Math.round(z*100)/100));if(z===zoomF)return;const pap=scoreEl.parentElement,r=z/zoomF,st=pap.scrollTop,sl=pap.scrollLeft;
  zoomF=z;try{localStorage.setItem('notenpult.zoom',String(z))}catch(e){}showZoom();render();if(keep!==false){pap.scrollTop=st*r;pap.scrollLeft=sl*r}}
$('pZoom').oninput=()=>{const p=+$('pZoom').value;$('pZoomV').textContent=p+' %'};
$('pZoom').onchange=()=>setZoom(+$('pZoom').value/100);
showZoom();
(()=>{const pap=scoreEl.parentElement;let d0=0,z0=1,mid=null;
  const dist=t=>Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY);
  pap.addEventListener('touchstart',e=>{if(e.touches.length===2){d0=dist(e.touches);z0=zoomF;const r=scoreEl.getBoundingClientRect();
    mid=[((e.touches[0].clientX+e.touches[1].clientX)/2-r.left),((e.touches[0].clientY+e.touches[1].clientY)/2-r.top)];scoreEl.style.transformOrigin=mid[0]+'px '+mid[1]+'px'}},{passive:true});
  pap.addEventListener('touchmove',e=>{if(e.touches.length===2&&d0){e.preventDefault();const k=Math.max(0.5/z0,Math.min(3/z0,dist(e.touches)/d0));scoreEl.style.transform='scale('+k+')'}},{passive:false});
  const end=e=>{if(!d0||e.touches.length>=2)return;const m=/scale\(([\d.]+)\)/.exec(scoreEl.style.transform||'');scoreEl.style.transform='';const k=m?+m[1]:1;d0=0;if(Math.abs(k-1)>0.04)setZoom(z0*k)};
  pap.addEventListener('touchend',end);pap.addEventListener('touchcancel',end);
})();
$('pPer').value=String(viewPer);$('pPer').onchange=()=>{viewPer=+$('pPer').value||0;try{localStorage.setItem('notenpult.viewPer',String(viewPer))}catch(e){}render()};
$('pFac').oninput=()=>{prac.factor=+$('pFac').value/100;savePrac();renderPrac()};
$('pMetro').onchange=()=>{prac.metro=$('pMetro').checked;savePrac()};$('pCount').onchange=()=>{prac.countIn=$('pCount').checked;savePrac()};
$('pMetroV').oninput=()=>setMetroVol(+$('pMetroV').value/100);
$('pHq').onchange=()=>{prac.hq=$('pHq').value==='1';SF.err=null;savePrac();if(playing)stop();if(prac.hq)sfInit().then(renderPrac,()=>renderPrac()).catch(()=>{});renderPrac()};
$('pHall').oninput=()=>{setHall(+$('pHall').value/100);$('pHallV').textContent=$('pHall').value+' %'};
$('pLoop').onchange=()=>{prac.loop=$('pLoop').checked;savePrac()};
$('pFrom').onchange=()=>{prac.from=Math.max(0,+$('pFrom').value||1);if(prac.to<prac.from)prac.to=prac.from;savePrac();renderPrac()};
$('pTo').onchange=()=>{prac.to=Math.max(prac.from,+$('pTo').value||prac.from);savePrac();renderPrac()};
$('pMaster').oninput=()=>{setMaster(+$('pMaster').value/100);$('pMasterV').textContent=$('pMaster').value+' %'};
function loopFromSel(){const R=rng();if(!R.length){toast('Erst Noten markieren');return}const L=build.L;prac.from=barNo(L.evBar[cv][R[0]]);prac.to=barNo(L.evBar[cv][R[R.length-1]]);prac.loop=true;savePrac();renderPrac();toast('Schleife Takt '+prac.from+'–'+prac.to+' – Abspielen startet sie')}
$('pLoopSel').onclick=loopFromSel;
function setPlayUI(st){if(typeof mediaState==='function')mediaState(st);const on=st==='play';$('bPlay').classList.toggle('on',on||st==='load');$('playTx').textContent=st==='load'?'Lädt …':on?'Pause':st==='pause'?'Weiter':'Abspielen';$('playIco').innerHTML=on?'<rect x="5" y="4" width="5" height="16"/><rect x="14" y="4" width="5" height="16"/>':'<path d="M6 4l15 8-15 8z"/>';$('bStop').classList.toggle('dim',!(on||st==='pause'));const fp=$('fPlay');if(fp){fp.textContent=on?'❚❚':st==='load'?'…':'▶';fp.classList.toggle('on',on)}}
$('bPlay').onclick=()=>{if(rec)recStop();else togglePlay()};
$('bStop').onclick=()=>{if(rec)recStop();else stopAll()};

/* ---------- Tastatur ---------- */
document.addEventListener('keydown',onKey);
function onKey(e){
  if(e.target.closest('input,textarea,select')||document.querySelector('.ov.on'))return;
  const k=e.key,ctl=e.ctrlKey||e.metaKey;
  if(ctl&&(k==='z'||k==='Z')){e.preventDefault();e.shiftKey?doRedo():doUndo();return}
  if(ctl&&(k==='y'||k==='Y')){e.preventDefault();doRedo();return}
  if(ctl&&(k==='l'||k==='L')){e.preventDefault();lyrStart('ly');return}
  if(ctl&&(k==='k'||k==='K')){e.preventDefault();lyrStart('ch');return}
  if(ctl&&k==='3'){e.preventDefault();triplet();return}
  if(ctl&&(k==='c'||k==='C')){e.preventDefault();copySel();return}
  if(ctl&&(k==='x'||k==='X')){e.preventDefault();cutSel();return}
  if(ctl&&(k==='v'||k==='V')){e.preventDefault();pasteClip();return}
  if(ctl&&(k==='d'||k==='D')){e.preventDefault();dupSel();return}
  if(k==='ArrowUp'){e.preventDefault();ctl?octMove(1):stepMove(1);return}
  if(k==='ArrowDown'){e.preventDefault();ctl?octMove(-1):stepMove(-1);return}
  if(ctl||e.altKey)return;
  const u=k.toUpperCase();
  // Noten werden nicht über die Computertastatur gesetzt (nur MiniLab, Klaviatur auf dem Bildschirm)
  const dm={'7':32,'6':16,'5':8,'4':4,'3':2,'2':1};
  if(dm[k]){setDur(dm[k]);return}
  // Pausen nur über Pads bzw. Pausen-Knopf, nicht über die Taste 0
  if(k==='.'){toggleDot();return}
  if(k==='#'||k==='+'){setAcc(1);return}
  if(k==='-'){setAcc(-1);return}
  if(k==='='){setAcc(0);return}
  if(u==='T'){tie();return}
  if(u==='S'){slur();return}
  if(u==='R'){rec?recStop():recStart();return}
  if(u==='M'){setJam(!jamOn());return}
  if(k==='ArrowLeft'){e.preventDefault();nav(-1,e.shiftKey);return}
  if(k==='ArrowRight'){e.preventDefault();nav(1,e.shiftKey);return}
  if(k==='Backspace'||k==='Delete'){e.preventDefault();del();return}
  if(k===' '){e.preventDefault();if(rec)recStop();else togglePlay();return}
  if(k==='Escape'&&(playing||paused)&&!rec){stopAll();return}
  if(k==='Escape'){selA=null;editSel=false;markSel();renderStat();renderPianoOn()}
}

/* ---------- Speichern ---------- */
let db=null,coll=null,saveT=null,writing={},again={};const files=new Map();
function setCloud(t){$('cloud').textContent=t}
function saveLocal(){try{localStorage.setItem(LS,JSON.stringify(isApp?{current:store.current}:store))}catch(e){}}
function saveSoon(){store.songs[song.id]=song;store.current=song.id;clearTimeout(saveT);saveT=setTimeout(()=>{saveLocal();if(isApp)appSave(song);else{push(song);if(window.OD)OD.save(song)}},800)}
async function appSave(s){
  try{const want=safeName(s.title)+'.notenpult';let name=files.get(s.id);
    if(name!==want){let cand=want,n=2;const taken=()=>[...files.entries()].some(([id,f])=>id!==s.id&&f.toLowerCase()===cand.toLowerCase());while(taken())cand=safeName(s.title)+' ('+(n++)+').notenpult';
      await npfs.write(cand,JSON.stringify(s));if(name&&name!==cand)await npfs.remove(name);files.set(s.id,cand)}
    else await npfs.write(name,JSON.stringify(s));
    setCloud('Gespeichert · '+files.get(s.id))}catch(e){setCloud('Speichern fehlgeschlagen: '+e.message)}
}
async function appLoad(){
  const list=await npfs.list();files.clear();const songs={};
  for(const f of list){if(!/\.notenpult$/i.test(f.name))continue;try{const s=migrate(JSON.parse(await npfs.read(f.name)));if(s&&!songs[s.id]){songs[s.id]=s;files.set(s.id,f.name)}else if(s){s.id=uid();songs[s.id]=s;files.set(s.id,f.name)}}catch(e){}}
  return songs;
}
async function push(s){
  if(!coll)return;if(writing[s.id]){again[s.id]=true;return}
  writing[s.id]=true;setCloud('Speichert …');
  try{await coll.doc(s.id).set({title:s.title||'',updated:s.updated,json:JSON.stringify(s)});setCloud('Gespeichert · PC & Handy')}
  catch(e){setCloud(e&&e.code==='quota_exceeded'?'Cloud-Speicher voll':'Nur auf diesem Gerät gespeichert')}
  writing[s.id]=false;if(again[s.id]){again[s.id]=false;push(store.songs[s.id]||s)}
}
async function pull(){
  if(!coll)return false;
  const snap=await Promise.race([coll.get(),new Promise((_,r)=>setTimeout(()=>r(new Error('timeout')),10000))]);
  let changedCur=false;
  snap.docs.forEach(d=>{const x=d.data();if(!x||typeof x.json!=='string')return;let s;try{s=migrate(JSON.parse(x.json))}catch(e){return}
    if(!s)return;const loc=store.songs[s.id];if(!loc||(+s.updated||0)>(+loc.updated||0)){store.songs[s.id]=s;if(s.id===song.id)changedCur=true}});
  const remote=new Set(snap.docs.map(d=>d.id));Object.values(store.songs).forEach(s=>{if(!remote.has(s.id))push(s)});
  saveLocal();if(changedCur&&!undo.length){song=store.songs[song.id];fixSel();renderAll()}
  return true;
}

/* ---------- Stücke-Dialog ---------- */
function listSongs(){
  const arr=Object.values(store.songs).sort((a,b)=>(b.updated||0)-(a.updated||0));
  $('songList').innerHTML=arr.map(s=>{const n=s.voices.reduce((a,v)=>a+v.ev.length,0);const dt=new Date(s.updated||0);
    return'<div class="song'+(s.id===song.id?' cur':'')+'"><div class="n"><b>'+(window.OD&&OD.has(s.id)?'☁ ':'')+esc(s.title||'Ohne Titel')+'</b><span>'+n+' Noten · '+dt.toLocaleDateString('de-DE')+' '+dt.toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})+'</span></div>'+
    '<button class="btn" data-open="'+esc(s.id)+'">Öffnen</button><button class="btn" data-dup="'+esc(s.id)+'" title="Kopie anlegen">Kopie</button><button class="btn dan" data-del="'+esc(s.id)+'" title="Löschen">✕</button></div>'}).join('');
}
function openSong(id){stop();song=store.songs[id];store.current=id;cv=0;sel=song.voices[0].ev.length-1;editSel=false;selA=null;undo=[];redo=[];curVerse=0;saveLocal();renderAll();close()}
function close(){document.querySelectorAll('.ov').forEach(o=>o.classList.remove('on'))}
function addSong(s,openIt){store.songs[s.id]=s;if(openIt)openSong(s.id);saveSoon()}
$('bSongs').onclick=async()=>{
  if(isApp){$('folderBox').hidden=false;$('folderPath').textContent='Ordner: '+(await npfs.getDir())}
  listSongs();$('ovSongs').classList.add('on');
  if(isApp){try{const fresh=await appLoad();Object.assign(store.songs,fresh);listSongs()}catch(e){}}else{try{if(await pull())listSongs()}catch(e){}if(window.OD)OD.onSongs().then(c=>{if(c)listSongs()})}
};
$('ovSongs').onclick=e=>{
  if(e.target===$('ovSongs')||e.target.closest('[data-close]'))return close();
  const t=e.target.closest('[data-tpl]');if(t){addSong(tpl(t.dataset.tpl),true);return}
  const o=e.target.closest('[data-open]');if(o)return openSong(o.dataset.open);
  const d=e.target.closest('[data-dup]');if(d){const s=clone(store.songs[d.dataset.dup]);s.id=uid();s.title=(s.title||'Stück')+' (Kopie)';s.updated=Date.now();store.songs[s.id]=s;isApp?appSave(s):(saveLocal(),push(s),window.OD&&OD.save(s));listSongs();return}
  const x=e.target.closest('[data-del]');if(x){const s=store.songs[x.dataset.del];
    ask('Stück löschen?','„'+(s.title||'Ohne Titel')+'“ wird '+(isApp?'in den Papierkorb verschoben.':window.OD&&OD.has(s.id)?'im OneDrive-Ordner gelöscht (OneDrive-Papierkorb) – auch für alle, die den Ordner nutzen.':'auf allen Geräten gelöscht.'),'Löschen',async()=>{
      delete store.songs[s.id];
      if(isApp){const f=files.get(s.id);if(f){try{await npfs.trash(f)}catch(e){}files.delete(s.id)}}else{if(window.OD&&OD.has(s.id))await OD.remove(s.id);saveLocal();if(coll){try{await coll.doc(s.id).delete()}catch(e){}}}
      if(s.id===song.id){const rest=Object.values(store.songs);const n=rest.length?rest.sort((a,b)=>b.updated-a.updated)[0]:tpl('melody');store.songs[n.id]=n;openSong(n.id);saveSoon()}
      listSongs();$('ovSongs').classList.add('on')})}
};
async function importFile(f){
  try{const s=await readScoreFile(f);const np=/\.(notenpult|json)(\.txt)?$/i.test(f.name)&&s.id;
    /* Notenpult-Datei vom PC: gleiches Stück wird ersetzt statt doppelt angelegt */
    if(np&&window.NP_PWA){const had=!!store.songs[s.id];s.updated=Math.max(+s.updated||0,Date.now());addSong(s,true);toast((had?'Aktualisiert: ':'Geöffnet: ')+(s.title||'Stück'));return}
    s.id=uid();s.updated=Date.now();if(!s.title||s.title==='Import')s.title=f.name.replace(/(\.notenpult)?\.[^.]+$/,'');addSong(s,true);
    toast('Importiert: '+(s.title||'Stück')+' – '+s.voices.length+' Stimme(n)')}catch(x){toast('Import fehlgeschlagen: '+(x.message||x))}}
$('fImport').onchange=async e=>{const fs=[...e.target.files];e.target.value='';for(const f of fs)await importFile(f)};
if(window.NP_PWA){$('fImport').removeAttribute('accept');$('fImport').multiple=true}
/* ---------- QR-Code: Notenpult aufs Handy ---------- */
function showQR(){showQRFor(window.NP_URL)}
let qrLink='';
function showQRFor(url,title,text){qrLink=url;$('qrT').textContent=title||'Hardchor-Notenpult aufs Handy';$('qrP').hidden=!text;$('qrP').textContent=text||'';$('qrHow').hidden=!!title;try{const q=qrcode(0,'M');q.addData(url);q.make();$('qrBox').innerHTML=q.createSvgTag({cellSize:6,margin:2,scalable:true});const sv=$('qrBox').querySelector('svg');if(sv){sv.style.width='240px';sv.style.height='240px'}}catch(e){$('qrBox').textContent='QR-Code nicht verfügbar'}
  $('qrUrl').textContent=url;close();$('ovQR').classList.add('on')}
$('bQR').onclick=showQR;
$('bQRS').onclick=()=>showQRFor(window.NP_BASE+'singer/','Singer-Version','Für die Sängerinnen und Sänger: Noten ansehen und anhören, Stimmen stumm schalten, Instrumente wählen – ohne Bearbeiten. Scannen, in Chrome öffnen, ⋮ → „App installieren“. Lieder kommen per WhatsApp: Datei antippen → Teilen → „Hardchor Singer“.');
$('qrCopy').onclick=async()=>{try{await navigator.clipboard.writeText(qrLink);toast('Link kopiert')}catch(e){toast(qrLink)}};
$('fChoose').onclick=async()=>{const d=await npfs.pickDir();if(!d)return;$('folderPath').textContent='Ordner: '+d;const fresh=await appLoad();
  if(!Object.keys(fresh).length){for(const s of Object.values(store.songs))await appSave(s);Object.assign(fresh,store.songs)}
  store.songs=fresh;if(!store.songs[song.id])addSong(song,false);listSongs()};
$('fShow').onclick=()=>npfs.showDir();
let askFn=null;
function ask(t,p,yes,fn){$('askT').textContent=t;$('askP').textContent=p;$('askYes').textContent=yes;askFn=fn;close();$('ovAsk').classList.add('on')}
$('askNo').onclick=()=>{askFn=null;close()};$('askYes').onclick=()=>{const f=askFn;askFn=null;close();if(f)f()};
document.querySelectorAll('.ov').forEach(o=>o.addEventListener('click',e=>{if(e.target===o||e.target.closest('[data-close]'))close()}));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.querySelector('.ov.on'))close()});
$('bHelp').onclick=()=>$('ovHelp').classList.add('on');

/* ---------- Export-Dialog ---------- */
$('bExport').onclick=()=>{const pl=partList();$('exPart').innerHTML='<option value="all">alle Stimmen (ZIP)</option>'+pl.map((p,i)=>'<option value="'+i+'">'+esc(p.name)+'</option>').join('');$('exProg').hidden=true;$('ovExport').classList.add('on')};
function prog(f){$('exProg').hidden=false;$('exProg').firstElementChild.style.width=Math.round(f*100)+'%'}
/* Export erzeugt eine Liste von Dateien; „Exportieren“ speichert (mehrere als ZIP), „Per WhatsApp“ übergibt sie an WhatsApp */
async function exFiles(wa){
  const kind=document.querySelector('input[name=ex]:checked').value;const T=safeName(song.title);const out=[];
  if(kind==='pdf'){prog(.3);const pdf=await makeScorePdf();prog(1);out.push({name:T+'.pdf',data:pdf.output('arraybuffer')})}
  else if(kind==='parts'){const pl=partList(),w=$('exPart').value;
    if(w==='all'){for(let i=0;i<pl.length;i++){prog(i/pl.length);const pdf=await makePartPdf(i);out.push({name:T+' – '+safeName(pl[i].name)+'.pdf',data:pdf.output('arraybuffer')})}prog(1);out.zip=T+' – Einzelstimmen.zip'}
    else{const pdf=await makePartPdf(+w);out.push({name:T+' – '+safeName(pl[+w].name)+'.pdf',data:pdf.output('arraybuffer')})}}
  else if(kind==='mxl'){out.push({name:T+'.musicxml',data:exportMusicXML()})}
  else if(kind==='mid'){out.push({name:T+'.mid',data:exportMidi()})}
  else if(kind==='mp3'){
    const ci=$('exCount').checked,fac=$('exSlow').checked?prac.factor:1;const jobs=[{n:'Alle Stimmen',f:null}].concat(song.voices.map((v,i)=>({n:v.name||('Stimme '+(i+1)),f:i})));
    for(let k=0;k<jobs.length;k++){const j=jobs[k];toast('Erzeuge '+j.n+' …');const buf=await renderAudio({focus:j.f,countIn:ci,factor:fac});
      const mp3=await encodeMp3(buf,p=>prog((k+p)/jobs.length));out.push({name:T+' – '+safeName(j.n)+'.mp3',data:mp3})}
    prog(1);out.zip=T+' – Übedateien.zip'}
  else if(kind==='json'){out.push({name:T+((isApp||window.NP_PWA||wa)?'.notenpult':'.json'),data:JSON.stringify(song)})}
  return out;
}
async function exRun(wa){
  $('exGo').disabled=$('exWa').disabled=true;
  try{const fs=await exFiles(wa);
    if(wa){close();await waSend(fs)}
    else if(fs.length>1&&fs.zip){const z=new JSZip();fs.forEach(f=>z.file(f.name,f.data));await saveOut(fs.zip,await z.generateAsync({type:'blob'}));close()}
    else{await saveOut(fs[0].name,fs[0].data);close()}
  }catch(e){toast('Export fehlgeschlagen: '+(e.message||e))}
  $('exGo').disabled=$('exWa').disabled=false;
}
$('exGo').onclick=()=>exRun(false);
$('exWa').onclick=()=>exRun(true);
const toU8=async d=>d instanceof Blob?new Uint8Array(await d.arrayBuffer()):d instanceof ArrayBuffer?new Uint8Array(d):d instanceof Uint8Array?d:(typeof d==='string'?d:new Uint8Array(d));
async function waSend(fs){
  if(isApp&&npfs.waShare){
    const r=await npfs.waShare(await Promise.all(fs.map(async f=>({name:f.name,data:await toU8(f.data)}))));
    if(r&&r.ok){ask('In WhatsApp einfügen',(fs.length>1?fs.length+' Dateien liegen':'Die Datei liegt')+' in der Zwischenablage'+(r.wa?' und WhatsApp wird geöffnet':'')+'. Wähle dort den Chat (z. B. die Chorgruppe), klicke ins Nachrichtenfeld und drücke Strg+V – dann Senden.'+(r.wa?'':' (WhatsApp Desktop wurde nicht gefunden – der Ordner mit der Datei wurde geöffnet; du kannst sie auch hineinziehen.)'),'OK',()=>{})}
    else toast('Übergabe an WhatsApp fehlgeschlagen'+(r&&r.err?': '+r.err:''));
    return}
  /* Handy: Teilen-Menü von Android */
  const mk=(f,txt)=>{const ext=f.name.split('.').pop().toLowerCase();const type=txt?'text/plain':(MIME[ext]||'application/octet-stream');
    return new File([f.data instanceof Blob?f.data:new Blob([f.data])],txt?f.name+'.txt':f.name,{type})};
  let files=fs.map(f=>mk(f,false));
  if(!(navigator.canShare&&navigator.canShare({files}))){files=fs.map(f=>mk(f,/\.notenpult$/i.test(f.name)))}
  if(!(navigator.share&&navigator.canShare&&navigator.canShare({files}))){toast('Teilen wird hier nicht unterstützt – Datei wird gespeichert');for(const f of fs)await saveOut(f.name,f.data);return}
  const go=async()=>{try{await navigator.share({files,title:song.title||'Noten'})}catch(e){if(e&&e.name!=='AbortError')toast('Teilen fehlgeschlagen')}};
  try{await navigator.share({files,title:song.title||'Noten'})}
  catch(e){if(e&&e.name==='NotAllowedError')ask('Bereit zum Senden',(files.length>1?files.length+' Dateien sind':'Die Datei ist')+' fertig. Tippe auf „Teilen“ und wähle WhatsApp.','Teilen',go);else if(e&&e.name!=='AbortError')toast('Teilen fehlgeschlagen')}
}

/* ---------- Rechtsklick ---------- */
function hitNote(x,y){
  if(!build)return null;let best=null;
  build.L.evToks.forEach((arr,v)=>arr.forEach((_,i)=>{elsOf(v,i).forEach(el=>{if(!el.getBoundingClientRect)return;const r=el.getBoundingClientRect();if(!r.width&&!r.height)return;
    const dx=Math.max(r.left-x,0,x-r.right),dy=Math.max(r.top-y,0,y-r.bottom),d=Math.hypot(dx,dy);if(!best||d<best.d)best={d,v,i}})}));
  return best&&best.d<24?best:null;
}
function closeCtx(){$('ctx').classList.remove('on')}
scoreEl.addEventListener('contextmenu',ev=>{
  ev.preventDefault();if(playing)return;
  const h=hitNote(ev.clientX,ev.clientY);
  if(h){const R=rng(),inside=h.v===cv&&R.includes(h.i);if(lyOn){lyCommit();lyEnd()}
    if(!inside){if(h.v===cv&&editSel&&sel>=0){if(selA==null)selA=sel;sel=h.i}else{selectVoice(h.v,h.i);selA=null}editSel=true;markSel();renderStat();renderPianoOn();renderBarForm()}}
  const n=editSel?rng().length:0;
  $('ctxH').textContent=n?(n+(n>1?' Noten markiert':' Note markiert')+' – Rechtsklick auf eine weitere Note erweitert'):'Nichts markiert';
  ['copy','cut','dup','del','none','text','chsym','slur','trip','loop','insbar','transp'].forEach(c=>$('ctx').querySelector('[data-c='+c+']').disabled=!n);
  $('ctx').querySelector('[data-c=paste]').disabled=!(clip&&clip.ev&&clip.ev.length);
  const m=$('ctx');m.classList.add('on');const w=m.offsetWidth,hh=m.offsetHeight;
  const vw=(ev.view||window);m.style.left=Math.max(6,Math.min(vw.innerWidth-w-6,ev.clientX))+'px';m.style.top=Math.max(6,Math.min(vw.innerHeight-hh-6,ev.clientY))+'px';
});
$('ctx').addEventListener('click',e=>{const b=e.target.closest('[data-c]');if(!b||b.disabled)return;closeCtx();
  ({copy:()=>copySel(),cut:cutSel,paste:()=>pasteClip(),dup:dupSel,del,text:()=>lyrStart('ly'),chsym:()=>lyrStart('ch'),slur,trip:triplet,transp:openTransp,loop:loopFromSel,
    insbar:()=>{const b=curBar();if(b!=null)insertBar(b)},none:()=>{selA=null;editSel=false;markSel();renderStat()}})[b.dataset.c]()});
const ctxDown=e=>{if(!e.target.closest('#ctx'))closeCtx()},ctxKey=e=>{if(e.key==='Escape'&&$('ctx').classList.contains('on')){closeCtx();e.stopImmediatePropagation();e.preventDefault()}};
document.addEventListener('pointerdown',ctxDown,true);document.addEventListener('keydown',ctxKey,true);
scoreEl.parentElement.addEventListener('scroll',closeCtx);

/* ---------- Text-Modus: Liedtext & Akkordsymbole ---------- */
let lyOn=false,lySlot=0,lyMode='ly';
const lySlots=()=>lyMode==='ch'?song.voices[cv].ev.map((_,i)=>i):slots(song.voices[cv]);
function lyrStart(mode){
  lyMode=mode||'ly';const vc=song.voices[cv],sl=lySlots();if(!sl.length){toast('Erst Noten eingeben, dann '+(lyMode==='ch'?'Akkordsymbole':'Text'));return}
  if(curVerse>=vc.verses.length)curVerse=0;
  let k=sl.findIndex(i=>i>=Math.max(0,sel));if(k<0)k=sl.length-1;
  if(lyMode==='ly'&&(sel<0||!editSel)){const tk=syllables(vc.verses[curVerse]);const f=tk.findIndex(t=>t==='*');k=Math.min(tk.length,sl.length-1);if(f>=0&&f<k)k=f}
  if(lyMode==='ch'&&(sel<0||!editSel))k=0;
  $('lyVerse').hidden=lyMode==='ch';$('lyHy').hidden=lyMode==='ch';
  $('lyVerse').innerHTML=vc.verses.map((_,i)=>'<option value="'+i+'">'+(i+1)+'.</option>').join('')+'<option value="new">+</option>';$('lyVerse').value=String(curVerse);
  $('lyrIn').placeholder=lyMode==='ch'?'z. B. Am7':'Silbe';
  lyOn=true;$('bText').classList.toggle('on',lyMode==='ly');$('bChSym').classList.toggle('on',lyMode==='ch');lyGo(k);
}
function lyGo(k){
  const vc=song.voices[cv],sl=lySlots();k=Math.max(0,Math.min(sl.length-1,k));lySlot=k;
  sel=sl[k];selA=null;editSel=true;markSel(true);renderStat();renderPianoOn();
  if(lyMode==='ch')$('lyrIn').value=vc.ev[sel].ch||'';
  else{const t=syllables(vc.verses[curVerse])[k]||'';$('lyrIn').value=(t==='*'?'':t.replace(/-$/,''))}
  lyPlace();$('lyrIn').focus();$('lyrIn').select();
}
function lyPlace(){
  if(!lyOn)return;const box=$('lyrBox'),pap=scoreEl.parentElement,els=elsOf(cv,sel);box.classList.add('on');
  if(!els[0])return;const r=els[0].getBoundingClientRect(),pr=pap.getBoundingClientRect();
  const top=(lyMode==='ch'?r.top-pr.top+pap.scrollTop-box.offsetHeight-40:r.bottom-pr.top+pap.scrollTop+14),left=Math.max(4,Math.min(pap.clientWidth-box.offsetWidth-4,r.left-pr.left+pap.scrollLeft-60));
  box.style.top=Math.max(4,top)+'px';box.style.left=left+'px';
}
function lyCommit(hy){
  const vc=song.voices[cv],k=lySlot;
  if(lyMode==='ch'){const e=vc.ev[lySlots()[k]];if(!e)return;const v=chordClean($('lyrIn').value);if((e.ch||'')!==v)mutate(()=>{if(v)e.ch=v;else delete e.ch});return}
  let v=$('lyrIn').value.replace(/[\s%|\\\[\]"]/g,'').replace(/-+$/,'');
  const tk=syllables(vc.verses[curVerse]);while(tk.length<k)tk.push('*');
  if(hy==null)hy=/-$/.test(tk[k]||'');const nv=v?(v+(hy&&v!=='_'?'-':'')):'*';
  if((tk[k]||'*')!==nv){tk[k]=nv;const txt=joinTok(tk);if(txt!==vc.verses[curVerse])mutate(()=>{vc.verses[curVerse]=txt})}
}
function lyEnd(){if(!lyOn)return;lyOn=false;$('lyrBox').classList.remove('on');$('bText').classList.remove('on');$('bChSym').classList.remove('on');$('lyrIn').blur();renderStat();renderForm()}
$('bText').onclick=()=>lyOn&&lyMode==='ly'?(lyCommit(),lyEnd()):(lyOn&&(lyCommit(),lyEnd()),lyrStart('ly'));
$('bChSym').onclick=()=>lyOn&&lyMode==='ch'?(lyCommit(),lyEnd()):(lyOn&&(lyCommit(),lyEnd()),lyrStart('ch'));
$('lyVerse').onchange=()=>{lyCommit();const v=$('lyVerse').value;const vc=song.voices[cv];
  if(v==='new'){if(vc.verses.length>=6){toast('Höchstens 6 Strophen');$('lyVerse').value=String(curVerse);return}mutate(()=>vc.verses.push(''));curVerse=vc.verses.length-1;lyrStart('ly');lyGo(0);return}
  curVerse=+v;lyGo(lySlot)};
$('lyPrev').onclick=()=>{lyCommit();lyGo(lySlot-1)};
$('lyNext').onclick=sp=>{lyCommit(sp===true?false:undefined);if(lySlot>=lySlots().length-1){lyEnd();return}lyGo(lySlot+1)};
$('lyHy').onclick=()=>{lyCommit(true);lyGo(lySlot+1)};
$('lyDone').onclick=()=>{lyCommit();lyEnd()};
$('lyrIn').addEventListener('input',()=>{const v=$('lyrIn').value;
  if(/\s$/.test(v)){$('lyrIn').value=v.trimEnd();$('lyNext').onclick(true)}
  else if(lyMode==='ly'&&/-$/.test(v)&&v.length>1){$('lyrIn').value=v.slice(0,-1);$('lyHy').onclick()}});
$('lyrIn').addEventListener('keydown',e=>{
  if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();lyCommit();lyEnd()}
  else if(e.key==='Tab'){e.preventDefault();lyCommit();lyGo(lySlot+(e.shiftKey?-1:1))}
  else if(e.key==='Backspace'&&!$('lyrIn').value&&lySlot>0){e.preventDefault();lyCommit();lyGo(lySlot-1)}
});

/* ---------- MIDI: Keyboard, Pads, Regler ---------- */
let midiAcc=null,midiIn=null,midiGrp=null,padMode='val',learnKey=null;const held=new Map();
const MAPDEF={};[36,37,38,39,40,41,42,43].forEach((n,i)=>MAPDEF['pad'+(i+1)]={t:'n',ch:9,n});
const ALT=[[74,86],[71,87],[76,89],[77,90],[93,110],[18,111],[19,116],[16,117]];ALT.forEach(([n,a],i)=>MAPDEF['knob'+(i+1)]={t:'c',ch:null,n,alt:a});[[82,14],[83,15],[85,30],[17,31]].forEach(([n,a],i)=>MAPDEF['fader'+(i+1)]={t:'c',ch:null,n,alt:a});
MAPDEF.enc={t:'c',ch:null,n:114,alt:28};MAPDEF.encBtn={t:'c',ch:null,n:115,alt:118};
/* gespeicherte Zuordnung laden: nur echte Abweichungen übernehmen, Standard-Zweitbelegung (DAW/Arturia) bleibt erhalten */
function loadMap(){let sv={};try{sv=JSON.parse(localStorage.getItem('notenpult.map')||'{}')||{}}catch(e){}
  const M=Object.assign({},MAPDEF);for(const k in sv){const m=sv[k],d=MAPDEF[k];if(!m||typeof m!=='object')continue;
    if(d&&m.t===d.t&&(m.n===d.n||m.n===d.alt))continue;M[k]=d&&d.alt!=null?Object.assign({},m,{alt:d.n===m.n?d.alt:d.alt}):m}
  return M}
function saveMap(){const o={};for(const k in MAP){const m=MAP[k],d=MAPDEF[k];if(!d||m.t!==d.t||(m.n!==d.n&&m.n!==d.alt)||m.ch!==d.ch)o[k]=m}try{localStorage.setItem('notenpult.map',JSON.stringify(o))}catch(e){}}
let MAP=loadMap();
const MAPLBL=[...[1,2,3,4,5,6,7,8].map(i=>['pad'+i,'Pad '+i]),...[1,2,3,4,5,6,7,8].map(i=>['knob'+i,'Drehregler '+i+' → Stimme '+i]),['fader1','Fader 1 → Gesamtlautstärke'],['fader2','Fader 2 → Übe-Tempo'],['fader3','Fader 3 → Metronom'],['fader4','Fader 4 (frei)'],['enc','Hauptregler drehen → Pad-Modus'],['encBtn','Hauptregler drücken → Pad-Modus']];
const PADVAL=['Ganze','Halbe','Viertel','Achtel','Ganze Pause','Halbe Pause','Viertelpause','Achtelpause'];
const PADCMD=['Rückgängig','Löschen','Punkt','Schleife an/aus','Stopp (zurück auf Anfang)','Abspielen / Pause','← vorherige','→ nächste'];
function renderMap(){
  $('mapTab').innerHTML=MAPLBL.map(([k,l])=>{const m=MAP[k];const d=m?(m.t==='n'?'Note '+m.n+(m.ch!=null?' · Kanal '+(m.ch+1):''):'CC '+m.n+(m.ch!=null?' · Kanal '+(m.ch+1):'')):'–';
    return'<span>'+esc(l)+'</span><code>'+d+'</code><button class="btn'+(learnKey===k?' learn':'')+'" data-learn="'+k+'">'+(learnKey===k?'Warte …':'Anlernen')+'</button>'}).join('');
  $('padMode').textContent=padMode==='cmd'?'Befehle':'Notenwerte';
  $('padHelp').innerHTML=(padMode==='cmd'?PADCMD:PADVAL).map((t,i)=>'<b>'+(i+1)+'</b> '+t).join(' · ');
}
$('mapTab').onclick=e=>{const b=e.target.closest('[data-learn]');if(!b)return;learnKey=learnKey===b.dataset.learn?null:b.dataset.learn;renderMap();if(learnKey){if(!midiIn)midiConnect();toast('Jetzt Pad drücken oder Regler bewegen')}};
$('mapReset').onclick=()=>{MAP=Object.assign({},MAPDEF);try{localStorage.removeItem('notenpult.map')}catch(e){}renderMap();toast('Zuordnung zurückgesetzt')};
function midiSpell(m){return spellPc(m,keyN(song.key)<0)}
function midiStat(t,ok){const m=$('mStat');m.innerHTML='<span class="dotl'+(ok?' ok':'')+'"></span>';m.append(t);$('bMidi').classList.toggle('live',!!ok);$('mConn').textContent=midiAcc?'Neu suchen':'Verbinden'}
async function midiConnect(){
  if(!navigator.requestMIDIAccess){midiStat('Dieser Browser kann kein MIDI – Windows-App verwenden');return}
  midiStat('Frage Zugriff an …');
  try{try{midiAcc=await navigator.requestMIDIAccess({sysex:true})}catch(e1){midiAcc=await navigator.requestMIDIAccess({sysex:false})}}catch(e){midiAcc=null;
    midiStat(isApp?'MIDI-Zugriff fehlgeschlagen ('+((e&&e.name)||'Fehler')+')':'In dieser Ansicht sperrt Claude MIDI – für das MiniLab die Windows-App verwenden.');return}
  midiAcc.onstatechange=midiList;midiList();
}
function midiList(){
  if(!midiAcc)return;
  const ins=[...midiAcc.inputs.values()].filter(i=>i.state!=='disconnected');
  let saved='';try{saved=localStorage.getItem('notenpult.midi')||''}catch(e){}
  $('mDev').innerHTML=ins.length?ins.map(i=>'<option value="'+esc(i.id)+'">'+esc(i.name||'MIDI-Gerät')+'</option>').join(''):'<option value="">kein Gerät gefunden</option>';
  const pick=ins.find(i=>midiIn&&i.id===midiIn.id)||ins.find(i=>saved&&i.name===saved)||ins.find(i=>/minilab/i.test(i.name||'')&&!/(mcu|din|alv)/i.test(i.name||''))||ins[0];
  if(pick){$('mDev').value=pick.id;useInput(pick)}else{useInput(null);midiStat('Kein MIDI-Gerät gefunden – Keyboard per USB anschließen')}
}
function useInput(inp){
  if(midiIn&&midiIn!==inp)midiIn.onmidimessage=null;midiIn=inp;if(!inp)return;
  inp.onmidimessage=onMidi;try{localStorage.setItem('notenpult.midi',inp.name||'')}catch(e){}
  midiStat((inp.name||'MIDI-Gerät')+' verbunden',true);preload();renderStat();
  dispOut=null;if(disp.on)dispStart();
}
/* ---------- MiniLab-3-Display (inoffizielles SysEx-Protokoll) ---------- */
const disp={on:(()=>{try{return localStorage.getItem('notenpult.disp')!=='0'}catch(e){return true}})()};
let dispOut=null,dispT=null,dispTick=null;
const SX=a=>[0xF0,0x00,0x20,0x6B,0x7F,0x42,...a,0xF7];
const asc=t=>[...String(t).replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/Ä/g,'Ae').replace(/Ö/g,'Oe').replace(/Ü/g,'Ue').replace(/ß/g,'ss')].map(c=>{const k=c.charCodeAt(0);return k>=32&&k<127?k:0x3F}).slice(0,18);
function dispPort(){
  if(dispOut&&dispOut.state!=='disconnected')return dispOut;if(!midiAcc||!midiIn)return null;
  const outs=[...midiAcc.outputs.values()];
  dispOut=outs.find(o=>o.name===midiIn.name)||outs.find(o=>/minilab/i.test(o.name||'')&&/midi/i.test(o.name||'')&&!/(din|mcu|alv)/i.test(o.name||''))||outs.find(o=>/minilab/i.test(o.name||'')&&!/(din|alv)/i.test(o.name||''))||null;
  return dispOut;
}
function dispSend(bytes){const o=dispPort();if(!o)return false;try{o.send(bytes);return true}catch(e){return false}}
const PADCOL={val:[[127,45,0],[127,45,0],[127,45,0],[127,45,0],[75,0,127],[75,0,127],[75,0,127],[75,0,127]],
  cmd:[[127,0,0],[127,0,0],[127,0,0],[127,127,127],[127,127,127],[127,127,127],[127,0,0],[127,0,0]]};
function padColors(){dispSend(SX([0x04,0x02,0x16,0x00,...PADCOL[padMode==='cmd'?'cmd':'val'].flat()]))}
function dispShow(){if(!disp.on)return;padColors();const top='Hardchor-Notenpult',bot=padMode==='cmd'?'Befehle':'Notenwerte';
  dispSend(SX([0x04,0x02,0x60,0x01,...asc(top),0x00,0x02,...asc(bot),0x00]))}
function dispSoon(){if(!disp.on)return;clearTimeout(dispT);dispT=setTimeout(dispShow,2000)}
function dispValue(a,b){if(!disp.on||!midiIn)return;dispSend(SX([0x04,0x02,0x60,0x01,...asc(a),0x00,0x02,...asc(b),0x00]));dispSoon()}
function dispStart(){
  if(!midiIn)return;
  const ok=dispSend(SX([0x02,0x02,0x40,0x6A,0x21]));   // DAW-Verbindung
  if(!ok){$('mDispHint').textContent='Kein Ausgang zum MiniLab gefunden oder SysEx nicht erlaubt – Anzeige nicht möglich.';return}
  setTimeout(dispShow,300);clearInterval(dispTick);dispTick=setInterval(dispShow,15000);
  $('mDispHint').innerHTML='Display aktiv. Am MiniLab einmal <b>Shift + Pad 3</b> drücken (DAW-Programm) – dann erscheint der Modus im Display. Wenn etwas nicht wie gewohnt funktioniert, Häkchen entfernen.';
}
function dispStop(){clearInterval(dispTick);clearTimeout(dispT);dispSend(SX([0x02,0x02,0x40,0x6A,0x20]))}
$('mDisp').checked=disp.on;
$('mDisp').onchange=()=>{disp.on=$('mDisp').checked;try{localStorage.setItem('notenpult.disp',disp.on?'1':'0')}catch(e){}
  if(disp.on){if(!midiIn)midiConnect();else dispStart()}else{dispStop();$('mDispHint').textContent='Display-Anzeige aus. Das MiniLab ist wieder im normalen Modus.'}};
window.addEventListener('beforeunload',()=>{if(disp.on)dispStop()});
const kst={};
let kMode='auto';try{kMode=localStorage.getItem('notenpult.kmode')||'auto'}catch(e){}
$('kMode').value=kMode;$('kMode').onchange=()=>{kMode=$('kMode').value;try{localStorage.setItem('notenpult.kmode',kMode)}catch(e){}for(const k in kst)delete kst[k]};
const mon=[];function monLog(t){mon.push(t);if(mon.length>8)mon.shift();if(!monT)monT=requestAnimationFrame(()=>{monT=0;$('mMon').textContent=mon.join('  ·  ')})}let monT=0;
function knobVal(key,val){
  if(kMode==='abs')return{abs:val/127};if(kMode==='c64')return{d:val-64};if(kMode==='c0')return{d:val===0||val===64?0:val<64?val:val-128};
  const st=kst[key]||(kst[key]={h:[],mode:null});
  // Sendeart einmal erkennen und dann festhalten (bis zum Programmwechsel am MiniLab)
  if(!st.mode){st.h.push(val);
    if(st.h.length>=3){const H=st.h;
      if(H.every(v=>v>=56&&v<=72))st.mode='c64';
      else if(H.every(v=>(v>=1&&v<=20)||(v>=108&&v<=127)))st.mode='c0';
      else st.mode='abs'}
    else{const g=(val>=60&&val<=68&&val!==64)?'c64':((val>=1&&val<=6)||(val>=122&&val<=127))?'c0':'abs';
      return g==='c64'?{d:val-64}:g==='c0'?{d:val<64?val:val-128}:{abs:val/127}}}
  if(st.mode==='c64')return{d:val-64};
  if(st.mode==='c0')return{d:val===0||val===64?0:val<64?val:val-128};
  return{abs:val/127}}
let mixRaf=0;function mixLater(){if(mixRaf)return;mixRaf=requestAnimationFrame(()=>{mixRaf=0;renderMixer()})}
let tT=0;function tinyToast(t){const n=Date.now();if(n-tT>120){tT=n;toast(t)}}
let encT=0;
function onCtl(key,val){
  if(/^knob/.test(key)){const vi=+key.slice(4)-1;const v=song.voices[vi];if(!v)return;const r=knobVal(key,val);
    v.vol=Math.max(0,Math.min(1.5,r.d!=null?(v.vol==null?1:v.vol)+r.d*0.02:r.abs*1.5));updateMix();mixLater();saveSoon();tinyToast((v.name||'Stimme '+(vi+1))+': '+Math.round(v.vol*100)+' %');dispValue(v.name||'Stimme '+(vi+1),Math.round(v.vol*100)+' %');return}
  if(key==='fader1'){setMaster(val/127*2);renderPrac();tinyToast('Gesamtlautstärke '+Math.round(val/127*200)+' %');dispValue('Gesamt',Math.round(val/127*200)+' %');return}
  if(key==='fader2'){prac.factor=Math.round((0.4+val/127*1.2)*20)/20;savePrac();renderPrac();tinyToast('Übe-Tempo '+Math.round(prac.factor*100)+' %');dispValue('Tempo',Math.round(prac.factor*100)+' %');return}
  if(key==='fader3'){setMetroVol(val/127*1.5);renderPrac();tinyToast('Metronom '+Math.round(val/127*150)+' %');dispValue('Metronom',Math.round(val/127*150)+' %');return}
  if(key==='enc'||(key==='encBtn'&&val>0)){const n=Date.now();if(n-encT<450)return;encT=n;padMode=padMode==='cmd'?'val':'cmd';renderMap();dispShow();saveUi();renderStat();toast('Pads: '+(padMode==='cmd'?'Befehle':'Notenwerte'))}
}
function onPad(i){
  if(padMode==='cmd'){[doUndo,del,toggleDot,
      ()=>{prac.loop=!prac.loop;savePrac();renderPrac();toast('Schleife '+(prac.loop?'an: Takt '+prac.from+'–'+prac.to:'aus'));dispValue('Schleife',prac.loop?'an '+prac.from+'-'+prac.to:'aus')},
      ()=>{if(rec)recStop();else stopAll()},
      ()=>{if(!rec)togglePlay()},
      ()=>nav(-1),()=>nav(1)][i]();return}
  const D=[32,16,8,4][i%4];if(i<4)setDur(D);else{inDur=D;inDot=false;rest()}
}
function onMidi(ev){
  const d=ev.data;if(!d||d.length<2)return;
  if(d[0]===0xF0){for(const k in kst)delete kst[k];if(disp.on){[400,1500,3000].forEach(t=>setTimeout(dispShow,t))}return}
  const c=d[0]&0xf0,ch=d[0]&0x0f,n=d[1],v=d.length>2?d[2]:0;
  if(c===0xb0){let hit=null;for(const k in MAP){const m=MAP[k];if(m&&m.t==='c'&&(m.n===n||m.alt===n)&&(m.ch==null||m.ch===ch)){hit=k;break}}const lb=hit&&(MAPLBL.find(x=>x[0]===hit)||[])[1];monLog('CC '+n+'='+v+' (Kanal '+(ch+1)+') → '+(lb||'nicht zugeordnet'))}else if(c===0x90&&v>0)monLog('Note '+n+(ch===9?' (Pad)':''));
  if(learnKey&&((c===0x90&&v>0)||c===0xb0)){MAP[learnKey]={t:c===0xb0?'c':'n',ch,n};saveMap();toast('Angelernt: '+(c===0xb0?'CC ':'Note ')+n);learnKey=null;renderMap();return}
  if(c===0xb0){dispSoon();for(const k in MAP){const m=MAP[k];if(m&&m.t==='c'&&(m.n===n||m.alt===n)&&(m.ch==null||m.ch===ch)){if(/^pad/.test(k)){if(v>0)onPad(+k.slice(3)-1)}else onCtl(k,v);return}}
    if(n>=102&&n<=109&&!Object.values(MAP).some(m=>m.t==='c'&&m.n===n)){if(v>0)onPad(n-102);return}
    return}
  if(c===0x90||c===0x80){
    for(const k in MAP){const m=MAP[k];if(m&&m.t==='n'&&m.n===n&&(m.ch==null||m.ch===ch)&&/^pad/.test(k)){dispSoon();if(c===0x90&&v>0)onPad(+k.slice(3)-1);return}}
    if(c===0x90&&v>0)midiOn(n,v/127);else midiOff(n);
  }
}
function midiOn(m,vel){
  const a=audio();if(!a)return;vel=Math.pow(vel,0.6);
  const pr=held.get(m);if(pr)pr.end(a.currentTime);
  held.set(m,liveNote(m,0.35+0.75*vel));
  if(rec){recNoteOn(m,vel);return}
  const ae=document.activeElement;
  if(!$('mStep').checked||playing||loadingPlay||(ae&&ae.matches&&ae.matches('input,textarea,select'))||document.querySelector('.ov.on'))return;
  const n=midiSpell(m);
  if(held.size>1&&midiGrp&&midiGrp===curEv())enterNote(n,true,true);
  else{enterNote(n,false,true);midiGrp=curEv()}
}
function midiOff(m){const h=held.get(m);if(h&&actx){h.end(actx.currentTime);held.delete(m)}if(rec)recNoteOff(m);if(!held.size)midiGrp=null}
$('mConn').onclick=midiConnect;
/* Mitspielen: Tasten klingen, nichts wird eingetragen (= Häkchen „als Noten eintragen“ aus) */
function jamOn(){return !$('mStep').checked}
function jamSync(){$('bJam').classList.toggle('on',jamOn());renderStat()}
function setJam(on){$('mStep').checked=!on;jamSync();saveUi();toast(on?'Mitspielen an – es wird nichts eingetragen':'Mitspielen aus – Tasten tragen wieder Noten ein');if(on&&!midiIn&&isApp)midiConnect()}
$('bJam').onclick=()=>setJam(!jamOn());
$('mStep').addEventListener('change',jamSync);
$('mDev').onchange=()=>{if(!midiAcc)return;const i=midiAcc.inputs.get($('mDev').value);if(i)useInput(i)};
$('bMidi').onclick=()=>{const t=document.querySelector('[data-tab=tKeys]');t.click();t.scrollIntoView({block:'nearest'});if(!midiIn)midiConnect();else toast((midiIn.name||'MIDI-Gerät')+' ist verbunden')};
document.addEventListener('pointerdown',()=>preload(),{once:true});
document.addEventListener('keydown',()=>preload(),{once:true});

/* ---------- Live einspielen ---------- */
let rec=null;
async function recStart(){
  if(playing)stop();collapse();lyEnd();
  const L=layout(song);const v=song.voices[cv];
  let startTick=0;if(sel>=0){startTick=L.evOn[cv][sel]+ticksOf(v.ev[sel])}
  // Wiederholungen beim Einspielen ignorieren: Zeitachse = Stückverlauf
  const sm=song.marks;const hasRep=Object.values(sm).some(m=>m.rs||m.re||m.vol);if(hasRep)toast('Hinweis: Beim Einspielen werden Wiederholungen ignoriert');
  rec={notes:[],on:new Map(),startTick,insertAt:sel,voice:cv,saved:hasRep?clone(sm):null};
  if(hasRep){Object.values(song.marks).forEach(m=>{delete m.rs;delete m.re;delete m.vol})}
  const loopWas=prac.loop;prac.loop=false;
  const p=await play({fromTick:startTick,exclude:cv,countIn:true,metro:true,allowEmpty:true,endless:true,fixedTempo:true,onStop:recFinish});
  prac.loop=loopWas;if(rec&&rec.saved){song.marks=rec.saved;rec.saved=null}
  if(!p){rec=null;return}
  rec.t0=p.t0;rec.spt=p.spt;$('bRec').classList.add('on');renderStat();
}
function recNoteOn(m,vel){if(!rec||rec.t0==null)return;rec.on.set(m,{m,vel,on:actx.currentTime})}
function recNoteOff(m){if(!rec)return;const n=rec.on.get(m);if(!n)return;rec.on.delete(m);n.off=actx.currentTime;rec.notes.push(n)}
function recStop(){if(rec){if(playing)stop();else recFinish()}}
function recFinish(){
  if(!rec)return;const r=rec;rec=null;$('bRec').classList.remove('on');
  const now=actx?actx.currentTime:0;r.on.forEach(n=>{n.off=now;r.notes.push(n)});
  const g=+$('rGrid').value||12;
  const ns=r.notes.map(n=>{const on=(n.on-r.t0)/r.spt,off=(n.off-r.t0)/r.spt;return{m:n.m,on:Math.max(0,Math.round(on/g)*g),off:Math.round(off/g)*g}}).filter(n=>n.on>=0).map(n=>({...n,off:Math.max(n.on+g,n.off)}));
  if(!ns.length){toast('Keine Töne aufgenommen');renderStat();return}
  const ons=[...new Set(ns.map(n=>n.on))].sort((a,b)=>a-b);const evs=[];let cursor=0;
  const push=(ticks,ms)=>{const L32=Math.max(1,Math.round(ticks/3));const parts=decompose(L32);parts.forEach((p,k)=>{const dot=[48,24,12,6,3].includes(p);const d=dot?p/1.5:p;
    evs.push(ms?{r:false,n:ms.map(midiSpell),d,dot,t:k<parts.length-1}:{r:true,n:[],d,dot,t:false})})};
  ons.forEach((on,k)=>{const grp=ns.filter(n=>n.on===on);const next=ons[k+1];
    if(on>cursor)push(on-cursor,null);
    let end=Math.max(...grp.map(n=>n.off));if(next!=null)end=Math.min(end,next);if(end<=on)end=on+g;
    push(end-on,[...new Set(grp.map(n=>n.m))].sort((a,b)=>a-b));cursor=end});
  cv=r.voice;sel=r.insertAt;
  mutate(()=>{song.voices[cv].ev.splice(sel+1,0,...evs);selA=sel+1;sel=sel+evs.length;editSel=true},true);
  renderTabs();toast(ns.length+' Töne eingespielt – markiert, mit Rückgängig verwerfen');
}
$('bRec').onclick=()=>rec?recStop():recStart();

/* ---------- Abspiel-Linie ---------- */
let cursorEl=null,sysCache=null,cursorBuild=null;
function paperBox(){return scoreEl.parentElement}
function sysRange(bar){
  if(cursorBuild!==build){sysCache=null;cursorBuild=build}
  if(!sysCache){sysCache=new Map();const pap=paperBox(),pr=pap.getBoundingClientRect();
    build.lines.forEach((lb,li)=>{let top=1e9,bot=-1e9,right=-1e9;const set=new Set(lb);
      build.L.evToks.forEach((arr,v)=>arr.forEach((toks,i)=>{if(!toks||!toks.some(t=>set.has(t.bar)))return;elsOf(v,i).forEach(el=>{const r=el.getBoundingClientRect();if(!r.height)return;top=Math.min(top,r.top);bot=Math.max(bot,r.bottom);right=Math.max(right,r.right)})}));
      /* ein gemeinsames Objekt je System (wichtig für den Vergleich in drawCursor) */
      let sw=right;try{const sv=scoreEl.querySelector('svg');if(sv){const rr=sv.getBoundingClientRect();sw=Math.max(right,rr.right-12)}}catch(e){}
      if(top<1e9){const o={top:top-pr.top+pap.scrollTop-14,bot:bot-pr.top+pap.scrollTop+14,right:sw-pr.left+pap.scrollLeft};lb.forEach(b=>sysCache.set(b,o))}})}
  return sysCache.get(bar);
}
function xOf(v,i){const els=elsOf(v,i);for(const el of els){const r=el.getBoundingClientRect();if(r.width&&r.width<40)return r.left+r.width/2}const r=els[0]&&els[0].getBoundingClientRect();return r?r.left+r.width/2:null}
function drawCursor(cur,marks){
  if(!build)return;let best=null;
  for(const m of marks){if(cur>=m.t&&cur<m.end&&(!best||m.end-m.t<best.end-best.t))best=m}
  if(!best){hideCursor();return}
  const pap=paperBox(),pr=pap.getBoundingClientRect();
  const x0=xOf(best.v,best.i);if(x0==null){hideCursor();return}
  const bar=build.L.evBar[best.v][best.i];const sr=sysRange(bar);if(!sr){hideCursor();return}
  /* gleichmäßig weiterlaufen: zur nächsten Note, am Zeilenende bis zum Systemende */
  let x=x0;const f=Math.min(1,Math.max(0,(cur-best.t)/(best.end-best.t)));
  const nx=marks.find(m=>m.v===best.v&&m.t>=best.end-0.01&&m.t<best.end+0.01);
  let x1=null;const same=nx&&build.L.evBar[nx.v][nx.i]!=null&&sysRange(build.L.evBar[nx.v][nx.i])===sr;
  if(same)x1=xOf(nx.v,nx.i);
  else{const re=sr.right+pr.left-pap.scrollLeft;if(re>x0)x1=re}
  if(x1!=null&&x1>x0)x=x0+(x1-x0)*f;
  if(!cursorEl||cursorEl.ownerDocument!==pap.ownerDocument||!pap.contains(cursorEl)){if(cursorEl)cursorEl.remove();cursorEl=pap.ownerDocument.createElement('div');cursorEl.className='pcur';pap.appendChild(cursorEl)}
  const left=x-pr.left+pap.scrollLeft;
  cursorEl.style.cssText='display:block;left:'+left+'px;top:'+sr.top+'px;height:'+(sr.bot-sr.top)+'px';
  // mitscrollen
  const vt=sr.top-pap.scrollTop,vb=sr.bot-pap.scrollTop;
  if(vb>pap.clientHeight-8||vt<0)pap.scrollTop=Math.max(0,sr.top-30);
  if(pap.scrollWidth>pap.clientWidth+4&&(left<pap.scrollLeft+12||left>pap.scrollLeft+pap.clientWidth-40))pap.scrollLeft=Math.max(0,left-pap.clientWidth*0.25);
}
function hideCursor(){if(cursorEl)cursorEl.style.display='none'}

/* ---------- Notenblatt in eigenem Fenster ---------- */
let popWin=null,paperHome=null;
function detachScore(){
  if(popWin&&!popWin.closed){popWin.focus();return}
  const w=window.open('about:blank','notenblatt','width=1200,height=850');
  if(!w){toast('Das Fenster konnte nicht geöffnet werden');return}
  popWin=w;const d=w.document;
  d.open();d.write('<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Notenblatt</title></head><body></body></html>');d.close();
  d.head.insertAdjacentHTML('beforeend',[...document.querySelectorAll('style,link[rel=stylesheet]')].map(x=>x.outerHTML).join('')+
    '<style>body{padding:10px;margin:0}.paper{max-height:none!important;height:calc(100vh - 20px);min-height:0}</style>');
  if(document.documentElement.dataset.theme)d.documentElement.dataset.theme=document.documentElement.dataset.theme;
  d.title='Notenblatt – '+(song.title||'Hardchor-Notenpult');window.__popDoc=d;
  const paper=scoreEl.parentElement,ctxEl=$('ctx');
  paperHome=document.createElement('div');paperHome.className='card';paperHome.style.cssText='display:flex;gap:12px;align-items:center;justify-content:space-between';
  paperHome.innerHTML='<span>Das Notenblatt ist in einem eigenen Fenster.</span><button class="btn" id="paperBack">Zurückholen</button>';
  paper.replaceWith(paperHome);d.body.appendChild(paper);d.body.appendChild(ctxEl);
  $('paperBack').onclick=()=>{try{popWin.close()}catch(e){}reattach()};
  d.addEventListener('keydown',onKey);d.addEventListener('keydown',ctxKey,true);d.addEventListener('pointerdown',ctxDown,true);
  d.addEventListener('pointerdown',()=>preload(),{once:true});
  let rt;w.addEventListener('resize',()=>{clearTimeout(rt);rt=setTimeout(()=>render(),150)});
  w.addEventListener('pagehide',reattach);
  $('bPop').classList.add('on');setTimeout(()=>render(),50);
}
function reattach(){
  if(!paperHome)return;const paper=scoreEl.parentElement,ctxEl=$('ctx');
  paperHome.replaceWith(paper);paperHome=null;document.body.appendChild(ctxEl);window.__popDoc=null;popWin=null;
  $('bPop').classList.remove('on');setTimeout(()=>render(),30);
}
$('bPop').onclick=()=>{if(popWin&&!popWin.closed){popWin.close();reattach()}else detachScore()};
if(!isApp)$('bPop').hidden=true;
window.addEventListener('beforeunload',()=>{try{if(popWin)popWin.close()}catch(e){}});

/* ---------- Einstellungen merken ---------- */
const SKEYS=['notenpult.zoom','notenpult.viewPer','notenpult.prac','notenpult.kmode','notenpult.midi','notenpult.disp','notenpult.map','notenpult.ui','notenpult.v1',
  'np.chor','np.chor.data','np.chor.seen','np.chor.base']; /* Chor-Zugang auch am PC dauerhaft merken */
const lsSet=Storage.prototype.setItem,lsRem=Storage.prototype.removeItem;
let setT=null;
function settingsObj(){const o={};SKEYS.forEach(k=>{try{const v=localStorage.getItem(k);if(v!=null)o[k]=v}catch(e){}});return o}
function syncSettings(){if(!isApp||!npfs.saveSettings)return;clearTimeout(setT);setT=setTimeout(()=>{setT=null;npfs.saveSettings(settingsObj())},400)}
if(isApp){
  Storage.prototype.setItem=function(k,v){lsSet.call(this,k,v);if(SKEYS.includes(k))syncSettings()};
  Storage.prototype.removeItem=function(k){lsRem.call(this,k);if(SKEYS.includes(k))syncSettings()};
  window.addEventListener('beforeunload',()=>{try{saveUi();if(npfs.saveSettingsSync)npfs.saveSettingsSync(settingsObj())}catch(e){}});
}
function saveUi(){
  const tab=(document.querySelector('.tabs button.on')||{}).dataset;
  const o={mStep:$('mStep').checked,rGrid:$('rGrid').value,padMode,inDur,kOct,tab:tab?tab.tab:'tSong',exCount:$('exCount').checked,exSlow:$('exSlow').checked,
    ex:(document.querySelector('input[name=ex]:checked')||{}).value};
  try{localStorage.setItem('notenpult.ui',JSON.stringify(o))}catch(e){}
}
function loadUi(){
  let o={};try{o=JSON.parse(localStorage.getItem('notenpult.ui')||'{}')}catch(e){}
  if(typeof o.mStep==='boolean')$('mStep').checked=o.mStep;
  $('bJam').classList.toggle('on',!$('mStep').checked);
  if(o.rGrid)$('rGrid').value=o.rGrid;
  if(o.padMode==='cmd'||o.padMode==='val')padMode=o.padMode;
  if([32,16,8,4,2,1].includes(o.inDur))inDur=o.inDur;
  if(o.kOct>=1&&o.kOct<=6)kOct=o.kOct;
  if(typeof o.exCount==='boolean')$('exCount').checked=o.exCount;
  if(typeof o.exSlow==='boolean')$('exSlow').checked=o.exSlow;
  if(o.ex){const r=document.querySelector('input[name=ex][value='+o.ex+']');if(r)r.checked=true}
  if(o.tab&&$(o.tab)){const b=document.querySelector('.tabs button[data-tab='+o.tab+']');if(b)b.click()}
}
['mStep','rGrid','exCount','exSlow'].forEach(id=>$(id).addEventListener('change',saveUi));
document.querySelectorAll('input[name=ex]').forEach(r=>r.addEventListener('change',saveUi));
document.querySelectorAll('.tabs button').forEach(b=>b.addEventListener('click',()=>setTimeout(saveUi,0)));
async function restoreSettings(){
  if(!isApp||!npfs.loadSettings)return;
  let d=null;try{d=await npfs.loadSettings()}catch(e){}
  if(!d||typeof d!=='object')return;
  Object.keys(d).forEach(k=>{if(SKEYS.includes(k)&&typeof d[k]==='string')try{lsSet.call(localStorage,k,d[k])}catch(e){}});
  try{Object.assign(prac,JSON.parse(localStorage.getItem('notenpult.prac')||'{}'))}catch(e){}
  kMode=localStorage.getItem('notenpult.kmode')||'auto';$('kMode').value=kMode;
  disp.on=localStorage.getItem('notenpult.disp')!=='0';$('mDisp').checked=disp.on;
  MAP=loadMap();
  viewPer=+localStorage.getItem('notenpult.viewPer')||0;$('pPer').value=String(viewPer);zoomF=+localStorage.getItem('notenpult.zoom')||1;showZoom();
}

/* Handy-Web-App: über „Teilen → Notenpult“ empfangene Dateien öffnen (Service Worker legt sie im Cache ab) */
async function pwaShared(){
  if(!/[?&]shared=1/.test(location.search)||!window.caches)return;
  try{const c=await caches.open('np-share');const ks=await c.keys();
    for(const k of ks){const r=await c.match(k);const b=await r.blob();const n=decodeURIComponent(r.headers.get('x-name')||'Stück.notenpult');await importFile(new File([b],n));await c.delete(k)}
  }catch(e){toast('Geteilte Datei nicht lesbar')}
  history.replaceState(null,'',location.pathname)}

/* ---------- Start ---------- */
window.NP_RESTORED=restoreSettings(); /* chor.js wartet darauf */
(async()=>{
  await window.NP_RESTORED;loadUi();
  try{const s=JSON.parse(localStorage.getItem(LS)||'null');if(s&&s.songs)store=s;else if(s&&s.current)store.current=s.current}catch(e){}
  Object.keys(store.songs).forEach(k=>{const m=migrate(store.songs[k]);if(m)store.songs[k]=m;else delete store.songs[k]});
  if(isApp){
    try{const fresh=await appLoad();
      if(!Object.keys(fresh).length){const old=Object.values(store.songs);for(const s of old){files.delete(s.id);await appSave(s)}Object.assign(fresh,store.songs)}
      store.songs=fresh;setCloud('Windows-App · Stücke im Ordner '+(await npfs.getDir()))}catch(e){setCloud('Ordner nicht lesbar: '+e.message)}
  }
  if(!store.current||!store.songs[store.current]){const ex=Object.values(store.songs).sort((a,b)=>(b.updated||0)-(a.updated||0))[0];if(ex)store.current=ex.id;else{const s=sample();store.songs[s.id]=s;store.current=s.id;if(isApp)appSave(s)}}
  song=store.songs[store.current];sel=song.voices[0].ev.length-1;
  let rz,lastW=0;const ro=new ResizeObserver(()=>{const w=scoreEl.clientWidth;if(Math.abs(w-lastW)<4)return;lastW=w;clearTimeout(rz);rz=setTimeout(()=>render(),150)});ro.observe(scoreEl);
  buildPiano();renderAll();renderMap();saveLocal();if(isApp)syncSettings();
  if(!isApp){
    if(location.protocol==='file:'){setCloud('PC-Version · Stücke in diesem Browser');}
    else if(window.NP_PWA){setCloud('Handy-App · Stücke auf diesem Gerät');pwaShared()}
    else try{
      if(!window.claude||!claude.use){setCloud('Nur auf diesem Gerät gespeichert')}
      else{const [u,d]=await Promise.all([claude.use('user'),claude.use('db')]);const id=u?await u.id():null;
        if(!d||!id)setCloud('Nur auf diesem Gerät gespeichert');else{db=d;coll=db.collection('data/users/'+id);await pull();setCloud('Gespeichert · PC & Handy')}}
    }catch(e){setCloud('Cloud nicht erreichbar – lokal gespeichert')}
  }
  if(isApp&&npfs.autoMidi)setTimeout(()=>{if(!midiIn)midiConnect()},400);
})();
window.__np={get song(){return song},set song(s){song=s},makeABC,layout,perfBuild,exportMusicXML,importMusicXML,exportMidi,renderAudio,encodeMp3,letter,setDur,rest,nav,onClick,
  midiOn,midiOff,onMidi,dispShow,disp,transpose,triplet,slur,hairpin,setDyn,toggleArt,insertBar,deleteBar,lyrStart,splitLower,mergeNext,copySel,pasteClip,recStart,recStop,get rec(){return rec},
  get sel(){return sel},set sel(v){sel=v},get selA(){return selA},set selA(v){selA=v},get editSel(){return editSel},set editSel(v){editSel=v},get cv(){return cv},set cv(v){cv=v},mutate,render,makeScorePdf,makePartPdf,partList,playOrder,prac,loadInst,bank};

/* ---------- Singer-Version: nur ansehen und hören ---------- */
if(window.NP_SINGER){
  document.body.classList.add('singer');document.title='Hardchor Singer';
  document.querySelector('.brand').innerHTML='Hardchor<small>Singer</small>';
  $('title').readOnly=true;$('title').tabIndex=-1;
  /* Tastatur: nur Abspielen/Pause (Leertaste) und Esc – keine Bearbeitung */
  document.addEventListener('keydown',e=>{
    if(e.target.closest&&e.target.closest('input,select,textarea'))return;
    if(e.key===' '&&!document.querySelector('.ov.on')){e.preventDefault();e.stopImmediatePropagation();togglePlay();return}
    if(e.key==='Escape')return;
    e.stopImmediatePropagation();
  },true);
  /* PDF nur mit den Stimmen, die im Mischpult hörbar sind (nicht stumm, bei Solo nur die Solo-Stimmen) */
  $('bPdfS').onclick=async()=>{
    const V=song.voices,act=V.map((v,i)=>i).filter(i=>mixGain(i)>0);
    if(!act.length){toast('Keine Stimme aktiv – im Mischpult mindestens eine Stimme einschalten');return}
    const all=act.length===V.length,label=all?'':act.map(i=>V[i].name||('Stimme '+(i+1))).join(' + ');
    const joins=V.map(v=>v.join);act.forEach(i=>{if(!act.includes(i-1))V[i].join=false});
    const b=$('bPdfS');b.disabled=true;toast('PDF wird erstellt …');
    try{const {pdf}=await pdfPages(null,all?null:act,label||undefined);pdfFooter(pdf,1,pdf.getNumberOfPages(),label||undefined);
      await saveOut(safeName(song.title)+(label?' – '+safeName(label):'')+'.pdf',pdf.output('arraybuffer'))}
    catch(e){toast('PDF fehlgeschlagen: '+(e.message||e))}
    finally{V.forEach((v,i)=>v.join=joins[i]);b.disabled=false}
  };
  const showPrac=()=>{['tSong','tVoice','tBar','tKeys'].forEach(id=>$(id).hidden=true);$('tPrac').hidden=false;renderPrac();renderMixer()};
  setTimeout(showPrac,0);setTimeout(showPrac,300);
}
if(window.NP_PWA){document.body.classList.add('pwa');
  /* Vollbild fürs Notenblatt */
  /* Knöpfe nach 3 s ohne Berührung ausblenden, Antippen zeigt sie wieder */
  let idleT=null;const wake=()=>{document.body.classList.remove('idle');clearTimeout(idleT);if(document.body.classList.contains('full'))idleT=setTimeout(()=>document.body.classList.add('idle'),3000)};
  ['pointerdown','pointermove','keydown','wheel','touchstart'].forEach(ev=>document.addEventListener(ev,()=>{if(document.body.classList.contains('full'))wake()},{passive:true,capture:true}));
  const fullOn=()=>{document.body.classList.add('full');setTimeout(wake,0);const d=document.documentElement;try{if(d.requestFullscreen&&!document.fullscreenElement)d.requestFullscreen({navigationUI:'hide'}).catch(()=>{})}catch(e){}};
  const fullOff=()=>{document.body.classList.remove('full','idle');clearTimeout(idleT);try{if(document.fullscreenElement)document.exitFullscreen().catch(()=>{})}catch(e){}};
  $('bFull').onclick=fullOn;$('fExit').onclick=fullOff;
  $('fPlay').onclick=()=>togglePlay();$('fZi').onclick=()=>setZoom(zoomF*1.2);$('fZo').onclick=()=>setZoom(zoomF/1.2);
  $('fMute').onclick=()=>{setMuted(!window.npMuted);$('fMute').classList.toggle('muted',!!window.npMuted);document.body.classList.toggle('muted',!!window.npMuted);toast(window.npMuted?'Ton aus':'Ton an')};$('fStop').onclick=()=>stopAll();
  document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement)document.body.classList.remove('full')});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.body.classList.contains('full'))fullOff()});
}
/* Dateien, die das System direkt an die App übergibt (Datei-Handler, wo unterstützt) */
if(window.NP_PWA&&'launchQueue' in window)launchQueue.setConsumer(async p=>{if(p&&p.files)for(const h of p.files){try{await importFile(await h.getFile())}catch(e){}}});
