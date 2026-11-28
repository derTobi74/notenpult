/* Notenpult – OneDrive-Anbindung der Handy-/Web-App (Microsoft Graph)
   - Anmeldung: OAuth 2.0 Code-Flow mit PKCE (ohne Server), Token im localStorage
   - Ordner: eigener OneDrive-Ordner oder über Freigabe-Link eines anderen
   - Stücke = *.notenpult-Dateien im Ordner (gleiches Format wie die Windows-App)
   - Konflikte: Hochladen mit If-Match/eTag; hat jemand anderes geändert, wird die eigene Fassung als Kopie gesichert */
'use strict';
(function(){
const CID=window.NP_MS_CLIENT||'';
if(!window.NP_PWA||!CID)return;
const AUTH='https://login.microsoftonline.com/common/oauth2/v2.0/';
const G='https://graph.microsoft.com/v1.0';
const SCOPE='openid offline_access User.Read Files.ReadWrite.All';
const K_TOK='notenpult.ms',K_FOLDER='notenpult.odfolder',K_FILES='notenpult.odfiles',K_LOCAL='notenpult.lokal',K_PKCE='notenpult.pkce',K_PEND='notenpult.odpending';
const RED=location.origin+location.pathname.replace(/index\.html$/,'');
const ls={get:k=>{try{return JSON.parse(localStorage.getItem(k)||'null')}catch(e){return null}},set:(k,v)=>{try{v==null?localStorage.removeItem(k):localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
const b64u=buf=>btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const rnd=n=>b64u(crypto.getRandomValues(new Uint8Array(n)));
const shareId=url=>'u!'+btoa(unescape(encodeURIComponent(url))).replace(/=+$/,'').replace(/\//g,'_').replace(/\+/g,'-');

let tok=ls.get(K_TOK),folder=ls.get(K_FOLDER),files=new Map(Object.entries(ls.get(K_FILES)||{}));
const saveFiles=()=>ls.set(K_FILES,Object.fromEntries(files));
let me=null,busy=new Set(),again=new Set(),dirty=new Set(ls.get('notenpult.oddirty')||[]);
const saveDirty=()=>ls.set('notenpult.oddirty',[...dirty]);
const status=t=>{try{setCloud(t)}catch(e){}};

/* ---------- Anmeldung ---------- */
async function login(prompt){
  const ver=rnd(48),st=rnd(16);ls.set(K_PKCE,{ver,st});
  const ch=b64u(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ver)));
  const q=new URLSearchParams({client_id:CID,response_type:'code',redirect_uri:RED,response_mode:'query',scope:SCOPE,state:st,code_challenge:ch,code_challenge_method:'S256'});
  if(prompt)q.set('prompt',prompt);
  location.href=AUTH+'authorize?'+q;
}
async function tokenReq(p){
  const r=await fetch(AUTH+'token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(Object.assign({client_id:CID,scope:SCOPE},p))});
  const j=await r.json().catch(()=>({}));if(!r.ok||!j.access_token)throw new Error(j.error_description||j.error||('HTTP '+r.status));
  tok={at:j.access_token,exp:Date.now()+(j.expires_in-120)*1000,rt:j.refresh_token||tok&&tok.rt};ls.set(K_TOK,tok);return tok.at;
}
async function handleRedirect(){
  const u=new URL(location.href),code=u.searchParams.get('code'),err=u.searchParams.get('error');
  if(!code&&!err)return;
  const pk=ls.get(K_PKCE),st=u.searchParams.get('state');ls.set(K_PKCE,null);
  ['code','state','session_state','error','error_description','error_uri','client_info'].forEach(k=>u.searchParams.delete(k));
  history.replaceState(null,'',u.pathname+(u.search||'')+u.hash);
  if(err){if(err==='login_required'||err==='interaction_required'||err==='consent_required')return login();toast('Anmeldung abgebrochen');return}
  if(!pk||pk.st!==st){toast('Anmeldung ungültig – bitte erneut verbinden');return}
  try{await tokenReq({grant_type:'authorization_code',code,redirect_uri:RED,code_verifier:pk.ver});toast('Mit OneDrive verbunden')}
  catch(e){toast('Anmeldung fehlgeschlagen: '+e.message)}
}
async function access(){
  if(tok&&tok.at&&Date.now()<tok.exp)return tok.at;
  if(tok&&tok.rt){try{return await tokenReq({grant_type:'refresh_token',refresh_token:tok.rt})}catch(e){}}
  return null;
}
/* Graph-Aufruf; bei abgelaufener Anmeldung neu anmelden (Seite lädt neu, Stücke sind lokal gesichert) */
async function g(path,opt={},raw){
  let at=await access();
  if(!at){status('OneDrive: Anmeldung abgelaufen');throw Object.assign(new Error('Bitte erneut bei OneDrive anmelden'),{auth:true})}
  const h=Object.assign({Authorization:'Bearer '+at},opt.headers||{});
  let r=await fetch(path.startsWith('http')?path:G+path,Object.assign({},opt,{headers:h}));
  if(r.status===401&&tok&&tok.rt){tok.exp=0;at=await access();if(at){h.Authorization='Bearer '+at;r=await fetch(path.startsWith('http')?path:G+path,Object.assign({},opt,{headers:h}))}}
  if(raw)return r;
  if(!r.ok){let m='HTTP '+r.status;try{const j=await r.json();m=(j.error&&j.error.message)||m}catch(e){}throw Object.assign(new Error(m),{status:r.status})}
  return r.status===204?null:r.json();
}
const signedIn=()=>!!(tok&&(tok.rt||Date.now()<tok.exp));
function logout(){tok=null;ls.set(K_TOK,null);deactivate(true);toast('Von OneDrive abgemeldet');renderBox()}

/* ---------- Ordner ---------- */
const fpath=()=>'/drives/'+folder.driveId+'/items/'+folder.id;
async function activate(f){
  const local=Object.assign({},store.songs);
  if(!folder)ls.set(K_LOCAL,{songs:local,current:store.current});
  folder=f;ls.set(K_FOLDER,f);files=new Map();saveFiles();dirty.clear();saveDirty();
  status('OneDrive: lädt …');
  const list=await listRemote();
  store.songs={};
  if(!list.length){for(const s of Object.values(local)){store.songs[s.id]=s;dirty.add(s.id)}saveDirty();await flush()}
  else await refresh(list);
  if(!store.songs[store.current]){const ex=Object.values(store.songs).sort((a,b)=>(b.updated||0)-(a.updated||0))[0];if(ex)openSong(ex.id);else{const s=tpl('melody');addSong(s,true)}}
  else{song=store.songs[store.current];fixSel();renderAll()}
  saveLocal();status('OneDrive · '+f.name);renderBox();listSongs();
}
function deactivate(silent){
  if(!folder)return;folder=null;ls.set(K_FOLDER,null);files.clear();saveFiles();dirty.clear();saveDirty();
  const b=ls.get(K_LOCAL);ls.set(K_LOCAL,null);
  store.songs=b&&b.songs||{};store.current=b&&b.current;
  if(!store.current||!store.songs[store.current]){const s=Object.values(store.songs)[0]||tpl('melody');store.songs[s.id]=s;store.current=s.id}
  song=store.songs[store.current];fixSel();saveLocal();renderAll();status('Handy-App · Stücke auf diesem Gerät');
  if(!silent){toast('Wieder mit den Stücken auf diesem Gerät');renderBox();listSongs()}
}
async function listRemote(){
  const out=[];let url=fpath()+'/children?$top=500&$select=id,name,eTag,lastModifiedDateTime,file,lastModifiedBy';
  while(url){const j=await g(url);for(const it of j.value||[])if(it.file&&/\.notenpult$/i.test(it.name))out.push(it);url=j['@odata.nextLink']||null}
  return out;
}
/* Dateiinhalt holen: erst über die vorab freigegebene Download-Adresse, sonst direkt */
async function getText(id){
  try{const m=await g('/drives/'+folder.driveId+'/items/'+id+'?$select=id,@microsoft.graph.downloadUrl');const u=m['@microsoft.graph.downloadUrl'];
    if(u){const r=await fetch(u,{cache:'no-store'});if(r.ok)return r.text()}}catch(e){if(e.auth)throw e}
  const r=await g('/drives/'+folder.driveId+'/items/'+id+'/content',{cache:'no-store'},true);if(!r.ok)throw new Error('HTTP '+r.status);return r.text();
}
/* Ordner neu einlesen; liefert true, wenn sich etwas geändert hat */
async function refresh(list){
  if(!folder)return false;
  if(!list)list=await listRemote();
  let changed=false;const seen=new Set();const byFile=new Map([...files].map(([sid,f])=>[f.id,sid]));
  for(const it of list){
    const sid=byFile.get(it.id);seen.add(it.id);
    if(sid&&files.get(sid).eTag===it.eTag&&store.songs[sid])continue;
    if(sid&&dirty.has(sid))continue; /* eigene Änderung wartet noch aufs Hochladen */
    try{let s=migrate(JSON.parse(await getText(it.id)));if(!s)continue;
      if(!sid&&files.has(s.id)&&files.get(s.id).id!==it.id){s.id=uid()} /* gleiche ID in zwei Dateien */
      const old=sid&&sid!==s.id?sid:null;if(old){delete store.songs[old];files.delete(old)}
      store.songs[s.id]=s;files.set(s.id,{id:it.id,name:it.name,eTag:it.eTag});changed=true;
      if(s.id===song.id&&!undo.length){song=s;fixSel();renderAll()}
      else if(s.id===song.id){song=s;undo=[];redo=[];fixSel();renderAll();toast('„'+(s.title||'Stück')+'“ wurde von jemand anderem geändert – neu geladen')}
    }catch(e){}
  }
  for(const [sid,f] of [...files])if(!seen.has(f.id)&&!dirty.has(sid)){files.delete(sid);if(store.songs[sid]){delete store.songs[sid];changed=true}}
  saveFiles();if(changed)saveLocal();
  if(!store.songs[song.id]){const ex=Object.values(store.songs)[0];if(ex)openSong(ex.id)}
  return changed;
}

/* ---------- Speichern ---------- */
function save(s){if(!folder||!s)return;dirty.add(s.id);saveDirty();clearTimeout(save.t);save.t=setTimeout(flush,1200)}
async function flush(){if(!folder)return;for(const sid of [...dirty]){const s=store.songs[sid];if(!s){dirty.delete(sid);continue}await upOne(s)}saveDirty()}
async function upOne(s){
  if(busy.has(s.id)){again.add(s.id);return}busy.add(s.id);status('OneDrive: speichert …');
  try{
    let f=files.get(s.id);const want=safeName(s.title)+'.notenpult';
    const taken=n=>[...files.entries()].some(([id,x])=>id!==s.id&&x.name.toLowerCase()===n.toLowerCase());
    let name=f?f.name:want;
    if(!f||f.name!==want){name=want;let n=2;while(taken(name))name=safeName(s.title)+' ('+(n++)+').notenpult'}
    if(f&&f.name!==name){try{const j=await g('/drives/'+folder.driveId+'/items/'+f.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name})});f.name=j.name;f.eTag=j.eTag}catch(e){if(e.status!==409)throw e}}
    const body=JSON.stringify(s);let r;
    if(f){r=await g('/drives/'+folder.driveId+'/items/'+f.id+'/content',{method:'PUT',headers:{'Content-Type':'application/json','If-Match':f.eTag},body},true)}
    else r=await g(fpath()+':/'+encodeURIComponent(name)+':/content?@microsoft.graph.conflictBehavior=rename',{method:'PUT',headers:{'Content-Type':'application/json'},body},true);
    if(r.status===412){ /* jemand anderes war schneller: eigene Fassung als Kopie sichern, fremde laden */
      const c=clone(s);c.id=uid();c.title=(s.title||'Stück')+' (meine Fassung)';c.updated=Date.now();store.songs[c.id]=c;dirty.add(c.id);
      files.set(s.id,Object.assign({},f,{eTag:'?'}));dirty.delete(s.id);busy.delete(s.id);saveFiles();
      toast('„'+(s.title||'Stück')+'“ wurde inzwischen von jemand anderem geändert. Deine Fassung ist als Kopie gesichert.');
      await refresh();await upOne(c);return}
    if(!r.ok){let m='HTTP '+r.status;try{m=(await r.json()).error.message}catch(e){}throw new Error(m)}
    const j=await r.json();files.set(s.id,{id:j.id,name:j.name,eTag:j.eTag});saveFiles();dirty.delete(s.id);saveDirty();
    status('Gespeichert · OneDrive · '+folder.name);
  }catch(e){status(e.auth?'OneDrive: bitte neu anmelden (Stücke → OneDrive)':'OneDrive nicht erreichbar – auf dem Handy gesichert')}
  finally{busy.delete(s.id);if(again.has(s.id)){again.delete(s.id);upOne(store.songs[s.id]||s)}}
}
async function remove(sid){
  const f=files.get(sid);dirty.delete(sid);saveDirty();if(!folder||!f)return;
  try{await g('/drives/'+folder.driveId+'/items/'+f.id,{method:'DELETE'});files.delete(sid);saveFiles()}catch(e){toast('Löschen in OneDrive fehlgeschlagen: '+e.message)}
}

/* ---------- Freigabe ---------- */
async function shareFolder(){
  if(!folder)return;
  let link=folder.share||null;
  if(!link){try{const j=await g(fpath()+'/createLink',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'edit',scope:'anonymous'})});link=j.link&&j.link.webUrl}
    catch(e){toast('Freigabe-Link nicht möglich: '+e.message+' – gib den Ordner in der OneDrive-App frei und schicke den Link');return}}
  const url=window.NP_URL+'?ordner='+encodeURIComponent(link)+'&name='+encodeURIComponent(folder.name);
  if(navigator.share){try{await navigator.share({title:'Hardchor-Notenpult: '+folder.name,text:'Gemeinsamer Noten-Ordner „'+folder.name+'“ im Hardchor-Notenpult. Öffnen und mit deinem Microsoft-Konto anmelden:',url});return}catch(e){if(e&&e.name==='AbortError')return}}
  showQRFor(url,'Ordner „'+folder.name+'“ teilen','Wer diesen Link öffnet und sich mit seinem Microsoft-Konto anmeldet, kann in diesem Ordner mitarbeiten (Stücke ansehen, ändern, neue anlegen).');
}
async function openShared(link,name){
  status('OneDrive: öffne geteilten Ordner …');
  const it=await g('/shares/'+shareId(link)+'/driveItem',{headers:{Prefer:'redeemSharingLink'}});
  if(!it.folder&&!(it.remoteItem&&it.remoteItem.folder))throw new Error('Der Link zeigt nicht auf einen Ordner');
  const ri=it.remoteItem||it;
  await activate({driveId:(ri.parentReference&&ri.parentReference.driveId)||it.parentReference.driveId,id:ri.id||it.id,name:it.name||name||'Geteilter Ordner',share:link,shared:true});
  toast('Geteilter Ordner „'+(it.name||name)+'“ geöffnet');
}

