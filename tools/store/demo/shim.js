// Modo demo para las capturas de la tienda: reemplaza la API de chrome y fetch por una org ficticia
// "Acme Corporation". Lo inyecta serve.mjs antes de app.js. Nunca habla con una org real.
// Los pedidos que no conoce quedan en window.__demoMisses (y en la consola) para ir completándolos.
(() => {
  const HOST = "acme.my.salesforce.com";
  const ORG = "00D5j00000DEMO1";
  const SID = ORG + "!DEMO.session";
  const USER_ID = "0055j00000AdmUSR";

  // ───── chrome.* mínimo
  const store = { settings: { theme: "dark", linkTarget: "new", mode: "metadata" } };
  const ev = () => ({ addListener() {}, removeListener() {} });
  const cookie = { name: "sid", value: SID, domain: HOST, secure: true };
  window.chrome = {
    runtime: { id: "demo", getURL: (p) => "/" + p.replace(/^\//, ""), connect: () => ({ postMessage() {}, onMessage: ev(), onDisconnect: ev() }), sendMessage: async () => {}, onMessage: ev() },
    cookies: {
      get: async ({ url }) => (new URL(url).hostname.endsWith("salesforce.com") || new URL(url).hostname.endsWith("force.com") ? cookie : null),
      getAll: async ({ domain }) => (HOST.endsWith(domain) ? [cookie] : []),
    },
    storage: {
      local: {
        get: async (k) => (typeof k === "string" ? { [k]: store[k] } : Array.isArray(k) ? Object.fromEntries(k.map((x) => [x, store[x]])) : { ...store }),
        set: async (o) => Object.assign(store, o),
        remove: async (k) => [].concat(k).forEach((x) => delete store[x]),
      },
      onChanged: ev(),
    },
    tabs: {
      getCurrent: async () => ({ id: 1, windowId: 1, url: location.href }),
      query: async () => [{ id: 2, windowId: 1, active: true, url: `https://acme.lightning.force.com/lightning/page/home` }],
      create: async () => ({}),
      update: async () => ({}),
      onActivated: ev(),
      onUpdated: ev(),
      onAttached: ev(),
    },
    windows: { getCurrent: async () => ({ id: 1 }), create: async () => ({}) },
    sidePanel: { open: async () => {} },
    extension: { isAllowedIncognitoAccess: (cb) => cb(true) },
  };

  // ───── fetch
  const D = (window.__demo = window.__demo || {});
  const misses = (window.__demoMisses = []);
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    if (!/^https:\/\/[^/]*(salesforce|force)\.com/.test(url)) return realFetch(input, init);
    const u = new URL(url);
    const method = (init.method || "GET").toUpperCase();
    const body = init.body && typeof init.body === "string" ? safeJson(init.body) : null;
    await new Promise((r) => setTimeout(r, 40));
    for (const route of D.routes || []) {
      const out = route(u, method, body);
      if (out !== undefined) return out instanceof Response ? out : json(out);
    }
    misses.push(`${method} ${u.pathname}${u.search}`);
    console.warn("[demo] sin respuesta:", method, decodeURIComponent(u.pathname + u.search));
    return json([{ message: "demo: not mocked", errorCode: "DEMO" }], 404);
  };
  function safeJson(s) {
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  }
  D.json = json;
  D.HOST = HOST;
  D.ORG = ORG;
  D.USER_ID = USER_ID;
  // Los datos y las rutas viven en data.js (se carga enseguida, también clásico).
  document.write('<script src="/tools/store/demo/data.js"><\/script>');
})();
