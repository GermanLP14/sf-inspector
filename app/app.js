// Punto de entrada del explorador: sesión, encabezado de org, modos, idioma y navegación.
import { getSessionForHost, listSessions, describeHost, lightningHost, isSalesforceHost } from "../lib/session.js";
import { SalesforceApi } from "../lib/sfapi.js";
import { L, lang, setLang, translateStatic } from "../lib/i18n.js";
import { SIDE_INTENT_KEY, SIDE_PANEL_PORT, openSidePanel, sidePanelSupported, takeSideIntent } from "../lib/side-panel.js";
import { $, $$, icon, esc, toast, storage, hydrateIcons, initials, replayAnimation } from "./ui.js";
import { MetadataView } from "./metadata-view.js";
import { DataView } from "./data-view.js";
import { RecordPanel } from "./record-panel.js";
import { QueryConsole } from "./query-console.js";
import { CodeIde } from "./code-ide.js";
import { SchemaBuilder } from "./schema-view.js";
import { UsersView } from "./users-view.js";
import { LicensesView } from "./licenses-view.js";
import { AnalyticsStudio } from "./analytics-view.js";

const SYNC_EVERY_MS = 60 * 1000; // re-sincronización periódica de la lista abierta
const SYNC_ON_RETURN_MS = 10 * 1000; // al volver a la pestaña, si pasaron más de 10 s

const params = new URLSearchParams(location.search);
const settings = { theme: null, linkTarget: "new", mode: "metadata" };
// Dónde corre la página: en una pestaña o en el panel lateral del navegador (?side=1 lo fuerza).
const place = { side: false, windowId: null, tabId: null };
let ctx = null;
let mode = null;
let pendingTool = params.get("open");

boot();

async function boot() {
  Object.assign(settings, await storage.get("settings", {}));
  await detectPlace();
  applyTheme();
  translateStatic();
  hydrateIcons();
  bindTopbar();
  bindSidePanel();

  // Org a mostrar: la pedida (popup, atajo, menú de orgs); en el panel lateral, la de la pestaña
  // activa; si no, la última usada.
  const intent = place.side ? await takeSideIntent(place.windowId) : null;
  if (intent?.hash) history.replaceState(null, "", `${location.pathname}${location.search}${intent.hash}`);
  if (intent?.open) pendingTool = intent.open;
  const requested = intent?.host || params.get("host");
  let session = requested ? await getSessionForHost(requested, { verify: true }) : null;
  let host = requested;
  if (!requested) {
    const tabHost = place.side ? await activeTabHost() : null;
    if (tabHost) session = await getSessionForHost(tabHost, { verify: true });
    if (!session) {
      host = await storage.get("lastHost", null);
      session = host ? await getSessionForHost(host, { verify: true }) : null;
    }
  }
  if (!session) return showBlocker(host);

  storage.set("lastHost", session.host);
  if (params.get("host") !== session.host) {
    history.replaceState(null, "", `?host=${encodeURIComponent(session.host)}${location.hash}`);
  }

  const hostInfo = describeHost(session.host);
  document.title = `OrgGadget · ${hostInfo.name}`;
  ctx = {
    api: new SalesforceApi(session),
    session,
    lightning: lightningHost(session.host),
    orgKindKey: describeHost(session.host).kindKey, // se confirma con la API en loadIdentity
    userId: null,
    url: (path) => `https://${ctx.lightning}${path}`,
    setHash,
    setCompact,
    goToData,
    sessionExpired,
    openLink,
    goToUsers,
  };

  renderOrg({ name: hostInfo.name, user: session.host, kind: hostInfo.kind, kindKey: hostInfo.kindKey });
  loadIdentity();

  ctx.metadata = new MetadataView(ctx);
  ctx.data = new DataView(ctx);
  ctx.users = new UsersView(ctx);
  ctx.licenses = new LicensesView(ctx);
  $("#li-setup").href = ctx.url("/lightning/setup/CompanyProfileInfo/home");
  ctx.record = new RecordPanel(ctx);
  ctx.console = new QueryConsole(ctx);
  ctx.ide = new CodeIde(ctx);
  ctx.schema = new SchemaBuilder(ctx);
  $("#open-schema").addEventListener("click", () => ctx.schema.openMain());
  ctx.analytics = new AnalyticsStudio(ctx);
  $("#open-analytics").addEventListener("click", () => ctx.analytics.openHub());
  $("#open-console").addEventListener("click", () => {
    if (mode === "data" && ctx.data.meta) ctx.console.open({ soql: ctx.data.buildSoql(), mode: "data" });
    else if (mode === "metadata" && ctx.metadata.def) ctx.metadata.openConsole();
    else ctx.console.open({ mode: mode === "users" || mode === "licenses" ? "data" : mode });
  });
  $("#open-ide").addEventListener("click", () => ctx.ide.openWorkspace());

  bindModes();
  bindGlobal();
  bindSync();
  route();
  window.addEventListener("hashchange", route);
  document.body.classList.add("ready");
  if (place.side) watchActiveTab();
  openToolFromUrl();
}