/* ---------- Oberfläche ---------- */
function renderBox(){
  const b=$('odBox');if(!b)return;b.hidden=false;
  if(!signedIn()){b.innerHTML='<div class="path">OneDrive: nicht verbunden – Stücke liegen nur auf diesem Gerät.</div><div class="row" style="margin-top:6px"><button class="btn pri" data-od="login">Mit OneDrive verbinden</button></div>';return}
  if(!folder){b.innerHTML='<div class="path">OneDrive verbunden'+(me?' ('+esc(me)+')':'')+' – Stücke liegen noch nur auf diesem Gerät.</div><div class="row" style="margin-top:6px;flex-wrap:wrap"><button class="btn pri" data-od="pick">Noten-Ordner wählen …</button><button class="btn" data-od="link">Freigabe-Link öffnen …</button><button class="btn" data-od="logout">Abmelden</button></div>';return}
  b.innerHTML='<div class="path">☁ OneDrive-Ordner: <b>'+esc(folder.name)+'</b>'+(folder.shared?' (geteilt)':'')+'</div><div class="row" style="margin-top:6px;flex-wrap:wrap"><button class="btn" data-od="share">Für andere freigeben</button><button class="btn" data-od="pick">Ordner wechseln …</button><button class="btn" data-od="link">Freigabe-Link öffnen …</button><button class="btn" data-od="off">Nur dieses Gerät</button><button class="btn" data-od="logout">Abmelden</button></div>';
}
let cur=null,stack=[];
async function browse(item){
  $('odList').innerHTML='<div class="path">lädt …</div>';$('ovOD').classList.add('on');
  try{
    if(!item){const d=await g('/me/drive/root?$select=id,name,parentReference');item={driveId:d.parentReference.driveId,id:d.id,name:'OneDrive'};stack=[]}
    cur=item;$('odPath').textContent=[...stack.map(s=>s.name),item.name].join(' › ');
    const j=await g('/drives/'+item.driveId+'/items/'+item.id+'/children?$top=500&$select=id,name,folder,file,remoteItem');
    const fo=(j.value||[]).filter(x=>x.folder||(x.remoteItem&&x.remoteItem.folder)).sort((a,b)=>a.name.localeCompare(b.name,'de'));
    const nn=(j.value||[]).filter(x=>x.file&&/\.notenpult$/i.test(x.name)).length;
    $('odList').innerHTML=(stack.length?'<div class="song"><div class="n"><b>⬆ zurück</b></div><button class="btn" data-up>Öffnen</button></div>':'')+
      fo.map(x=>{const r=x.remoteItem;return'<div class="song"><div class="n"><b>📁 '+esc(x.name)+'</b><span>'+(r?'geteilt':'')+'</span></div><button class="btn" data-go="'+esc(r?r.parentReference.driveId:item.driveId)+'|'+esc(r?r.id:x.id)+'|'+esc(x.name)+'">Öffnen</button></div>'}).join('')||'<div class="path">Keine Unterordner.</div>';
    $('odHere').textContent='Diesen Ordner verwenden'+(nn?' ('+nn+(nn===1?' Stück)':' Stücke)'):'');
  }catch(e){$('odList').innerHTML='<div class="path">Fehler: '+esc(e.message)+'</div>'}
}
async function newFolder(){
  const n=(prompt('Name des neuen Ordners:','Noten')||'').trim();if(!n||!cur)return;
  try{await g('/drives/'+cur.driveId+'/items/'+cur.id+'/children',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:n,folder:{},'@microsoft.graph.conflictBehavior':'rename'})});browse(cur)}catch(e){toast('Ordner anlegen fehlgeschlagen: '+e.message)}
}
document.addEventListener('click',async e=>{
  const a=e.target.closest('[data-od]');
  if(a){const k=a.dataset.od;
    if(k==='login')return login('select_account');
    if(k==='logout')return logout();
    if(k==='pick')return browse(null);
    if(k==='off'){deactivate();return}
    if(k==='share')return shareFolder();
    if(k==='link'){const l=(prompt('OneDrive-Freigabe-Link des Ordners einfügen:')||'').trim();if(!l)return;
      const m=l.match(/[?&]ordner=([^&]+)/);try{close();await openShared(m?decodeURIComponent(m[1]):l)}catch(x){toast('Ordner nicht geöffnet: '+x.message);status('OneDrive · '+(folder?folder.name:'kein Ordner'))}return}
  }
  if(!$('ovOD').classList.contains('on'))return;
  const go=e.target.closest('[data-go]');if(go){const [d,i,n]=go.dataset.go.split('|');stack.push(cur);browse({driveId:d,id:i,name:n});return}
  if(e.target.closest('[data-up]')){const p=stack.pop();browse(p);return}
  if(e.target.closest('#odHere')){const f=cur;close();try{await activate({driveId:f.driveId,id:f.id,name:f.name})}catch(x){toast('Ordner nicht nutzbar: '+x.message)}return}
  if(e.target.closest('#odNew'))return newFolder();
});

