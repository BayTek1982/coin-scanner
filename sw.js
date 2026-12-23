/* Einfacher Zwischenspeicher: zuerst Internet, ohne Internet die letzte gespeicherte Fassung.
   Gespeichert wird ohne den Zusatz hinter dem Fragezeichen (z. B. ?t=…), also je Datei nur EINE Fassung.
   Verläufe einzelner Coins/Aktien (data/risk/…, data/srisk/…): höchstens die letzten 40. */
const CACHE="scanner-v2",MAXH=40;
const key=u=>{const x=new URL(u);return x.origin+x.pathname};
self.addEventListener("install",e=>self.skipWaiting());
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith("scanner-v")&&x!==CACHE).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
async function store(url,res){const c=await caches.open(CACHE),k=key(url),h=/\/data\/s?risk\//.test(k);
  if(h)await c.delete(k);await c.put(k,res);
  if(h){const L=(await c.keys()).filter(r=>/\/data\/s?risk\//.test(r.url));for(const r of L.slice(0,Math.max(0,L.length-MAXH)))await c.delete(r)}}
self.addEventListener("fetch",e=>{const r=e.request;if(r.method!=="GET"||new URL(r.url).origin!==location.origin||r.headers.has("range"))return;
  e.respondWith(fetch(r).then(a=>{if(a.ok&&a.status===200){const c=a.clone();e.waitUntil(store(r.url,c).catch(()=>{}))}return a})
    .catch(()=>caches.open(CACHE).then(c=>c.match(key(r.url)).then(a=>a||(r.mode==="navigate"?c.match(key(new URL("./",location.href).href)):undefined))).then(a=>a||Response.error())))});