/** Atajos del popup: ?open=soql|ide|schema|analytics (o el pedido del panel lateral) abre esa herramienta al entrar. */
function openToolFromUrl() {
  if (!pendingTool) return;
  try {
    history.replaceState(null, "", `${location.pathname}?host=${encodeURIComponent(ctx.session.host)}${location.hash}`); // al recargar no se vuelve a abrir
  } catch {
    /* sin limpiar la URL: no es crítico */
  }
  openTool(pendingTool);
  pendingTool = null;
}

function openTool(tool) {
  const open = {
    soql: () => $("#open-console").click(),
    ide: () => ctx.ide.openWorkspace(),
    schema: () => ctx.schema.openMain(),
    analytics: () => ctx.analytics.openHub(),
  }[tool];
  open?.();
}

// ───────────────────────────────────────── Panel lateral
async function detectPlace() {
  let tab = null;
  try {
    tab = (await chrome.tabs.getCurrent()) || null; // undefined en el panel lateral (no es una pestaña)
  } catch {
    tab = null;
  }
  place.side = params.get("side") === "1" || !tab;
  place.tabId = tab?.id ?? null;
  try {
    place.windowId = (await chrome.windows.getCurrent()).id;
  } catch {
    place.windowId = tab?.windowId ?? null;
  }
  if (tab) {
    // Si la pestaña se arrastra a otra ventana, el panel lateral debe abrirse en la nueva.
    chrome.tabs.onAttached.addListener((id, info) => {
      if (id === tab.id) place.windowId = info.newWindowId;
    });
  }
  document.body.classList.toggle("side", place.side);
  if (place.side) buildSideFooter();
  if (!tab && place.windowId != null) connectSidePanelPort();
}

/**
 * El panel lateral le avisa al service worker que está abierto en esta ventana. Así la pestañita
 * de las páginas de Salesforce lo cierra si ya está abierto. Si el service worker se reinicia,
 * el puerto se corta y se vuelve a conectar.
 */
function connectSidePanelPort() {
  let port;
  try {
    port = chrome.runtime.connect({ name: SIDE_PANEL_PORT });
  } catch {
    return; // la extensión se recargó: este panel ya no sirve
  }
  port.postMessage({ windowId: place.windowId });
  port.onMessage.addListener((msg) => msg?.type === "close" && window.close());
  port.onDisconnect.addListener(() => setTimeout(connectSidePanelPort, 300));
}

/**
 * En el panel lateral, la configuración (org, idioma, destino de los enlaces, tema, abrir en pestaña)
 * va en un pie fijo; arriba quedan solo las herramientas de trabajo.
 */
function buildSideFooter() {
  const foot = document.createElement("footer");
  foot.className = "side-foot";
  const tools = document.createElement("div");
  tools.className = "side-foot-tools";
  tools.append($("#open-side"), $(".topbar .lang-select"), $("#link-target"), $("#theme-toggle"));
  foot.append($("#org-switcher"), tools);
  document.body.append(foot);
}

/** Pestaña activa de la ventana de esta página (en el panel: la página que está al lado). */
async function activeTab() {
  try {
    const query = place.windowId != null ? { active: true, windowId: place.windowId } : { active: true, currentWindow: true };
    return (await chrome.tabs.query(query))[0] || null;
  } catch {
    return null;
  }
}

async function activeTabHost() {
  const tab = await activeTab();
  try {
    const hostname = tab?.url ? new URL(tab.url).hostname : null;
    return isSalesforceHost(hostname) ? hostname : null;
  } catch {
    return null;
  }
}

