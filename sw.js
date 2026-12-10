/* Notenpult – Service Worker der Handy-Web-App: offline nutzbar, Teilen-Ziel */
const V='np-10e',SHELL=['./','index.html','manifest.webmanifest','js/core.js','js/audio.js','js/sf.js','js/io.js','js/ui.js','js/od.js','js/chor.js','lib/jsQR.js',
 'lib/abcjs-basic-min.js','lib/jspdf.umd.min.js','lib/jszip.min.js','lib/lame.min.js','lib/qrcode.js','lib/spessa.js','lib/spessasynth_processor.min.js',
 'icons/icon-192.png','icons/icon-512.png','icons/singer-192.png','singer/','singer/manifest.webmanifest','sf2/acoustic_grand_piano.js'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V&&k!=='np-big'&&k!=='np-share').map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);if(u.origin!==location.origin)return;
  /* Teilen → Notenpult: Datei zwischenspeichern und App öffnen */
  if(r.method==='POST'&&u.pathname.endsWith('/share')){
    e.respondWith((async()=>{try{const fd=await r.formData();const c=await caches.open('np-share');let i=0;
      for(const f of fd.getAll('file')){if(!f||!f.name)continue;await c.put('./shared/'+Date.now()+'-'+(i++),new Response(f,{headers:{'x-name':encodeURIComponent(f.name)}}))}}catch(x){}
      return Response.redirect(new URL('./?shared=1',r.url).href,303)})());return}
  if(r.method!=='GET')return;
  /* große Klangdateien: einmal laden, dann aus dem Speicher */
  if(/\/(sf2|gs)\//.test(u.pathname)){
    e.respondWith(caches.open('np-big').then(async c=>{const hit=await c.match(r);if(hit)return hit;const res=await fetch(r);if(res.ok)c.put(r,res.clone());return res}));return}
  /* Programm: online immer aktuell (am Server nachfragen, nicht den 10-Minuten-Zwischenspeicher nehmen), offline aus dem Speicher */
  e.respondWith(fetch(r,{cache:'no-cache'}).then(res=>{if(res.ok){const cl=res.clone();caches.open(V).then(c=>c.put(r,cl))}return res})
    .catch(()=>caches.match(r,{ignoreSearch:true}).then(h=>h||caches.match(/\/singer\//.test(u.pathname)?'singer/':'./'))));
});
