/* Notenpult – Dateien: Speichern, PDF, MusicXML, MIDI, ZIP */
'use strict';
const isApp=!!window.npfs; // Windows-App (Electron)
const ALLOWED_ONLINE=['pdf','zip','json','txt','csv','html','svg','md'];
const safeName=t=>(clean(t)||'Noten').replace(/[\/:*?<>|]/g,'-').replace(/\s+/g,' ').trim().slice(0,80)||'Noten';
const fname=ext=>safeName(song.title)+'.'+ext;

/* Datei an den Nutzer geben (App: Speichern-Dialog, online: Download, ggf. als ZIP) */
async function saveOut(name,data,label){
  if(isApp){try{const p=await npfs.saveAs(name,data instanceof Blob?new Uint8Array(await data.arrayBuffer()):data);if(p){toast('Gespeichert: '+p);return true}return false}catch(e){toast('Speichern fehlgeschlagen: '+e.message);return false}}
  const ext=name.split('.').pop().toLowerCase();
  if(window.NP_PWA)return pwaSave(name,data);
  if(!ALLOWED_ONLINE.includes(ext)){
    if(!window.JSZip){toast('ZIP-Baustein fehlt');return false}
    const z=new JSZip();z.file(name,data);data=await z.generateAsync({type:'blob'});name=name.replace(/\.[^.]+$/,'')+'.zip';
  }
  let dl=null;try{dl=window.claude&&claude.use?await claude.use('downloads'):null}catch(e){}
  if(!dl){
    if(location.protocol==='file:'){const u=URL.createObjectURL(data instanceof Blob?data:new Blob([data]));const a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),5000);toast('Gespeichert: '+name);return true}
    toast('Speichern ist hier nicht möglich – nutze die Windows-App oder einen Browser');return false}
  try{await dl.save({filename:name,data});toast('Gespeichert: '+name);return true}
  catch(e){toast(e&&e.code==='declined'?'Abgebrochen':e&&e.code==='host_unavailable'?'Diese App kann keine Dateien speichern – öffne das Hardchor-Notenpult im Browser':'Speichern fehlgeschlagen');return false}
}

/* Handy-Web-App: Datei teilen (z. B. an OneDrive) oder herunterladen */
const MIME={pdf:'application/pdf',zip:'application/zip',mid:'audio/midi',mp3:'audio/mpeg',musicxml:'application/vnd.recordare.musicxml+xml',json:'application/json',notenpult:'application/json'};
function pwaDownload(name,blob){const u=URL.createObjectURL(blob);const a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),8000);toast('Heruntergeladen: '+name+' (Ordner „Downloads“)');return true}
async function pwaSave(name,data){
  const ext=name.split('.').pop().toLowerCase();
  const blob=data instanceof Blob?data:new Blob([data],{type:MIME[ext]||'application/octet-stream'});
  let file=null;try{file=new File([blob],name,{type:blob.type||MIME[ext]||'application/octet-stream'})}catch(e){}
  if(file&&navigator.canShare&&navigator.share&&/Android|iPhone|iPad/i.test(navigator.userAgent)){
    try{if(navigator.canShare({files:[file]})){await navigator.share({files:[file],title:name});toast('Geteilt: '+name);return true}}
    catch(e){if(e&&e.name==='AbortError'){toast('Abgebrochen');return false}}
  }
  return pwaDownload(name,blob);
}