function bindSidePanel() {
  const b = $("#open-side");
  if (place.side) {
    b.innerHTML = icon("maximize");
    b.title = L("Abrir en una pestaña", "Open in a tab");
    b.addEventListener("click", async () => {
      const tab = await activeTab();
      const query = ctx ? `?host=${encodeURIComponent(ctx.session.host)}${location.hash}` : "";
      chrome.tabs.create({ url: chrome.runtime.getURL(`app/app.html${query}`), index: tab ? tab.index + 1 : undefined, windowId: place.windowId ?? undefined });
    });

    // Pedidos que llegan con el panel ya abierto (popup, Alt+Shift+L).
    chrome.storage.onChanged.addListener(async (changes, area) => {
      if (area !== "local" || !changes[SIDE_INTENT_KEY]?.newValue) return;
      const intent = await takeSideIntent(place.windowId);
      if (intent) applySideIntent(intent);
    });
    return;
  }
  if (!sidePanelSupported()) return b.classList.add("hidden");
  b.innerHTML = icon("panel-right");
  b.title = L("Abrir en el panel lateral (Alt+Shift+L)", "Open in the side panel (Alt+Shift+L)");
  b.addEventListener("click", () => {
    // Síncrono: Chrome solo abre el panel como respuesta directa al click.
    if (place.windowId == null) return;
    openSidePanel({ windowId: place.windowId }, { host: ctx?.session.host || null, hash: location.hash }).catch(() =>
      toast(L("No se pudo abrir el panel lateral.", "Couldn't open the side panel."), "error")
    );
  });
}

async function applySideIntent({ host, open, hash }) {
  const session = host ? await getSessionForHost(host) : null;
  if (session && session.orgId !== ctx?.session.orgId) return switchOrg(session.host, { open, hash });
  if (!ctx) return;
  if (hash && hash !== location.hash) location.hash = hash; // route() abre el tipo u objeto
  if (open) openTool(open);
}

function switchOrg(host, { open = null, hash = "" } = {}) {
  location.replace(`app.html?host=${encodeURIComponent(host)}${open ? `&open=${encodeURIComponent(open)}` : ""}${hash || ""}`);
}

/**
 * En el panel lateral: si la pestaña activa pasa a ser de otra org, se ofrece cambiar
 * (sin cambiar solo, para no perder lo que se está mirando).
 */
function watchActiveTab() {
  const bar = $("#side-org-hint");
  let offered = null;
  let dismissed = null;
  const check = async () => {
    const host = await activeTabHost();
    const session = host ? await getSessionForHost(host) : null;
    if (!session || session.orgId === ctx.session.orgId || session.orgId === dismissed) {
      offered = null;
      bar.classList.add("hidden");
      return;
    }
    if (offered?.orgId === session.orgId) return;
    offered = session;
    const info = describeHost(session.host);
    bar.innerHTML = `${icon("repeat")}<span>${esc(L("La pestaña actual es de otra org:", "The current tab is from another org:"))} <b>${esc(info.name)}</b></span>
      <span class="kind kind-${info.kindKey}">${esc(info.kind)}</span>
      <button type="button" class="ghost-btn" data-act="switch">${esc(L("Cambiar", "Switch"))}</button>
      <button type="button" class="icon-btn" data-act="dismiss" title="${esc(L("Seguir en esta org", "Stay on this org"))}">${icon("x")}</button>`;
    bar.classList.remove("hidden");
    replayAnimation(bar, "pop-in");
  };
  bar.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "switch" && offered) switchOrg(offered.host, { hash: location.hash }); // mismo tipo u objeto, en la otra org
    if (act === "dismiss") {
      dismissed = offered?.orgId || null;
      offered = null;
      bar.classList.add("hidden");
    }
  });
  chrome.tabs.onActivated.addListener((info) => info.windowId === place.windowId && check());
  chrome.tabs.onUpdated.addListener((id, change, tab) => tab.active && tab.windowId === place.windowId && (change.url || change.status === "complete") && check());
  check();
}

