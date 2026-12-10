const {app,BrowserWindow,session,Menu,shell,ipcMain,dialog,net}=require('electron');
const path=require('path'),fs=require('fs'),fsp=require('fs/promises');
const ALLOW=new Set(['midi','midiSysex','clipboard-sanitized-write']);
if(!app.requestSingleInstanceLock()){app.quit()}
let win=null;
const cfgFile=()=>path.join(app.getPath('userData'),'notenpult-config.json');
function cfg(){try{return JSON.parse(fs.readFileSync(cfgFile(),'utf8'))}catch(e){return{}}}
function setCfg(c){try{fs.writeFileSync(cfgFile(),JSON.stringify(c))}catch(e){}}
async function dir(){let d=cfg().dir;if(!d)d=path.join(app.getPath('documents'),'Noten');await fsp.mkdir(d,{recursive:true});return d}
const safe=n=>{const b=path.basename(String(n||''));if(!b||b!==String(n)||b.startsWith('.'))throw new Error('Ungültiger Dateiname');return b};
const setFile=()=>path.join(app.getPath('userData'),'notenpult-settings.json');
ipcMain.handle('np:loadSettings',()=>{try{return JSON.parse(fs.readFileSync(setFile(),'utf8'))}catch(e){return null}});
function writeSettings(o){try{if(o&&typeof o==='object'){const t=setFile()+'.tmp';fs.writeFileSync(t,JSON.stringify(o));fs.renameSync(t,setFile())}}catch(e){}}
ipcMain.handle('np:saveSettings',(e,o)=>{writeSettings(o);return true});
ipcMain.on('np:saveSettingsSync',(e,o)=>{writeSettings(o);e.returnValue=true});
ipcMain.handle('np:getDir',()=>dir());
ipcMain.handle('np:pickDir',async()=>{const r=await dialog.showOpenDialog(win,{title:'Ordner für Noten wählen',defaultPath:await dir(),properties:['openDirectory','createDirectory']});if(r.canceled||!r.filePaths[0])return null;const c=cfg();c.dir=r.filePaths[0];setCfg(c);return c.dir});
ipcMain.handle('np:list',async()=>{const d=await dir();const out=[];for(const n of await fsp.readdir(d)){if(!/\.notenpult$/i.test(n))continue;try{const st=await fsp.stat(path.join(d,n));out.push({name:n,mtime:st.mtimeMs})}catch(e){}}return out});
ipcMain.handle('np:read',async(e,n)=>fsp.readFile(path.join(await dir(),safe(n)),'utf8'));
ipcMain.handle('np:write',async(e,n,data)=>{const p=path.join(await dir(),safe(n));const tmp=p+'.tmp';await fsp.writeFile(tmp,data,'utf8');await fsp.rename(tmp,p);return true});
ipcMain.handle('np:remove',async(e,n)=>{try{await fsp.unlink(path.join(await dir(),safe(n)))}catch(x){}return true});
ipcMain.handle('np:trash',async(e,n)=>{const p=path.join(await dir(),safe(n));try{await shell.trashItem(p)}catch(x){await fsp.unlink(p)}return true});
ipcMain.handle('np:showDir',async()=>{shell.openPath(await dir());return true});
ipcMain.handle('np:saveAs',async(e,name,data)=>{
  const ext=path.extname(String(name)).slice(1).toLowerCase();
  const F={pdf:'PDF',zip:'ZIP-Archiv',musicxml:'MusicXML',mid:'MIDI',mp3:'MP3',notenpult:'Notenpult',json:'JSON'};
  const r=await dialog.showSaveDialog(win,{title:'Speichern unter',defaultPath:path.join(await dir(),path.basename(String(name))),filters:F[ext]?[{name:F[ext],extensions:[ext]}]:[]});
  if(r.canceled||!r.filePath)return null;
  await fsp.writeFile(r.filePath,typeof data==='string'?data:Buffer.from(data));
  return r.filePath;
});
/* Per WhatsApp senden: Dateien in einen Temp-Ordner, in die Zwischenablage legen, WhatsApp Desktop öffnen */
ipcMain.handle('np:waShare',async(e,files)=>{
  try{
    const os=require('os'),{execFile}=require('child_process');
    const d=path.join(os.tmpdir(),'Hardchor-Notenpult');await fsp.mkdir(d,{recursive:true});
    try{for(const n of await fsp.readdir(d)){try{await fsp.unlink(path.join(d,n))}catch(x){}}}catch(x){}
    const paths=[];
    for(const f of (files||[]).slice(0,40)){const n=path.basename(String(f.name||'Noten')).replace(/[\\/:*?"<>|]/g,'-')||'Noten';const p=path.join(d,n);
      await fsp.writeFile(p,typeof f.data==='string'?f.data:Buffer.from(f.data));paths.push(p)}
    if(!paths.length)return{ok:false,err:'keine Datei'};
    const cmd='Set-Clipboard -LiteralPath '+paths.map(p=>"'"+p.replace(/'/g,"''")+"'").join(',');
    await new Promise((res,rej)=>execFile('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-Command',cmd],{windowsHide:true,timeout:15000},err=>err?rej(err):res()));
    let wa=true;
    try{await shell.openExternal('whatsapp://')}catch(x){wa=false;shell.showItemInFolder(paths[0])}
    return{ok:true,wa,paths};
  }catch(x){return{ok:false,err:x.message}}
});

/* ---------- Selbst-Update der Programmoberfläche (web/) ----------
   Die Oberfläche kommt von GitHub Pages (gleiche Dateien wie die Handy-App). desktop.json listet Version, Build-Nummer
   und SHA-256 jeder Datei. Ein Update wird in userData/web-<build>/ geladen, geprüft und beim nächsten Start benutzt.
   Die mitgelieferte Oberfläche (resources/app/web) bleibt unangetastet und ist der Rückfall. */
const UPD_URL=process.env.NP_UPD_URL||'https://dertobi74.github.io/notenpult/';
const crypto=require('crypto');
const bundledWeb=path.join(__dirname,'web');
const readMan=d=>{try{return JSON.parse(fs.readFileSync(path.join(d,'desktop.json'),'utf8'))}catch(e){return null}};
function webDirs(){
  const out=[];const b=readMan(bundledWeb);out.push({dir:bundledWeb,build:b&&b.build||0,man:b});
  try{for(const n of fs.readdirSync(app.getPath('userData'))){if(!/^web-\d+$/.test(n))continue;const d=path.join(app.getPath('userData'),n);
    if(!fs.existsSync(path.join(d,'.ok')))continue;const m=readMan(d);if(m&&m.build&&fs.existsSync(path.join(d,'index.html')))out.push({dir:d,build:m.build,man:m})}}catch(e){}
  return out.sort((x,y)=>y.build-x.build);
}
let cur=null;
function pickWeb(){const l=webDirs();cur=l[0];
  /* alte heruntergeladene Stände aufräumen (nur die, die nicht benutzt werden) */
  for(const n of (()=>{try{return fs.readdirSync(app.getPath('userData'))}catch(e){return[]}})()){
    const d=path.join(app.getPath('userData'),n);if(/^web-\d+(-tmp)?$/.test(n)&&d!==cur.dir){try{fs.rmSync(d,{recursive:true,force:true})}catch(e){}}}
  return cur;
}
const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex');
async function getBuf(u){const r=await net.fetch(u,{cache:'no-store'});if(!r.ok)throw new Error(u+': '+r.status);return Buffer.from(await r.arrayBuffer())}
let updState='';
async function checkUpdate(){
  try{
    const rm=JSON.parse((await getBuf(UPD_URL+'desktop.json?t='+Date.now())).toString('utf8'));
    if(!rm||!rm.build||!rm.files||rm.build<=cur.build)return;
    if(rm.minShell&&rm.minShell>SHELL){updState='shell';notify('Es gibt eine neue Desktop-Version '+rm.version+' – bitte das neue Programm von GitHub laden.');return}
    const dst=path.join(app.getPath('userData'),'web-'+rm.build),tmp=dst+'-tmp';
    if(fs.existsSync(path.join(dst,'.ok')))return;
    fs.rmSync(tmp,{recursive:true,force:true});
    for(const [rel,h] of Object.entries(rm.files)){
      if(rel.includes('..')||path.isAbsolute(rel))throw new Error('ungültiger Pfad '+rel);
      const out=path.join(tmp,rel);await fsp.mkdir(path.dirname(out),{recursive:true});
      let buf=null;const loc=path.join(cur.dir,rel);
      try{const b=await fsp.readFile(loc);if(sha(b)===h)buf=b}catch(e){}
      if(!buf){buf=await getBuf(UPD_URL+rel.split('/').map(encodeURIComponent).join('/')+'?v='+h.slice(0,12));if(sha(buf)!==h)throw new Error('Prüfsumme falsch: '+rel)}
      await fsp.writeFile(out,buf);
    }
    await fsp.writeFile(path.join(tmp,'desktop.json'),JSON.stringify(rm));
    await fsp.writeFile(path.join(tmp,'.ok'),'');
    fs.rmSync(dst,{recursive:true,force:true});await fsp.rename(tmp,dst);
    updState='ready';notify('Update '+rm.version+' ist geladen und wird beim nächsten Start von Notenpult aktiv.');
  }catch(e){/* offline oder Server gerade beim Veröffentlichen: beim nächsten Start erneut versuchen */}
}
function notify(t){try{if(win&&!win.isDestroyed())win.webContents.executeJavaScript('typeof toast==="function"&&toast('+JSON.stringify(t)+')')}catch(e){}}
const SHELL=1; /* Version von main.js/preload.js – nur erhöhen, wenn ein neues Programm-Paket nötig ist */
function create(){
  win=new BrowserWindow({width:1440,height:960,minWidth:760,minHeight:560,title:'Hardchor-Notenpult',icon:path.join(__dirname,'icon.png'),
    backgroundColor:'#ebe7e3',autoHideMenuBar:true,webPreferences:{backgroundThrottling:false,contextIsolation:true,sandbox:true,preload:path.join(__dirname,'preload.js')}});
  const c=cfg();if(c.bounds){try{win.setBounds(c.bounds)}catch(e){}}if(c.max!==false)win.maximize();
  const keepBounds=()=>{const cc=cfg();cc.max=win.isMaximized();if(!cc.max&&!win.isMinimized())cc.bounds=win.getBounds();setCfg(cc)};
  win.on('resize',()=>{clearTimeout(win._bt);win._bt=setTimeout(keepBounds,500)});win.on('move',()=>{clearTimeout(win._bt);win._bt=setTimeout(keepBounds,500)});
  win.on('close',()=>{keepBounds();try{session.defaultSession.flushStorageData()}catch(e){}});
  win.loadFile(path.join(cur.dir,'index.html'));
  win.webContents.once('did-finish-load',()=>setTimeout(checkUpdate,4000));
  win.webContents.setWindowOpenHandler(({url,frameName})=>{
    if(frameName==='notenblatt'&&(url==='about:blank'||url===''))return{action:'allow',overrideBrowserWindowOptions:{width:1200,height:850,title:'Notenblatt',icon:path.join(__dirname,'icon.png'),autoHideMenuBar:true,backgroundColor:'#ebe7e3'}};
    if(/^https:\/\//.test(url))shell.openExternal(url);return{action:'deny'}});
  win.on('closed',()=>app.quit());
  win.webContents.on('will-navigate',(e,url)=>{e.preventDefault();if(/^https:\/\//.test(url))shell.openExternal(url)});
  win.on('page-title-updated',e=>e.preventDefault());
  win.webContents.on('before-input-event',(e,i)=>{if(i.type==='keyDown'&&(i.key==='F12'||(i.control&&i.shift&&i.key.toLowerCase()==='i')))win.webContents.toggleDevTools()});
}
app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus()}});
app.whenReady().then(()=>{
  Menu.setApplicationMenu(null);
  const s=session.defaultSession;
  s.setPermissionRequestHandler((wc,perm,cb)=>cb(ALLOW.has(perm)));
  s.setPermissionCheckHandler((wc,perm)=>ALLOW.has(perm));
  pickWeb();create();
});
app.on('before-quit',()=>{try{session.defaultSession.flushStorageData()}catch(e){}});
app.on('window-all-closed',()=>app.quit());