/* ---------- PDF ---------- */
function svgToCanvas(svg,scale){
  return new Promise((res,rej)=>{
    const r=svg.getBoundingClientRect(),w=Math.ceil(r.width),h=Math.ceil(r.height);
    const c=svg.cloneNode(true);c.setAttribute('xmlns','http://www.w3.org/2000/svg');c.setAttribute('width',w);c.setAttribute('height',h);
    if(!c.getAttribute('viewBox'))c.setAttribute('viewBox','0 0 '+w+' '+h);
    const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(c)],{type:'image/svg+xml'}));
    const img=new Image();img.onload=()=>{const cv=document.createElement('canvas');cv.width=w*scale;cv.height=h*scale;const x=cv.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,cv.width,cv.height);x.drawImage(img,0,0,cv.width,cv.height);URL.revokeObjectURL(url);res({cv,w,h})};
    img.onerror=()=>{URL.revokeObjectURL(url);rej(new Error('Bild'))};img.src=url;
  });
}
/* Erzeugt eine PDF-Seite(n) in pdf (neues Dokument, wenn pdf fehlt). voices: Indizes */
async function pdfPages(pdf,voices,partName){
  if(!window.jspdf)throw new Error('PDF-Baustein noch nicht geladen');
  const land=!!(song.lay&&song.lay.land),sc=((song.lay&&song.lay.scale)||100)/100;
  const PW=land?297:210,PH=land?210:297;
  if(!pdf)pdf=new jspdf.jsPDF({unit:'mm',format:'a4',orientation:land?'landscape':'portrait'});else pdf.addPage('a4',land?'landscape':'portrait');
  const M=15,W=PW-2*M,Hmax=PH-M-12;
  const box=$('pdfbox');box.innerHTML='';box.style.width=Math.round(820*(land?1.42:1))+'px';
  const z=(song.lay&&song.lay.lyr)||13;const per=song.perLine||Math.max(1,(land?6:4)-(z>=22?2:z>=16?1:0));
  const R=makeABC(song,{perLine:per,voices,partName,showName:!!partName});
  const sw=Math.round((land?1060:740)/sc);
  ABCJS.renderAbc(box,R.abc,{oneSvgPerLine:true,staffwidth:sw,paddingtop:4,paddingbottom:4,paddingleft:4,paddingright:4,format:{titlefont:'Georgia 24',subtitlefont:'Helvetica 12',composerfont:'Helvetica 12',vocalfont:'Helvetica '+((song.lay&&song.lay.lyr)||13),gchordfont:'Helvetica '+((song.lay&&song.lay.ch)||13),partsfont:'Helvetica 12',measurefont:'Helvetica 9'}});
  const svgs=[...box.querySelectorAll('svg')];
  // erstes SVG enthält Titel + erste Zeile
  let y=M,first=true;const startPage=pdf.getNumberOfPages();
  for(let k=0;k<svgs.length;k++){
    const {cv,w,h}=await svgToCanvas(svgs[k],3);const mm=W/w,hh=h*mm;
    const lineBars=R.lines[k-(svgs.length-R.lines.length)]||[];
    const wantPg=lineBars.length&&mk(song,lineBars[0]).pg;
    if((y+hh>Hmax&&y>M)||(wantPg&&y>M)){pdf.addPage('a4',land?'landscape':'portrait');y=M}
    pdf.addImage(cv.toDataURL('image/jpeg',0.9),'JPEG',M,y,W,hh);y+=hh+2.5;first=false;
  }
  box.innerHTML='';
  return{pdf,startPage};
}
function pdfFooter(pdf,from,to,label){
  const land=!!(song.lay&&song.lay.land),PW=land?297:210,PH=land?210:297;
  for(let i=from;i<=to;i++){pdf.setPage(i);pdf.setFontSize(9);pdf.setTextColor(110);
    pdf.text((label?label+' – ':'')+'Seite '+(i-from+1)+' / '+(to-from+1),PW-15,PH-7,{align:'right'});
    if(clean(song.foot))pdf.text(clean(song.foot).slice(0,120),15,PH-7)}
}
async function makeScorePdf(){const {pdf}=await pdfPages(null,null);pdfFooter(pdf,1,pdf.getNumberOfPages());return pdf}
/* Einzelstimmen: Klavier-Gruppen bleiben zusammen, sonst jede Stimme einzeln */
function partList(){
  const parts=[];let i=0;const V=song.voices;
  while(i<V.length){if(V[i].grp==='klavier'){const g=[i];while(i+1<V.length&&V[i+1].grp==='klavier'){i++;g.push(i)}parts.push({name:V[g[0]].name.replace(/\s*(rechts|links|rechte Hand|linke Hand)$/i,'')||'Klavier',voices:g})}
    else parts.push({name:V[i].name||('Stimme '+(i+1)),voices:[i]});i++}
  return parts.map(p=>{if(p.voices.length>1&&/^(Rechte|Klavier)/i.test(p.name))p.name='Klavier';return p});
}
async function makePartPdf(p){
  const pp=partList()[p];const sv=song.voices;
  // für Einzelstimmen: verbundene Systeme auftrennen
  const joins=sv.map(v=>v.join);if(pp.voices.length===1)sv[pp.voices[0]].join=false;
  try{const {pdf}=await pdfPages(null,pp.voices,pp.name);pdfFooter(pdf,1,pdf.getNumberOfPages(),pp.name);return pdf}
  finally{sv.forEach((v,i)=>v.join=joins[i])}
}

