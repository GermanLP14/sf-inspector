// Vista "Users": buscar usuarios, ver un resumen de sus permisos e iniciar sesión como ellos
// (Login As) en una pestaña nueva o en una ventana de incógnito.
// Todo se lee con la sesión del usuario actual: sin permiso para ver usuarios o permission sets,
// Salesforce devuelve error y la vista lo muestra.
import { soqlEscape, likeEscape } from "../lib/sfapi.js";
import { L, locale } from "../lib/i18n.js";
import { $, icon, esc, highlight, debounce, toast, friendlyError, emptyState, colorFor, initials, relativeTime, formatDateTime, copyText, replayAnimation } from "./ui.js";

const LIST_LIMIT = 50;
const ID_RE = /^005[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/;
const EXTERNAL_TYPES = new Set(["PowerPartner", "PowerCustomerSuccess", "CustomerSuccess", "CspLitePortal", "CsnOnly", "Guest"]);

// Permisos de sistema que se resumen (los que existan en la org). danger: dan mucho alcance.
const SYSTEM_PERMS = [
  ["ModifyAllData", L("Modificar todos los datos", "Modify All Data"), true],
  ["ViewAllData", L("Ver todos los datos", "View All Data"), true],
  ["ManageUsers", L("Administrar usuarios", "Manage Users"), true],
  ["ManageInternalUsers", L("Administrar usuarios internos", "Manage Internal Users"), true],
  ["ResetPasswords", L("Restablecer contraseñas", "Reset Passwords"), true],
  ["ManageProfilesPermissionsets", L("Administrar perfiles y permission sets", "Manage Profiles and Permission Sets"), true],
  ["AssignPermissionSets", L("Asignar permission sets", "Assign Permission Sets"), true],
  ["CustomizeApplication", L("Personalizar la aplicación", "Customize Application"), true],
  ["ModifyMetadata", L("Modificar metadata", "Modify Metadata"), true],
  ["AuthorApex", L("Desarrollar Apex", "Author Apex"), true],
  ["ViewEncryptedData", L("Ver datos cifrados", "View Encrypted Data"), true],
  ["BulkApiHardDelete", L("Borrado definitivo con Bulk API", "Bulk API Hard Delete"), true],
  ["ManageSharing", L("Administrar el uso compartido", "Manage Sharing"), false],
  ["ViewSetup", L("Ver Setup y configuración", "View Setup and Configuration"), false],
  ["ViewAllUsers", L("Ver todos los usuarios", "View All Users"), false],
  ["ApiEnabled", L("API habilitada", "API Enabled"), false],
  ["ApiUserOnly", L("Solo usuario de API", "API Only User"), false],
  ["ManageFlow", L("Administrar flows", "Manage Flow"), false],
  ["RunFlow", L("Ejecutar flows", "Run Flows"), false],
  ["ExportReport", L("Exportar reportes", "Export Reports"), false],
  ["ManageDataIntegrations", L("Administrar integraciones de datos", "Manage Data Integrations"), false],
  ["InstallPackaging", L("Instalar paquetes", "Download AppExchange Packages"), false],
  ["LightningExperienceUser", "Lightning Experience", false],
  ["PasswordNeverExpires", L("La contraseña nunca expira", "Password Never Expires"), false],
];
const OBJ_PERMS = [
  ["PermissionsRead", L("Leer", "Read"), "R"],
  ["PermissionsCreate", L("Crear", "Create"), "C"],
  ["PermissionsEdit", L("Editar", "Edit"), "E"],
  ["PermissionsDelete", L("Eliminar", "Delete"), "D"],
  ["PermissionsViewAllRecords", L("Ver todos", "View All"), "VA"],
  ["PermissionsModifyAllRecords", L("Modificar todos", "Modify All"), "MA"],
];

// Task y Event no tienen filas en ObjectPermissions: su acceso sale de permisos de sistema.
const ACTIVITY_ACCESS = ["ActivitiesAccess", L("Acceder a actividades", "Access Activities")];
const ACTIVITIES = [
  ["Task", "EditTask", L("Editar tareas", "Edit Tasks")],
  ["Event", "EditEvent", L("Editar eventos", "Edit Events")],
];
const ACTIVITY_FIELDS = [ACTIVITY_ACCESS, ...ACTIVITIES.map(([, k]) => [k])].map(([k]) => `Permissions${k}`);

const userTypeLabel = (t) =>
  ({
    Standard: L("Interno", "Internal"),
    PowerPartner: "Partner",
    PowerCustomerSuccess: "Customer Community Plus",
    CustomerSuccess: "Customer Community",
    CspLitePortal: "High Volume Portal",
    CsnOnly: "Chatter Free",
    Guest: L("Invitado", "Guest"),
  })[t] || t || "—";

const setupPath = (id) => `/lightning/setup/ManageUsers/page?address=${encodeURIComponent(`/${id}?noredirect=1&isUserEntityOverride=1`)}`;

export class UsersView {
  constructor(ctx) {
    this.ctx = ctx;
    this.root = $("#view-users");
    this.filters = { active: true, type: "", license: null }; // license: { kind: user|psl|pkg, id, label }
    this.token = 0;
    this.users = [];
    this.buildPicker();
    this.bind();
    this.panel = new UserPanel(ctx, this);
  }

  buildPicker() {
    $("#us-picker").innerHTML = `<label class="combo combo-lg us-search">
        <span class="combo-lead">${icon("search")}</span>
        <input class="combo-input" id="us-q" type="text" spellcheck="false" autocomplete="off"
          placeholder="${esc(L("Busca por nombre, usuario, email, alias, perfil o Id…", "Search by name, username, email, alias, profile or Id…"))}">
      </label>`;
    this.picker = $("#us-q");
  }

  bind() {
    const run = debounce(() => this.load(), 280);
    this.picker.addEventListener("input", run);
    this.picker.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && this.users[0]) {
        e.preventDefault();
        this.panel.open(this.users[0].Id);
      }
    });
    $("#us-active").addEventListener("change", (e) => {
      this.filters.active = e.target.checked;
      this.load();
    });
    $("#us-type").addEventListener("change", (e) => {
      this.filters.type = e.target.value;
      this.load();
    });
    $("#us-refresh").addEventListener("click", () => this.load());
    $("#us-license").addEventListener("click", (e) => {
      if (e.target.closest("[data-unlicense]")) this.filterByLicense(null);
    });
    $("#us-list").addEventListener("click", (e) => {
      const row = e.target.closest("[data-user]");
      if (!row) return;
      const id = row.dataset.user;
      const act = e.target.closest("[data-uact]")?.dataset.uact;
      const user = this.users.find((u) => u.Id === id);
      if (act === "login") return loginAs(this.ctx, user, { incognito: false });
      if (act === "incognito") return loginAs(this.ctx, user, { incognito: true });
      this.panel.open(id);
    });
  }

  activate() {
    if (!this.loaded) this.load();
  }

  /** Muestra solo quienes tienen una licencia (o quita el filtro con null). */
  filterByLicense(license) {
    this.filters.license = license;
    $("#us-license").innerHTML = license
      ? `<span class="chip-btn on us-lic">${icon({ profile: "users", ps: "shield-check", psg: "layers" }[license.kind] || "key")}<span>${esc(license.label)}</span><button type="button" data-unlicense title="${esc(
          L("Quitar el filtro", "Remove the filter")
        )}">${icon("x")}</button></span>`
      : "";
    this.load();
  }

  focus() {
    this.picker.focus();
  }

  /** No se re-sincroniza solo: la lista cambia poco y se refresca con el botón. */
  sync() {}

  buildSoql() {
    const q = this.picker.value.trim();
    const where = [];
    if (ID_RE.test(q)) where.push(`Id = '${soqlEscape(q)}'`);
    else if (q) {
      const like = `'%${likeEscape(q)}%'`;
      where.push(`(Name LIKE ${like} OR Username LIKE ${like} OR Email LIKE ${like} OR Alias LIKE ${like} OR Profile.Name LIKE ${like})`);
    }
    if (this.filters.active && !ID_RE.test(q)) where.push("IsActive = true");
    const lic = this.filters.license;
    if (lic?.kind === "user") where.push(`Profile.UserLicenseId = '${soqlEscape(lic.id)}'`);
    if (lic?.kind === "psl") where.push(`Id IN (SELECT AssigneeId FROM PermissionSetLicenseAssign WHERE PermissionSetLicenseId = '${soqlEscape(lic.id)}')`);
    if (lic?.kind === "profile") where.push(`ProfileId = '${soqlEscape(lic.id)}'`);
    if (lic?.kind === "ps") where.push(`Id IN (SELECT AssigneeId FROM PermissionSetAssignment WHERE PermissionSetId = '${soqlEscape(lic.id)}')`);
    if (lic?.kind === "psg") where.push(`Id IN (SELECT AssigneeId FROM PermissionSetAssignment WHERE PermissionSetGroupId = '${soqlEscape(lic.id)}')`);
    if (lic?.kind === "pkg") where.push(`Id IN (SELECT UserId FROM UserPackageLicense WHERE PackageLicenseId = '${soqlEscape(lic.id)}')`);
    if (this.filters.type === "internal") where.push("UserType = 'Standard'");
    if (this.filters.type === "external") where.push(`UserType IN (${[...EXTERNAL_TYPES].map((t) => `'${t}'`).join(", ")})`);
    return `SELECT Id, Name, Username, Email, Alias, IsActive, UserType, Title, Profile.Name, UserRole.Name, LastLoginDate FROM User${
      where.length ? ` WHERE ${where.join(" AND ")}` : ""
    } ORDER BY LastLoginDate DESC NULLS LAST, Name LIMIT ${LIST_LIMIT}`;
  }

  async load() {
    const token = ++this.token;
    const list = $("#us-list");
    this.loaded = true;
    list.innerHTML = Array.from({ length: 6 }, () => '<div class="us-row skel-row"><div class="skel" style="width:60%"></div></div>').join("");
    try {
      const res = await this.ctx.api.query(this.buildSoql());
      if (token !== this.token) return;
      this.users = res.records;
      this.render();
    } catch (e) {
      if (token !== this.token) return;
      if (e.status === 401) return this.ctx.sessionExpired();
      this.users = [];
      list.innerHTML = emptyState({ title: L("No se pudieron leer los usuarios", "Couldn't read the users"), text: friendlyError(e), error: true });
      $("#us-count").textContent = "0";
    }
  }

  render() {
    const q = this.picker.value.trim();
    const list = $("#us-list");
    $("#us-count").textContent = this.users.length >= LIST_LIMIT ? `${LIST_LIMIT}+` : String(this.users.length);
    $("#us-subtitle").textContent = q
      ? L(`Resultados para «${q}»`, `Results for “${q}”`)
      : L("Ordenados por último inicio de sesión", "Sorted by last login");
    if (!this.users.length) {
      list.innerHTML = emptyState({
        title: L("Ningún usuario coincide", "No user matches"),
        text: this.filters.active ? L("Prueba incluyendo los usuarios inactivos.", "Try including inactive users.") : "",
        iconName: "users",
      });
      return;
    }
    list.innerHTML = this.users.map((u) => this.rowHtml(u, q)).join("");
    replayAnimation(list);
  }

  rowHtml(u, q) {
    const why = loginAsBlocker(this.ctx, u);
    const meta = [u.Profile?.Name, u.UserRole?.Name, u.UserType !== "Standard" ? userTypeLabel(u.UserType) : null].filter(Boolean);
    return `<div class="us-row ${u.IsActive ? "" : "inactive"}" data-user="${esc(u.Id)}" role="button" tabindex="0">
      <span class="mini-av us-av" style="--k:${colorFor(u.Name)}">${esc(initials(u.Name))}</span>
      <div class="us-main">
        <div class="us-name"><b>${highlight(u.Name, q)}</b>${u.IsActive ? "" : `<span class="kind">${esc(L("Inactivo", "Inactive"))}</span>`}${
          u.Id === this.ctx.userId ? `<span class="kind kind-dev">${esc(L("Tú", "You"))}</span>` : ""
        }</div>
        <span class="us-user">${highlight(u.Username, q)}</span>
        <span class="us-meta">${meta.map((m) => highlight(m, q)).join(" · ")}${meta.length ? " · " : ""}${esc(
          u.LastLoginDate ? L(`último acceso ${relativeTime(u.LastLoginDate)}`, `last login ${relativeTime(u.LastLoginDate)}`) : L("nunca inició sesión", "never logged in")
        )}</span>
      </div>
      <div class="us-acts">
        <button type="button" class="row-btn" data-uact="login" ${why ? `disabled title="${esc(why)}"` : `title="${esc(L("Iniciar sesión como este usuario (pestaña nueva)", "Log in as this user (new tab)"))}"`}>${icon("login")}</button>
        <button type="button" class="row-btn" data-uact="incognito" ${why ? `disabled title="${esc(why)}"` : `title="${esc(L("Iniciar sesión como este usuario en incógnito", "Log in as this user in incognito"))}"`}>${icon("incognito")}</button>
        <span class="row-btn us-chev">${icon("chevron-right")}</span>
      </div>
    </div>`;
  }
}

