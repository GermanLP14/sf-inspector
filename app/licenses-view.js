// Vista "Licenses": cuántas licencias compró la org, cuántas están en uso y cuántas quedan,
// por tipo: licencias de usuario, de permission set, de paquetes administrados y derechos de uso.
// Todo se lee con la sesión del usuario: sin permiso para ver la configuración, Salesforce devuelve
// error y esa sección lo muestra.
import { L, locale } from "../lib/i18n.js";
import { $, icon, esc, highlight, debounce, toast, friendlyError, emptyState, relativeTime, formatDate, replayAnimation, animateCount } from "./ui.js";

const SOON_DAYS = 30; // "vence pronto"
// Licencias gratuitas o masivas que no se cuentan en el total de "licencias de usuario en uso".
const FREE_LICENSE = /chatter|guest|identity|external apps|force\.com - free|^cloud integration/i;
const nf = new Intl.NumberFormat(locale);
const num = (n) => (n == null ? "—" : nf.format(n));

const KINDS = [
  { key: "user", title: L("Licencias de usuario", "User licenses"), icon: "users" },
  { key: "psl", title: L("Licencias de permission set", "Permission set licenses"), icon: "key" },
  { key: "pkg", title: L("Paquetes administrados", "Managed packages"), icon: "package" },
  { key: "usage", title: L("Derechos de uso", "Usage entitlements"), icon: "gauge" },
];

const FILTERS = [
  ["bought", L("Compradas", "Purchased")],
  ["available", L("Con disponibles", "With seats left")],
  ["full", L("Agotadas", "Used up")],
  ["unavailable", L("No disponibles", "Unavailable")],
  ["all", L("Todas", "All")],
];

/**
 * Estado de una licencia:
 * - available: activa y con lugares libres (o ilimitada)
 * - full: activa, compró alguna y están todas en uso
 * - unavailable: inactiva, vencida o sin ninguna comprada
 */
function stateOf(it) {
  const expired = it.expires && new Date(it.expires) < new Date();
  if (!it.active || expired || it.total === 0) return "unavailable";
  if (it.total == null) return "available"; // ilimitada (licencia de sitio)
  return it.used >= it.total ? "full" : "available";
}

export class LicensesView {
  constructor(ctx) {
    this.ctx = ctx;
    this.filter = "bought";
    this.secQ = {}; // búsqueda propia de cada sección
    this.items = null;
    this.errors = {};
    this.token = 0;
    this.buildPicker();
    this.bind();
  }

  buildPicker() {
    $("#li-picker").innerHTML = `<label class="combo combo-lg li-search">
        <span class="combo-lead">${icon("search")}</span>
        <input class="combo-input" id="li-q" type="text" spellcheck="false" autocomplete="off"
          placeholder="${esc(L("Filtra licencias por nombre, clave o namespace…", "Filter licenses by name, key or namespace…"))}">
      </label>`;
    this.picker = $("#li-q");
  }

  bind() {
    this.picker.addEventListener("input", debounce(() => this.render(), 150));
    $("#li-refresh").addEventListener("click", () => this.load());
    $("#li-filters").addEventListener("click", (e) => {
      const b = e.target.closest("[data-lfilter]");
      if (b) this.setFilter(b.dataset.lfilter);
    });
    $("#li-kpis").addEventListener("click", (e) => {
      const k = e.target.closest("[data-lfilter]");
      if (k) this.setFilter(k.dataset.lfilter);
    });
    $("#li-list").addEventListener("input", (e) => {
      const inp = e.target.closest("[data-lsec]");
      if (!inp) return;
      this.secQ[inp.dataset.lsec] = inp.value;
      this.renderRows(inp.dataset.lsec);
    });
    $("#li-list").addEventListener("click", (e) => {
      const b = e.target.closest("[data-lusers]");
      if (!b) return;
      const it = this.items?.find((x) => x.kind === b.dataset.kind && x.id === b.dataset.lusers);
      if (it) this.ctx.goToUsers({ kind: it.kind, id: it.id, label: it.name });
    });
  }

  setFilter(f) {
    this.filter = f;
    this.render();
  }

  activate() {
    if (!this.items && !this.loading) this.load();
  }

  focus() {
    this.picker.focus();
  }

  /** Se refresca con el botón: las cifras cambian poco. */
  sync() {}

