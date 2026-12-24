const CACHE = "jsonforge-v2";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET" || !request.url.startsWith("http")) return;
  const url = new URL(request.url);
  const own = url.origin === location.origin;
  const cache = caches.open(CACHE);
  const cached = cache.then(c => c.match(request));
  const fresh = () => fetch(request).then(async response => {
    if (response.ok) await (await cache).put(request, response.clone());
    return response;
  });

  // The page itself: newest version, but do not wait long on a slow network.
  if (request.mode === "navigate") {
    const network = fresh();
    event.waitUntil(network.catch(() => undefined));
    const late = new Promise(done => setTimeout(done, 2000)).then(() => cached);
    event.respondWith(Promise.race([network.catch(() => cached), late.then(hit => hit ?? network)]));
    return;
  }
  // Hashed build files and remote assets never change under the same URL.
  if (!own || url.pathname.includes("/assets/")) {
    event.respondWith(cached.then(hit => hit ?? fresh()));
    return;
  }
  // Presets, fonts, icons: answer from cache, refresh in the background.
  const network = fresh();
  event.waitUntil(network.catch(() => undefined));
  event.respondWith(cached.then(hit => hit ?? network));
});
