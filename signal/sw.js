// Hintergrunddienst: hält die Seite selbst vor (Netz zuerst, sonst die letzte gespeicherte Fassung).
// Marktdaten anderer Adressen werden nie zwischengespeichert.
const NAME = "signal-kompass-v5";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== NAME && k.startsWith("signal-kompass-")) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || !u.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  e.respondWith((async () => {
    try { const r = await fetch(e.request); if (r.ok) (await caches.open(NAME)).put(e.request, r.clone()); return r; }
    catch (err) { const c = await caches.match(e.request); if (c) return c; throw err; }
  })());
});