  async load() {
    const token = ++this.token;
    this.loading = true;
    $("#li-list").innerHTML = Array.from({ length: 5 }, () => '<div class="li-row skel-row"><div class="skel" style="width:70%"></div></div>').join("");
    $("#li-kpis").innerHTML = "";
    const api = this.ctx.api;
    const [user, psl, pkg, pkgNames, usage] = await Promise.allSettled([
      api.queryAll("SELECT Id, Name, MasterLabel, LicenseDefinitionKey, Status, TotalLicenses, UsedLicenses, UsedLicensesLastUpdated FROM UserLicense"),
      api.queryAll("SELECT Id, MasterLabel, DeveloperName, PermissionSetLicenseKey, Status, TotalLicenses, UsedLicenses, ExpirationDate FROM PermissionSetLicense"),
      api.queryAll("SELECT Id, NamespacePrefix, Status, AllowedLicenses, UsedLicenses, ExpirationDate, IsProvisioned FROM PackageLicense"),
      api.queryAll("SELECT SubscriberPackage.NamespacePrefix, SubscriberPackage.Name FROM InstalledSubscriberPackage", { tooling: true }),
      api.queryAll("SELECT Id, MasterLabel, ResourceGroupKey, Setting, CurrentAmountAllowed, AmountUsed, Frequency, StartDate, EndDate FROM TenantUsageEntitlement"),
    ]);
    if (token !== this.token) return;
    this.loading = false;
    if ([user, psl, pkg].some((r) => r.status === "rejected" && r.reason?.status === 401)) return this.ctx.sessionExpired();

    const names = new Map(
      (pkgNames.status === "fulfilled" ? pkgNames.value : []).map((r) => [r.SubscriberPackage?.NamespacePrefix, r.SubscriberPackage?.Name]).filter(([ns]) => ns)
    );
    const items = [];
    this.errors = {};
    const take = (key, res, map) => {
      if (res.status === "fulfilled") res.value.forEach((r) => items.push({ kind: key, ...map(r) }));
      else this.errors[key] = res.reason;
    };
    take("user", user, (r) => ({
      id: r.Id,
      name: r.MasterLabel || r.Name,
      sub: r.LicenseDefinitionKey || r.Name,
      active: r.Status === "Active",
      status: r.Status,
      total: r.TotalLicenses,
      used: r.UsedLicenses,
      updated: r.UsedLicensesLastUpdated,
      users: true,
    }));
    take("psl", psl, (r) => ({
      id: r.Id,
      name: r.MasterLabel,
      sub: r.PermissionSetLicenseKey || r.DeveloperName,
      active: r.Status === "Active",
      status: r.Status,
      total: r.TotalLicenses,
      used: r.UsedLicenses,
      expires: r.ExpirationDate,
      users: true,
    }));
    take("pkg", pkg, (r) => ({
      id: r.Id,
      name: names.get(r.NamespacePrefix) || r.NamespacePrefix,
      sub: r.NamespacePrefix,
      active: r.Status === "Active" || r.Status === "Trial" || r.Status === "Free",
      status: r.Status,
      total: r.AllowedLicenses < 0 ? null : r.AllowedLicenses, // -1: licencia de sitio (toda la org)
      used: r.AllowedLicenses < 0 ? null : r.UsedLicenses,
      expires: r.ExpirationDate,
      users: r.AllowedLicenses >= 0,
    }));
    // Los derechos de uso son opcionales: muchas orgs no los exponen y no es un error que mostrar.
    if (usage.status === "fulfilled")
      usage.value.forEach((r) =>
        items.push({
          kind: "usage",
          id: r.Id,
          name: r.MasterLabel || r.ResourceGroupKey,
          sub: [r.Setting || r.ResourceGroupKey, r.Frequency].filter(Boolean).join(" · "),
          active: true,
          status: "Active",
          total: r.CurrentAmountAllowed,
          used: r.AmountUsed,
          expires: r.EndDate,
          users: false,
        })
      );
    items.forEach((it) => (it.state = stateOf(it)));
    this.items = items;
    $("#li-subtitle").textContent = L(
      "Compradas, en uso y disponibles según Salesforce. Las cifras de uso pueden tener unos minutos de atraso.",
      "Purchased, in use and available according to Salesforce. Usage figures can lag a few minutes."
    );
    this.render();
    if (Object.keys(this.errors).length === 3)
      toast(L("No se pudieron leer las licencias", "Couldn't read the licenses"), "error");
  }