// ───────────────────────────────────────── Sincronización automática
function bindSync() {
  const syncActive = (minAge) => {
    if (!ctx || document.visibilityState !== "visible") return;
    viewFor(mode).sync({ minAge });
  };
  setInterval(() => syncActive(SYNC_EVERY_MS - 1000), SYNC_EVERY_MS);
  document.addEventListener("visibilitychange", () => syncActive(SYNC_ON_RETURN_MS));
  window.addEventListener("focus", () => syncActive(SYNC_ON_RETURN_MS));
}

// ───────────────────────────────────────── Navegación
function parseHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  return { m: h.get("m"), d: h.get("d"), u: h.has("u"), l: h.has("l") };
}

const VIEWS = {
  metadata: ["#view-metadata", "#md-picker"],
  data: ["#view-data", "#dt-picker"],
  users: ["#view-users", "#us-picker"],
  licenses: ["#view-licenses", "#li-picker"],
};
const MODE_HASH = { users: "u", licenses: "l" }; // modos sin hash propio de su vista

function viewFor(m) {
  return { data: ctx.data, users: ctx.users, licenses: ctx.licenses }[m] || ctx.metadata;
}

function route() {
  const { m, d, u, l } = parseHash();
  if (u) {
    setMode("users");
  } else if (l) {
    setMode("licenses");
  } else if (d) {
    setMode("data", { skipActivate: true });
    ctx.data.activate();
    if (ctx.data.meta?.name !== d) ctx.data.open(d);
  } else if (m) {
    setMode("metadata", { skipActivate: true });
    if (ctx.metadata.def?.key !== m) ctx.metadata.open(m);
  } else {
    setMode(mode || (VIEWS[settings.mode] ? settings.mode : "metadata"));
  }
}

function setHash(h) {
  const next = h ? `#${h}` : "";
  if (location.hash !== next) history.replaceState(null, "", `${location.pathname}${location.search}${next}`);
}

function setCompact(on) {
  document.body.classList.toggle("compact", on);
}

/** Users filtrado por quienes tienen una licencia (desde la vista de Licencias). */
function goToUsers(license) {
  setMode("users", { skipActivate: true });
  ctx.users.filterByLicense(license);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function goToData(objectName) {
  setMode("data", { skipActivate: true });
  ctx.data.activate();
  ctx.data.open(objectName);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function bindModes() {
  $$(".mode-switch [data-mode]").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
  window.addEventListener("resize", positionSlider);
  document.fonts?.ready.then(positionSlider); // con la fuente cargada cambian los anchos
}

function setMode(next, { skipActivate = false } = {}) {
  const changed = next !== mode;
  mode = next;
  settings.mode = next;
  saveSettings();
  $$(".mode-switch [data-mode]").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === next);
    b.setAttribute("aria-selected", b.dataset.mode === next);
  });
  positionSlider();
  for (const [k, [view, picker]] of Object.entries(VIEWS)) {
    $(view).classList.toggle("hidden", next !== k);
    $(picker).classList.toggle("hidden", next !== k);
  }
  if (MODE_HASH[next]) setHash(MODE_HASH[next]);
  else if (parseHash().u || parseHash().l) setHash("");
  $("#hero-sub").textContent = {
    metadata: L(
      "Código, flows, Agentforce, objetos, campos, reglas y más. Elige un tipo y filtra al instante.",
      "Code, flows, Agentforce, objects, fields, rules and more. Pick a type and filter instantly."
    ),
    data: L("Records de cualquier objeto, con filtros por nombre, estado, dueño y fechas.", "Records of any object, filtered by name, status, owner and dates."),
    users: L("Busca usuarios, revisa sus permisos e inicia sesión como ellos.", "Find users, review their permissions and log in as them."),
    licenses: L("Cuántas licencias compró la org, cuántas están en uso y cuántas quedan.", "How many licenses the org bought, how many are in use and how many are left."),
  }[next];
  if (changed) {
    replayAnimation($(VIEWS[next][0]));
    replayAnimation($(VIEWS[next][1]), "pop-in");
  }
  if (!skipActivate) viewFor(next).activate();
}

/**
 * Si los modos no entran a lo ancho (p. ej. en el panel lateral), primero se deja el texto solo en el
 * modo activo y, si aún no alcanza, se muestran solo los íconos (el nombre queda en el tooltip).
 */
