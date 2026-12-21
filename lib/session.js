// Detección de sesiones de Salesforce a partir de las cookies del navegador.
// La extensión reutiliza la sesión del usuario logueado, por lo que todas las
// llamadas a la API respetan sus permisos (perfil, permission sets, sharing y FLS).

import { L } from "./i18n.js";
import { API_VERSION } from "./sfapi.js";

const VERIFY_TIMEOUT_MS = 5000;

// Dominios donde vive la cookie "sid" válida para la API, en orden de preferencia.
const API_DOMAINS = [
  "salesforce.com",
  "cloudforce.com",
  "salesforce.mil",
  "cloudforce.mil",
  "sfcrmproducts.cn",
  "salesforce-setup.com",
];

const SF_HOST_RE =
  /(^|\.)(salesforce\.com|force\.com|cloudforce\.com|salesforce-setup\.com|visualforce\.com|salesforce\.mil|force\.mil|cloudforce\.mil|sfcrmproducts\.cn|crmforce\.mil)$/i;

// Hosts públicos de salesforce.com que nunca representan una org.
const EXCLUDED_HOSTS = new Set([
  "salesforce.com",
  "www.salesforce.com",
  "help.salesforce.com",
  "login.salesforce.com",
  "test.salesforce.com",
  "trailhead.salesforce.com",
  "developer.salesforce.com",
  "appexchange.salesforce.com",
  "status.salesforce.com",
]);

const SID_RE = /^00D[a-zA-Z0-9]{12,15}!/;

export function isSalesforceHost(hostname) {
  return SF_HOST_RE.test(hostname || "");
}

const cleanDomain = (d) => d.replace(/^\./, "").toLowerCase();

function isUsable(cookie) {
  return SID_RE.test(cookie.value) && !EXCLUDED_HOSTS.has(cleanDomain(cookie.domain));
}

// Preferimos los dominios "My Domain" (*.my.salesforce.com) para hablar con la API.
function score(cookie) {
  const d = cleanDomain(cookie.domain);
  if (d.endsWith(".my.salesforce.com")) return 3;
  if (d.endsWith("salesforce-setup.com")) return 1;
  return 2;
}

function toSession(cookie) {
  return { host: cleanDomain(cookie.domain), sid: cookie.value, orgId: cookie.value.split("!")[0] };
}

function isDirectApiDomain(domain) {
  const d = cleanDomain(domain);
  return API_DOMAINS.slice(0, 5).some((api) => d === api || d.endsWith("." + api));
}

/** Todas las cookies "sid" de los dominios de la API, de la mejor a la peor. */
async function apiCookies() {
  const all = [];
  for (const domain of API_DOMAINS) {
    try {
      all.push(...(await chrome.cookies.getAll({ name: "sid", domain, secure: true })));
    } catch {
      /* dominio no disponible */
    }
  }
  const seen = new Set();
  return all
    .filter((c) => isUsable(c) && !seen.has(c.domain + c.value) && seen.add(c.domain + c.value))
    .sort((a, b) => score(b) - score(a));
}

/** Primera sesión que Salesforce no rechaza. Una cookie puede quedar muerta (p. ej. al cerrar sesión
 *  en otra ventana que la compartía) mientras otra de la misma org sigue viva. */
async function firstAlive(candidates) {
  for (const s of candidates) if ((await isSessionAlive(s)) !== false) return s;
  return null;
}

/**
 * Devuelve { host, sid, orgId } listo para la API a partir de cualquier host de
 * Salesforce (Lightning, Setup, Visualforce, My Domain...). null si no hay sesión.
 * verify = probar cada cookie de la org contra la API y devolver la primera viva.
 */
export async function getSessionForHost(hostname, { verify = false } = {}) {
  if (!hostname) return null;
  let cookie = null;
  try {
    cookie = await chrome.cookies.get({ url: `https://${hostname}`, name: "sid" });
  } catch {
    cookie = null;
  }
  if (!cookie || !isUsable(cookie)) return null;
  const orgId = cookie.value.split("!")[0];
  // La cookie de la propia pestaña primero si sirve para la API; después las de la misma org en los
  // dominios de la API (Lightning / Visualforce / Setup no la aceptan directamente).
  const own = isDirectApiDomain(cookie.domain) && score(cookie) >= 2 ? [toSession(cookie)] : [];
  const rest = (await apiCookies()).filter((c) => c.value.startsWith(orgId + "!")).map(toSession);
  const candidates = [...own, ...rest.filter((s) => !own.some((o) => o.sid === s.sid && o.host === s.host))];
  if (!verify) return candidates[0] || null;
  return firstAlive(candidates);
}

/**
 * ¿La sesión sigue viva en Salesforce? La cookie "sid" puede seguir en el navegador aunque la
 * sesión haya expirado o se haya cerrado, así que se consulta un recurso mínimo de la API
 * (no devuelve datos de la org).
 * true = válida · false = expirada / cerrada / sin acceso a la API · null = no se pudo comprobar (red)
 */
export async function isSessionAlive({ host, sid }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), VERIFY_TIMEOUT_MS);
  try {
    const res = await fetch(`https://${host}/services/data/v${API_VERSION}/`, {
      headers: { Authorization: `Bearer ${sid}`, Accept: "application/json" },
      credentials: "omit",
      cache: "no-store",
      signal: ctrl.signal,
    });
    if (res.ok) return true;
    return res.status === 401 || res.status === 403 ? false : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Lista las orgs con una sesión activa (sin exponer el sid). verify = descartar sesiones expiradas. */
export async function listSessions({ verify = true } = {}) {
  // Todas las cookies de cada org, de la mejor a la peor: si la preferida está muerta se prueba la siguiente.
  const byOrg = new Map();
  for (const c of await apiCookies()) {
    const s = toSession(c);
    if (!byOrg.has(s.orgId)) byOrg.set(s.orgId, []);
    byOrg.get(s.orgId).push(s);
  }
  const groups = [...byOrg.values()];
  const found = verify ? (await Promise.all(groups.map(firstAlive))).filter(Boolean) : groups.map((g) => g[0]);
  return found.map(({ host, orgId }) => ({ host, orgId, ...describeHost(host) }));
}

/** Pistas rápidas a partir del hostname (la app luego confirma con la API). */
export function describeHost(host) {
  const h = (host || "").toLowerCase();
  const sub = h.split(".")[0] || h;
  let kind = "Org";
  let kindKey = "org";
  if (h.includes(".sandbox.")) [kind, kindKey] = ["Sandbox", "sandbox"];
  else if (h.includes(".scratch.")) [kind, kindKey] = ["Scratch", "scratch"];
  else if (h.includes(".develop.") || sub.endsWith("-dev-ed")) [kind, kindKey] = ["Developer", "dev"];
  else if (h.includes(".trailblaze.")) [kind, kindKey] = ["Trailhead", "dev"];
  else if (h.includes(".demo.")) [kind, kindKey] = ["Demo", "trial"];
  else if (h.endsWith(".my.salesforce.com")) [kind, kindKey] = [L("Producción", "Production"), "prod"];
  const name = sub.replace(/-dev-ed$/, "").replace(/--/g, " · ");
  return { name, kind, kindKey };
}

/** Host de Lightning para abrir records/setup sin redirecciones intermedias. */
export function lightningHost(apiHost) {
  return apiHost.endsWith(".my.salesforce.com")
    ? apiHost.replace(/\.my\.salesforce\.com$/, ".lightning.force.com")
    : apiHost;
}