/* ---------- Start ---------- */
async function start(){
  await handleRedirect();
  const q=new URLSearchParams(location.search);
  if(q.get('ordner')){ls.set(K_PEND,{link:q.get('ordner'),name:q.get('name')||''});history.replaceState(null,'',location.pathname)}
  const pend=ls.get(K_PEND);
  if(pend){
    if(!signedIn()){ask('Gemeinsamen Noten-Ordner öffnen?','Du hast einen Link zum Ordner „'+(pend.name||'Noten')+'“ geöffnet. Melde dich dazu mit deinem Microsoft-Konto an (kostenlos, z. B. Outlook/Hotmail).','Anmelden',()=>login('select_account'));return}
    ls.set(K_PEND,null);try{await openShared(pend.link,pend.name)}catch(e){toast('Geteilter Ordner nicht geöffnet: '+e.message)}return}
  if(signedIn())g('/me?$select=displayName,userPrincipalName').then(j=>{me=j.userPrincipalName||j.displayName}).catch(()=>{});
  if(folder){status('OneDrive · '+folder.name);try{await flush();if(await refresh())listSongs()}catch(e){status(e.auth?'OneDrive: bitte neu anmelden (Stücke → OneDrive)':'OneDrive nicht erreichbar – auf dem Handy gesichert')}}
}
let lastSync=0;
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&folder&&Date.now()-lastSync>15000){lastSync=Date.now();flush().then(()=>refresh()).then(c=>{if(c)listSongs()}).catch(()=>{})}});
addEventListener('online',()=>{if(folder)flush()});

window.OD={has:sid=>!!(folder&&files.has(sid)),active:()=>!!folder,save,remove,
  onSongs(){renderBox();if(folder){lastSync=Date.now();return flush().then(()=>refresh()).catch(e=>{if(e.auth)renderBox();return false})}return Promise.resolve(false)}};
setTimeout(start,0);
})();
