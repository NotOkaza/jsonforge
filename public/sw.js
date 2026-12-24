const CACHE = "jsonforge-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET" || !request.url.startsWith("http")) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const save = response => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    };
    // Own files: newest first. Remote assets (Monaco, Mojang): cached first.
    if (new URL(request.url).origin === location.origin) {
      return fetch(request).then(save).catch(async () => (await cache.match(request)) ?? Response.error());
    }
    return (await cache.match(request)) ?? fetch(request).then(save);
  })());
});