/* ---------- MusicXML Export ---------- */
const XTYPE={32:'whole',16:'half',8:'quarter',4:'eighth',2:'16th',1:'32nd'};
const xesc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const XACC={'1':'sharp','-1':'flat','0':'natural','2':'double-sharp','-2':'flat-flat'};
const CLEFX={treble:['G',2,0],bass:['F',4,0],alto:['C',3,0],tenor:['C',4,0],'treble-8':['G',2,-1]};
function harmonyXml(c){
  const m=/^([A-H])(#|b)?(.*?)(?:\/([A-H])(#|b)?)?$/.exec(String(c||'').trim());if(!m)return'';
  let step=m[1]==='H'?'B':m[1];let alt=m[2]==='#'?1:m[2]==='b'?-1:0;if(m[1]==='B'&&!m[2]){/* deutsch B = Bb? nur wenn kein H verwendet: als B belassen */}
  const q=m[3]||'';const ql=q.toLowerCase();
  let kind='major';
  if(/^m7b5|ø/.test(ql))kind='half-diminished';else if(/dim7/.test(ql))kind='diminished-seventh';else if(/dim|°/.test(ql))kind='diminished';
  else if(/aug|\+/.test(ql))kind='augmented';else if(/^(maj7|j7)/.test(ql))kind='major-seventh';else if(/^(m|min|-)(maj7)/.test(ql))kind='major-minor';
  else if(/^(m|min|-)7/.test(ql))kind='minor-seventh';else if(/^(m|min|-)6/.test(ql))kind='minor-sixth';else if(/^(m|min|-)9/.test(ql))kind='minor-ninth';else if(/^(m|min|-)/.test(ql))kind='minor';
  else if(/^sus4|^sus$/.test(ql))kind='suspended-fourth';else if(/^sus2/.test(ql))kind='suspended-second';
  else if(/^7/.test(ql))kind='dominant';else if(/^9/.test(ql))kind='dominant-ninth';else if(/^6/.test(ql))kind='major-sixth';
  let x='<harmony><root><root-step>'+step+'</root-step>'+(alt?'<root-alter>'+alt+'</root-alter>':'')+'</root><kind text="'+xesc(q)+'">'+kind+'</kind>';
  if(m[4]){const bs=m[4]==='H'?'B':m[4];const ba=m[5]==='#'?1:m[5]==='b'?-1:0;x+='<bass><bass-step>'+bs+'</bass-step>'+(ba?'<bass-alter>'+ba+'</bass-alter>':'')+'</bass>'}
  return x+'</harmony>';
}
function exportMusicXML(){
  const s=song,L=layout(s),{vbars,nb,BI}=L;
  const plan=staffPlan(s);
  // Parts bauen: Klavier-Gruppe = ein Part mit mehreren Systemen, sonst ein Part je System
  const parts=[];
  plan.groups.forEach(g=>{
    if(g.g==='klavier')parts.push({staves:g.st,grp:'',name:'Klavier'});
    else g.st.forEach(st=>parts.push({staves:[st],grp:g.g,name:st.map(i=>s.voices[i].name).join(' / ')}));
  });
  const verses=s.voices.map(v=>v.verses.map(syllables));
  // Silben je Ereignis vorberechnen
  const sylAt=s.voices.map((v,vi)=>{const sl=slots(v);const m=new Map();sl.forEach((ei,k)=>{m.set(ei,verses[vi].map(arr=>arr[k]))});return m});
  let x='<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise version="4.0">\n';
  x+='<work><work-title>'+xesc(s.title||'Ohne Titel')+'</work-title></work>\n';
  if(s.sub)x+='<movement-title>'+xesc(s.sub)+'</movement-title>\n';
  x+='<identification>'+(s.comp?'<creator type="composer">'+xesc(s.comp)+'</creator>':'')+(s.foot?'<rights>'+xesc(s.foot)+'</rights>':'')+'<encoding><software>Hardchor-Notenpult</software><encoding-date>'+new Date().toISOString().slice(0,10)+'</encoding-date></encoding></identification>\n';
  x+='<part-list>\n';let gOpen=false;
  parts.forEach((p,pi)=>{
    if(p.grp==='chor'&&!gOpen){x+='<part-group type="start" number="1"><group-symbol>bracket</group-symbol><group-barline>yes</group-barline></part-group>\n';gOpen=true}
    if(p.grp!=='chor'&&gOpen){x+='<part-group type="stop" number="1"/>\n';gOpen=false}
    const v0=s.voices[p.staves[0][0]];const ins=INSTR.find(i=>i[0]===instOf(v0));
    x+='<score-part id="P'+(pi+1)+'"><part-name>'+xesc(p.name||('Stimme '+(pi+1)))+'</part-name><score-instrument id="P'+(pi+1)+'-I1"><instrument-name>'+xesc(ins?ins[1]:'Klavier')+'</instrument-name></score-instrument><midi-instrument id="P'+(pi+1)+'-I1"><midi-channel>'+((pi%15)+1+((pi%15)>=9?1:0))+'</midi-channel><midi-program>'+(ins?ins[2]:1)+'</midi-program></midi-instrument></score-part>\n';
  });
  if(gOpen)x+='<part-group type="stop" number="1"/>\n';
  x+='</part-list>\n';
  parts.forEach((p,pi)=>{
    x+='<part id="P'+(pi+1)+'">\n';
    const vlist=[];p.staves.forEach((st,si)=>st.forEach((vi,k)=>vlist.push({vi,staff:si+1,voice:vlist.length+1,stem:st.length>1?(k%2===0?'up':'down'):null})));
    const hair=vlist.map(()=>null);
    for(let b=0;b<nb;b++){
      const m=mk(s,b),bi=BI[b],prev=b>0?BI[b-1]:null;
      x+='<measure number="'+(s.pickup&&b===0?0:(s.pickup?b:b+1))+'"'+(s.pickup&&b===0?' implicit="yes"':'')+'>\n';
      if(b>0&&(m.brk||m.pg||m.key))x+='<print'+(m.pg?' new-page="yes"':' new-system="yes"')+'/>\n';
      if(m.rs||m.vol){x+='<barline location="left">'+(m.rs?'<bar-style>heavy-light</bar-style><repeat direction="forward"/>':'')+(m.vol?'<ending number="'+m.vol+'" type="start"/>':'')+'</barline>\n'}
      if(b===0||bi.key!==prev.key||bi.meter!==prev.meter){
        x+='<attributes>'+(b===0?'<divisions>'+TPQ+'</divisions>':'');
        if(b===0||bi.key!==prev.key)x+='<key><fifths>'+keyN(bi.key)+'</fifths></key>';
        if(b===0||bi.meter!==prev.meter){const [n,d]=bi.meter.split('/');x+='<time><beats>'+n+'</beats><beat-type>'+d+'</beat-type></time>'}
        if(b===0){if(p.staves.length>1)x+='<staves>'+p.staves.length+'</staves>';
          p.staves.forEach((st,si)=>{const c=CLEFX[s.voices[st[0]].clef]||CLEFX.treble;x+='<clef'+(p.staves.length>1?' number="'+(si+1)+'"':'')+'><sign>'+c[0]+'</sign><line>'+c[1]+'</line>'+(c[2]?'<clef-octave-change>'+c[2]+'</clef-octave-change>':'')+'</clef>'})}
        x+='</attributes>\n';
      }
      if(b===0&&pi===0)x+='<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>'+(+s.tempo||100)+'</per-minute></metronome></direction-type><sound tempo="'+(+s.tempo||100)+'"/></direction>\n';
      if(m.reh&&pi===0)x+='<direction placement="above"><direction-type><rehearsal>'+xesc(m.reh)+'</rehearsal></direction-type></direction>\n';
      vlist.forEach((vv,k)=>{
        if(k>0)x+='<backup><duration>'+bi.cap+'</duration></backup>\n';
        const bar=vbars[vv.vi][b];
        if(!bar||!bar.length){x+='<note><rest measure="yes"/><duration>'+bi.cap+'</duration><voice>'+vv.voice+'</voice>'+(p.staves.length>1?'<staff>'+vv.staff+'</staff>':'')+'</note>\n';return}
        let used=0;
        bar.forEach(t=>{
          const e=t.e;used+=t.ticks;
          if(t.first){
            if(e.ch)x+=harmonyXml(e.ch)+'\n';
            if(e.dyn)x+='<direction placement="below"><direction-type><dynamics><'+e.dyn+'/></dynamics></direction-type>'+(p.staves.length>1?'<staff>'+vv.staff+'</staff>':'')+'</direction>\n';
            if(e.he&&hair[k]){x+='<direction><direction-type><wedge type="stop"/></direction-type></direction>\n';hair[k]=null}
            if(e.hs){x+='<direction placement="below"><direction-type><wedge type="'+(e.hs==='<'?'crescendo':'diminuendo')+'"/></direction-type></direction>\n';hair[k]=e.hs}
          }
          const base=PARTS.includes(t.dur)&&[48,24,12,6,3].includes(t.dur)?t.dur/1.5:t.dur;const dot=[48,24,12,6,3].includes(t.dur);
          const notesArr=t.rest?[null]:[...e.n].sort((a,b)=>midi(a)-midi(b)).map((n,j)=>({n,acc:t.accs[j]}));
          notesArr.forEach((nn,j)=>{
            x+='<note>'+(j>0?'<chord/>':'');
            if(!nn)x+='<rest/>';else x+='<pitch><step>'+nn.n.s+'</step>'+(nn.n.a?'<alter>'+nn.n.a+'</alter>':'')+'<octave>'+nn.n.o+'</octave></pitch>';
            x+='<duration>'+t.ticks+'</duration>';
            const tieStop=!t.first||(t.first&&e.r===false&&(()=>{const pe=s.voices[vv.vi].ev[t.i-1];return pe&&pe.t&&!pe.r})());
            const tieStart=nn&&(!t.last||e.t);
            if(nn&&tieStop)x+='<tie type="stop"/>';if(tieStart)x+='<tie type="start"/>';
            x+='<voice>'+vv.voice+'</voice><type>'+(XTYPE[base]||'quarter')+'</type>'+(dot?'<dot/>':'');
            if(nn&&nn.acc!=null&&XACC[nn.acc])x+='<accidental>'+XACC[nn.acc]+'</accidental>';
            if(e.tp)x+='<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';
            if(vv.stem&&nn)x+='<stem>'+vv.stem+'</stem>';
            if(p.staves.length>1)x+='<staff>'+vv.staff+'</staff>';
            let no='';
            if(nn&&tieStop)no+='<tied type="stop"/>';if(tieStart)no+='<tied type="start"/>';
            if(j===0&&t.first){
              if(e.tpS)no+='<tuplet type="start" bracket="yes"/>';
              if(e.tp&&!e.tpS){const ev=s.voices[vv.vi].ev;let c=0,q=t.i;while(q>=0&&ev[q].tp&&!ev[q].tpS){c++;q--}if(c===2||!(ev[t.i+1]&&ev[t.i+1].tp&&!ev[t.i+1].tpS))no+='<tuplet type="stop"/>'}
              if(e.sl1)no+='<slur type="start" number="1"/>';
              const art=e.art||[];const ar=(art.includes('stac')?'<staccato/>':'')+(art.includes('acc')?'<accent/>':'')+(art.includes('ten')?'<tenuto/>':'');
              if(ar)no+='<articulations>'+ar+'</articulations>';if(art.includes('ferm'))no+='<fermata type="upright"/>';
            }
            if(j===0&&t.last&&e.sl2)no+='<slur type="stop" number="1"/>';
            if(no)x+='<notations>'+no+'</notations>';
            if(j===0&&t.first&&t.syl){const sy=sylAt[vv.vi].get(t.i)||[];
              sy.forEach((tk,vn)=>{if(!tk||tk==='*'||tk==='_')return;const hy=tk.endsWith('-');const txt=tk.replace(/-$/,'').replace(/~/g,' ');
                // Vorgänger-Silbe mit Bindestrich?
                const sl=slots(s.voices[vv.vi]);const pos=sl.indexOf(t.i);const prevTk=pos>0?(verses[vv.vi][vn]||[])[pos-1]:null;const cont=prevTk&&prevTk.endsWith('-');
                const sb=cont?(hy?'middle':'end'):(hy?'begin':'single');
                x+='<lyric number="'+(vn+1)+'"><syllabic>'+sb+'</syllabic><text>'+xesc(txt)+'</text></lyric>'})}
            x+='</note>\n';
          });
        });
        if(used<bi.cap&&!(b===nb-1)){x+='<forward><duration>'+(bi.cap-used)+'</duration><voice>'+vv.voice+'</voice>'+(p.staves.length>1?'<staff>'+vv.staff+'</staff>':'')+'</forward>\n'}
        else if(used<bi.cap)x+='<forward><duration>'+(bi.cap-used)+'</duration></forward>\n';
      });
      // rechter Taktstrich
      const nm=mk(s,b+1);let endVol=null;
      if(m.vol===1||mk(s,b).vol===2){endVol=m.vol}
      // Klammer 1 endet am Wiederholungsende, Klammer 2 nach einem Takt
      let openVol=null;for(let q=b;q>=0&&q>b-16;q--){const mq=mk(s,q);if(mq.vol){openVol={n:mq.vol,b:q};break}if(q<b&&(mq.re))break}
      let stopVol='';if(openVol){if(openVol.n===1&&m.re)stopVol='<ending number="1" type="stop"/>';else if(openVol.n===2&&(nm.vol||nm.rs||b===nb-1||b===openVol.b))stopVol='<ending number="2" type="discontinue"/>'}
      if(m.re||stopVol||b===nb-1)x+='<barline location="right">'+(m.re?'<bar-style>light-heavy</bar-style>':b===nb-1?'<bar-style>light-heavy</bar-style>':'')+stopVol+(m.re?'<repeat direction="backward"/>':'')+'</barline>\n';
      x+='</measure>\n';
    }
    x+='</part>\n';
  });
  x+='</score-partwise>\n';
  return x;
}

/* ---------- MusicXML Import ---------- */
const PROG2INST=p=>{const m=[[1,8,'acoustic_grand_piano'],[5,6,'electric_piano_1'],[17,24,'church_organ'],[25,32,'acoustic_guitar_nylon'],[33,40,'electric_bass_finger'],[41,41,'violin'],[42,42,'violin'],[43,44,'cello'],[45,52,'string_ensemble_1'],[53,53,'choir_aahs'],[54,55,'voice_oohs'],[57,64,'trumpet'],[65,72,'alto_sax'],[72,72,'clarinet'],[73,80,'flute']];const r=m.find(x=>p>=x[0]&&p<=x[1]);return r?r[2]:'acoustic_grand_piano'};
async function readScoreFile(file){
  const name=file.name.toLowerCase();
  if(name.endsWith('.mxl')||name.endsWith('.zip')){
    if(!window.JSZip)throw new Error('ZIP-Baustein fehlt');
    const z=await JSZip.loadAsync(await file.arrayBuffer());let path=null;
    const c=z.file('META-INF/container.xml');if(c){const d=new DOMParser().parseFromString(await c.async('string'),'application/xml');const rf=d.querySelector('rootfile');if(rf)path=rf.getAttribute('full-path')}
    if(!path){const f=Object.keys(z.files).find(n=>/\.(musicxml|xml)$/i.test(n)&&!n.startsWith('META-INF'));path=f}
    if(!path||!z.file(path))throw new Error('Keine Noten in der Datei gefunden');
    return importMusicXML(await z.file(path).async('string'));
  }
  if(name.endsWith('.mscz'))throw new Error('MuseScore-Dateien bitte in MuseScore als MusicXML exportieren');
  const txt=await file.text();
  if(/<score-partwise|<score-timewise/.test(txt))return importMusicXML(txt);
  const j=JSON.parse(txt);const s=migrate(j);if(!s)throw new Error('Unbekanntes Format');return s;
}
function importMusicXML(txt){
  const d=new DOMParser().parseFromString(txt,'application/xml');
  if(d.querySelector('parsererror'))throw new Error('Die Datei ist kein gültiges MusicXML');
  if(d.querySelector('score-timewise'))throw new Error('Dieses MusicXML-Format (timewise) wird nicht unterstützt');
  const q=(el,sel)=>el.querySelector(sel),qt=(el,sel)=>{const x=el.querySelector(sel);return x?x.textContent.trim():''};
  const s=newSong({title:qt(d,'work-title')||qt(d,'movement-title')||'Import',sub:d.querySelector('work-title')?qt(d,'movement-title'):'',comp:qt(d,'creator[type="composer"]'),foot:qt(d,'rights')});
  // Gruppen
  const plist=q(d,'part-list');const pinfo={};let inBracket=false;
  [...(plist?plist.children:[])].forEach(el=>{
    if(el.tagName==='part-group'){const t=el.getAttribute('type');if(t==='start')inBracket=qt(el,'group-symbol')==='bracket';else inBracket=false}
    if(el.tagName==='score-part'){pinfo[el.getAttribute('id')]={name:qt(el,'part-name'),prog:+qt(el,'midi-program')||1,bracket:inBracket}}
  });
  const voices=[];const vmap=new Map();let firstKey=null,firstMeter=null,tempo=null;
  const marks={};const pickupTicks={v:0};
  [...d.querySelectorAll('part')].forEach(part=>{
    const pid=part.getAttribute('id'),info=pinfo[pid]||{name:'',prog:1};
    let div=1,staves=1;const clefs={};const partVoices=[];
    const getV=(staff,vno)=>{const key=pid+'|'+staff+'|'+vno;if(!vmap.has(key)){
        const sameStaff=partVoices.filter(x=>x.staff===staff);
        const v=newVoice({name:info.name+(staves>1?(staff===1?' rechts':' links'):'')+(sameStaff.length?' '+(sameStaff.length+1):''),clef:clefs[staff]||'treble',instr:PROG2INST(info.prog),grp:staves>1?'klavier':(info.bracket?'chor':''),join:sameStaff.length>=1&&sameStaff.length<4});
        const o={v,staff,pos:0,ly:[],last:null,vi:0};vmap.set(key,o);partVoices.push(o);
      }return vmap.get(key)};
    let mStart=0;const pending={};
    [...part.querySelectorAll(':scope > measure')].forEach((meas,mi)=>{
      let cur=0,maxCur=0,lastStart=0;
      [...meas.children].forEach(el=>{
        const tg=el.tagName;
        if(tg==='attributes'){
          const dv=q(el,'divisions');if(dv)div=+dv.textContent||1;
          const st=q(el,'staves');if(st)staves=+st.textContent||1;
          const k=q(el,'key fifths');if(k){const f=+k.textContent;const kk=(KEYS.find(x=>x[1]===f)||KEYS[0])[0];if(firstKey==null)firstKey=kk;else if(mi>0)(marks[mi]=marks[mi]||{}).key=kk}
          const tm=q(el,'time');if(tm){const mt=qt(tm,'beats')+'/'+qt(tm,'beat-type');if(METERS.includes(mt)){if(firstMeter==null)firstMeter=mt;else if(mi>0)(marks[mi]=marks[mi]||{}).meter=mt}}
          el.querySelectorAll('clef').forEach(c=>{const n=+(c.getAttribute('number')||1);const sg=qt(c,'sign'),ln=+qt(c,'line'),oc=+(qt(c,'clef-octave-change')||0);
            clefs[n]=sg==='F'?'bass':sg==='C'?(ln===4?'tenor':'alto'):(oc===-1?'treble-8':'treble');partVoices.filter(x=>x.staff===n&&!x.v.ev.length).forEach(x=>x.v.clef=clefs[n])});
        }else if(tg==='backup'){cur-=(+qt(el,'duration')||0)*TPQ/div}
        else if(tg==='forward'){cur+=(+qt(el,'duration')||0)*TPQ/div;maxCur=Math.max(maxCur,cur)}
        else if(tg==='direction'){
          const st=+(qt(el,'staff')||1);
          const dy=q(el,'dynamics');if(dy&&dy.firstElementChild){const n=dy.firstElementChild.tagName;if(DYNS.includes(n))pending['dyn'+st]=n}
          const wd=q(el,'wedge');if(wd){const t=wd.getAttribute('type');if(t==='crescendo')pending['hs'+st]='<';else if(t==='diminuendo')pending['hs'+st]='>';else if(t==='stop'){const pv=partVoices.find(x=>x.staff===st&&x.last);if(pv&&pv.last)pv.last.he=true}}
          const rh=q(el,'rehearsal');if(rh)(marks[mi]=marks[mi]||{}).reh=rh.textContent.trim().slice(0,4);
          const pm=q(el,'per-minute');if(pm&&tempo==null)tempo=+pm.textContent;
          const sd=q(el,'sound[tempo]');if(sd&&tempo==null)tempo=+sd.getAttribute('tempo');
        }else if(tg==='harmony'){
          const rs=qt(el,'root-step'),ra=+(qt(el,'root-alter')||0),kd=q(el,'kind');const kt=kd?(kd.getAttribute('text')||''):'';
          const kmap={'major':'','minor':'m','dominant':'7','major-seventh':'maj7','minor-seventh':'m7','diminished':'dim','augmented':'aug','half-diminished':'m7b5','diminished-seventh':'dim7','suspended-fourth':'sus4','suspended-second':'sus2','major-sixth':'6','minor-sixth':'m6','dominant-ninth':'9','minor-ninth':'m9','major-minor':'m(maj7)'};
          let c=(rs==='B'?'H':rs)+(ra===1?'#':ra===-1?'b':'');if(rs==='B'&&ra===-1)c='B';
          c+=kt||kmap[kd?kd.textContent.trim():'major']||'';
          const bs=qt(el,'bass-step');if(bs){const ba=+(qt(el,'bass-alter')||0);c+='/'+(bs==='B'?(ba===-1?'B':'H'):bs)+(ba===1?'#':ba===-1&&bs!=='B'?'b':'')}
          if(rs)pending.ch=c;
        }else if(tg==='barline'){
          const loc=el.getAttribute('location')||'right';
          if(q(el,'repeat[direction="forward"]'))(marks[mi]=marks[mi]||{}).rs=true;
          if(q(el,'repeat[direction="backward"]'))(marks[mi]=marks[mi]||{}).re=true;
          const en=q(el,'ending[type="start"]');if(en){const n=parseInt(en.getAttribute('number'),10);if(n===1||n===2)(marks[mi]=marks[mi]||{}).vol=n}
        }else if(tg==='print'){if(mi>0){if(el.getAttribute('new-page')==='yes')(marks[mi]=marks[mi]||{}).pg=true;else if(el.getAttribute('new-system')==='yes')(marks[mi]=marks[mi]||{}).brk=true}}
        else if(tg==='note'){
          if(q(el,'grace')||q(el,'cue'))return;
          const staff=+(qt(el,'staff')||1),vno=qt(el,'voice')||'1';const o=getV(staff,vno);
          const isChord=!!q(el,'chord');const durT=Math.round((+qt(el,'duration')||0)*TPQ/div);
          const start=isChord?lastStart:cur;
          if(!isChord){lastStart=cur;cur+=durT;maxCur=Math.max(maxCur,cur)}
          const absStart=mStart+start;
          const pitch=q(el,'pitch');
          if(isChord&&o.last&&!o.last.r&&pitch){o.last.n.push({s:qt(pitch,'step'),o:+qt(pitch,'octave'),a:Math.round(+(qt(pitch,'alter')||0))});return}
          if(absStart>o.pos+1){addRests(o.v,Math.round((absStart-o.pos)/3));o.pos=absStart}
          const tm=q(el,'time-modification');const isTrip=tm&&qt(tm,'actual-notes')==='3'&&qt(tm,'normal-notes')==='2';
          const typ=qt(el,'type');const dots=el.querySelectorAll('dot').length;
          const TY={whole:32,half:16,quarter:8,eighth:4,'16th':2,'32nd':1,breve:32};
          let evs=[];
          const rest=!!q(el,'rest');
          const base={r:rest,n:rest||!pitch?[]:[{s:qt(pitch,'step'),o:+qt(pitch,'octave'),a:Math.round(+(qt(pitch,'alter')||0))}],t:false};
          if(!base.r&&!base.n.length)base.r=true;
          if(isTrip&&TY[typ]){evs=[Object.assign({},base,{d:TY[typ],dot:dots===1,tp:3})]}
          else if(TY[typ]&&dots<=1&&(dots?TY[typ]*1.5:TY[typ])*3===durT){evs=[Object.assign({},base,{d:TY[typ],dot:dots===1})]}
          else{const L32=Math.round(durT/3);decompose(L32).forEach((p,k,arr)=>{const dot=[48,24,12,6,3].includes(p);const d=dot?p/1.5:p;evs.push(Object.assign(clone(base),{d:d>32?32:d,dot,t:!base.r&&k<arr.length-1}))})}
          if(!evs.length)return;
          const e0=evs[0],eL=evs[evs.length-1];
          q(el,'tie[type="start"]')&&!base.r&&(eL.t=true);
          const nt=q(el,'notations');
          if(nt){
            if(q(nt,'tuplet[type="start"]')&&e0.tp)e0.tpS=true;
            if(q(nt,'slur[type="start"]'))e0.sl1=true;if(q(nt,'slur[type="stop"]'))eL.sl2=true;
            const art=[];if(q(nt,'staccato'))art.push('stac');if(q(nt,'accent'))art.push('acc');if(q(nt,'tenuto'))art.push('ten');if(q(nt,'fermata'))art.push('ferm');if(art.length)e0.art=art;
          }
          const pd=pending['dyn'+staff];if(pd&&!rest){e0.dyn=pd;delete pending['dyn'+staff]}
          const ph=pending['hs'+staff];if(ph&&!rest){e0.hs=ph;delete pending['hs'+staff]}
          if(pending.ch&&staff===1){e0.ch=pending.ch;delete pending.ch}
          // Silben
          el.querySelectorAll('lyric').forEach(ly=>{const n=Math.max(1,parseInt(ly.getAttribute('number'),10)||1);if(n>6)return;const tx=qt(ly,'text');if(!tx)return;const sb=qt(ly,'syllabic');
            o.ly.push({e:e0,vn:n-1,tok:tx.replace(/\s+/g,'~').replace(/[-*_]/g,'')+((sb==='begin'||sb==='middle')?'-':'')})});
          evs.forEach(e=>o.v.ev.push(e));o.last=eL;o.pos=absStart+durT;
        }
      });
      // Triolen ohne Startmarke: in Dreiergruppen
      const mlen=Math.max(maxCur,0);
      if(mi===0){pickupTicks.v=mlen}
      mStart+=mlen;
      partVoices.forEach(o=>{if(o.pos<mStart-1){addRests(o.v,Math.round((mStart-o.pos)/3));o.pos=mStart}});
    });
    partVoices.sort((a,b)=>a.staff-b.staff);
    partVoices.forEach(o=>{
      // Triolen-Startmarken ergänzen
      let c=0;o.v.ev.forEach(e=>{if(e.tp){if(e.tpS)c=0;if(c%3===0)e.tpS=true;c++}else c=0});
      // Liedtext in Strophen
      const sl=slots(o.v);const nV=o.ly.reduce((a,l)=>Math.max(a,l.vn+1),0);o.v.verses=[];
      for(let vn=0;vn<Math.max(1,nV);vn++){const toks=sl.map(i=>{const l=o.ly.find(x=>x.vn===vn&&x.e===o.v.ev[i]);return l?l.tok:'*'});o.v.verses.push(joinTok(toks))}
      voices.push(o.v);
    });
  });
  if(!voices.length)throw new Error('Keine Stimmen gefunden');
  s.voices=voices.slice(0,10);s.key=firstKey||'C';s.meter=firstMeter||'4/4';s.tempo=tempo?Math.round(tempo):100;s.marks=marks;
  const full=meterLen(s.meter);if(pickupTicks.v>0&&pickupTicks.v<full){s.pickup=Math.round(pickupTicks.v/3)}
  return migrate(s);
}
function addRests(v,L32){decompose(L32).forEach(p=>{const dot=[48,24,12,6,3].includes(p);v.ev.push({r:true,n:[],d:dot?p/1.5:p,dot,t:false})})}

/* ---------- MIDI Export ---------- */
function exportMidi(){
  const P=perfBuild(song,{});const PPQ=480,f=PPQ/TPQ;
  const vlq=n=>{const b=[n&0x7f];while(n>>=7)b.unshift((n&0x7f)|0x80);return b};
  const str=s=>[...new TextEncoder().encode(s)];
  const track=evs=>{evs.sort((a,b)=>a.t-b.t||a.o-b.o);let last=0;const out=[];evs.forEach(e=>{out.push(...vlq(Math.max(0,Math.round(e.t)-last)),...e.d);last=Math.max(last,Math.round(e.t))});out.push(0,0xff,0x2f,0);
    return[0x4d,0x54,0x72,0x6b,(out.length>>>24)&255,(out.length>>>16)&255,(out.length>>>8)&255,out.length&255,...out]};
  const [mn,md]=song.meter.split('/').map(Number);const mpq=Math.round(60000000/(+song.tempo||100));
  const t0=[{t:0,o:0,d:[0xff,0x03,...vlq(str(song.title||'Hardchor-Notenpult').length),...str(song.title||'Hardchor-Notenpult')]},{t:0,o:0,d:[0xff,0x51,3,(mpq>>16)&255,(mpq>>8)&255,mpq&255]},
    {t:0,o:0,d:[0xff,0x58,4,mn,Math.log2(md),24,8]},{t:0,o:0,d:[0xff,0x59,2,keyN(song.key)&255,0]}];
  const tracks=[track(t0)];
  const groups=song.voices.map((v,vi)=>vi).concat(P.notes.some(n=>n.vi<0)?[-1]:[]);
  groups.forEach((vi,k)=>{const ch=k>=9?k+1:k;if(ch>15)return;const v=vi>=0?song.voices[vi]:{name:'Akkorde',instr:'acoustic_grand_piano'};
    const ins=INSTR.find(i=>i[0]===instOf(v));const nm=str(v.name||('Stimme '+(k+1)));
    const ev=[{t:0,o:0,d:[0xff,0x03,...vlq(nm.length),...nm]},{t:0,o:1,d:[0xc0|ch,((ins?ins[2]:1)-1)&127]},{t:0,o:1,d:[0xb0|ch,7,Math.round(Math.min(1,(vi>=0?mixGain(vi):0.8))*110)]}];
    P.notes.filter(n=>n.vi===vi).forEach(n=>{const vel=Math.max(1,Math.min(127,Math.round(n.vel*118)));ev.push({t:n.t*f,o:3,d:[0x90|ch,n.m&127,vel]},{t:(n.t+n.dur)*f,o:2,d:[0x80|ch,n.m&127,0]})});
    tracks.push(track(ev))});
  const hdr=[0x4d,0x54,0x68,0x64,0,0,0,6,0,1,(tracks.length>>8)&255,tracks.length&255,(PPQ>>8)&255,PPQ&255];
  return new Uint8Array([...hdr,...tracks.flat()]);
}