function fitModeSwitch() {
  const sw = $("[data-mode]")?.closest(".mode-switch");
  if (!sw) return;
  sw.querySelectorAll("[data-mode]").forEach((b) => (b.title ||= b.textContent.trim()));
  const box = sw.parentElement;
  const css = getComputedStyle(box);
  const avail = box.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
  const fits = () => sw.scrollWidth <= Math.min(avail, sw.clientWidth + 1);
  sw.classList.remove("fit-active", "fit-icons");
  if (fits()) return;
  sw.classList.add("fit-active");
  if (fits()) return;
  sw.classList.replace("fit-active", "fit-icons");
}

function positionSlider() {
  fitModeSwitch();
  const active = $(".mode-switch [data-mode].active");
  const slider = $(".mode-slider");
  if (!active || !slider) return;
  slider.style.width = `${active.offsetWidth}px`;
  slider.style.transform = `translateX(${active.offsetLeft - 5}px)`;
}

// ───────────────────────────────────────── Enlaces y atajos
function bindGlobal() {
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-sf]");
    if (!a || e.defaultPrevented) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return; // dejar comportamiento nativo
    e.preventDefault();
    openLink(a.href);
  });
  document.addEventListener("auxclick", (e) => {
    const a = e.target.closest("a[data-sf]");
    if (a && e.button === 1) {
      e.preventDefault();
      chrome.tabs.create({ url: a.href, active: false });
    }
  });
  document.addEventListener("keydown", (e) => {
    if (!ctx) return;
    if (ctx.ide.isOpen || ctx.schema.isOpen || ctx.analytics.isOpen) return; // tienen sus propios atajos (Ctrl+S, Esc, Supr…)
    if (e.altKey && e.key.toLowerCase() === "i") {
      e.preventDefault();
      return ctx.ide.openWorkspace();
    }
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
    if (e.key === "/" && !typing) {
      e.preventDefault();
      viewFor(mode).picker.focus();
    }
    if (!typing && e.altKey && ["1", "2", "3", "4"].includes(e.key)) setMode({ 1: "metadata", 2: "data", 3: "users", 4: "licenses" }[e.key]);
    if (e.altKey && e.key.toLowerCase() === "q") {
      e.preventDefault();
      $("#open-console").click();
    }
  });
}

async function openLink(url) {
  if (place.side) {
    // Desde el panel lateral, "misma pestaña" es la página de al lado, nunca el propio panel.
    const tab = await activeTab();
    try {
      if (settings.linkTarget === "same" && tab) await chrome.tabs.update(tab.id, { url });
      else await chrome.tabs.create({ url, active: true, index: tab ? tab.index + 1 : undefined, openerTabId: tab?.id, windowId: place.windowId ?? undefined });
    } catch {
      window.open(url, "_blank", "noopener");
    }
    return;
  }
  if (settings.linkTarget === "same") {
    location.href = url;
    return;
  }
  try {
    const me = await chrome.tabs.getCurrent();
    await chrome.tabs.create({ url, active: true, index: me ? me.index + 1 : undefined, openerTabId: me?.id });
  } catch {
    window.open(url, "_blank", "noopener");
  }
}

// ───────────────────────────────────────── Org / identidad
async function loadIdentity() {
  const { api, session } = ctx;
  const [who, org] = await Promise.allSettled([
    api.identity(),
    api.query("SELECT Id, Name, OrganizationType, IsSandbox, InstanceName, TrialExpirationDate, NamespacePrefix FROM Organization LIMIT 1"),
  ]);
  if (who.status === "rejected" && who.reason?.status === 401) return sessionExpired();

  const hostInfo = describeHost(session.host);
  const user = who.status === "fulfilled" ? who.value : null;
  if (user) ctx.userId = user.userId;
  const o = org.status === "fulfilled" ? org.value.records[0] : null;
  const [kind, kindKey] = orgKind(o, hostInfo);
  ctx.orgKindKey = kindKey; // el IDE lo usa para bloquear el guardado de Apex en producción
  ctx.orgNamespace = o?.NamespacePrefix || null;
  renderOrg({
    name: o?.Name || hostInfo.name,
    user: user ? user.username || user.name : session.host,
    userName: user?.name,
    kind,
    kindKey,
    instance: o?.InstanceName,
  });
  if (ctx.data.meta && user) ctx.data.renderFilters();
}

