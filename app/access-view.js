// "Accessed by": qué perfiles, permission set groups y permission sets dan acceso a un elemento de metadata.
// - Clases Apex, Visualforce, flows, agentes, custom permissions, CMDT y custom settings: SetupEntityAccess.
// - Objetos: ObjectPermissions (CRUD), la visibilidad de la pestaña y quienes tienen View/Modify All Data.
// - Campos: FieldPermissions (lectura / edición).
// - Lo que depende de un objeto (triggers, validation rules, layouts, record types…): el acceso a ese objeto.
// - Perfiles, permission sets y grupos: a quién están asignados y en qué grupos están.
import { L } from "../lib/i18n.js";
import { soqlEscape } from "../lib/sfapi.js";
import { $, icon, esc, highlight, friendlyError, copyText } from "./ui.js";

const PS = "Id, Name, Label, IsOwnedByProfile, ProfileId, Profile.Name, PermissionSetGroupId, PermissionSetGroup.MasterLabel, PermissionSetGroup.DeveloperName, NamespacePrefix";
const PARENT = PS.split(", ").map((f) => `Parent.${f}`).join(", ");

// Tipos cuyo acceso se da como "acceso a una entidad de setup" (SetupEntityAccess).
const SEA_TYPES = new Set(["ApexClass", "ApexPage", "Flow", "BotDefinition", "CustomPermission", "NamedCredential"]);
// Tipos que siguen al objeto al que pertenecen.
const BY_OBJECT = new Set(["ApexTrigger", "ValidationRule", "WorkflowRule", "AssignmentRule", "DuplicateRule", "Layout", "RecordType"]);
// Tipos sin permisos propios: se explica de qué depende el acceso.
const NOTES = {
  LightningComponentBundle: L("Los componentes LWC no tienen permisos propios: los ve quien accede a la página, app o pestaña que los contiene (y a las clases Apex que usan).", "LWCs have no permissions of their own: whoever reaches the page, app or tab that holds them sees them (plus the Apex classes they call)."),
  AuraDefinitionBundle: L("Los componentes Aura no tienen permisos propios: dependen de la página que los contiene y de las clases Apex que usan.", "Aura components have no permissions of their own: they follow the page that holds them and the Apex classes they call."),
  ApexComponent: L("Los componentes Visualforce siguen el acceso a la página Visualforce que los usa.", "Visualforce components follow access to the Visualforce page that uses them."),
  StaticResource: L("Los static resources no tienen permisos: los puede leer cualquier usuario autenticado.", "Static resources have no permissions: any signed-in user can read them."),
  GenAiPlugin: L("Los topics se exponen a través del agente que los usa: revisa el acceso del agente.", "Topics are exposed through the agent that uses them: check the agent's access."),
  GenAiFunction: L("Las acciones de agente se exponen a través del agente; además, quien las ejecuta necesita acceso a la clase Apex o flow que hay detrás.", "Agent actions are exposed through the agent; whoever runs them also needs access to the Apex class or flow behind them."),
  GenAiPromptTemplate: L("Los prompt templates se usan con el permiso «Prompt Template User» (o «Prompt Template Manager» para editarlos).", "Prompt templates are used with the “Prompt Template User” permission (or “Prompt Template Manager” to edit them)."),
  FlexiPage: L("Las Lightning pages se asignan por app, record type y perfil en el Lightning App Builder (activación), no por permission set.", "Lightning pages are assigned per app, record type and profile in the Lightning App Builder (activation), not by permission set."),
  CustomLabel: L("Las custom labels no tienen permisos: las ve cualquier usuario.", "Custom labels have no permissions: every user sees them."),
  EmailTemplate: L("Los email templates se comparten por carpeta.", "Email templates are shared through their folder."),
  Report: L("Los reports se comparten por carpeta; además, el usuario necesita acceso a los objetos que muestra.", "Reports are shared through their folder; the user also needs access to the objects they show."),
  Dashboard: L("Los dashboards se comparten por carpeta y se ven con el usuario que ejecuta el dashboard.", "Dashboards are shared through their folder and run as the dashboard's running user."),
  GlobalValueSet: L("Los value sets no tienen permisos propios: siguen el acceso a los campos que los usan.", "Value sets have no permissions of their own: they follow access to the fields that use them."),
  ApprovalProcess: L("Los approval processes no se asignan por permisos: se disparan por criterio y los aprobadores se definen en el proceso.", "Approval processes aren't granted by permissions: entry criteria trigger them and approvers are defined in the process."),
  CustomMetadataRecord: L("Los registros siguen el acceso a su Custom Metadata Type.", "Records follow access to their Custom Metadata Type."),
};

