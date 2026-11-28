/* Notenpult – Kern: Datenmodell, Takteinteilung, ABC-Erzeugung */
'use strict';
const $=id=>document.getElementById(id)||(window.__popDoc?window.__popDoc.getElementById(id):null);
const STEPS='CDEFGAB',SEMI={C:0,D:2,E:4,F:5,G:7,A:9,B:11};
const DE={C:'C',D:'D',E:'E',F:'F',G:'G',A:'A',B:'H'};
const KEYS=[['C',0,'C-Dur / a-Moll'],['G',1,'G-Dur / e-Moll'],['D',2,'D-Dur / h-Moll'],['A',3,'A-Dur / fis-Moll'],['E',4,'E-Dur / cis-Moll'],['B',5,'H-Dur / gis-Moll'],['F#',6,'Fis-Dur / dis-Moll'],['F',-1,'F-Dur / d-Moll'],['Bb',-2,'B-Dur / g-Moll'],['Eb',-3,'Es-Dur / c-Moll'],['Ab',-4,'As-Dur / f-Moll'],['Db',-5,'Des-Dur / b-Moll'],['Gb',-6,'Ges-Dur / es-Moll']];
const METERS=['2/4','3/4','4/4','5/4','6/4','2/2','3/8','6/8','9/8','12/8'];
const DURS=[[32,'Ganze',7],[16,'Halbe',6],[8,'Viertel',5],[4,'Achtel',4],[2,'Sechzehntel',3],[1,'Zweiunddreißigstel',2]];
const PICKS=[[0,'kein Auftakt'],[4,'1 Achtel'],[8,'1 Viertel'],[12,'3 Achtel'],[16,'2 Viertel'],[24,'3 Viertel']];
const CLEFOCT={treble:4,bass:3,alto:4,tenor:3,'treble-8':3};
const ACC={'-2':'__','-1':'_','0':'=','1':'^','2':'^^'};
const PARTS=[48,32,24,16,12,8,6,4,3,2,1];
const DYNS=['pp','p','mp','mf','f','ff'];
const DYNVEL={pp:.32,p:.44,mp:.56,mf:.68,f:.82,ff:.96};
const ARTS=[['stac','Staccato'],['acc','Akzent'],['ten','Tenuto'],['ferm','Fermate']];
const INSTR=[['acoustic_grand_piano','Klavier',1],['electric_piano_1','E-Piano',5],['church_organ','Orgel',20],['acoustic_guitar_nylon','Konzertgitarre',25],['electric_bass_finger','E-Bass',34],['violin','Violine',41],['cello','Cello',43],['string_ensemble_1','Streicher',49],['flute','Querflöte',74],['clarinet','Klarinette',72],['alto_sax','Altsaxophon',66],['trumpet','Trompete',57],['choir_aahs','Chor (Aah)',53],['voice_oohs','Chor (Ooh)',54],['synth','Einfacher Synth',81]];
const instOf=v=>(v&&INSTR.some(x=>x[0]===v.instr))?v.instr:'acoustic_grand_piano';
const TPQ=24; // Ticks pro Viertel (1/32 = 3 Ticks)