function orgKind(o, hostInfo) {
  if (hostInfo.kindKey === "scratch") return ["Scratch", "scratch"];
  if (!o) return [hostInfo.kind, hostInfo.kindKey];
  if (o.IsSandbox) return ["Sandbox", "sandbox"];
  if (o.OrganizationType === "Developer Edition") return o.TrialExpirationDate ? ["Scratch", "scratch"] : ["Developer", "dev"];
  if (o.TrialExpirationDate) return ["Trial", "trial"];
  return [L("Producción", "Production"), "prod"];
}

function renderOrg({ name, user, userName, kind, kindKey, instance }) {
  $("#org-avatar").textContent = initials(name);
  $("#org-name").textContent = name;
  $("#org-user").textContent = user;
  $("#org-btn").title = [userName, user, instance && `${L("Instancia", "Instance")} ${instance}`, ctx?.session.host].filter(Boolean).join("\n");
  const k = $("#org-kind");
  k.textContent = kind;
  k.className = `kind kind-${kindKey}`;
}

async function renderOrgMenu() {
  const menu = $("#org-menu-list");
  menu.innerHTML = `<div class="menu-loading"><span class="spinner"></span> ${esc(L("Buscando sesiones…", "Looking for sessions…"))}</div>`;
  const sessions = await listSessions();
  menu.innerHTML = sessions.length
    ? sessions
        .map((s) => {
          const current = ctx && s.orgId === ctx.session.orgId;
          return `<button class="menu-item ${current ? "current" : ""}" data-host="${esc(s.host)}">
            <span class="org-avatar sm">${esc(initials(s.name))}</span>
            <span class="mi-text"><b>${esc(s.name)}</b><span>${esc(s.host)}</span></span>
            <span class="kind kind-${s.kindKey}">${esc(s.kind)}</span>
            ${current ? icon("check", "mi-check") : ""}
          </button>`;
        })
        .join("")
    : `<div class="menu-loading">${esc(L("No hay otras sesiones activas.", "No other active sessions."))}</div>`;
}

function bindTopbar() {
  const wrap = $("#org-switcher");
  const btn = $("#org-btn");
  btn.addEventListener("click", () => {
    const open = !wrap.classList.contains("open");
    wrap.classList.toggle("open", open);
    if (open) renderOrgMenu();
  });
  document.addEventListener("mousedown", (e) => {
    if (!wrap.contains(e.target)) wrap.classList.remove("open");
  });
  $("#org-menu-list").addEventListener("click", (e) => {
    const item = e.target.closest("[data-host]");
    if (!item) return;
    const url = `app.html?host=${encodeURIComponent(item.dataset.host)}`;
    if (e.ctrlKey || e.metaKey) chrome.tabs.create({ url: chrome.runtime.getURL(`app/${url}`) });
    else location.href = url;
  });
  $("#org-open-sf").addEventListener("click", () => ctx && openLink(ctx.url("/lightning/page/home")));
  $("#org-open-setup").addEventListener("click", () => ctx && openLink(ctx.url("/lightning/setup/SetupOneHome/home")));

  const langSelect = $("#lang-select");
  langSelect.value = lang;
  langSelect.addEventListener("change", () => {
    setLang(langSelect.value);
    document.body.classList.add("lang-switching");
    setTimeout(() => location.reload(), 180);
  });

  $("#theme-toggle").addEventListener("click", () => {
    settings.theme = currentTheme() === "dark" ? "light" : "dark";
    saveSettings();
    document.documentElement.classList.add("theme-anim");
    applyTheme();
    setTimeout(() => document.documentElement.classList.remove("theme-anim"), 500);
  });

  $("#link-target").addEventListener("click", () => {
    settings.linkTarget = settings.linkTarget === "same" ? "new" : "same";
    saveSettings();
    renderLinkTarget();
    toast(
      settings.linkTarget === "same"
        ? place.side
          ? L("Los enlaces se abrirán en la pestaña actual", "Links will open in the current tab")
          : L("Los enlaces se abrirán en esta misma pestaña", "Links will open in this same tab")
        : L("Los enlaces se abrirán en una pestaña nueva", "Links will open in a new tab"),
      "info",
      2200
    );
  });
  renderLinkTarget();

  // En el panel lateral no hay lugar para "Español / English": se muestra ES / EN.
  if (place.side) $$("#lang-select option").forEach((o) => (o.textContent = o.value.toUpperCase()));
}