// ───────────────────────────────────────── Login As
/** Motivo por el que no se puede iniciar sesión como el usuario, o null. */
function loginAsBlocker(ctx, u) {
  if (!u) return L("Usuario no encontrado", "User not found");
  if (u.Id === ctx.userId) return L("Ya eres este usuario", "You are already this user");
  if (!u.IsActive) return L("No se puede iniciar sesión como un usuario inactivo", "You can't log in as an inactive user");
  if (u.UserType && u.UserType !== "Standard")
    return L("Login As para usuarios externos se hace desde su contacto o la comunidad", "Login As for external users is done from their contact or the site");
  return null;
}

function loginAsPath(ctx, userId) {
  const params = new URLSearchParams({
    oid: ctx.session.orgId,
    suorgadminid: userId,
    retURL: "/lightning/setup/ManageUsers/home",
    targetURL: "/lightning/page/home",
  });
  return `/servlet/servlet.su?${params}`;
}

/**
 * Login As como en Setup (servlet.su). En una pestaña nueva, la sesión del navegador para esta org
 * pasa a ser la del usuario hasta que se cierre su sesión. En incógnito se pide a Salesforce un
 * frontdoor de un solo uso (Single Access) con una sesión aparte, y desde ahí se hace el Login As.
 */
async function loginAs(ctx, user, { incognito }) {
  const why = loginAsBlocker(ctx, user);
  if (why) return toast(why, "info", 3200);
  const path = loginAsPath(ctx, user.Id);
  if (!incognito) {
    ctx.openLink(`https://${ctx.session.host}${path}`);
    return toast(
      L(
        `Iniciando sesión como ${user.Name}. Para volver a tu usuario, cierra su sesión en esa pestaña.`,
        `Logging in as ${user.Name}. To get back to your user, log out of their session in that tab.`
      ),
      "info",
      5200
    );
  }
  // Reusar tu sid en otra ventana (frontdoor.jsp?sid=) Salesforce lo toma como sesión robada y mata la
  // de esta ventana. Single Access UI Bridge emite un frontdoor de un solo uso con una sesión aparte.
  let url = null;
  let shared = false;
  try {
    const res = await ctx.api.request(`/services/oauth2/singleaccess?${new URLSearchParams({ redirect_uri: path.replace(/^\//, "") })}`);
    url = res?.frontdoor_uri || null;
  } catch {
    url = null; // la org o la sesión no admiten Single Access
  }
  if (!url) {
    url = `https://${ctx.session.host}/secur/frontdoor.jsp?${new URLSearchParams({ sid: ctx.session.sid, retURL: path })}`;
    shared = true;
  }
  try {
    await chrome.windows.create({ url, incognito: true, focused: true });
    if (shared)
      toast(
        L(
          "Esta org no permite abrir una sesión aparte: la ventana de incógnito usa tu misma sesión y Salesforce puede cerrarla en esta ventana.",
          "This org doesn't allow a separate session: the incognito window uses your session and Salesforce may end it in this window."
        ),
        "info",
        7000
      );
  } catch {
    const allowed = await new Promise((r) => {
      try {
        chrome.extension.isAllowedIncognitoAccess(r);
      } catch {
        r(false);
      }
    });
    toast(
      allowed
        ? L("No se pudo abrir la ventana de incógnito.", "Couldn't open the incognito window.")
        : L(
            "Para usar incógnito, activa «Permitir en incógnito» en los detalles de la extensión (chrome://extensions).",
            "To use incognito, turn on “Allow in Incognito” in the extension's details (chrome://extensions)."
          ),
      "error",
      7000
    );
  }
}