const ksFromN=n=>{const m={C:0,D:0,E:0,F:0,G:0,A:0,B:0};if(n>0)for(let i=0;i<n;i++)m['FCGDAEB'[i]]=1;else for(let i=0;i<-n;i++)m['BEADGCF'[i]]=-1;return m};
const keyN=k=>(KEYS.find(x=>x[0]===k)||KEYS[0])[1];
const ksOf=k=>ksFromN(keyN(k));
const len=e=>e.dot?e.d*1.5:e.d;               // geschriebene Länge in 1/32
const ticksOf=e=>e.tp?len(e)*2:len(e)*3;       // klingende Länge in Ticks
const midi=n=>12*(n.o+1)+SEMI[n.s]+n.a;
const durS=n=>n===1?'':String(n);
const decompose=L=>{const r=[];while(L>0){const p=PARTS.find(x=>x<=L);if(!p)break;r.push(p);L-=p}return r};
const pitchABC=n=>{let s=n.o>=5?n.s.toLowerCase():n.s;if(n.o>5)s+="'".repeat(n.o-5);if(n.o<4)s+=','.repeat(4-n.o);return s};
const deName=n=>{let b=DE[n.s];if(n.a===1)b=b==='H'?'His':b+'is';else if(n.a===-1)b=b==='H'?'B':(b==='E'||b==='A')?b+'s':b+'es';else if(n.a===2)b+='isis';else if(n.a===-2)b+='eses';return b+n.o};
const clean=s=>String(s||'').replace(/[\r\n%"\\]/g,' ').trim();
const uid=()=>'s'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone=o=>JSON.parse(JSON.stringify(o));
const meterLen=m=>{const [n,d]=String(m||'4/4').split('/').map(Number);return n*96/d}; // Ticks pro Takt

/* ---------- Modell ---------- */
function P(p){const m=/^([A-G])(#|b)?(\d)$/.exec(p);return{s:m[1],a:m[2]==='#'?1:m[2]==='b'?-1:0,o:+m[3]}}
function N(p,d,dot){return{r:false,n:(Array.isArray(p)?p:[p]).map(P),d,dot:!!dot,t:false}}
function newVoice(o){return Object.assign({name:'Stimme',clef:'treble',instr:'acoustic_grand_piano',vol:1,mute:false,solo:false,grp:'',join:false,verses:[''],ev:[]},o||{})}
function newSong(o){return Object.assign({id:uid(),v:2,title:'Neues Stück',sub:'',comp:'',foot:'',meter:'4/4',key:'C',tempo:100,pickup:0,perLine:0,
  lay:{num:'line',scale:100,land:false,lyr:13,ch:13},marks:{},chordPlay:false,updated:Date.now(),voices:[]},o||{})}
function sample(){
  const mel=[['C4',8],['D4',8],['E4',8],['F4',8],['G4',16],['G4',16],['A4',8],['A4',8],['A4',8],['A4',8],['G4',32],['A4',8],['A4',8],['A4',8],['A4',8],['G4',32],['F4',8],['F4',8],['F4',8],['F4',8],['E4',16],['E4',16],['D4',8],['D4',8],['D4',8],['D4',8],['C4',32]].map(x=>N(x[0],x[1]));
  mel[0].dyn='mf';
  const ch=['C','','','','G','','C','','','','C','F','','','','C','F','','','','C','','G','','','','C'];ch.forEach((c,i)=>{if(c)mel[i].ch=c});
  const bass=[['C3','G3'],['C3','G3'],['F2','C3'],['C3','G3'],['F2','C3'],['C3','G3'],['D3','A3'],['C3','G3'],['G2','D3'],['C3','G3']].map(c=>N(c,32));
  return newSong({title:'Alle meine Entchen',sub:'Beispiel – überschreibe es oder lege ein neues Stück an',comp:'Volkslied',tempo:110,
    voices:[newVoice({name:'Melodie',instr:'flute',verses:["Al-le mei-ne Ent-chen schwim-men auf dem See, schwim-men auf dem See, Köpf-chen in das Was-ser, Schwänz-chen in die Höh'."],ev:mel}),
      newVoice({name:'Begleitung',clef:'bass',grp:'',ev:bass})]});
}
function tpl(kind){
  const s=newSong();
  if(kind==='piano')s.voices=[newVoice({name:'Rechte Hand',grp:'klavier'}),newVoice({name:'Linke Hand',clef:'bass',grp:'klavier'})];
  else if(kind==='song')s.voices=[newVoice({name:'Gesang',instr:'choir_aahs'}),newVoice({name:'Klavier rechts',grp:'klavier'}),newVoice({name:'Klavier links',clef:'bass',grp:'klavier'})];
  else if(kind==='satb'||kind==='satbp'){
    s.voices=[newVoice({name:'Sopran',instr:'choir_aahs',grp:'chor'}),newVoice({name:'Alt',instr:'choir_aahs',grp:'chor'}),newVoice({name:'Tenor',clef:'treble-8',instr:'voice_oohs',grp:'chor'}),newVoice({name:'Bass',clef:'bass',instr:'voice_oohs',grp:'chor'})];
    if(kind==='satbp')s.voices.push(newVoice({name:'Klavier rechts',grp:'klavier'}),newVoice({name:'Klavier links',clef:'bass',grp:'klavier'}));
  }else if(kind==='satb2'||kind==='satb2p'){
    s.voices=[newVoice({name:'Sopran',instr:'choir_aahs',grp:'chor'}),newVoice({name:'Alt',instr:'choir_aahs',grp:'chor',join:true}),newVoice({name:'Tenor',clef:'bass',instr:'voice_oohs',grp:'chor'}),newVoice({name:'Bass',clef:'bass',instr:'voice_oohs',grp:'chor',join:true})];
    if(kind==='satb2p')s.voices.push(newVoice({name:'Klavier rechts',grp:'klavier'}),newVoice({name:'Klavier links',clef:'bass',grp:'klavier'}));
  }else s.voices=[newVoice({name:'Melodie'})];
  return s;
}
/* ältere Stücke (Version 1) auf das neue Format bringen */
function migrate(s){
  if(!s||!Array.isArray(s.voices))return null;
  s.v=2;s.lay=Object.assign({num:'line',scale:100,land:false,lyr:13,ch:13},s.lay||{});s.marks=s.marks&&typeof s.marks==='object'?s.marks:{};
  ['title','sub','comp','foot'].forEach(k=>s[k]=String(s[k]||''));
  if(!METERS.includes(s.meter))s.meter='4/4';if(!KEYS.some(k=>k[0]===s.key))s.key='C';
  s.tempo=Math.max(20,Math.min(300,+s.tempo||100));s.pickup=+s.pickup||0;s.perLine=+s.perLine||0;s.chordPlay=!!s.chordPlay;
  const n=s.voices.length;
  s.voices=s.voices.map((v,i)=>{
    const nv=newVoice(v);
    if(!Array.isArray(v.verses))nv.verses=[String(v.lyrics||'')];
    nv.verses=nv.verses.map(x=>String(x||''));if(!nv.verses.length)nv.verses=[''];
    delete nv.lyrics;
    if(v.grp===undefined&&s.brace&&n>=2&&i>=n-2)nv.grp='klavier';
    if(!CLEFOCT[nv.clef])nv.clef='treble';
    nv.vol=typeof v.vol==='number'?v.vol:1;nv.name=String(nv.name||'');
    nv.ev=(v.ev||[]).filter(e=>e&&typeof e.d==='number'&&PARTS.includes(e.d)||(e&&[32,16,8,4,2,1].includes(e.d))).map(e=>{
      e.n=Array.isArray(e.n)?e.n.filter(x=>x&&STEPS.includes(x.s)).map(x=>({s:x.s,o:+x.o,a:+x.a||0})):[];if(!e.r&&!e.n.length)e.r=true;return e});
    return nv});
  if(!s.voices.length)s.voices=[newVoice({name:'Melodie'})];
  delete s.brace;s.id=s.id||uid();return s;
}

/* ---------- Liedtext-Hilfen ---------- */
function syllables(t){
  const out=[];clean(t).replace(/[|\[\]]/g,' ').split(/\s+/).filter(Boolean).forEach(w=>{
    if(w==='_'||w==='*'){out.push(w);return}
    const parts=w.split('-');parts.forEach((p,i)=>{if(p==='')return;out.push(p+(i<parts.length-1?'-':''))});
  });return out;
}
function slots(vc){const r=[];vc.ev.forEach((e,i)=>{const p=vc.ev[i-1];if(!e.r&&!(p&&p.t&&!p.r))r.push(i)});return r}
function joinTok(a){a=a.slice();while(a.length&&(a[a.length-1]==='*'||a[a.length-1]===''))a.pop();let o='';a.forEach((t,k)=>{o+=(k===0||a[k-1].endsWith('-'))?t:' '+t});return o}

/* ---------- Takte & Zeitachse ---------- */
function mk(s,b){return s.marks[b]||{}}
/* Taktart und Tonart je Takt, Taktlängen in Ticks */
function barInfo(s,nb){
  const out=[];let meter=s.meter,key=s.key;
  for(let b=0;b<nb;b++){const m=mk(s,b);if(m.meter&&METERS.includes(m.meter))meter=m.meter;if(m.key&&KEYS.some(k=>k[0]===m.key))key=m.key;
    const full=meterLen(meter),pk=s.pickup*3;out.push({meter,key,cap:(b===0&&pk>0&&pk<full)?pk:full,full})}
  return out;
}
/* Verteilt alle Ereignisse auf Takte. Liefert Token je Takt und Stimme. */
function layout(s){
  const est=Math.max(1,...s.voices.map(v=>Math.ceil(v.ev.reduce((a,e)=>a+ticksOf(e),0)/48)))+4;
  let BI=barInfo(s,est+Object.keys(s.marks).reduce((a,k)=>Math.max(a,+k+1),0));
  const capOf=b=>{while(b>=BI.length)BI=barInfo(s,BI.length*2);return BI[b].cap};
  const evBar=[],evToks=[],evOn=[];
  const vbars=s.voices.map((vc,vi)=>{
    const bars=[];let cur=[],pos=0,b=0,cap=capOf(0),acc={},abs=0;evBar[vi]=[];evToks[vi]=[];evOn[vi]=[];
    const ksAt=bb=>ksOf((BI[bb]||BI[BI.length-1]).key);
    const close=()=>{bars.push(cur);cur=[];pos=0;b++;cap=capOf(b);acc={}};
    vc.ev.forEach((e,i)=>{
      evBar[vi][i]=b;evToks[vi][i]=[];evOn[vi][i]=abs;
      const prev=vc.ev[i-1],cont=prev&&prev.t&&!prev.r&&!e.r;
      const mkTok=(written,ticks,k,last)=>{
        let accs=[];
        if(!e.r){const ks=ksAt(b);accs=[...e.n].sort((x,y)=>midi(x)-midi(y)).map(n=>{const key=n.s+n.o,exp=(key in acc)?acc[key]:ks[n.s];if(n.a!==exp){acc[key]=n.a;return n.a}return null})}
        const tok={start:pos,dur:written,ticks,rest:e.r,v:vi,i,k,first:k===0,last,syl:!e.r&&k===0&&!cont,accs,bar:b,e};
        cur.push(tok);evToks[vi][i].push(tok);pos+=ticks;abs+=ticks;
      };
      if(e.tp){ // Triolen werden nie geteilt
        mkTok(len(e),ticksOf(e),0,true);if(pos>=cap)close();return;
      }
      let L=len(e),k=0;
      while(L>0){
        let avail=Math.floor((cap-pos)/3);if(avail<=0){close();continue}
        const parts=decompose(Math.min(L,avail));
        parts.forEach(p=>{L-=p;mkTok(p,p*3,k++,L<=0)});
        if(pos>=cap)close();
      }
    });
    if(cur.length)bars.push(cur);
    return bars;
  });
  const nb=Math.max(1,...vbars.map(b=>b.length));
  BI=barInfo(s,Math.max(nb,BI.length));
  const barStart=[0];for(let b=0;b<nb+1;b++)barStart.push(barStart[b]+BI[Math.min(b,BI.length-1)].cap);
  return{vbars,nb,BI,barStart,evBar,evToks,evOn};
}

/* ---------- Notensysteme & Gruppen ---------- */
function staffPlan(s,idx){
  idx=idx||s.voices.map((_,i)=>i);
  const staves=[];idx.forEach((vi,k)=>{const v=s.voices[vi];if(k>0&&v.join&&staves.length&&staves[staves.length-1].length<4)staves[staves.length-1].push(vi);else staves.push([vi])});
  const groups=[];staves.forEach(st=>{const g=s.voices[st[0]].grp||'';const last=groups[groups.length-1];if(g&&last&&last.g===g)last.st.push(st);else groups.push({g,st:[st]})});
  return{staves,groups};
}

/* ---------- ABC erzeugen ---------- */
const ART_ABC={stac:'.',acc:'!>!',ten:'!tenuto!',ferm:'!fermata!'};
function chordClean(c){return String(c||'').replace(/["\\%\[\]|]/g,'').trim().slice(0,16)}
/* opt: {perLine, voices:[Indizes], forPrint} */
function makeABC(s,opt){
  opt=opt||{};const L=layout(s);const idx=opt.voices||s.voices.map((_,i)=>i);
  const {vbars,nb,BI}=L;const perLine=Math.max(1,opt.perLine||4);
  const ids=s.voices.map((v,i)=>'V'+(i+1));
  let abc='X:1\nT:'+(clean(s.title)||' ')+'\n';
  if(clean(s.sub))abc+='T:'+clean(s.sub)+'\n';
  if(clean(s.comp))abc+='C:'+clean(s.comp)+'\n';
  if(opt.partName)abc+='T:'+clean(opt.partName)+'\n';
  abc+='M:'+s.meter+'\nL:1/32\nQ:1/4='+(+s.tempo||100)+'\n';
  const num=(s.lay&&s.lay.num)||'line';
  if(num==='all')abc+='%%barnumbers 1\n';else if(num==='line')abc+='%%measurenb 0\n';
  const plan=staffPlan(s,idx);
  if(idx.length>1||plan.staves.some(st=>st.length>1)){
    const stStr=st=>st.length>1?'('+st.map(i=>ids[i]).join(' ')+')':ids[st[0]];
    abc+='%%score '+plan.groups.map(g=>{const inner=g.st.map(stStr).join(' ');return g.g==='klavier'?'{'+inner+'}':g.g==='chor'?'['+inner+']':inner}).join(' ')+'\n';
  }
  plan.staves.forEach(st=>{st.forEach((vi,k)=>{const v=s.voices[vi];
    let nm='';if(k===0&&(idx.length>1||opt.showName))nm=st.map(x=>clean(s.voices[x].name)).filter(Boolean).join(' / ');
    abc+='V:'+ids[vi]+' clef='+v.clef+(nm?' name="'+nm+'"':'')+(st.length>1?(k%2===0?' stem=up':' stem=down'):'')+'\n'})});
  abc+='K:'+s.key+'\n';
  // Zeilen bestimmen: manuelle Umbrüche und Tonartwechsel beginnen eine neue Zeile
  const lines=[];let cur=[];
  /* opt.maxW: verfügbare Breite – dichte Takte (viele Noten/Pausen) bekommen eine eigene Zeile, statt zusammengepresst zu werden */
  /* Platzbedarf je Takt wie bei abcjs gemessen: Sechzehntel ≈ 21, Achtel ≈ 30, Viertel ≈ 42 Einheiten */
  let bw=null;if(opt.maxW){bw=[];const lyrV=new Set(idx.filter(vi=>(s.voices[vi].verses||[]).some(x=>x&&String(x).trim())));
    for(let b=0;b<nb;b++){let mx=0;idx.forEach(vi=>{const t=(vbars[vi]&&vbars[vi][b])||[];let w=0;
      t.forEach(k=>{let x=21*Math.sqrt(Math.max(1,k.ticks)/6);if(lyrV.has(vi)&&!k.rest)x=Math.max(x,32);if(k.accs)x+=7*k.accs.filter(a=>a!=null).length;w+=x});mx=Math.max(mx,w)});
      bw.push(18+mx)}}
  let used=0;
  for(let b=0;b<nb;b++){const m=mk(s,b);const head=(lines.length===0&&!cur.length?(opt.headW0||110):(opt.headW||60));
    const tooWide=bw&&cur.length&&(used+bw[b]>opt.maxW*1.25);
    if(cur.length&&(cur.length>=perLine||tooWide||m.brk||m.pg||(m.key&&b>0)||(opt.brk&&opt.brk.has(b)))){lines.push(cur);cur=[];used=0}
    if(!cur.length)used=lines.length===0?(opt.headW0||110):(opt.headW||60);
    cur.push(b);if(bw)used+=bw[b]}
  if(cur.length)lines.push(cur);
  const g8=(BI0)=>{const [mn,md]=BI0.meter.split('/').map(Number);return(md===8&&mn%3===0)?36:(md===2?48:96/md)};
  const verses=s.voices.map(v=>v.verses.map(syllables));const vp=s.voices.map(v=>v.verses.map(()=>0));
  const hairOpen=s.voices.map(()=>null);
  lines.forEach((lb,li)=>{
    idx.forEach(vi=>{
      abc+='V:'+ids[vi]+'\n';const w=verses[vi].map(()=>[]);
      lb.forEach((b,bk)=>{
        const m=mk(s,b),prevM=mk(s,b-1);
        // Taktstrich vor dem Takt
        if(bk===0){if(m.rs)abc+='|:';if(m.vol)abc+='['+m.vol+' '}
        else abc+=(m.vol?m.vol:'')+' ';
        if(m.key&&b>0)abc+='[K:'+m.key+'] ';
        if(m.meter&&b>0)abc+='[M:'+m.meter+'] ';
        if(m.reh&&vi===idx[0])abc+='[P:'+clean(m.reh).replace(/[\]\[]/g,'').slice(0,4)+'] ';
        const bar=vbars[vi][b];const g=g8(BI[b]);
        if(!bar||!bar.length){abc+='x'+(BI[b].cap/3)}
        else bar.forEach((t,k)=>{
          const pr=bar[k-1];
          if(k>0){const beam=!pr.rest&&!t.rest&&pr.dur<=4&&t.dur<=4&&!t.e.tpS&&(pr.e.tp?t.e.tp:true)&&Math.floor(pr.start/g)===Math.floor(t.start/g);if(!beam)abc+=' '}
          const e=t.e;let pre='',post='';
          if(t.first){
            if(e.tpS)pre+='(3';
            if(e.sl1)pre+='(';
            if(e.ch)pre+='"'+chordClean(e.ch)+'"';
            if(e.he&&hairOpen[vi]){pre+=hairOpen[vi]==='<'?'!crescendo)!':'!diminuendo)!';hairOpen[vi]=null}
            if(e.dyn&&DYNS.includes(e.dyn))pre+='!'+e.dyn+'!';
            if(e.hs){pre+=e.hs==='<'?'!crescendo(!':'!diminuendo(!';hairOpen[vi]=e.hs}
            (e.art||[]).forEach(a=>{if(ART_ABC[a])pre+=ART_ABC[a]});
          }
          let txt;
          if(t.rest)txt='z'+durS(t.dur);
          else{
            const ns=[...e.n].sort((x,y)=>midi(x)-midi(y));
            const ps=ns.map((n,j)=>(t.accs[j]!=null?ACC[t.accs[j]]||'':'')+pitchABC(n));
            txt=(ps.length>1?'['+ps.join('')+']':ps[0])+durS(t.dur);
            if(!t.last||e.t)txt+='-';
          }
          if(t.last&&e.sl2)post+=')';
          abc+=pre;t.at=abc.length;abc+=txt+post;
          if(!t.rest)verses[vi].forEach((sy,vn)=>{if(t.syl)w[vn].push(vp[vi][vn]<sy.length?sy[vp[vi][vn]++]:'*');else w[vn].push('*')});
        });
        // unvollständigen Takt unsichtbar auffüllen, damit alle Taktstriche bündig sind
        if(bar&&bar.length){const used=bar.reduce((x,t)=>x+t.ticks,0),miss=Math.floor((BI[b].cap-used)/3);if(miss>0)decompose(miss).forEach(p=>{abc+=' x'+durS(p)})}
        // Taktstrich nach dem Takt
        const nm=mk(s,b+1),last=b===nb-1,lineEnd=bk===lb.length-1;
        let bl;
        if(last)bl=m.re?' :|]':' |]';
        else if(lineEnd)bl=m.re?' :|':m.vol===2?' ||':' |';
        else if(m.re&&nm.rs)bl=' ::';else if(m.re)bl=' :|';else if(nm.rs)bl=' |:';else bl=m.vol===2?' ||':' |';
        abc+=bl;
      });
      abc+='\n';
      w.forEach(arr=>{if(arr.some(x=>x!=='*')){let line='';arr.forEach((x,k)=>{line+=(k===0||arr[k-1].endsWith('-'))?x:' '+x});abc+='w: '+line+'\n'}});
    });
  });
  return{abc,L,lines};
}