export function accessModeFor(key) {
  if (SEA_TYPES.has(key) || BY_OBJECT.has(key)) return true;
  return ["CustomObject", "CustomField", "CustomMetadataType", "Profile", "PermissionSet", "PermissionSetGroup"].includes(key) || !!NOTES[key];
}

const isId = (v) => /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/.test(v || "") && /\d/.test(v);
const KIND = {
  profile: { title: L("Perfiles", "Profiles"), icon: "users" },
  psg: { title: "Permission Set Groups", icon: "layers" },
  ps: { title: "Permission Sets", icon: "key" },
  all: { title: L("Acceso total (View / Modify All Data)", "Full access (View / Modify All Data)"), icon: "alert-triangle" },
};

export class AccessPanel {
  constructor(ctx) {
    this.ctx = ctx;
    this.root = $("#access");
    this.el = { head: $("#access-head"), body: $("#access-body") };
    $("#access-backdrop").addEventListener("click", () => this.close());
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.isOpen) {
        e.preventDefault();
        this.close();
      }
    });
    this.root.addEventListener("click", (e) => this.onClick(e));
    this.root.addEventListener("input", (e) => {
      if (e.target.matches("[data-aq]")) {
        this.q = e.target.value;
        this.renderList();
      }
    });
  }

  get isOpen() {
    return this.root.classList.contains("open");
  }

  open(def, row) {
    this.def = def;
    this.row = row;
    this.q = "";
    this.result = null;
    this.root.classList.remove("hidden");
    requestAnimationFrame(() => this.root.classList.add("open"));
    this.renderHead();
    this.load();
  }

  close() {
    this.root.classList.remove("open");
    this.token = (this.token || 0) + 1;
    setTimeout(() => !this.isOpen && this.root.classList.add("hidden"), 380);
  }

  onClick(e) {
    const b = e.target.closest("[data-a]");
    if (b?.dataset.a === "close") return this.close();
    if (b?.dataset.a === "copy") return copyText(this.row.name);
    const users = e.target.closest("[data-ausers]");
    if (users) {
      const g = this.result.grantors.find((x) => x.key === users.dataset.ausers) || this.result.self;
      this.close();
      this.ctx.goToUsers(g.filter);
    }
  }

  renderHead() {
    const r = this.row;
    this.el.head.innerHTML = `
      <div class="rh-ico" style="--c:${this.def.color || "var(--accent)"}">${icon(this.def.icon || "shield-check")}</div>
      <div class="dh-title"><h3>${esc(L("Accedido por", "Accessed by"))}</h3><p><b>${esc(r.name)}</b> · ${esc(this.def.label)}${r.object ? ` · ${esc(r.object)}` : ""}</p></div>
      <button type="button" class="icon-btn" data-a="copy" title="${esc(L("Copiar nombre", "Copy name"))}">${icon("copy")}</button>
      <button type="button" class="icon-btn" data-a="close" title="${esc(L("Cerrar (Esc)", "Close (Esc)"))}">${icon("x")}</button>`;
  }

  async load() {
    const token = (this.token = (this.token || 0) + 1);
    this.el.body.innerHTML = `<div class="ide-tree-msg us-msg"><span class="spinner"></span>${esc(L("Buscando qué da acceso…", "Finding what grants access…"))}</div>`;
    let result;
    try {
      result = await this.resolve();
    } catch (err) {
      if (token !== this.token) return;
      if (err?.status === 401) return this.ctx.sessionExpired();
      this.el.body.innerHTML = `<div class="li-err">${icon("alert")}<span>${esc(friendlyError(err))}</span></div>`;
      return;
    }
    if (token !== this.token) return;
    this.result = result;
    this.render();
  }

  // ───────────────────────────────────────── Datos
  async resolve() {
    const key = this.def.key;
    const r = this.row;
    if (NOTES[key]) return { note: NOTES[key], grantors: [] };
    if (key === "Profile" || key === "PermissionSet" || key === "PermissionSetGroup") return this.resolveHolder(key, r);
    if (SEA_TYPES.has(key)) return this.resolveSea(r.id);
    if (key === "CustomMetadataType") return this.resolveEntity(r.name);
    if (key === "CustomObject") {
      if (r._kind === "mdt" || r._kind === "setting") return this.resolveEntity(r.name);
      return this.resolveObject(r.name, r._kind === "custom" || r._kind === "external" || r._kind === "event");
    }
    if (key === "CustomField") {
      const obj = await this.objectName(r.object);
      return this.resolveField(obj, r.name);
    }
    if (BY_OBJECT.has(key)) {
      const obj = await this.objectName(r.object);
      if (!obj) return { note: L("No se pudo saber a qué objeto pertenece.", "Couldn't tell which object it belongs to."), grantors: [] };
      const res = await this.resolveObject(obj, /__/.test(obj));
      res.note = L(
        `${this.def.label} no tiene permisos propios: aplica a quien tiene acceso al objeto ${obj}. Esto es quién lo tiene.`,
        `${this.def.label} has no permissions of its own: it applies to whoever can access the ${obj} object. This is who can.`
      );
      return res;
    }
    return { note: L("Este tipo no tiene permisos que se puedan consultar.", "This type has no permissions to query."), grantors: [] };
  }

  /** API name del objeto: TableEnumOrId trae el Id para los objetos custom. */
  async objectName(v) {
    if (!v || !isId(v)) return v;
    const rows = await this.ctx.api.queryAll(`SELECT QualifiedApiName FROM EntityDefinition WHERE DurableId = '${soqlEscape(v)}'`);
    return rows[0]?.QualifiedApiName || v;
  }

  async resolveSea(id, extra = {}) {
    const rows = await this.ctx.api.queryAll(`SELECT ${PARENT}, SetupEntityType FROM SetupEntityAccess WHERE SetupEntityId = '${soqlEscape(id)}'`);
    const grantors = rows.map((x) => this.grantor(x.Parent, []));
    return this.finish({ grantors, ...extra });
  }

  /** CMDT y custom settings: el acceso al tipo es un SetupEntityAccess sobre la entidad. */
  async resolveEntity(name) {
    const rows = await this.ctx.api.queryAll(`SELECT DurableId FROM EntityDefinition WHERE QualifiedApiName = '${soqlEscape(name)}'`);
    if (!rows[0]?.DurableId) return { note: L("No se encontró la definición del objeto.", "Couldn't find the object's definition."), grantors: [] };
    return this.resolveSea(rows[0].DurableId, {
      note: L(
        "Acceso explícito al tipo. También lo leen quienes tienen «View All Custom Settings» / «Customize Application», y el código Apex sin restricciones.",
        "Explicit access to the type. Users with “View All Custom Settings” / “Customize Application”, and unrestricted Apex code, can read it too."
      ),
    });
  }

  async resolveObject(obj, custom) {
    const api = this.ctx.api;
    const o = soqlEscape(obj);
    const tab = soqlEscape(custom ? obj : `standard-${obj}`);
    const [perms, tabs, all] = await Promise.allSettled([
      api.queryAll(
        `SELECT ${PARENT}, PermissionsRead, PermissionsCreate, PermissionsEdit, PermissionsDelete, PermissionsViewAllRecords, PermissionsModifyAllRecords FROM ObjectPermissions WHERE SobjectType = '${o}'`
      ),
      api.queryAll(`SELECT ${PARENT}, Visibility FROM PermissionSetTabSetting WHERE Name = '${tab}'`),
      api.queryAll(`SELECT ${PS}, PermissionsViewAllData, PermissionsModifyAllData FROM PermissionSet WHERE PermissionsViewAllData = true OR PermissionsModifyAllData = true`),
    ]);
    if (perms.status === "rejected") throw perms.reason;
    const byPs = new Map();
    const add = (ps, chips) => {
      const g = byPs.get(ps.Id) || this.grantor(ps, []);
      g.chips.push(...chips);
      byPs.set(ps.Id, g);
    };
    for (const x of perms.value) {
      const chips = [
        ["PermissionsRead", L("Leer", "Read")],
        ["PermissionsCreate", L("Crear", "Create")],
        ["PermissionsEdit", L("Editar", "Edit")],
        ["PermissionsDelete", L("Borrar", "Delete")],
        ["PermissionsViewAllRecords", "View All"],
        ["PermissionsModifyAllRecords", "Modify All"],
      ]
        .filter(([f]) => x[f])
        .map(([f, l]) => ({ label: l, tone: f.includes("All") ? "warn" : f === "PermissionsDelete" ? "danger" : "" }));
      if (chips.length) add(x.Parent, chips);
    }
    // La pestaña sola no da acceso a los registros: solo se suma a quien ya tiene permisos sobre el objeto.
    for (const x of tabs.status === "fulfilled" ? tabs.value : [])
      if (byPs.has(x.Parent.Id)) byPs.get(x.Parent.Id).chips.push({ label: `${L("Pestaña", "Tab")}: ${tabLabel(x.Visibility)}`, tone: "muted" });
    const full = (all.status === "fulfilled" ? all.value : []).map((ps) => {
      const g = this.grantor(ps, [
        ...(ps.PermissionsModifyAllData ? [{ label: "Modify All Data", tone: "danger" }] : []),
        ...(ps.PermissionsViewAllData ? [{ label: "View All Data", tone: "warn" }] : []),
      ]);
      g.kind = "all";
      g.key = `all:${ps.Id}`;
      g.sub = [kindName(ps), g.sub].filter(Boolean).join(" · ");
      return g;
    });
    return this.finish({ grantors: [...byPs.values(), ...full] });
  }

  async resolveField(obj, field) {
    if (!obj) return { note: L("No se pudo saber a qué objeto pertenece el campo.", "Couldn't tell which object the field belongs to."), grantors: [] };
    const rows = await this.ctx.api.queryAll(
      `SELECT ${PARENT}, PermissionsRead, PermissionsEdit FROM FieldPermissions WHERE Field = '${soqlEscape(`${obj}.${field}`)}'`
    );
    const grantors = rows
      .filter((x) => x.PermissionsRead || x.PermissionsEdit)
      .map((x) => this.grantor(x.Parent, [x.PermissionsEdit ? { label: L("Lectura y edición", "Read and edit"), tone: "" } : { label: L("Solo lectura", "Read only"), tone: "muted" }]));
    return this.finish({
      grantors,
      note: L(
        "Los campos obligatorios no aparecen en FieldPermissions: los ve todo el que accede al objeto.",
        "Required fields don't show up in FieldPermissions: everyone who can access the object sees them."
      ),
    });
  }

  /** Perfiles, permission sets y grupos: a quién están asignados (y, si es un PS, en qué grupos está). */
  async resolveHolder(key, r) {
    const api = this.ctx.api;
    const id = soqlEscape(r.id);
    if (key === "Profile") {
      const [n] = await api.queryAll(`SELECT COUNT(Id) n FROM User WHERE ProfileId = '${id}' AND IsActive = true`);
      return { holder: true, grantors: [], self: this.selfCount(n?.n, { kind: "profile", id: r.id, label: r.name }) };
    }
    if (key === "PermissionSetGroup") {
      const [[n], comps] = await Promise.all([
        api.queryAll(`SELECT COUNT(Id) n FROM PermissionSetAssignment WHERE PermissionSetGroupId = '${id}' AND Assignee.IsActive = true`),
        api.queryAll(`SELECT PermissionSet.Id, PermissionSet.Name, PermissionSet.Label, PermissionSet.NamespacePrefix FROM PermissionSetGroupComponent WHERE PermissionSetGroupId = '${id}'`),
      ]);
      return {
        holder: true,
        self: this.selfCount(n?.n, { kind: "psg", id: r.id, label: r.label || r.name }),
        listTitle: L("Permission sets que incluye", "Permission sets it includes"),
        grantors: comps.filter((c) => c.PermissionSet).map((c) => this.grantor(c.PermissionSet, [])),
      };
    }
    const [[n], groups] = await Promise.all([
      api.queryAll(`SELECT COUNT(Id) n FROM PermissionSetAssignment WHERE PermissionSetId = '${id}' AND PermissionSetGroupId = null AND Assignee.IsActive = true`),
      api.queryAll(`SELECT PermissionSetGroupId, PermissionSetGroup.MasterLabel, PermissionSetGroup.DeveloperName FROM PermissionSetGroupComponent WHERE PermissionSetId = '${id}'`),
    ]);
    const grantors = groups
      .filter((g) => g.PermissionSetGroup)
      .map((g) => ({
        key: `psg:${g.PermissionSetGroupId}`,
        kind: "psg",
        name: g.PermissionSetGroup.MasterLabel,
        sub: g.PermissionSetGroup.DeveloperName,
        url: `/lightning/setup/PermSetGroups/page?address=%2F${g.PermissionSetGroupId}`,
        chips: [],
        filter: { kind: "psg", id: g.PermissionSetGroupId, label: g.PermissionSetGroup.MasterLabel },
      }));
    await this.countUsers(grantors);
    return {
      holder: true,
      self: this.selfCount(n?.n, { kind: "ps", id: r.id, label: r.label || r.name }),
      selfNote: L("asignado directamente", "assigned directly"),
      listTitle: L("Grupos que lo incluyen", "Groups that include it"),
      grantors,
    };
  }

  selfCount(n, filter) {
    return { count: n || 0, filter };
  }

  /** Une la información de quién otorga: tipo (perfil, grupo, PS), enlace a Setup y filtro de usuarios. */
  grantor(ps, chips) {
    if (ps.IsOwnedByProfile)
      return {
        key: `profile:${ps.ProfileId}`,
        psId: ps.Id,
        kind: "profile",
        name: ps.Profile?.Name || ps.Label || ps.Name,
        sub: "",
        url: ps.ProfileId ? `/lightning/setup/EnhancedProfiles/page?address=%2F${ps.ProfileId}` : null,
        chips,
        filter: { kind: "profile", id: ps.ProfileId, label: ps.Profile?.Name || ps.Name },
      };
    if (ps.PermissionSetGroupId)
      return {
        key: `psg:${ps.PermissionSetGroupId}`,
        psId: ps.Id,
        kind: "psg",
        name: ps.PermissionSetGroup?.MasterLabel || ps.Label,
        sub: ps.PermissionSetGroup?.DeveloperName || "",
        url: `/lightning/setup/PermSetGroups/page?address=%2F${ps.PermissionSetGroupId}`,
        chips,
        filter: { kind: "psg", id: ps.PermissionSetGroupId, label: ps.PermissionSetGroup?.MasterLabel || ps.Label },
      };
    return {
      key: `ps:${ps.Id}`,
      psId: ps.Id,
      kind: "ps",
      name: ps.Label || ps.Name,
      sub: ps.NamespacePrefix ? `${ps.NamespacePrefix}__${ps.Name}` : ps.Name,
      url: `/lightning/setup/PermSets/page?address=%2F${ps.Id}`,
      chips,
      filter: { kind: "ps", id: ps.Id, label: ps.Label || ps.Name },
    };
  }

  /** Cuenta usuarios activos, y en los grupos indica por qué permission set del grupo llega el acceso. */
  async finish(res) {
    const seen = new Map();
    for (const g of res.grantors) if (!seen.has(g.key)) seen.set(g.key, g);
    res.grantors = [...seen.values()];
    const groups = res.grantors.filter((g) => g.kind === "psg").map((g) => g.filter.id);
    const direct = res.grantors.filter((g) => g.kind === "ps").map((g) => g.psId);
    const jobs = [this.countUsers(res.grantors)];
    if (groups.length && direct.length)
      jobs.push(
        this.chunks(groups, (ids) =>
          this.ctx.api.queryAll(
            `SELECT PermissionSetGroupId, PermissionSet.Label FROM PermissionSetGroupComponent WHERE PermissionSetGroupId IN (${ids}) AND PermissionSetId IN (${direct
              .slice(0, 300)
              .map((i) => `'${i}'`)
              .join(",")})`
          )
        ).then((rows) => {
          for (const x of rows) {
            const g = seen.get(`psg:${x.PermissionSetGroupId}`);
            if (g && x.PermissionSet) (g.via ||= []).push(x.PermissionSet.Label);
          }
        })
      );
    await Promise.allSettled(jobs);
    return res;
  }

  async countUsers(grantors) {
    const by = { profile: [], psg: [], ps: [], all: [] };
    grantors.forEach((g) => by[g.kind].push(g));
    const api = this.ctx.api;
    const count = async (list, field, idOf, extra = "") => {
      if (!list.length) return;
      const rows = await this.chunks(
        list.map(idOf),
        (ids) => api.queryAll(`SELECT ${field} f, COUNT(Id) n FROM ${field === "ProfileId" ? "User" : "PermissionSetAssignment"} WHERE ${field} IN (${ids}) AND ${field === "ProfileId" ? "IsActive" : "Assignee.IsActive"} = true${extra} GROUP BY ${field}`)
      );
      const n = new Map(rows.map((x) => [x.f, x.n]));
      list.forEach((g) => (g.users = n.get(idOf(g)) || 0));
    };
    await Promise.allSettled([
      count(by.profile, "ProfileId", (g) => g.filter.id),
      count(by.psg, "PermissionSetGroupId", (g) => g.filter.id),
      count(by.ps, "PermissionSetId", (g) => g.psId, " AND PermissionSetGroupId = null"),
      count(
        by.all.filter((g) => g.filter.kind === "ps"),
        "PermissionSetId",
        (g) => g.psId,
        " AND PermissionSetGroupId = null"
      ),
      count(
        by.all.filter((g) => g.filter.kind === "profile"),
        "ProfileId",
        (g) => g.filter.id
      ),
      count(
        by.all.filter((g) => g.filter.kind === "psg"),
        "PermissionSetGroupId",
        (g) => g.filter.id
      ),
    ]);
  }

  async chunks(ids, run, size = 150) {
    const out = [];
    for (let i = 0; i < ids.length; i += size) out.push(...(await run(ids.slice(i, i + size).map((x) => `'${soqlEscape(x)}'`).join(","))));
    return out;
  }

  // ───────────────────────────────────────── Vista
  render() {
    const res = this.result;
    const parts = [];
    if (res.note) parts.push(`<div class="ac-note">${icon("info")}<span>${esc(res.note)}</span></div>`);
    if (res.self)
      parts.push(`<div class="ac-self">
        <div><b>${res.self.count}</b><span>${esc(L("usuarios activos", "active users"))}${res.selfNote ? ` · ${esc(res.selfNote)}` : ""}</span></div>
        ${res.self.count ? `<button type="button" class="ghost-btn" data-ausers="self">${icon("users")}<span>${esc(L("Ver usuarios", "See users"))}</span></button>` : ""}
      </div>`);
    if (res.grantors.length || !res.note) {
      const counts = ["profile", "psg", "ps"].map((k) => [k, res.grantors.filter((g) => g.kind === k).length]).filter(([, n]) => n);
      if (!res.holder)
        parts.push(
          `<p class="ac-sum">${
            counts.length
              ? esc(L("Dan acceso: ", "Access granted by: ")) + counts.map(([k, n]) => `<b>${n}</b> ${esc(KIND[k].title.toLowerCase())}`).join(" · ")
              : esc(L("Ningún perfil, grupo ni permission set da acceso explícito.", "No profile, group or permission set grants explicit access."))
          }</p>`
        );
      if (res.grantors.length > 6)
        parts.push(`<label class="combo ac-q"><span class="combo-lead">${icon("search")}</span><input class="combo-input" data-aq type="search" spellcheck="false" autocomplete="off" placeholder="${esc(
          L("Buscar perfil, grupo o permission set…", "Search profile, group or permission set…")
        )}"></label>`);
      parts.push('<div class="ac-list"></div>');
    }
    this.el.body.innerHTML = parts.join("");
    this.renderList();
  }

  renderList() {
    const box = this.el.body.querySelector(".ac-list");
    if (!box) return;
    const res = this.result;
    const tokens = this.q.toLowerCase().split(/\s+/).filter(Boolean);
    const match = (g) => tokens.every((t) => `${g.name} ${g.sub} ${(g.via || []).join(" ")}`.toLowerCase().includes(t));
    const order = res.holder ? ["psg", "ps"] : ["profile", "psg", "ps", "all"];
    const html = order
      .map((k) => {
        const list = res.grantors.filter((g) => g.kind === k);
        const rows = list.filter(match).sort((a, b) => (b.users || 0) - (a.users || 0) || a.name.localeCompare(b.name));
        if (!list.length) return "";
        return `<section class="ac-sec ${k}">
          <div class="li-sec-head">${icon(KIND[k].icon)}<b>${esc(res.holder && res.listTitle ? res.listTitle : KIND[k].title)}</b><span>${tokens.length ? `${rows.length} / ${list.length}` : list.length}</span></div>
          ${rows.map((g) => this.rowHtml(g)).join("") || `<div class="li-none">${esc(L("Nada coincide", "Nothing matches"))}</div>`}
        </section>`;
      })
      .join("");
    box.innerHTML = html;
  }

  rowHtml(g) {
    const q = this.q;
    return `<div class="ac-row">
      <span class="ac-ico">${icon(KIND[g.kind === "all" ? g.filter.kind : g.kind].icon)}</span>
      <div class="ac-text">
        <b>${g.url ? `<a data-sf href="${esc(this.ctx.url(g.url))}" title="${esc(L("Abrir en Setup", "Open in Setup"))}">${highlight(g.name, q)}</a>` : highlight(g.name, q)}</b>
        ${g.sub ? `<span>${highlight(g.sub, q)}</span>` : ""}
        ${g.via?.length ? `<span class="ac-via">${esc(L("vía", "via"))} ${highlight(g.via.join(", "), q)}</span>` : ""}
        ${g.chips.length ? `<div class="ac-chips">${g.chips.map((c) => `<span class="ac-chip ${c.tone}">${esc(c.label)}</span>`).join("")}</div>` : ""}
      </div>
      ${
        g.users
          ? `<button type="button" class="ac-users" data-ausers="${esc(g.key)}" title="${esc(L("Ver los usuarios activos", "See the active users"))}">${icon("users")}<b>${g.users}</b></button>`
          : g.users === 0
            ? `<span class="ac-users none" title="${esc(L("Sin usuarios activos", "No active users"))}">${icon("users")}0</span>`
            : ""
      }
    </div>`;
  }
}

function tabLabel(v) {
  return { DefaultOn: L("visible", "default on"), DefaultOff: L("oculta por defecto", "default off"), Hidden: L("oculta", "hidden") }[v] || v;
}

function kindName(ps) {
  return ps.IsOwnedByProfile ? L("Perfil", "Profile") : ps.PermissionSetGroupId ? "Permission Set Group" : "Permission Set";
}
