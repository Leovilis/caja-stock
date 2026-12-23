/* Mostrador — guarda la app en la compu para poder seguir vendiendo sin internet.
   - Páginas: primero la red; si no hay conexión, la última copia guardada (o el punto de venta).
   - Archivos de /_next/static: llevan su versión en el nombre, se sirven desde la copia.
   - Nunca toca la base de datos (Supabase es otro dominio) ni /api. */
const CACHE = "mostrador-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith("mostrador-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function guardar(req, res) {
  if (res && res.ok && res.type === "basic") {
    const c = await caches.open(CACHE);
    await c.put(req, res.clone());
  }
  return res;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname === "/sw.js") return;
  // pedidos internos de Next al navegar (RSC): sin internet fallan y Next recarga la página entera
  if (req.headers.get("RSC") || url.searchParams.has("_rsc")) return;

  if (url.pathname.startsWith("/_next/static/")) {
    e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => guardar(req, res))));
    return;
  }

  e.respondWith(
    fetch(req)
      .then((res) => guardar(req, res))
      .catch(async () => {
        const r = await caches.match(req, { ignoreSearch: req.mode === "navigate" });
        if (r) return r;
        if (req.mode === "navigate") {
          const pos = await caches.match("/pos");
          if (pos) return pos;
        }
        return Response.error();
      })
  );
});

// la app avisa qué archivos ya cargó, para tenerlos guardados aunque no se haya entrado a esa pantalla
self.addEventListener("message", (e) => {
  if (!e.data || e.data.tipo !== "precache") return;
  const urls = (e.data.urls || []).filter((u) => {
    try {
      const x = new URL(u, self.location.origin);
      return x.origin === self.location.origin && !x.pathname.startsWith("/api/") && !x.searchParams.has("_rsc");
    } catch {
      return false;
    }
  });
  e.waitUntil(
    caches.open(CACHE).then((c) =>
      Promise.all(
        urls.map((u) =>
          c.match(u).then((ya) => ya || fetch(u).then((res) => res.ok && c.put(u, res)).catch(() => {}))
        )
      )
    )
  );
});