  /** Coincide con la búsqueda del picker. */
  matches(it, tokens) {
    const hay = `${it.name} ${it.sub || ""} ${it.status || ""}`.toLowerCase();
    return tokens.every((t) => hay.includes(t));
  }

  passes(it) {
    if (this.filter === "all") return true;
    if (this.filter === "bought") return it.total == null || it.total > 0;
    if (this.filter === "soon") return !!it.expires && daysTo(it.expires) >= 0 && daysTo(it.expires) <= SOON_DAYS;
    return it.state === this.filter;
  }

  render() {
    if (!this.items) return;
    const q = this.picker.value.trim();
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = this.items.filter((it) => this.passes(it) && this.matches(it, tokens));
    this.renderKpis();
    $("#li-filters").innerHTML = FILTERS.map(
      ([k, l]) => `<button type="button" class="chip-btn ${this.filter === k ? "on" : ""}" data-lfilter="${k}">${esc(l)}<b>${this.items.filter((it) => (k === this.filter ? this.passes(it) : this.passesWith(it, k))).length}</b></button>`
    ).join("");
    animateCount($("#li-count"), shown.length);

    const list = $("#li-list");
    this.shown = shown;
    this.q = q;
    const sections = KINDS.map((k) => {
      const rows = shown.filter((it) => it.kind === k.key);
      const err = this.errors[k.key];
      if (!rows.length && !err) return "";
      return `<section class="li-sec">
        <div class="li-sec-head">${icon(k.icon)}<b>${esc(k.title)}</b>
          ${
            rows.length > 1
              ? `<label class="li-sec-q">${icon("search")}<input type="search" data-lsec="${k.key}" value="${esc(this.secQ[k.key] || "")}" spellcheck="false" autocomplete="off" placeholder="${esc(
                  L("Buscar en esta lista…", "Search this list…")
                )}"></label>`
              : ""
          }
          <span data-lsec-count="${k.key}">${rows.length}</span></div>
        ${err ? `<div class="li-err">${icon("alert")}<span>${esc(friendlyError(err))}</span></div>` : ""}
        <div data-lrows="${k.key}"></div>
      </section>`;
    }).join("");
    list.innerHTML =
      sections ||
      emptyState({
        title: L("Ninguna licencia coincide", "No license matches"),
        text: this.filter !== "all" ? L("Prueba con el filtro «Todas».", "Try the “All” filter.") : "",
        iconName: "key",
      });
    KINDS.forEach((k) => list.querySelector(`[data-lrows="${k.key}"]`) && this.renderRows(k.key));
    replayAnimation(list);
  }

  /** Filas de una sección, con su búsqueda propia sumada a la del buscador general. */
  renderRows(key) {
    const box = $(`#li-list [data-lrows="${key}"]`);
    if (!box) return;
    const sq = (this.secQ[key] || "").trim();
    const tokens = sq.toLowerCase().split(/\s+/).filter(Boolean);
    const all = this.shown.filter((it) => it.kind === key);
    const rows = all.filter((it) => this.matches(it, tokens)).sort(byUsage);
    const hl = [this.q, sq].filter(Boolean).join(" ");
    box.innerHTML = rows.length
      ? rows.map((it) => this.rowHtml(it, hl)).join("")
      : `<div class="li-none">${esc(L("Nada coincide con la búsqueda", "Nothing matches the search"))}</div>`;
    const c = $(`#li-list [data-lsec-count="${key}"]`);
    if (c) c.textContent = sq ? `${rows.length} / ${all.length}` : all.length;
  }

  passesWith(it, filter) {
    const prev = this.filter;
    this.filter = filter;
    const ok = this.passes(it);
    this.filter = prev;
    return ok;
  }

  renderKpis() {
    const users = this.items.filter((it) => it.kind === "user" && it.total > 0 && it.active && !FREE_LICENSE.test(`${it.name} ${it.sub}`));
    const total = users.reduce((s, it) => s + it.total, 0);
    const used = users.reduce((s, it) => s + it.used, 0);
    const pct = total ? Math.round((used / total) * 100) : 0;
    const count = (f) => this.items.filter((it) => this.passesWith(it, f)).length;
    const tile = (filter, tone, value, label, extra = "") =>
      `<button type="button" class="li-kpi ${tone} ${this.filter === filter ? "on" : ""}" data-lfilter="${filter}"><b>${value}</b><span>${esc(label)}</span>${extra}</button>`;
    $("#li-kpis").innerHTML = [
      tile(
        "bought",
        pct >= 90 ? "warn" : "ok",
        `${num(used)}<small> / ${num(total)}</small>`,
        L("Licencias de usuario en uso", "User licenses in use"),
        `<div class="li-bar"><i style="width:${Math.min(100, pct)}%"></i></div><em>${esc(L(`${pct}% · ${num(total - used)} libres · sin Chatter, Guest ni Identity`, `${pct}% · ${num(total - used)} free · excluding Chatter, Guest and Identity`))}</em>`
      ),
      tile("available", "ok", num(count("available")), L("Tipos con lugares libres", "Types with seats left")),
      tile("full", count("full") ? "danger" : "muted", num(count("full")), L("Agotadas", "Used up")),
      tile("soon", count("soon") ? "warn" : "muted", num(count("soon")), L(`Vencen en ${SOON_DAYS} días`, `Expire within ${SOON_DAYS} days`)),
    ].join("");
  }

  rowHtml(it, q) {
    const unlimited = it.total == null;
    const free = unlimited ? null : Math.max(0, it.total - (it.used || 0));
    const pct = unlimited || !it.total ? 0 : Math.min(100, Math.round(((it.used || 0) / it.total) * 100));
    const days = it.expires ? daysTo(it.expires) : null;
    const stateLabel = {
      available: unlimited ? L("Ilimitada", "Unlimited") : L(`${num(free)} libres`, `${num(free)} free`),
      full: L("Agotada", "Used up"),
      unavailable: !it.active ? statusLabel(it.status) : days != null && days < 0 ? L("Vencida", "Expired") : L("Sin compra", "None purchased"),
    }[it.state];
    return `<div class="li-row ${it.state} ${pct >= 90 && it.state === "available" ? "tight" : ""}">
      <div class="li-main">
        <b>${highlight(it.name, q)}</b>
        <span>${highlight(it.sub || "", q)}</span>
      </div>
      <div class="li-use" title="${esc(unlimited ? L("Licencia de sitio: toda la org", "Site license: the whole org") : L(`${num(it.used)} en uso de ${num(it.total)} compradas`, `${num(it.used)} in use of ${num(it.total)} purchased`))}">
        <div class="li-bar"><i style="width:${unlimited ? 100 : pct}%"></i></div>
        <span><b>${unlimited ? "∞" : num(it.used)}</b> / ${unlimited ? esc(L("sitio", "site")) : num(it.total)}</span>
      </div>
      <div class="li-side">
        <span class="li-state">${esc(stateLabel)}</span>
        ${
          days != null
            ? `<span class="li-exp ${days < 0 ? "past" : days <= SOON_DAYS ? "soon" : ""}" title="${esc(formatDate(it.expires))}">${esc(
                days < 0 ? L(`venció ${relativeTime(it.expires)}`, `expired ${relativeTime(it.expires)}`) : L(`vence ${relativeTime(it.expires)}`, `expires ${relativeTime(it.expires)}`)
              )}</span>`
            : ""
        }
        ${
          it.users && it.used
            ? `<button type="button" class="row-btn" data-lusers="${esc(it.id)}" data-kind="${it.kind}" title="${esc(L("Ver los usuarios que la tienen", "See the users who have it"))}">${icon("users")}</button>`
            : ""
        }
      </div>
    </div>`;
  }
}

function daysTo(v) {
  return Math.floor((new Date(v).getTime() - Date.now()) / 86400000);
}

function statusLabel(s) {
  return { Disabled: L("Inactiva", "Disabled"), Expired: L("Vencida", "Expired"), Trial: "Trial", Free: L("Gratis", "Free") }[s] || s || L("Inactiva", "Inactive");
}

/** Las más usadas primero (lo que conviene vigilar), después las sin compra, por nombre. */
function byUsage(a, b) {
  const rank = { full: 0, available: 1, unavailable: 2 };
  const pct = (it) => (it.total ? (it.used || 0) / it.total : it.total == null ? -1 : -2);
  return rank[a.state] - rank[b.state] || pct(b) - pct(a) || a.name.localeCompare(b.name);
}