// ───────────────────────────────────────── Panel de detalle del usuario
class UserPanel {
  constructor(ctx, view) {
    this.ctx = ctx;
    this.view = view;
    this.root = $("#user");
    this.el = { head: $("#user-head"), tabs: $("#user-tabs"), body: $("#user-body") };
    this.tab = "summary";
    this.q = "";
    $("#user-backdrop").addEventListener("click", () => this.close());
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.isOpen && !this.ctx.record?.isOpen) {
        e.preventDefault();
        this.close();
      }
    });
    this.root.addEventListener("click", (e) => this.onClick(e));
    this.root.addEventListener("input", (e) => {
      if (e.target.matches("[data-uq]")) {
        this.q = e.target.value;
        this.renderList();
      }
    });
  }

  get isOpen() {
    return this.root.classList.contains("open");
  }

  open(id) {
    this.id = id;
    this.data = null;
    this.objPerms = null;
    this.groups = null;
    this.tab = "summary";
    this.q = "";
    this.root.classList.remove("hidden");
    requestAnimationFrame(() => this.root.classList.add("open"));
    this.load();
  }

  close() {
    this.root.classList.remove("open");
    this.token = (this.token || 0) + 1;
    setTimeout(() => !this.isOpen && this.root.classList.add("hidden"), 380);
  }

  async load() {
    const token = (this.token = (this.token || 0) + 1);
    const id = soqlEscape(this.id);
    this.renderHead(this.view.users.find((u) => u.Id === this.id));
    this.el.tabs.innerHTML = "";
    this.el.body.innerHTML = `<div class="ide-tree-msg us-msg"><span class="spinner"></span>${esc(L("Leyendo usuario y permisos…", "Reading user and permissions…"))}</div>`;
    const api = this.ctx.api;
    const assigned = `SELECT PermissionSetId FROM PermissionSetAssignment WHERE AssigneeId = '${id}'`;
    const permFields = this.permFields();
    const [user, psa, perms, licenses] = await Promise.allSettled([
      api.query(
        `SELECT Id, Name, Username, Email, Alias, IsActive, UserType, Title, Department, CompanyName, ProfileId, Profile.Name, Profile.UserLicense.Name, UserRole.Name, Manager.Name, LastLoginDate, CreatedDate, LanguageLocaleKey, LocaleSidKey, TimeZoneSidKey, FederationIdentifier FROM User WHERE Id = '${id}'`
      ),
      api.queryAll(
        `SELECT Id, PermissionSetId, PermissionSet.Name, PermissionSet.Label, PermissionSet.IsOwnedByProfile, PermissionSet.NamespacePrefix, PermissionSetGroupId, PermissionSetGroup.MasterLabel, PermissionSetGroup.DeveloperName, ExpirationDate FROM PermissionSetAssignment WHERE AssigneeId = '${id}'`
      ),
      permFields.then((f) =>
        api.queryAll(`SELECT Id, Label, IsOwnedByProfile, PermissionSetGroupId${f.length ? `, ${f.join(", ")}` : ""} FROM PermissionSet WHERE Id IN (${assigned})`)
      ),
      api.queryAll(`SELECT PermissionSetLicense.MasterLabel FROM PermissionSetLicenseAssign WHERE AssigneeId = '${id}'`),
    ]);
    if (token !== this.token) return;
    if ([user, psa, perms].some((r) => r.status === "rejected" && r.reason?.status === 401)) return this.ctx.sessionExpired();
    if (user.status === "rejected" || !user.value.records[0]) {
      this.el.body.innerHTML = emptyState({
        title: L("No se pudo leer el usuario", "Couldn't read the user"),
        text: user.status === "rejected" ? friendlyError(user.reason) : L("No existe o no tienes acceso.", "It doesn't exist or you have no access."),
        error: true,
      });
      return;
    }
    const u = user.value.records[0];
    this.data = {
      user: u,
      assignments: psa.status === "fulfilled" ? psa.value : null,
      assignError: psa.status === "rejected" ? psa.reason : null,
      permSets: perms.status === "fulfilled" ? perms.value : null,
      permError: perms.status === "rejected" ? perms.reason : null,
      fields: await permFields,
      licenses: licenses.status === "fulfilled" ? licenses.value.map((r) => r.PermissionSetLicense?.MasterLabel).filter(Boolean) : [],
    };
    this.renderHead(u);
    this.render();
  }

  /** Campos Permissions* de PermissionSet que existen en esta org (de la lista que se resume). */
  permFields() {
    if (!this._permFields) {
      this._permFields = this.ctx.api
        .describe("PermissionSet")
        .then((d) => {
          const have = new Set(d.fields.map((f) => f.name));
          return [...SYSTEM_PERMS.map(([k]) => `Permissions${k}`), ...ACTIVITY_FIELDS].filter((f) => have.has(f));
        })
        .catch(() => []);
    }
    return this._permFields;
  }

  renderHead(u) {
    const name = u?.Name || this.id;
    const why = u ? loginAsBlocker(this.ctx, u) : L("Cargando…", "Loading…");
    this.el.head.innerHTML = `
      <span class="mini-av us-av lg" style="--k:${colorFor(name)}">${esc(initials(name))}</span>
      <div class="dh-title"><h3>${esc(name)}</h3><p>${esc(u?.Username || "")}</p></div>
      <button class="icon-btn" data-u="close" title="${esc(L("Cerrar (Esc)", "Close (Esc)"))}">${icon("x")}</button>
      <div class="us-head-acts">
        <button type="button" class="primary-btn sm" data-u="login" ${why ? `disabled title="${esc(why)}"` : ""}>${icon("login")}<span>${esc(L("Login As", "Login As"))}</span></button>
        <button type="button" class="ghost-btn" data-u="incognito" ${why ? `disabled title="${esc(why)}"` : `title="${esc(L("Login As en una ventana de incógnito: tu sesión normal no cambia", "Login As in an incognito window: your normal session stays as is"))}"`}>${icon("incognito")}<span>${esc(L("Incógnito", "Incognito"))}</span></button>
        <a class="ghost-btn" data-sf href="${esc(this.ctx.url(setupPath(this.id)))}" title="${esc(L("Abrir el usuario en Setup", "Open the user in Setup"))}">${icon("external")}<span>Setup</span></a>
        <button type="button" class="ghost-btn" data-u="record" title="${esc(L("Ver y editar el registro", "View and edit the record"))}">${icon("rows")}<span>${esc(L("Registro", "Record"))}</span></button>
        <button type="button" class="icon-btn" data-u="copy" title="${esc(L("Copiar Id", "Copy Id"))}">${icon("copy")}</button>
      </div>`;
  }

  render() {
    const d = this.data;
    const nPs = d.assignments ? d.assignments.filter((a) => !a.PermissionSet?.IsOwnedByProfile).length : 0;
    const tabs = [
      ["summary", L("Resumen", "Summary"), null],
      ["permsets", "Permission sets", nPs],
      ["objects", L("Objetos", "Objects"), this.objPerms ? this.objPerms.filter((o) => o.from.PermissionsRead).length : null],
      ["groups", L("Grupos", "Groups"), this.groups ? this.groups.length : null],
    ];
    this.el.tabs.innerHTML = tabs
      .map(([k, l, n]) => `<button type="button" class="sch-tab ${this.tab === k ? "on" : ""}" data-utab="${k}">${esc(l)}${n != null ? `<b>${n}</b>` : ""}</button>`)
      .join("");
    if (this.tab === "summary") return this.renderSummary();
    if (this.tab === "permsets") return this.renderPermSets();
    if (this.tab === "objects") return this.renderObjects();
    if (this.tab === "groups") return this.renderGroups();
  }

  renderSummary() {
    const { user: u, licenses } = this.data;
    const info = [
      [L("Perfil", "Profile"), u.Profile?.Name, u.ProfileId && `/lightning/setup/EnhancedProfiles/page?address=${encodeURIComponent(`/${u.ProfileId}`)}`],
      [L("Rol", "Role"), u.UserRole?.Name],
      [L("Licencia", "License"), u.Profile?.UserLicense?.Name],
      [L("Tipo", "Type"), userTypeLabel(u.UserType)],
      [L("Estado", "Status"), u.IsActive ? L("Activo", "Active") : L("Inactivo", "Inactive")],
      [L("Último acceso", "Last login"), u.LastLoginDate ? `${relativeTime(u.LastLoginDate)} · ${formatDateTime(u.LastLoginDate)}` : L("Nunca", "Never")],
      ["Email", u.Email],
      ["Alias", u.Alias],
      [L("Cargo", "Title"), [u.Title, u.Department].filter(Boolean).join(" · ")],
      ["Manager", u.Manager?.Name],
      [L("Idioma / zona", "Language / zone"), [u.LanguageLocaleKey, u.TimeZoneSidKey].filter(Boolean).join(" · ")],
      ["Federation Id", u.FederationIdentifier],
      ["Id", u.Id],
    ].filter(([, v]) => v);
    this.el.body.innerHTML = `
      <dl class="us-info">${info
        .map(
          ([k, v, link]) =>
            `<dt>${esc(k)}</dt><dd>${link ? `<a data-sf href="${esc(this.ctx.url(link))}">${esc(v)}</a>` : esc(v)}</dd>`
        )
        .join("")}</dl>
      ${licenses.length ? `<div class="sch-sec">${esc(L("Licencias de permission set", "Permission set licenses"))} <b>${licenses.length}</b></div><div class="chips">${licenses.map((l) => `<span class="chip">${esc(l)}</span>`).join("")}</div>` : ""}
      ${this.permsHtml()}`;
  }

  /** Permisos de sistema clave: cuáles tiene y de qué perfil / permission set vienen. */
  permsHtml() {
    const { permSets, permError, fields } = this.data;
    if (permError) return `<div class="sch-sec">${esc(L("Permisos clave", "Key permissions"))}</div><p class="us-note">${esc(friendlyError(permError))}</p>`;
    if (!permSets || !fields.length) return "";
    const rows = SYSTEM_PERMS.filter(([k]) => fields.includes(`Permissions${k}`)).map(([k, label, danger]) => {
      const from = permSets.filter((p) => p[`Permissions${k}`]).map((p) => this.sourceName(p));
      return { label, danger, from };
    });
    const on = rows.filter((r) => r.from.length);
    const off = rows.filter((r) => !r.from.length);
    const item = (r) =>
      `<div class="us-perm ${r.from.length ? (r.danger ? "danger" : "on") : "off"}" title="${esc(r.from.length ? `${L("Viene de", "Comes from")}: ${r.from.join(", ")}` : L("No lo tiene", "Not granted"))}">
        <span class="us-perm-ico">${icon(r.from.length ? (r.danger ? "alert-triangle" : "check") : "x")}</span>
        <span class="us-perm-text"><b>${esc(r.label)}</b>${r.from.length ? `<span>${esc(r.from.join(" · "))}</span>` : ""}</span>
      </div>`;
    return `<div class="sch-sec">${esc(L("Permisos clave que tiene", "Key permissions granted"))} <b>${on.length}</b></div>
      <div class="us-perms">${on.length ? on.map(item).join("") : `<p class="us-note">${esc(L("Ninguno de los permisos clave.", "None of the key permissions."))}</p>`}</div>
      ${
        off.length
          ? `<details class="us-off"><summary>${esc(L(`No tiene (${off.length})`, `Not granted (${off.length})`))}</summary><div class="us-perms">${off.map(item).join("")}</div></details>`
          : ""
      }`;
  }

  sourceName(p) {
    if (p.IsOwnedByProfile) return `${L("Perfil", "Profile")}: ${this.data.user.Profile?.Name || p.Label}`;
    if (p.PermissionSetGroupId) {
      const a = this.data.assignments?.find((x) => x.PermissionSetId === p.Id);
      return `PSG: ${a?.PermissionSetGroup?.MasterLabel || p.Label}`;
    }
    return p.Label;
  }

  renderPermSets() {
    const { assignments, assignError, user } = this.data;
    if (assignError) return (this.el.body.innerHTML = emptyState({ title: L("No se pudieron leer las asignaciones", "Couldn't read the assignments"), text: friendlyError(assignError), error: true }));
    const groups = assignments.filter((a) => a.PermissionSetGroupId);
    const sets = assignments.filter((a) => !a.PermissionSetGroupId && !a.PermissionSet?.IsOwnedByProfile);
    const link = (path, text) => `<a data-sf href="${esc(this.ctx.url(path))}">${esc(text)}</a>`;
    const exp = (a) => (a.ExpirationDate ? `<span class="kind kind-sandbox" title="${esc(formatDateTime(a.ExpirationDate))}">${esc(L(`vence ${relativeTime(a.ExpirationDate)}`, `expires ${relativeTime(a.ExpirationDate)}`))}</span>` : "");
    const row = (title, sub, extra = "") => `<div class="us-ps"><div class="us-ps-text"><b>${title}</b><span>${esc(sub)}</span></div>${extra}</div>`;
    this.el.body.innerHTML = `
      <div class="sch-sec">${esc(L("Perfil", "Profile"))}</div>
      ${row(link(`/lightning/setup/EnhancedProfiles/page?address=${encodeURIComponent(`/${user.ProfileId}`)}`, user.Profile?.Name || user.ProfileId), user.Profile?.UserLicense?.Name || "")}
      <div class="sch-sec">Permission set groups <b>${groups.length}</b></div>
      ${
        groups.length
          ? groups
              .map((a) =>
                row(
                  link(`/lightning/setup/PermSetGroups/page?address=${encodeURIComponent(`/${a.PermissionSetGroupId}`)}`, a.PermissionSetGroup?.MasterLabel || a.PermissionSetGroupId),
                  a.PermissionSetGroup?.DeveloperName || "",
                  exp(a)
                )
              )
              .join("")
          : `<div class="sch-none">${esc(L("Ninguno", "None"))}</div>`
      }
      <div class="sch-sec">Permission sets <b>${sets.length}</b></div>
      ${
        sets.length
          ? sets
              .sort((a, b) => (a.PermissionSet?.Label || "").localeCompare(b.PermissionSet?.Label || ""))
              .map((a) =>
                row(
                  link(`/lightning/setup/PermSets/page?address=${encodeURIComponent(`/${a.PermissionSetId}`)}`, a.PermissionSet?.Label || a.PermissionSetId),
                  [a.PermissionSet?.NamespacePrefix, a.PermissionSet?.Name].filter(Boolean).join("__"),
                  exp(a)
                )
              )
              .join("")
          : `<div class="sch-none">${esc(L("Ninguno", "None"))}</div>`
      }`;
  }

  async renderObjects() {
    if (!this.objPerms) {
      this.el.body.innerHTML = `<div class="ide-tree-msg us-msg"><span class="spinner"></span>${esc(L("Leyendo permisos de objetos…", "Reading object permissions…"))}</div>`;
      const token = this.token;
      try {
        const rows = await this.ctx.api.queryAll(
          `SELECT SobjectType, ParentId, ${OBJ_PERMS.map(([f]) => f).join(", ")} FROM ObjectPermissions WHERE ParentId IN (SELECT PermissionSetId FROM PermissionSetAssignment WHERE AssigneeId = '${soqlEscape(this.id)}')`
        );
        if (token !== this.token) return;
        const names = new Map((this.data.permSets || []).map((p) => [p.Id, this.sourceName(p)]));
        const byObj = new Map();
        for (const r of rows) {
          const o = byObj.get(r.SobjectType) || { name: r.SobjectType, from: {} };
          for (const [f] of OBJ_PERMS) if (r[f]) (o.from[f] ||= []).push(names.get(r.ParentId) || r.ParentId);
          byObj.set(r.SobjectType, o);
        }
        const activities = this.activityPerms();
        this.objPerms = [...[...byObj.values()].filter((o) => o.from.PermissionsRead), ...activities].sort((a, b) => a.name.localeCompare(b.name));
      } catch (e) {
        if (token !== this.token) return;
        if (e.status === 401) return this.ctx.sessionExpired();
        this.el.body.innerHTML = emptyState({ title: L("No se pudieron leer los permisos de objetos", "Couldn't read the object permissions"), text: friendlyError(e), error: true });
        return;
      }
      if (this.tab !== "objects") return;
      return this.render(); // actualiza el contador de la pestaña
    }
    this.el.body.innerHTML = `${this.allDataHtml()}<label class="sch-search us-q">${icon("search")}<input type="text" data-uq value="${esc(this.q)}" placeholder="${esc(
      L("Buscar objeto…", "Search object…")
    )}" spellcheck="false" autocomplete="off"></label><div data-ulist></div>`;
    this.renderList();
  }

  /** De dónde sale un permiso de sistema: ["Permiso · Perfil X", …]. */
  systemSources(key, label) {
    return (this.data.permSets || []).filter((p) => p[`Permissions${key}`]).map((p) => `${label} · ${this.sourceName(p)}`);
  }

  /** Filas de Task y Event según los permisos de sistema. Vacío si no se pudieron leer. */
  activityPerms() {
    const { permSets, fields } = this.data;
    if (!permSets) return [];
    const modifyAll = this.systemSources("ModifyAllData", L("Modificar todos los datos", "Modify All Data"));
    const viewAll = [...this.systemSources("ViewAllData", L("Ver todos los datos", "View All Data")), ...modifyAll];
    const access = this.systemSources(...ACTIVITY_ACCESS);
    return ACTIVITIES.filter(([, key]) => fields.includes(`Permissions${key}`)).map(([name, key, label]) => {
      const edit = this.systemSources(key, label);
      const all = {
        PermissionsRead: fields.includes(ACTIVITY_FIELDS[0]) ? access : edit,
        PermissionsCreate: edit,
        PermissionsEdit: edit,
        PermissionsDelete: edit,
        PermissionsViewAllRecords: viewAll,
        PermissionsModifyAllRecords: modifyAll,
      };
      return { name, activity: true, from: Object.fromEntries(Object.entries(all).filter(([, v]) => v.length)) };
    });
  }

  /** Aviso cuando el usuario ve o modifica todo sin importar los permisos por objeto. */
  allDataHtml() {
    const modify = this.systemSources("ModifyAllData", L("Modificar todos los datos", "Modify All Data"));
    const from = modify.length ? modify : this.systemSources("ViewAllData", L("Ver todos los datos", "View All Data"));
    if (!from.length) return "";
    return `<div class="us-all">${icon("alert")}<div><b>${esc(
      modify.length
        ? L("Puede ver y modificar todos los datos de la org", "Can view and modify all data in the org")
        : L("Puede ver todos los datos de la org", "Can view all data in the org")
    )}</b><span>${esc(L("También en objetos que no aparecen en esta lista.", "Including objects that aren't in this list."))} ${esc(from.join(", "))}</span></div></div>`;
  }

  async renderGroups() {
    if (!this.groups) {
      this.el.body.innerHTML = `<div class="ide-tree-msg us-msg"><span class="spinner"></span>${esc(L("Leyendo grupos y colas…", "Reading groups and queues…"))}</div>`;
      const token = this.token;
      try {
        const rows = await this.ctx.api.queryAll(`SELECT GroupId, Group.Name, Group.DeveloperName, Group.Type FROM GroupMember WHERE UserOrGroupId = '${soqlEscape(this.id)}'`);
        if (token !== this.token) return;
        this.groups = rows.map((r) => ({ id: r.GroupId, name: r.Group?.Name || r.Group?.DeveloperName || r.GroupId, dev: r.Group?.DeveloperName, type: r.Group?.Type }));
      } catch (e) {
        if (token !== this.token) return;
        if (e.status === 401) return this.ctx.sessionExpired();
        this.el.body.innerHTML = emptyState({ title: L("No se pudieron leer los grupos", "Couldn't read the groups"), text: friendlyError(e), error: true });
        return;
      }
      if (this.tab !== "groups") return;
      return this.render();
    }
    const kinds = [
      ["Regular", L("Grupos públicos", "Public groups")],
      ["Queue", L("Colas", "Queues")],
    ];
    const other = this.groups.filter((g) => !kinds.some(([k]) => k === g.type));
    const sec = (title, list) =>
      `<div class="sch-sec">${esc(title)} <b>${list.length}</b></div>${
        list.length
          ? list
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((g) => `<div class="us-ps"><div class="us-ps-text"><b>${esc(g.name)}</b><span>${esc([g.dev, g.type].filter(Boolean).join(" · "))}</span></div></div>`)
              .join("")
          : `<div class="sch-none">${esc(L("Ninguno", "None"))}</div>`
      }`;
    this.el.body.innerHTML = `${kinds.map(([k, t]) => sec(t, this.groups.filter((g) => g.type === k))).join("")}${other.length ? sec(L("Otros", "Other"), other) : ""}
      <p class="us-note">${esc(L("Solo membresías directas: no incluye las que llegan por roles ni por grupos anidados.", "Direct memberships only: it doesn't include those through roles or nested groups."))}</p>`;
  }

  renderList() {
    const box = this.el.body.querySelector("[data-ulist]");
    if (!box || !this.objPerms) return;
    const q = this.q.trim().toLowerCase();
    const list = this.objPerms.filter((o) => !q || o.name.toLowerCase().includes(q));
    const readable = list.filter((o) => o.from.PermissionsRead).length.toLocaleString(locale);
    box.innerHTML = list.length
      ? `<table class="us-obj"><thead><tr><th>${esc(L("Objeto", "Object"))}</th>${OBJ_PERMS.map(([, l, s]) => `<th title="${esc(l)}">${s}</th>`).join("")}</tr></thead><tbody>${list
          .map(
            (o) =>
              `<tr><td>${highlight(o.name, this.q.trim())}</td>${OBJ_PERMS.map(([f, l]) => {
                const from = o.from[f];
                return `<td class="${from ? (f.includes("All") ? "y all" : "y") : "n"}" title="${esc(from ? `${l}: ${from.join(", ")}` : `${l}: ${L("no", "no")}`)}">${from ? icon("check") : "·"}</td>`;
              }).join("")}</tr>`
          )
          .join("")}</tbody></table><p class="us-note">${esc(
          L(
            `${readable} objetos con acceso de lectura. Pasa el mouse sobre un permiso para ver de dónde viene.`,
            `${readable} objects with read access. Hover a permission to see where it comes from.`
          )
        )}</p>${
          list.some((o) => o.activity)
            ? `<p class="us-note">${esc(
                L(
                  "Task y Event dependen de permisos de sistema, no de permisos de objeto. Qué registros ve depende además de a quién están asignados y del acceso al registro relacionado.",
                  "Task and Event depend on system permissions, not object permissions. Which records the user sees also depends on who they're assigned to and on access to the related record."
                )
              )}</p>`
            : ""
        }`
      : `<div class="sch-none">${esc(L("Nada coincide", "Nothing matches"))}</div>`;
  }

  onClick(e) {
    const tab = e.target.closest("[data-utab]");
    if (tab && this.data) {
      this.tab = tab.dataset.utab;
      this.q = "";
      return this.render();
    }
    const b = e.target.closest("[data-u]");
    if (!b || b.disabled) return;
    const u = this.data?.user || this.view.users.find((x) => x.Id === this.id);
    const act = b.dataset.u;
    if (act === "close") this.close();
    if (act === "login") loginAs(this.ctx, u, { incognito: false });
    if (act === "incognito") loginAs(this.ctx, u, { incognito: true });
    if (act === "copy") copyText(this.id);
    if (act === "record") this.ctx.record.open("User", this.id);
  }
}
