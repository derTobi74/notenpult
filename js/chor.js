/* Hardchor-Notenpult – Chor-Bereich: Stücke und Termine vom eigenen Server
   - Adresse und Schlüssel kommen nur per QR-Code/Link (#chor=…), nie aus dem Programmcode
   - Sänger: lesen; Admins: Stücke hochladen/löschen, Termine pflegen, Zugänge verwalten
   - Offline: Liste, Termine und Stücke werden auf dem Gerät zwischengespeichert (IndexedDB) */
'use strict';
const CHOR=(()=>{
const LSK='np.chor',LSD='np.chor.data',LSS='np.chor.seen',LSB='np.chor.base';
const lsGet=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k));return v==null?d:v}catch(e){return d}};
const lsSet=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
let cfg=lsGet(LSK,null),data=lsGet(LSD,null),seen=lsGet(LSS,{s:{},e:{}}),base=lsGet(LSB,{});
let tab='ev',edit=null,online=true,loading=null;
const admin=()=>!!(cfg&&cfg.role==='admin'&&!window.NP_SINGER);
const b64e=s=>btoa(unescape(encodeURIComponent(s))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const b64d=s=>decodeURIComponent(escape(atob(s.replace(/-/g,'+').replace(/_/g,'/'))));
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const linkFor=(k,role)=>(window.NP_BASE||'')+(role==='admin'?'':'singer/')+'#chor='+b64e(JSON.stringify({u:cfg.u,k}));

/* ---------- Gerätespeicher für Stücke (IndexedDB) ---------- */
let dbP=null;
function db(){if(!dbP)dbP=new Promise((res,rej)=>{const r=indexedDB.open('np-chor',1);r.onupgradeneeded=()=>r.result.createObjectStore('s');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});return dbP}
async function cGet(id){try{const d=await db();return await new Promise(r=>{const q=d.transaction('s').objectStore('s').get(id);q.onsuccess=()=>r(q.result||null);q.onerror=()=>r(null)})}catch(e){return null}}
async function cPut(id,v){try{const d=await db();await new Promise(r=>{const t=d.transaction('s','readwrite');t.objectStore('s').put(v,id);t.oncomplete=r;t.onerror=r})}catch(e){}}
async function cDel(id){try{const d=await db();await new Promise(r=>{const t=d.transaction('s','readwrite');t.objectStore('s').delete(id);t.oncomplete=r;t.onerror=r})}catch(e){}}

/* ---------- Server ---------- */
async function api(a,extra){
  if(!cfg)throw new Error('Kein Chor-Zugang');
  let r;try{r=await fetch(cfg.u,{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify(Object.assign({k:cfg.k,a},extra||{})),cache:'no-store'})}
  catch(e){const x=new Error('Keine Verbindung zum Chor-Server');x.offline=true;throw x}
  const ct=r.headers.get('content-type')||'';
  if(!/json/.test(ct)){const x=new Error('Chor-Zugang ungültig oder gesperrt – bitte neuen QR-Code scannen');x.gone=true;throw x}
  const j=await r.json();if(!r.ok){const x=new Error(j.error||('Fehler '+r.status));x.status=r.status;x.data=j;throw x}
  return j;
}

/* ---------- Zugang einrichten ---------- */
function parseCode(t){
  t=String(t||'').trim();const m=t.match(/[#&?]chor=([A-Za-z0-9_-]+)/);if(!m)return null;
  try{const o=JSON.parse(b64d(m[1]));if(o&&typeof o.u==='string'&&typeof o.k==='string'&&(/^https:\/\//.test(o.u)||/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(o.u)))return o}catch(e){}
  return null;
}
async function connect(o){
  const old=cfg;cfg={u:o.u,k:o.k};
  try{const j=await api('hi');cfg.role=j.role;cfg.name=j.name;lsSet(LSK,cfg);
    toast(j.role==='admin'?'Chor-Zugang eingerichtet – Admin ('+j.name+')':'Chor-Zugang eingerichtet');
    if(j.role==='admin'&&window.NP_SINGER)toast('Das ist ein Admin-Code – Bearbeiten geht in der Admin-App (Hardchor-Notenpult)');
    if(!old||old.u!==cfg.u){data=null;lsSet(LSD,null)}
    btnState();await refresh();open('ev');return true}
  catch(e){cfg=old;toast(e.message);return false}
}
function disconnect(){
  ask('Chor-Zugang trennen?','Die Chor-Stücke und Termine verschwinden aus der App. Deine eigenen Stücke bleiben erhalten. Zum Wiederverbinden den QR-Code erneut scannen.','Trennen',()=>{
    cfg=null;data=null;localStorage.removeItem(LSK);localStorage.removeItem(LSD);btnState();toast('Chor-Zugang getrennt')});
}
/* Link mit #chor=… beim Start (aus QR-Code der Handy-Kamera oder WhatsApp) */
function fromHash(){
  const o=parseCode(location.hash);if(!o)return;
  try{history.replaceState(null,'',location.pathname+location.search)}catch(e){location.hash=''}
  connect(o);
}

/* ---------- QR-Code scannen ---------- */
let scanStream=null,scanRun=false;
function loadJsQR(){return window.jsQR?Promise.resolve():new Promise((res,rej)=>{const s=document.createElement('script');s.src='lib/jsQR.js';s.onload=res;s.onerror=()=>rej(new Error('QR-Leser konnte nicht geladen werden'));document.head.appendChild(s)})}
async function scan(){
  close();$('chScanMsg').textContent='Kamera wird gestartet …';$('chPaste').value='';$('ovChorScan').classList.add('on');
  const v=$('chVideo');
  try{
    if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw new Error('Keine Kamera verfügbar');
    scanStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false});
    v.srcObject=scanStream;v.setAttribute('playsinline','');await v.play();
    $('chScanMsg').textContent='QR-Code des Chors vor die Kamera halten';
    let det=null;try{if('BarcodeDetector' in window&&(await BarcodeDetector.getSupportedFormats()).includes('qr_code'))det=new BarcodeDetector({formats:['qr_code']})}catch(e){}
    if(!det)await loadJsQR();
    const cv=document.createElement('canvas'),cx=cv.getContext('2d',{willReadFrequently:true});scanRun=true;
    const tick=async()=>{
      if(!scanRun)return;if(!$('ovChorScan').classList.contains('on')){scanStop();return}let txt=null;
      try{if(v.readyState>=2){
        if(det){const r=await det.detect(v);if(r&&r.length)txt=r[0].rawValue}
        else{const w=v.videoWidth,h=v.videoHeight,s=Math.min(1,640/Math.max(w,h));cv.width=w*s|0;cv.height=h*s|0;cx.drawImage(v,0,0,cv.width,cv.height);
          const r=jsQR(cx.getImageData(0,0,cv.width,cv.height).data,cv.width,cv.height,{inversionAttempts:'dontInvert'});if(r)txt=r.data}}}catch(e){}
      if(txt){const o=parseCode(txt);if(o){scanStop();close();connect(o);return}$('chScanMsg').textContent='Das ist kein Chor-Code'}
      setTimeout(tick,180)};
    tick();
  }catch(e){$('chScanMsg').textContent=(e&&e.name==='NotAllowedError')?'Kamera nicht erlaubt – Link unten einfügen oder Kamera in den Einstellungen erlauben':((e&&e.message)||'Kamera nicht verfügbar')+' – Link unten einfügen'}
}
function scanStop(){scanRun=false;if(scanStream){scanStream.getTracks().forEach(t=>t.stop());scanStream=null}try{$('chVideo').srcObject=null}catch(e){}}

/* ---------- Daten laden ---------- */
function newCounts(){
  if(!data)return{s:0,e:0};
  const s=data.songs.filter(x=>!(seen.s[x.id]>=x.updated)).length;
  const e=visEvents().filter(x=>!(seen.e[x.id]>=x.updated)).length;return{s,e};
}
const visEvents=()=>((data&&data.events)||[]).filter(e=>e.date>=today());
async function refresh(quiet){
  if(!cfg)return;if(loading)return loading;
  loading=(async()=>{
    try{const j=await api('list');online=true;
      if(j.role!==cfg.role||j.name!==cfg.name){cfg.role=j.role;cfg.name=j.name;lsSet(LSK,cfg)}
      data={songs:j.songs.sort((a,b)=>String(a.title).localeCompare(String(b.title),'de')),events:j.events,at:Date.now()};lsSet(LSD,data);
      prefetch();}
    catch(e){if(e.offline){online=false;if(!quiet)toast('Offline – zeige gespeicherten Stand')}else if(e.gone){online=true;if(!quiet)toast(e.message)}else if(!quiet)toast(e.message)}
    finally{loading=null;btnState();render()}
  })();
  return loading;
}
/* Stücke im Hintergrund auf dem Gerät speichern, damit sie offline gehen */
async function prefetch(){
  if(!data)return;
  for(const m of data.songs){const c=await cGet(m.id);if(c&&c.updated===m.updated)continue;
    try{const j=await api('get',{id:m.id});await cPut(m.id,{updated:j.meta.updated,song:j.song})}catch(e){if(e.offline)return}}
}
async function getSong(m){
  const c=await cGet(m.id);if(c&&c.updated===m.updated)return c.song;
  try{const j=await api('get',{id:m.id});await cPut(m.id,{updated:j.meta.updated,song:j.song});return j.song}
  catch(e){if(c){toast('Offline – öffne gespeicherte Fassung');return c.song}throw e}
}
async function openChorSong(id){
  const m=data&&data.songs.find(x=>x.id===id);if(!m){toast('Stück nicht mehr vorhanden');return}
  try{const s=JSON.parse(JSON.stringify(await getSong(m)));
    base[id]=m.updated;lsSet(LSB,base);seen.s[id]=m.updated;lsSet(LSS,seen);
    if(!s.title)s.title=m.title;addSong(s,true);btnState();toast('Geöffnet: '+(s.title||'Stück'))}
  catch(e){toast('Stück konnte nicht geladen werden: '+e.message)}
}

/* ---------- Admin: Stücke ---------- */
async function upload(force){
  if(!admin())return;const s=song;if(!s||!s.id){toast('Kein Stück geöffnet');return}
  const m=data&&data.songs.find(x=>x.id===s.id);
  try{const j=await api('put',{song:s,base:base[s.id]||0,force:!!force});base[s.id]=j.meta.updated;lsSet(LSB,base);
    seen.s[s.id]=j.meta.updated;lsSet(LSS,seen);await cPut(s.id,{updated:j.meta.updated,song:Object.assign({},s,{updated:j.meta.updated})});
    toast((m?'Aktualisiert: ':'Hochgeladen: ')+(s.title||'Stück'));await refresh(true)}
  catch(e){
    if(e.status===409){const d=e.data||{};ask('Stück wurde inzwischen geändert','„'+(s.title||'Stück')+'“ wurde '+(d.by?'von '+d.by+' ':'')+(d.updated?'am '+new Date(d.updated).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'})+' ':'')+'auf dem Chor-Server geändert. Deine Fassung trotzdem hochladen und die andere überschreiben?','Überschreiben',()=>upload(true));return}
    toast('Hochladen fehlgeschlagen: '+e.message)}
}
function delSong(id){
  const m=data&&data.songs.find(x=>x.id===id);if(!m)return;
  ask('Chor-Stück löschen?','„'+m.title+'“ wird für alle Sänger entfernt und aus den Terminen genommen. Auf dem Server bleibt es 30 Tage im Papierkorb.','Löschen',async()=>{
    try{await api('del',{id});await cDel(id);toast('Gelöscht: '+m.title);await refresh(true);open('songs')}catch(e){toast('Löschen fehlgeschlagen: '+e.message);open('songs')}});
}

/* ---------- Anzeige ---------- */
const WD=['So','Mo','Di','Mi','Do','Fr','Sa'];
function fmtDate(d){const x=new Date(d+'T12:00:00');return WD[x.getDay()]+' '+String(x.getDate()).padStart(2,'0')+'.'+String(x.getMonth()+1).padStart(2,'0')+'.'+x.getFullYear()}
function mapsUrl(p){const q=encodeURIComponent(p);return /iPhone|iPad|Macintosh/.test(navigator.userAgent)&&'ontouchend' in document?'https://maps.apple.com/?q='+q:'https://www.google.com/maps/search/?api=1&query='+q}
const titleOf=id=>{const m=data&&data.songs.find(x=>x.id===id);return m?m.title:null};
function btnState(){
  const b=$('bChor');if(!b)return;b.hidden=!cfg;const n=newCounts();b.classList.toggle('dot',!!(n.s||n.e));
  const h=$('bChorScan');if(h)h.textContent=cfg?'🎵 Chor-Zugang: verbunden'+(cfg.role==='admin'?' (Admin)':'')+' – neu scannen':'🎵 Chor-Zugang scannen';
  const d=$('bChorOff');if(d)d.hidden=!cfg;
}
function open(t){if(!cfg){scan();return}if(t)tab=t;edit=null;close();render();$('ovChor').classList.add('on');refresh(true)}
function render(){
  const box=$('chBody');if(!box||!cfg)return;
  document.querySelectorAll('#chTabs [data-cht]').forEach(b=>b.classList.toggle('on',b.dataset.cht===tab));
  $('chTabKeys').hidden=!admin();
  const n=newCounts();$('chTabEv').textContent='Termine'+(n.e?' •':'');$('chTabSongs').textContent='Stücke'+(n.s?' •':'');
  $('chOff').hidden=online;
  if(edit){box.innerHTML=evForm();return}
  if(!data){box.innerHTML='<div class="hint">Wird geladen …</div>';return}
  if(tab==='ev')box.innerHTML=evList();
  else if(tab==='songs')box.innerHTML=songList();
  else box.innerHTML='<div class="hint">Wird geladen …</div>',keysView();
  if(tab==='ev'){visEvents().forEach(e=>seen.e[e.id]=e.updated);lsSet(LSS,seen);setTimeout(btnState,0)}
}
function evList(){
  const ev=visEvents();let h=admin()?'<div class="row" style="margin-bottom:10px"><button class="btn pri" data-chact="evnew">+ Termin</button></div>':'';
  if(!ev.length)return h+'<div class="hint">Keine anstehenden Termine.</div>';
  return h+ev.map(e=>{const nw=!(seen.e[e.id]>=e.updated);
    return '<div class="chev'+(e.cancelled?' off':'')+'">'+
      '<div class="chd">'+(nw?'<i class="nw"></i>':'')+fmtDate(e.date)+(e.time?' · '+esc(e.time):'')+(e.cancelled?' <span class="chx">Fällt aus</span>':'')+'</div>'+
      '<div class="cht">'+esc(e.title||'Termin')+'</div>'+
      (e.place?'<a class="chp" href="'+mapsUrl(e.place)+'" target="_blank" rel="noopener">📍 '+esc(e.place)+'</a>':'')+
      ((e.songs||[]).filter(titleOf).length?'<div class="chs">'+e.songs.filter(titleOf).map(id=>'<button class="chsong" data-chopen="'+esc(id)+'">🎵 '+esc(titleOf(id))+'</button>').join('')+'</div>':'')+
      (admin()?'<div class="row" style="margin-top:8px"><button class="btn" data-chev="'+esc(e.id)+'">Bearbeiten</button></div>':'')+
    '</div>'}).join('');
}
function songList(){
  let h='';
  if(admin())h+='<div class="sec" style="margin:0 0 12px"><div class="hint">Geöffnetes Stück: <b>'+esc((song&&song.title)||'Ohne Titel')+'</b></div><button class="btn pri" data-chact="up">⤒ Für den Chor hochladen / aktualisieren</button></div>';
  if(!data.songs.length)return h+'<div class="hint">Noch keine Chor-Stücke.</div>';
  return h+data.songs.map(m=>{const nw=!(seen.s[m.id]>=m.updated);
    return '<div class="chrow"><button class="chsong big" data-chopen="'+esc(m.id)+'">'+(nw?'<i class="nw"></i>':'')+'🎵 '+esc(m.title)+
      '<small>'+new Date(m.updated).toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit',year:'numeric'})+(m.by?' · '+esc(m.by):'')+'</small></button>'+
      (admin()?'<button class="ib" data-chdel="'+esc(m.id)+'" title="Löschen">🗑</button>':'')+'</div>'}).join('');
}
async function keysView(){
  const box=$('chBody');
  try{const j=await api('keys');if(tab!=='keys'||edit)return;
    box.innerHTML='<div class="sec" style="margin:0 0 12px"><b>Chor-Code für die Sänger</b><div class="hint">Diesen QR-Code in der Probe zeigen oder als Bild in die Chorgruppe schicken.</div>'+
      '<div class="row" style="flex-wrap:wrap"><button class="btn pri" data-chact="singerqr">QR-Code anzeigen</button><button class="btn" data-chact="singernew">Code erneuern …</button></div></div>'+
      '<div class="sec" style="margin:0"><b>Admins</b><div class="hint">Jeder Admin hat einen eigenen Code und kann einzeln gesperrt werden.</div>'+
      j.admins.map(a=>'<div class="chrow"><span style="flex:1">'+esc(a.name)+(a.self?' <small>(du)</small>':'')+'</span>'+(a.self?'':'<button class="ib" data-chadel="'+esc(a.id)+'" data-name="'+esc(a.name)+'" title="Zugang sperren">🗑</button>')+'</div>').join('')+
      '<div class="row" style="margin-top:10px"><input id="chANew" placeholder="Name des neuen Admins" style="flex:1;font-size:16px;padding:9px 10px;border:1px solid var(--line);border-radius:8px;background:var(--key);color:var(--ink)"><button class="btn" data-chact="adminnew">+ Admin</button></div></div>';
    box.dataset.singer=j.singer;
  }catch(e){box.innerHTML='<div class="hint">'+esc(e.message)+'</div>'}
}
function qrShare(link,title,text){showQRFor(link,title,text)}

/* ---------- Termin bearbeiten ---------- */
function evForm(){
  const e=edit;const opts=(data?data.songs:[]).filter(m=>!e.songs.includes(m.id)).map(m=>'<option value="'+esc(m.id)+'">'+esc(m.title)+'</option>').join('');
  return '<div class="two"><label class="f">Datum<input type="date" id="chEDate" value="'+esc(e.date)+'"></label><label class="f">Uhrzeit<input type="time" id="chETime" value="'+esc(e.time||'')+'"></label></div>'+
    '<label class="f">Titel<input id="chETitle" value="'+esc(e.title||'')+'" placeholder="z. B. Probe, Konzert"></label>'+
    '<label class="f">Ort (Adresse für Karten)<input id="chEPlace" value="'+esc(e.place||'')+'" placeholder="z. B. Pfarrheim, Kirchstraße 3, Friesenhagen"></label>'+
    '<div class="hint" style="margin-top:4px">Stücke</div>'+
    (e.songs.length?e.songs.map((id,i)=>'<div class="chrow"><span style="flex:1">🎵 '+esc(titleOf(id)||'(gelöscht)')+'</span><button class="ib" data-chmv="'+i+'" data-d="-1"'+(i?'':' disabled')+'>▲</button><button class="ib" data-chmv="'+i+'" data-d="1"'+(i<e.songs.length-1?'':' disabled')+'>▼</button><button class="ib" data-chrm="'+i+'">✕</button></div>').join(''):'<div class="hint">Noch keine Stücke verknüpft.</div>')+
    (opts?'<div class="row" style="margin:6px 0 12px"><select id="chEAdd" style="flex:1;font-size:16px;padding:9px;border:1px solid var(--line);border-radius:8px;background:var(--key);color:var(--ink)"><option value="">Stück hinzufügen …</option>'+opts+'</select></div>':'')+
    '<label class="chk" style="display:flex;gap:8px;align-items:center;margin:8px 0 14px"><input type="checkbox" id="chECanc"'+(e.cancelled?' checked':'')+'> Termin fällt aus (bleibt durchgestrichen sichtbar)</label>'+
    '<div class="row" style="justify-content:space-between;flex-wrap:wrap"><div>'+(e.id?'<button class="btn dan" data-chact="evdel">Löschen</button>':'')+'</div><div class="row"><button class="btn" data-chact="evcancel">Abbrechen</button><button class="btn pri" data-chact="evsave">Speichern</button></div></div>';
}
function readForm(){if(!edit)return;edit.date=$('chEDate').value;edit.time=$('chETime').value;edit.title=$('chETitle').value;edit.place=$('chEPlace').value;edit.cancelled=$('chECanc').checked}

/* ---------- Bedienung ---------- */
function wire(){
  $('bChor').onclick=()=>open();
  $('bChorScan').onclick=()=>scan();
  $('bChorOff').onclick=()=>disconnect();
  $('chScanClose').onclick=()=>{scanStop();close()};
  $('chPasteGo').onclick=()=>{const o=parseCode($('chPaste').value);if(!o){toast('Das ist kein gültiger Chor-Link');return}scanStop();close();connect(o)};
  document.querySelectorAll('#chTabs [data-cht]').forEach(b=>b.onclick=()=>{tab=b.dataset.cht;edit=null;render()});
  $('ovChorScan').addEventListener('click',e=>{if(e.target===$('ovChorScan'))scanStop()});
  $('chBody').addEventListener('change',e=>{if(e.target.id==='chEAdd'&&e.target.value){readForm();edit.songs.push(e.target.value);render()}});
  $('chBody').addEventListener('click',async e=>{
    const t=e.target.closest('button,a');if(!t)return;
    if(t.dataset.chopen){openChorSong(t.dataset.chopen);return}
    if(t.dataset.chdel){delSong(t.dataset.chdel);return}
    if(t.dataset.chev){const x=data.events.find(v=>v.id===t.dataset.chev);if(x){edit=JSON.parse(JSON.stringify(x));edit.songs=edit.songs||[];render()}return}
    if(t.dataset.chmv!=null){readForm();const i=+t.dataset.chmv,j=i+(+t.dataset.d);const s=edit.songs;[s[i],s[j]]=[s[j],s[i]];render();return}
    if(t.dataset.chrm!=null){readForm();edit.songs.splice(+t.dataset.chrm,1);render();return}
    if(t.dataset.chadel){const id=t.dataset.chadel,nm=t.dataset.name;ask('Admin-Zugang sperren?','Der Code von „'+nm+'“ funktioniert danach nicht mehr.','Sperren',async()=>{try{await api('admindel',{id});toast('Gesperrt: '+nm)}catch(x){toast(x.message)}open('keys')});return}
    const a=t.dataset.chact;if(!a)return;
    if(a==='evnew'){edit={date:today(),time:'19:30',title:'Probe',place:'',songs:[],cancelled:false};render()}
    else if(a==='evcancel'){edit=null;render()}
    else if(a==='evsave'){readForm();if(!edit.date){toast('Bitte ein Datum wählen');return}
      try{const r=await api('evput',{ev:edit});seen.e[r.ev.id]=r.ev.updated;lsSet(LSS,seen);edit=null;toast('Termin gespeichert');await refresh(true)}catch(x){toast('Speichern fehlgeschlagen: '+x.message)}}
    else if(a==='evdel'){const id=edit.id,ti=edit.title;ask('Termin löschen?','„'+(ti||'Termin')+'“ wird für alle entfernt. Soll er nur ausfallen, besser „Termin fällt aus“ ankreuzen.','Löschen',async()=>{try{await api('evdel',{id});toast('Termin gelöscht')}catch(x){toast(x.message)}edit=null;await refresh(true);open('ev')})}
    else if(a==='up')upload(false);
    else if(a==='singerqr'){const k=$('chBody').dataset.singer;qrShare(linkFor(k,'singer'),'Chor-Code für die Sänger','Mit der Handy-Kamera scannen (öffnet die Singer-App) oder in der App unter ? → „Chor-Zugang scannen“. Wer diesen Code hat, kann die Chor-Stücke und Termine lesen.')}
    else if(a==='singernew'){ask('Chor-Code erneuern?','Der bisherige Code funktioniert sofort nicht mehr. Alle Sänger müssen den neuen Code einmal scannen.','Erneuern',async()=>{try{const j=await api('singernew');qrShare(linkFor(j.key,'singer'),'Neuer Chor-Code','Der alte Code ist ab sofort ungültig. Diesen neuen Code an die Sänger geben.')}catch(x){toast(x.message)}})}
    else if(a==='adminnew'){const nm=($('chANew').value||'').trim();if(!nm){toast('Bitte einen Namen eingeben');return}
      try{const j=await api('adminnew',{name:nm});qrShare(linkFor(j.key,'admin'),'Admin-Code für '+j.name,'Nur dieser Person zeigen – NICHT in die Chorgruppe schicken. Der Code wird nur jetzt angezeigt. Mit der Handy-Kamera scannen, öffnet die Admin-App.')}catch(x){toast(x.message)}}
  });
}

/* ---------- Start ---------- */
async function init(){
  /* Desktop-App: gesicherte Einstellungen (inkl. Chor-Zugang) erst wiederherstellen lassen, dann lesen */
  try{await (window.NP_RESTORED||null)}catch(e){}
  cfg=lsGet(LSK,null);data=lsGet(LSD,null);seen=lsGet(LSS,{s:{},e:{}});base=lsGet(LSB,{});
  wire();btnState();fromHash();
  window.addEventListener('hashchange',fromHash);
  if(cfg)setTimeout(async()=>{await refresh(true);const n=newCounts();
    if(n.s||n.e)toast('Chor: '+[n.s?n.s+(n.s>1?' neue/geänderte Stücke':' neues/geändertes Stück'):'',n.e?n.e+(n.e>1?' neue/geänderte Termine':' neuer/geänderter Termin'):''].filter(Boolean).join(', '))},1500);
}
return{init,open,scan,refresh,get cfg(){return cfg},get data(){return data},parseCode};
})();
CHOR.init();