function renderLinkTarget() {
  const b = $("#link-target");
  const same = settings.linkTarget === "same";
  b.innerHTML = icon(same ? "same-tab" : "external");
  b.title = same
    ? place.side
      ? L("Abrir enlaces en la pestaña actual, junto al panel (click para cambiar)", "Open links in the current tab, next to the panel (click to change)")
      : L("Abrir enlaces en esta pestaña (click para cambiar)", "Open links in this tab (click to change)")
    : L("Abrir enlaces en una pestaña nueva (click para cambiar)", "Open links in a new tab (click to change)");
}

// ───────────────────────────────────────── Tema
function currentTheme() {
  return settings.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}

function applyTheme() {
  const t = currentTheme();
  document.documentElement.dataset.theme = t;
  const b = $("#theme-toggle");
  if (b) {
    b.innerHTML = icon(t === "dark" ? "sun" : "moon");
    b.title = t === "dark" ? L("Cambiar a tema claro", "Switch to light theme") : L("Cambiar a tema oscuro", "Switch to dark theme");
  }
}

function saveSettings() {
  storage.set("settings", { ...settings });
}

// ───────────────────────────────────────── Sin sesión
async function showBlocker(host, expired = false) {
  const el = $("#blocker");
  el.classList.remove("hidden");
  const sessions = await listSessions();
  $("#blocker-title").textContent = expired
    ? L("Tu sesión de Salesforce expiró", "Your Salesforce session expired")
    : L("No encontramos una sesión de Salesforce", "We couldn't find a Salesforce session");
  $("#blocker-text").innerHTML = expired
    ? esc(L("Vuelve a iniciar sesión en la org desde otra pestaña y luego recarga esta página.", "Log in to the org again from another tab and then reload this page."))
    : host
      ? L(
          `No hay una sesión activa para <b>${esc(host)}</b>. Inicia sesión en Salesforce en una pestaña y vuelve a intentarlo.`,
          `There is no active session for <b>${esc(host)}</b>. Log in to Salesforce in a tab and try again.`
        )
      : esc(
          place.side
            ? L(
                "Abre una pestaña de Salesforce y el panel mostrará esa org, o elige una org con sesión activa:",
                "Open a Salesforce tab and the panel will show that org, or pick an org with an active session:"
              )
            : L(
                "Abre esta herramienta desde el ícono de la extensión estando en una pestaña de Salesforce, o elige una org con sesión activa:",
                "Open this tool from the extension icon while on a Salesforce tab, or pick an org with an active session:"
              )
        );
  $("#blocker-list").innerHTML = sessions
    .map(
      (s) => `<a class="menu-item" href="app.html?host=${encodeURIComponent(s.host)}">
        <span class="org-avatar sm">${esc(initials(s.name))}</span>
        <span class="mi-text"><b>${esc(s.name)}</b><span>${esc(s.host)}</span></span>
        <span class="kind kind-${s.kindKey}">${esc(s.kind)}</span>
      </a>`
    )
    .join("");
  $("#blocker-list").classList.toggle("hidden", !sessions.length);
  $("#blocker-retry").onclick = () => location.reload();
  if (place.side) recoverFromActiveTab(expired);
}

/** Panel lateral sin sesión: en cuanto la pestaña activa tenga una sesión de Salesforce, se muestra esa org. */
let recovering = false;
function recoverFromActiveTab(expired) {
  if (recovering) return;
  recovering = true;
  const deadSid = expired ? ctx?.session.sid : null; // la cookie de una sesión expirada puede seguir ahí
  const check = async () => {
    const host = await activeTabHost();
    const session = host ? await getSessionForHost(host, { verify: true }) : null;
    if (session && session.sid !== deadSid) switchOrg(session.host);
  };
  chrome.tabs.onActivated.addListener((info) => info.windowId === place.windowId && check());
  chrome.tabs.onUpdated.addListener((id, change, tab) => tab.active && tab.windowId === place.windowId && change.status === "complete" && check());
}

let expiredShown = false;
function sessionExpired() {
  if (expiredShown) return;
  expiredShown = true;
  showBlocker(ctx?.session.host, true);
}
