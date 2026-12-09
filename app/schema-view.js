// Schema Builder: lienzo interactivo con los objetos de la org y sus relaciones (lookup / master-detail).
// - Los objetos se arrastran, el lienzo se mueve y hace zoom; la distribución se guarda por org y escena.
// - Escena «main» (botón de la barra superior) o «rel:Objeto» (relaciones de un objeto concreto).
// - Al seleccionar un objeto se abre un panel con sus campos y sus relaciones, y permite crear campos.
import { getType } from "../lib/metadata-types.js";
import { L, locale } from "../lib/i18n.js";
import { FIELD_TYPES, CAN_REQUIRE, apiNameFrom, validateApiName, createField, grantFieldAccess } from "../lib/schema-fields.js";
import { $, icon, esc, toast, friendlyError, highlight, storage, debounce, copyText } from "./ui.js";

const NODE_W = 240;
const NODE_FIELDS = 8; // campos de relación visibles en cada tarjeta
const MAX_CHILDREN = 24; // hijos que se agregan al abrir las relaciones de un objeto
const MAX_POLY = 5; // lookups polimórficos con más destinos que esto no se expanden solos
const DESCRIBE_TIMEOUT = 20000; // tope por lectura de objeto y por lote
const NARROW_QUERY = "(max-width: 760px)"; // en sintonía con el @media del panel en app.css
const BUSY_TIMEOUT = 20000; // el indicador de progreso se oculta si nada lo actualiza en este tiempo
const AUDIT_FIELDS = new Set(["CreatedById", "LastModifiedById"]);
// Encontrar relación: objetos que conectan con casi todo. Solo se usan como paso intermedio si se pide.
const HUBS = new Set(["User", "Group", "RecordType", "Organization", "BusinessHours", "Profile", "UserRole", "Name"]);
const GENERIC = new Set([
  "Task", "Event", "EmailMessage", "ContentDocumentLink", "ContentVersion", "AttachedContentDocument", "CombinedAttachment", "Attachment", "Note",
  "NoteAndAttachment", "ProcessInstance", "ProcessInstanceHistory", "TopicAssignment", "FlowRecordRelation", "FeedItem", "FeedComment",
  "EntitySubscription", "RecordAction", "CollaborationGroupRecord", "DuplicateRecordItem", "ActivityHistory", "OpenActivity",
  "LookedUpFromActivity", "ApprovalSubmission", "ApprovalWorkItem", "FlowOrchestrationWorkItem", "PendingServiceRouting", "AgentWork",
  "ContactRequest", "RecordActionHistory", "EventRelation", "TaskRelation", "Activity", "ActivityRelation", "EventWhoRelation", "TaskWhoRelation",
]); // prettier-ignore
const FIND_MAX_DESCRIBES = 220; // tope de objetos leídos por búsqueda
const FIND_MAX_PATHS = 12;
const SKIP_CHILD = /(Share|History|Feed|ChangeEvent|Tag|__hd|__b)$/;

const PRESETS = {
  sales: { label: L("Ventas", "Sales"), objects: ["Account", "Contact", "Opportunity", "OpportunityLineItem", "Product2", "Lead", "Campaign"] },
  service: { label: L("Servicio", "Service"), objects: ["Account", "Contact", "Case", "Asset", "Entitlement", "WorkOrder"] },
};

const TYPE_LABEL = {
  Text: L("Texto", "Text"),
  LongTextArea: L("Área de texto largo", "Long text area"),
  Number: L("Número", "Number"),
  Currency: L("Moneda", "Currency"),
  Percent: L("Porcentaje", "Percent"),
  Checkbox: L("Casilla (checkbox)", "Checkbox"),
  Date: L("Fecha", "Date"),
  DateTime: L("Fecha y hora", "Date/Time"),
  Email: "Email",
  Phone: L("Teléfono", "Phone"),
  Url: "URL",
  Picklist: L("Lista de selección (picklist)", "Picklist"),
  Lookup: L("Relación de búsqueda (lookup)", "Lookup relationship"),
};
const NAME_ERROR = {
  empty: L("Escribe el nombre de API.", "Enter the API name."),
  long: L("El nombre de API admite hasta 40 caracteres.", "The API name allows up to 40 characters."),
  chars: L(
    "Nombre de API: solo letras, números y «_», empezando con una letra, sin «__» ni «_» al final.",
    "API name: letters, numbers and “_” only, starting with a letter, with no “__” or trailing “_”."
  ),
};

const isRef = (f) => f.type === "reference" && f.referenceTo?.length > 0;
const isMD = (f) => f.relationshipOrder != null || (f.cascadeDelete && !f.nillable);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function baseType(f) {
  const num = (n) => `${n}(${f.precision - f.scale}, ${f.scale})`;
  switch (f.type) {
    case "id":
      return "Id";
    case "string":
      return `Text(${f.length})`;
    case "textarea":
      return f.extraTypeInfo === "richtextarea" ? `Rich Text(${f.length})` : f.length > 255 ? `Long Text(${f.length})` : `Text Area(${f.length})`;
    case "double":
      return num("Number");
    case "int":
      return "Number";
    case "currency":
      return num("Currency");
    case "percent":
      return num("Percent");
    case "boolean":
      return "Checkbox";
    case "datetime":
      return "Date/Time";
    case "multipicklist":
      return "Multi-Picklist";
    case "url":
      return "URL";
    case "location":
      return "Geolocation";
    case "encryptedstring":
      return "Encrypted";
    default:
      return f.type ? f.type[0].toUpperCase() + f.type.slice(1) : "";
  }
}

function fieldType(f) {
  if (f.type === "reference") return `${isMD(f) ? "Master-Detail" : "Lookup"}(${f.referenceTo.length > 3 ? `${f.referenceTo.length} ${L("objetos", "objects")}` : f.referenceTo.join(", ")})`;
  if (f.calculated && f.calculatedFormula) return `${L("Fórmula", "Formula")} (${baseType(f)})`;
  if (f.autoNumber) return "Auto Number";
  return baseType(f);
}

/** Puntos de anclaje de una arista entre dos tarjetas, según su posición relativa. */
function edgeGeometry(a, b, off) {
  const gap = 24;
  const sides =
    b.x >= a.x + a.w + gap ? ["r", "l"] : b.x + b.w <= a.x - gap ? ["l", "r"] : b.y + b.h / 2 >= a.y + a.h / 2 ? ["b", "t"] : ["t", "b"];
  const at = (n, side) => {
    if (side === "r") return { x: n.x + n.w, y: n.y + 26 + off * 12, nx: 1, ny: 0 };
    if (side === "l") return { x: n.x, y: n.y + 26 + off * 12, nx: -1, ny: 0 };
    if (side === "t") return { x: n.x + n.w / 2 + off * 22, y: n.y, nx: 0, ny: -1 };
    return { x: n.x + n.w / 2 + off * 22, y: n.y + n.h, nx: 0, ny: 1 };
  };
  const p = at(a, sides[0]);
  const q = at(b, sides[1]);
  const c = clamp(Math.hypot(q.x - p.x, q.y - p.y) * 0.4, 40, 170);
  const c1 = { x: p.x + p.nx * c, y: p.y + p.ny * c };
  const c2 = { x: q.x + q.nx * c, y: q.y + q.ny * c };
  return {
    d: `M${p.x},${p.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${q.x},${q.y}`,
    mid: { x: 0.125 * p.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * q.x, y: 0.125 * p.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * q.y },
  };
}

function selfLoop(n, i) {
  const x = n.x + n.w;
  const y = n.y + 16 + i * 12;
  return { d: `M${x},${y} C${x + 84},${y - 12} ${x + 84},${y + 50} ${x},${y + 38}`, mid: { x: x + 64, y: y + 19 } };
}

const overlaps = (a, b, m = 30) => a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m;

/** Separa tarjetas solapadas; solo mueve las de `movable` (o todas si no se indica). */
function resolveOverlaps(items, movable = null) {
  for (let it = 0; it < 120; it++) {
    let moved = false;
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        if (!overlaps(a, b)) continue;
        const ma = !movable || movable.has(a.name);
        const mb = !movable || movable.has(b.name);
        if (!ma && !mb) continue;
        const dx = a.x + a.w / 2 - (b.x + b.w / 2);
        const dy = a.y + a.h / 2 - (b.y + b.h / 2);
        const ox = (a.w + b.w) / 2 + 30 - Math.abs(dx);
        const oy = (a.h + b.h) / 2 + 30 - Math.abs(dy);
        const share = ma && mb ? 0.5 : 1;
        if (ox < oy) {
          const s = (dx >= 0 ? 1 : -1) * ox * share;
          if (ma) a.x += s;
          if (mb) b.x -= s;
        } else {
          const s = (dy >= 0 ? 1 : -1) * oy * share;
          if (ma) a.y += s;
          if (mb) b.y -= s;
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
}

export class SchemaBuilder {
  constructor(ctx) {
    this.ctx = ctx;
    this.root = $("#schema");
    this.nodes = new Map(); // name -> { name, x, y, w, h, el }
    this.describes = new Map(); // name -> describe | { error }
    this.edges = [];
    this.view = { x: 0, y: 0, k: 1 };
    this.token = 0;
    this.prefs = { audit: false, labels: true, side: true };
    this.sideFilter = "all";
    this.panelTab = "rels";
    this.relFilter = "all";
    this.panelQ = "";
    this.save = debounce(() => this.saveScene(), 400);
    this.build();
    this.bind();
    storage.get("schemaPrefs", null).then((p) => {
      if (p) Object.assign(this.prefs, p);
      this.el.main.classList.toggle("side-closed", !this.prefs.side);
    });
  }

  get isOpen() {
    return this.root.classList.contains("open");
  }

  /** Ventana angosta (p. ej. el panel lateral del navegador): el panel de detalle ocupa el lugar de la lista. */
  get narrow() {
    return matchMedia(NARROW_QUERY).matches;
  }

  /** Borde izquierdo de la zona visible del lienzo (el panel de detalle la tapa a la izquierda en modo angosto). */
  get availLeft() {
    return this.panelObj && this.narrow ? this.el.panel.offsetWidth : 0;
  }

  get availWidth() {
    return this.el.canvas.clientWidth - (this.panelObj ? this.el.panel.offsetWidth : 0);
  }

  build() {
    this.root.querySelector(".ide-window").innerHTML = `
      <header class="drawer-head ide-head sch-head" data-head></header>
      <div class="sch-main" data-main>
        <aside class="sch-side">
          <div class="sch-side-head"><span class="ide-files-title">${esc(L("Objetos", "Objects"))}</span><span class="sch-side-count" data-side-count></span></div>
          <label class="sch-search">${icon("search")}<input type="text" data-side-search placeholder="${esc(L("Buscar objeto…", "Search object…"))}" spellcheck="false" autocomplete="off"></label>
          <div class="sch-side-filter">${[
            ["all", L("Todos", "All")],
            ["custom", "Custom"],
            ["standard", L("Estándar", "Standard")],
            ["canvas", L("En el lienzo", "On canvas")],
          ]
            .map(([k, l]) => `<button type="button" class="sch-chipf ${k === "all" ? "on" : ""}" data-sfilter="${k}">${esc(l)}</button>`)
            .join("")}</div>
          <div class="sch-side-list" data-side-list></div>
        </aside>
        <div class="sch-canvas" data-canvas>
          <div class="sch-world" data-world>
            <svg class="sch-edges" data-edges xmlns="http://www.w3.org/2000/svg"></svg>
            <div class="sch-nodes" data-nodes></div>
          </div>
          <div class="sch-empty hidden" data-empty></div>
          <div class="sch-busy hidden" data-busy></div>
          <div class="sch-find hidden" data-find></div>
          <div class="sch-zoom">
            <button type="button" data-z="out" title="${esc(L("Alejar", "Zoom out"))}">${icon("minus")}</button>
            <button type="button" data-z="reset" class="sch-zoom-pct" data-zpct title="${esc(L("Zoom al 100%", "Zoom to 100%"))}">100%</button>
            <button type="button" data-z="in" title="${esc(L("Acercar", "Zoom in"))}">${icon("plus")}</button>
            <button type="button" data-z="fit" title="${esc(L("Ajustar a la pantalla", "Fit to screen"))}">${icon("maximize")}</button>
          </div>
          <div class="sch-legend">
            <span><i class="lk"></i>Lookup</span>
            <span><i class="md"></i>Master-Detail</span>
            <span class="sch-legend-hint">${esc(L("Arrastra para mover · rueda para zoom", "Drag to move · wheel to zoom"))}</span>
          </div>
        </div>
        <aside class="sch-panel" data-panel></aside>
      </div>`;
    const q = (s) => this.root.querySelector(s);
    this.el = {
      head: q("[data-head]"),
      main: q("[data-main]"),
      sideCount: q("[data-side-count]"),
      sideSearch: q("[data-side-search]"),
      sideList: q("[data-side-list]"),
      canvas: q("[data-canvas]"),
      world: q("[data-world]"),
      edges: q("[data-edges]"),
      nodes: q("[data-nodes]"),
      empty: q("[data-empty]"),
      busy: q("[data-busy]"),
      find: q("[data-find]"),
      zpct: q("[data-zpct]"),
      panel: q("[data-panel]"),
    };
  }

  bind() {
    this.el.head.addEventListener("click", (e) => {
      const b = e.target.closest("[data-h]");
      if (!b || b.disabled) return;
      const act = b.dataset.h;
      if (act === "close") this.close();
      if (act === "side") {
        this.prefs.side = !this.prefs.side;
        this.el.main.classList.toggle("side-closed", !this.prefs.side);
        this.savePrefs();
        this.renderHead();
      }
      if (act === "audit" || act === "labels") {
        this.prefs[act] = !this.prefs[act];
        this.savePrefs();
        this.refreshBodies();
        this.renderEdges();
        this.renderHead();
        if (this.panelObj && !this.form) this.renderPanelList();
      }
      if (act === "layout") this.autoLayout();
      if (act === "find") this.toggleFind();
      if (act === "reset") this.loadScene(this.scene, this.focus, { fresh: true });
      if (act === "clear" && confirm(L("¿Quitar todos los objetos del lienzo?", "Remove every object from the canvas?"))) {
        this.clearNodes();
        this.closePanel();
        this.afterNodesChanged();
      }
    });

    // Lista de objetos
    this.el.sideSearch.addEventListener("input", () => this.renderSide());
    this.root.querySelector(".sch-side-filter").addEventListener("click", (e) => {
      const b = e.target.closest("[data-sfilter]");
      if (!b) return;
      this.sideFilter = b.dataset.sfilter;
      this.root.querySelectorAll("[data-sfilter]").forEach((x) => x.classList.toggle("on", x === b));
      this.renderSide();
    });
    this.el.sideList.addEventListener("click", (e) => {
      const item = e.target.closest("[data-obj]");
      if (!item) return;
      const name = item.dataset.obj;
      if (e.target.closest("[data-toggle]") && this.nodes.has(name)) return this.removeNode(name);
      if (this.nodes.has(name)) {
        this.select(name);
        this.centerOn(name);
      } else this.addObject(name);
    });

    // Tarjetas
    this.el.nodes.addEventListener("click", (e) => {
      const b = e.target.closest("[data-nact]");
      if (!b) return;
      const name = b.closest("[data-node]").dataset.node;
      if (b.dataset.nact === "remove") this.removeNode(name);
      if (b.dataset.nact === "expand") this.expand(name);
    });

    // Lienzo: arrastrar tarjetas, mover y hacer zoom
    const canvas = this.el.canvas;
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      if (e.target.closest("button, a, input, .sch-zoom, .sch-legend, .sch-empty-card")) return;
      const nodeEl = e.target.closest(".sch-node");
      const edgeEl = e.target.closest("[data-edge]");
      this.drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false, edge: edgeEl ? Number(edgeEl.dataset.edge) : null };
      if (nodeEl && e.button === 0) {
        const n = this.nodes.get(nodeEl.dataset.node);
        Object.assign(this.drag, { node: n, ox: n.x, oy: n.y });
      } else Object.assign(this.drag, { pan: true, ox: this.view.x, oy: this.view.y });
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* puntero ya liberado: el arrastre sigue funcionando sin captura */
      }
    });
    canvas.addEventListener("pointermove", (e) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.sx;
      const dy = e.clientY - d.sy;
      if (!d.moved && Math.hypot(dx, dy) < 4) return;
      if (!d.moved) {
        d.moved = true;
        if (d.node) d.node.el.classList.add("dragging");
        else canvas.classList.add("panning");
      }
      if (d.node) {
        d.node.x = d.ox + dx / this.view.k;
        d.node.y = d.oy + dy / this.view.k;
        this.placeNode(d.node);
        this.scheduleEdges();
      } else {
        this.view.x = d.ox + dx;
        this.view.y = d.oy + dy;
        this.applyView();
      }
    });
    const end = (e) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      this.drag = null;
      canvas.classList.remove("panning");
      d.node?.el.classList.remove("dragging");
      if (d.moved) return this.save();
      if (e.type === "pointercancel") return;
      if (d.node) this.select(d.node.name);
      else if (d.edge != null && this.edges[d.edge]) this.select(this.edges[d.edge].from, { field: this.edges[d.edge].field });
      else this.select(null);
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (e.target.closest(".sch-empty-card")) return;
        e.preventDefault();
        const r = canvas.getBoundingClientRect();
        this.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
      },
      { passive: false }
    );
    this.root.querySelector(".sch-zoom").addEventListener("click", (e) => {
      const z = e.target.closest("[data-z]")?.dataset.z;
      const cx = this.availLeft + this.availWidth / 2;
      const cy = canvas.clientHeight / 2;
      if (z === "in") this.zoomAt(cx, cy, 1.25, true);
      if (z === "out") this.zoomAt(cx, cy, 0.8, true);
      if (z === "reset") this.zoomAt(cx, cy, 1 / this.view.k, true);
      if (z === "fit") this.fit(true);
    });
    this.el.empty.addEventListener("click", (e) => {
      const p = e.target.closest("[data-preset]");
      if (!p) return;
      const k = p.dataset.preset;
      if (k === "reset") return this.loadScene(this.scene, this.focus, { fresh: true });
      this.addMany(k === "custom" ? [...this.objects.values()].filter((o) => o.custom && o.queryable).map((o) => o.name).slice(0, 16) : PRESETS[k].objects);
    });

    // Panel de campos
    this.el.panel.addEventListener("click", (e) => this.onPanelClick(e));
    this.el.panel.addEventListener("input", (e) => {
      if (e.target.matches("[data-p-search]")) {
        this.panelQ = e.target.value;
        this.renderPanelList();
      }
      if (e.target.name === "label" && this.form && !this.form.nameTouched) {
        const name = this.el.panel.querySelector('[name="name"]');
        if (name) name.value = apiNameFrom(e.target.value);
      }
      if (e.target.name === "name" && this.form) this.form.nameTouched = true;
    });
    this.el.panel.addEventListener("change", (e) => {
      if (e.target.name === "type" || e.target.name === "required") {
        this.captureForm();
        this.renderPanel();
      }
    });
    this.el.panel.addEventListener("submit", (e) => {
      e.preventDefault();
      this.submitField(e.target);
    });

    document.addEventListener("keydown", (e) => {
      if (!this.isOpen) return;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (e.key === "Escape") {
        e.preventDefault();
        if (this.findOpen) this.toggleFind(false);
        else if (this.form) {
          this.form = null;
          this.renderPanel();
        } else if (this.panelObj) this.select(null);
        else this.close();
      } else if (!typing && e.key === "Delete" && this.selected) this.removeNode(this.selected);
    });
  }

  // ───────────────────────────────────────── Abrir / cerrar / escenas
  show() {
    if (this.isOpen) return;
    this.root.classList.remove("hidden");
    requestAnimationFrame(() => this.root.classList.add("open"));
  }

  close() {
    if (this.form?.busy) return;
    this.saveScene();
    this.root.classList.remove("open");
    setTimeout(() => {
      if (!this.isOpen) this.root.classList.add("hidden");
    }, 380);
  }

  /** Schema Builder general (botón de la barra superior). */
  openMain() {
    this.show();
    if (this.scene !== "main") this.loadScene("main");
  }

  /** Relaciones de un objeto (botón de la fila en Objetos). */
  openRelations(name) {
    this.show();
    if (this.scene === `rel:${name}`) return this.select(name);
    this.loadScene(`rel:${name}`, name);
  }

  sceneKey(scene = this.scene) {
    return `schema:${this.ctx.session.host}:${scene}`;
  }

  saveScene() {
    if (!this.scene || this.loadingScene) return;
    storage.set(this.sceneKey(), {
      nodes: [...this.nodes.values()].map((n) => ({ n: n.name, x: Math.round(n.x), y: Math.round(n.y) })),
      view: this.view,
    });
  }

  savePrefs() {
    storage.set("schemaPrefs", { ...this.prefs });
  }

  async loadScene(scene, focus = null, { fresh = false } = {}) {
    const token = ++this.token;
    this.scene = scene;
    this.focus = focus;
    this.overflow = 0;
    this.loadingScene = true;
    this.clearNodes();
    this.closePanel();
    this.view = { x: this.availWidth / 2, y: 80, k: 1 };
    this.applyView();
    this.renderHead();
    this.renderEmpty();
    this.busy(L("Cargando objetos…", "Loading objects…"));
    try {
      await this.ensureObjects();
      if (token !== this.token) return;
      const saved = fresh ? null : await storage.get(this.sceneKey(), null);
      if (token !== this.token) return;
      const savedNodes = (saved?.nodes || []).filter((n) => this.objects.has(n.n) || n.n === focus);
      if (savedNodes.length) {
        savedNodes.forEach((n) => this.addNodeEl(n.n, n.x, n.y));
        await this.loadDescribes(savedNodes.map((n) => n.n), token);
        if (token !== this.token) return;
        if (saved.view?.k) {
          this.view = saved.view;
          this.applyView();
        } else this.fit();
      } else if (focus) {
        await this.buildRelations(focus, token);
      }
    } catch (e) {
      if (token !== this.token) return;
      if (e.status === 401) return this.ctx.sessionExpired();
      toast(friendlyError(e), "error");
    } finally {
      if (token === this.token) {
        this.loadingScene = false;
        this.busy(null);
        this.refreshBodies();
        this.renderEdges();
        this.renderSide();
        this.renderEmpty();
        this.renderHead();
        if (fresh) this.saveScene();
        if (focus && this.nodes.has(focus)) this.select(focus);
      }
    }
  }

  async ensureObjects() {
    if (this.objects) return;
    const def = getType("CustomObject");
    const list = await def.load(this.ctx.api);
    this.objects = new Map(
      list.map((s) => {
        const row = def.map(s);
        return [s.name, { name: s.name, label: s.label, plural: s.labelPlural, custom: !!s.custom, prefix: s.keyPrefix, queryable: !!row.dataObject, url: def.url(row) }];
      })
    );
    this.renderSide();
  }

  meta(name) {
    return this.objects?.get(name) || { name, label: name, custom: /__c$/.test(name), url: null };
  }

  async buildRelations(focus, token) {
    this.addNodeEl(focus, 0, 0);
    await this.loadDescribes([focus], token);
    if (token !== this.token) return;
    const { parents, children, extra } = this.relatedOf(focus, MAX_CHILDREN);
    this.overflow = extra;
    [...parents, ...children].forEach((o) => this.addNodeEl(o, 0, 0));
    this.busy(L("Leyendo objetos relacionados…", "Reading related objects…"));
    await this.loadDescribes([...parents, ...children], token);
    if (token !== this.token) return;
    this.refreshBodies();
    this.layoutRelations(focus, parents, children);
    this.fit();
    this.loadingScene = false;
    this.saveScene();
  }

  /** Padres (a los que apuntan sus lookups) e hijos (que apuntan a él) conocidos de un objeto. */
  relatedOf(name, cap) {
    const d = this.describes.get(name);
    if (!d?.fields) return { parents: [], children: [], extra: 0 };
    const known = (o) => o !== name && this.objects.has(o);
    const parents = [...new Set(d.fields.filter((f) => isRef(f) && !AUDIT_FIELDS.has(f.name) && f.referenceTo.length <= MAX_POLY).flatMap((f) => f.referenceTo))].filter(known);
    const kids = [
      ...new Set(
        (d.childRelationships || [])
          .filter((c) => !c.deprecatedAndHidden && !AUDIT_FIELDS.has(c.field) && !SKIP_CHILD.test(c.childSObject))
          .map((c) => c.childSObject)
      ),
    ].filter((o) => known(o) && !parents.includes(o));
    kids.sort((a, b) => this.meta(b).custom - this.meta(a).custom || a.localeCompare(b));
    return { parents, children: kids.slice(0, cap), extra: Math.max(0, kids.length - cap) };
  }

  /** Padres arriba, el objeto en el medio, hijos abajo; en filas de hasta 6. */
  layoutRelations(focus, parents, children) {
    const chunk = (arr) => Array.from({ length: Math.ceil(arr.length / 6) }, (_, i) => arr.slice(i * 6, i * 6 + 6));
    const rows = [...chunk(parents), [focus], ...chunk(children)];
    let y = 0;
    for (const row of rows) {
      const nodes = row.map((n) => this.nodes.get(n)).filter(Boolean);
      const width = nodes.length * NODE_W + (nodes.length - 1) * 50;
      nodes.forEach((n, i) => {
        n.x = -width / 2 + i * (NODE_W + 50);
        n.y = y;
        this.placeNode(n);
      });
      y += Math.max(...nodes.map((n) => n.h)) + 110;
    }
  }

  // ───────────────────────────────────────── Tarjetas
  addNodeEl(name, x, y) {
    if (this.nodes.has(name)) return this.nodes.get(name);
    const meta = this.meta(name);
    const el = document.createElement("div");
    el.className = `sch-node ${meta.custom ? "custom" : ""} ${name === this.focus ? "focus" : ""}`;
    el.dataset.node = name;
    el.innerHTML = `<div class="sch-node-head">
        <span class="sch-node-ico">${icon("box")}</span>
        <span class="sch-node-title"><b>${esc(meta.label)}</b><span>${esc(name)}</span></span>
        <span class="sch-node-acts">
          <button type="button" data-nact="expand" title="${esc(L("Agregar sus objetos relacionados", "Add its related objects"))}">${icon("share")}</button>
          ${meta.url ? `<a data-sf href="${esc(this.ctx.url(meta.url))}" title="${esc(L("Abrir en Salesforce (Object Manager)", "Open in Salesforce (Object Manager)"))}">${icon("external")}</a>` : ""}
          <button type="button" data-nact="remove" title="${esc(L("Quitar del lienzo", "Remove from canvas"))}">${icon("x")}</button>
        </span>
      </div>
      <div class="sch-node-body"><div class="sch-node-loading"><span class="spinner"></span></div></div>`;
    this.el.nodes.appendChild(el);
    const n = { name, x, y, w: NODE_W, h: 110, el };
    this.nodes.set(name, n);
    this.placeNode(n);
    if (this.describes.has(name)) this.renderNodeBody(name);
    return n;
  }

  placeNode(n) {
    n.el.style.transform = `translate(${n.x}px, ${n.y}px)`;
  }

  linked(f) {
    return f.referenceTo.some((t) => this.nodes.has(t)) ? 1 : 0;
  }

  renderNodeBody(name) {
    const n = this.nodes.get(name);
    if (!n) return;
    const d = this.describes.get(name);
    const body = n.el.querySelector(".sch-node-body");
    if (!d) body.innerHTML = '<div class="sch-node-loading"><span class="spinner"></span></div>';
    else if (d.error) body.innerHTML = `<div class="sch-node-msg">${icon(d.error.timeout ? "clock" : "lock")}<span>${esc(friendlyError(d.error))}</span></div>`;
    else {
      const refs = d.fields.filter((f) => isRef(f) && (this.prefs.audit || !AUDIT_FIELDS.has(f.name)));
      refs.sort((a, b) => this.linked(b) - this.linked(a) || a.name.localeCompare(b.name));
      body.innerHTML = `${refs
        .slice(0, NODE_FIELDS)
        .map(
          (f) => `<div class="sch-nf ${this.linked(f) ? "linked" : ""} ${isMD(f) ? "md" : ""}" title="${esc(`${f.label}\n${f.name} → ${f.referenceTo.join(", ")}`)}">
            <span class="sch-nf-name">${esc(f.name)}</span>
            <span class="sch-nf-to">${esc(f.referenceTo.length > 2 ? `${f.referenceTo.length} ${L("objetos", "objects")}` : f.referenceTo.join(", "))}</span>
          </div>`
        )
        .join("")}${refs.length > NODE_FIELDS ? `<div class="sch-nf more">+${refs.length - NODE_FIELDS} ${esc(L("relaciones más", "more relationships"))}</div>` : ""}${
        refs.length ? "" : `<div class="sch-nf more">${esc(L("Sin campos de relación", "No relationship fields"))}</div>`
      }<div class="sch-node-foot">${d.fields.length.toLocaleString(locale)} ${esc(L("campos", "fields"))}</div>`;
    }
    n.h = n.el.offsetHeight || n.h;
  }

  refreshBodies() {
    for (const name of this.nodes.keys()) this.renderNodeBody(name);
  }

  /**
   * Lee el describe de varios objetos (6 en paralelo). Cada lectura y el lote completo tienen un tope
   * de DESCRIBE_TIMEOUT: lo que no llegó a tiempo queda marcado como «sin respuesta» y, si la
   * respuesta llega después, la tarjeta se completa sola. El indicador de progreso siempre se oculta.
   */
  async loadDescribes(names, token = this.token) {
    const queue = [...new Set(names)].filter((n) => !this.describes.has(n));
    const total = queue.length;
    if (!total) return;
    let done = 0;
    let expired = false;
    const showProgress = total > 3;
    const progress = () => this.busy(L(`Leyendo objetos… ${done}/${total}`, `Reading objects… ${done}/${total}`));
    if (showProgress) progress();
    const timedOut = () => {
      const e = new Error(L("Salesforce no respondió a tiempo. Vuelve a intentarlo más tarde.", "Salesforce didn't respond in time. Try again later."));
      e.timeout = true;
      return e;
    };
    const late = (name, p) =>
      p.then(
        (d) => {
          if (!this.describes.get(name)?.error?.timeout) return;
          this.describes.set(name, d);
          this.renderNodeBody(name);
          this.renderEdges();
          if (this.panelObj === name && !this.form) this.renderPanel();
        },
        () => {}
      );
    const work = async () => {
      while (queue.length && !expired) {
        const name = queue.shift();
        const p = this.ctx.api.describe(name);
        let timer;
        try {
          const d = await Promise.race([p, new Promise((_, rej) => (timer = setTimeout(() => rej(timedOut()), DESCRIBE_TIMEOUT)))]);
          this.describes.set(name, d);
          if (expired && token === this.token) {
            // Llegó después del corte: se completa lo que estaba esperando.
            this.renderEdges();
            if (this.panelObj === name && !this.form) this.renderPanel();
          }
        } catch (e) {
          if (e.status === 401) {
            this.ctx.sessionExpired();
            throw e;
          }
          this.describes.set(name, { error: e });
          if (e.timeout) late(name, p);
        } finally {
          clearTimeout(timer);
        }
        done++;
        if (token !== this.token) continue;
        this.renderNodeBody(name);
        if (showProgress && !expired) progress();
      }
    };
    let deadline;
    try {
      await Promise.race([
        Promise.all(Array.from({ length: Math.min(6, total) }, work)).catch((e) => {
          if (!expired) throw e;
        }),
        new Promise((resolve) => (deadline = setTimeout(resolve, DESCRIBE_TIMEOUT))),
      ]);
    } finally {
      clearTimeout(deadline);
      // Corte: lo que quedó en cola o en vuelo se marca como sin respuesta y se deja el lienzo como está.
      const pending = [...new Set(names)].filter((n) => !this.describes.has(n));
      if (pending.length) {
        expired = true;
        queue.length = 0;
        pending.forEach((n) => {
          this.describes.set(n, { error: timedOut() });
          late(n, this.ctx.api.describe(n));
          if (token === this.token) this.renderNodeBody(n);
        });
        if (token === this.token)
          toast(L(`${pending.length} objetos no respondieron a tiempo`, `${pending.length} objects didn't respond in time`), "info", 3200);
      }
      if (showProgress && token === this.token) this.busy(null);
    }
  }

  viewCenter() {
    return { x: (this.availLeft + this.availWidth / 2 - this.view.x) / this.view.k, y: (this.el.canvas.clientHeight / 2 - this.view.y) / this.view.k };
  }

  /** Primer hueco libre cerca de un punto (en espiral). */
  freeSpot(cx, cy, h = 160) {
    const others = [...this.nodes.values()];
    for (let r = 0; r < 4000; r += 70) {
      const steps = r ? Math.ceil((2 * Math.PI * r) / 140) : 1;
      for (let s = 0; s < steps; s++) {
        const a = (s / steps) * 2 * Math.PI;
        const rect = { x: cx + r * Math.cos(a) - NODE_W / 2, y: cy + r * Math.sin(a) - h / 2, w: NODE_W, h };
        if (!others.some((o) => overlaps(rect, o))) return rect;
      }
    }
    return { x: cx - NODE_W / 2, y: cy - h / 2 };
  }

  async addObject(name, { near = null } = {}) {
    if (this.nodes.has(name)) return this.centerOn(name);
    const base = near && this.nodes.get(near);
    const spot = base ? this.freeSpot(base.x + base.w / 2, base.y + base.h / 2) : this.freeSpot(this.viewCenter().x, this.viewCenter().y);
    const n = this.addNodeEl(name, spot.x, spot.y);
    n.el.classList.add("new");
    this.afterNodesChanged();
    await this.loadDescribes([name]);
    this.refreshBodies();
    this.renderEdges();
    if (base) this.centerOn(name);
  }

  async addMany(names) {
    const add = [...new Set(names)].filter((n) => this.objects.has(n) && !this.nodes.has(n));
    if (!add.length) return;
    const c = this.viewCenter();
    add.forEach((n, i) => this.addNodeEl(n, c.x + (i % 4) * 280 - 560, c.y + Math.floor(i / 4) * 240));
    this.renderEmpty();
    this.renderSide();
    this.busy(L("Leyendo objetos…", "Reading objects…"));
    await this.loadDescribes(add);
    this.busy(null);
    this.refreshBodies();
    this.autoLayout({ animate: false });
    this.afterNodesChanged();
    this.fit(true);
  }

  async expand(name) {
    await this.loadDescribes([name]);
    const { parents, children, extra } = this.relatedOf(name, 12);
    const n = await this.addAround(name, parents, children);
    if (!n) return toast(L("Sus objetos relacionados ya están en el lienzo", "Its related objects are already on the canvas"), "info", 2200);
    if (this.panelObj === name && !this.form) this.renderPanelList();
    toast(
      extra
        ? L(`Se agregaron ${n} objetos. Hay ${extra} hijos más en la pestaña Relacionados.`, `Added ${n} objects. There are ${extra} more children in the Related tab.`)
        : L(`Se agregaron ${n} objetos`, `Added ${n} objects`),
      "success",
      2600
    );
  }

  removeNode(name) {
    const n = this.nodes.get(name);
    if (!n) return;
    n.el.remove();
    this.nodes.delete(name);
    if (this.selected === name) this.select(null);
    this.afterNodesChanged();
  }

  clearNodes() {
    this.nodes.forEach((n) => n.el.remove());
    this.nodes.clear();
    this.selected = null;
  }

  afterNodesChanged() {
    this.refreshBodies();
    this.renderEdges();
    this.renderSide();
    this.renderEmpty();
    this.renderHead();
    this.save();
  }

  // ───────────────────────────────────────── Aristas
  computeEdges() {
    const edges = [];
    for (const n of this.nodes.values()) {
      const d = this.describes.get(n.name);
      if (!d?.fields) continue;
      for (const f of d.fields) {
        if (!isRef(f) || (!this.prefs.audit && AUDIT_FIELDS.has(f.name))) continue;
        for (const t of f.referenceTo) if (this.nodes.has(t)) edges.push({ from: n.name, to: t, field: f.name, md: isMD(f) });
      }
    }
    return edges;
  }

  scheduleEdges() {
    if (this.edgeFrame) return;
    this.edgeFrame = requestAnimationFrame(() => {
      this.edgeFrame = null;
      this.renderEdges();
    });
  }

  renderEdges() {
    const edges = (this.edges = this.computeEdges());
    const pairKey = (e) => [e.from, e.to].sort().join("|");
    const total = new Map();
    edges.forEach((e) => total.set(pairKey(e), (total.get(pairKey(e)) || 0) + 1));
    const seen = new Map();
    const sel = this.selected;
    const related = new Set(sel ? [sel] : []);
    let paths = "";
    edges.forEach((e, idx) => {
      const k = pairKey(e);
      const i = seen.get(k) || 0;
      seen.set(k, i + 1);
      const a = this.nodes.get(e.from);
      const g = e.from === e.to ? selfLoop(a, i) : edgeGeometry(a, this.nodes.get(e.to), i - (total.get(k) - 1) / 2);
      const kind = e.md ? "md" : "lk";
      const on = sel && (e.from === sel || e.to === sel);
      if (on) related.add(e.from).add(e.to);
      paths += `<g class="sch-edge ${kind} ${sel ? (on ? "hl" : "dim") : ""}" data-edge="${idx}">
        <title>${esc(`${e.from}.${e.field} → ${e.to} (${e.md ? "Master-Detail" : "Lookup"})`)}</title>
        <path class="sch-edge-hit" d="${g.d}"/>
        <path class="sch-edge-line" d="${g.d}" marker-start="url(#sch-many-${kind})" marker-end="url(#sch-one-${kind})"/>
        ${this.prefs.labels ? `<text class="sch-edge-label" x="${g.mid.x}" y="${g.mid.y - 5}">${esc(e.field)}</text>` : ""}
      </g>`;
    });
    // El SVG cubre la caja de todas las tarjetas (con margen) para que el hover funcione en todo el dibujo.
    let minX = 0, minY = 0, maxX = 1, maxY = 1; // prettier-ignore
    if (this.nodes.size) {
      const list = [...this.nodes.values()];
      minX = Math.min(...list.map((n) => n.x)) - 200;
      minY = Math.min(...list.map((n) => n.y)) - 200;
      maxX = Math.max(...list.map((n) => n.x + n.w)) + 200;
      maxY = Math.max(...list.map((n) => n.y + n.h)) + 200;
    }
    const svg = this.el.edges;
    svg.setAttribute("viewBox", `${minX} ${minY} ${maxX - minX} ${maxY - minY}`);
    Object.assign(svg.style, { left: `${minX}px`, top: `${minY}px`, width: `${maxX - minX}px`, height: `${maxY - minY}px` });
    const marker = (id, cls, d) =>
      `<marker id="${id}" markerUnits="userSpaceOnUse" markerWidth="20" markerHeight="20" refX="0" refY="0" orient="auto" overflow="visible"><path class="sch-mk ${cls}" d="${d}"/></marker>`;
    svg.innerHTML = `<defs>
      ${marker("sch-many-lk", "lk", "M13,0 L0,-6 M13,0 L0,0 M13,0 L0,6")}
      ${marker("sch-many-md", "md", "M13,0 L0,-6 M13,0 L0,0 M13,0 L0,6")}
      ${marker("sch-one-lk", "lk", "M-9,-6 L-9,6")}
      ${marker("sch-one-md", "md", "M-9,-6 L-9,6 M-14,-6 L-14,6")}
    </defs>${paths}`;
    this.nodes.forEach((n, name) => {
      n.el.classList.toggle("selected", name === sel);
      n.el.classList.toggle("faded", !!sel && !related.has(name));
    });
    this.renderCounts();
  }

  // ───────────────────────────────────────── Vista: zoom, encuadre y auto-organización
  applyView() {
    const { x, y, k } = this.view;
    this.el.world.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
    this.el.canvas.style.backgroundSize = `${24 * k}px ${24 * k}px`;
    this.el.canvas.style.backgroundPosition = `${x}px ${y}px`;
    this.el.zpct.textContent = `${Math.round(k * 100)}%`;
  }

  glide() {
    this.el.world.classList.add("glide");
    clearTimeout(this.glideTimer);
    this.glideTimer = setTimeout(() => this.el.world.classList.remove("glide"), 420);
  }

  zoomAt(px, py, factor, animate = false) {
    const k = clamp(this.view.k * factor, 0.15, 2.5);
    const wx = (px - this.view.x) / this.view.k;
    const wy = (py - this.view.y) / this.view.k;
    this.view = { x: px - wx * k, y: py - wy * k, k };
    if (animate) this.glide();
    this.applyView();
    this.save();
  }

  fit(animate = false) {
    const list = [...this.nodes.values()];
    const cw = this.availWidth;
    const ch = this.el.canvas.clientHeight;
    if (!list.length || !cw) return;
    const minX = Math.min(...list.map((n) => n.x));
    const minY = Math.min(...list.map((n) => n.y));
    const bw = Math.max(...list.map((n) => n.x + n.w)) - minX;
    const bh = Math.max(...list.map((n) => n.y + n.h)) - minY;
    const k = clamp(Math.min((cw - 100) / bw, (ch - 120) / bh), 0.15, 1);
    this.view = { x: this.availLeft + (cw - bw * k) / 2 - minX * k, y: (ch - bh * k) / 2 - minY * k, k };
    if (animate) this.glide();
    this.applyView();
    this.save();
  }

  centerOn(name) {
    const n = this.nodes.get(name);
    if (!n) return;
    const k = Math.max(this.view.k, 0.7);
    this.view = { x: this.availLeft + this.availWidth / 2 - (n.x + n.w / 2) * k, y: this.el.canvas.clientHeight / 2 - (n.y + n.h / 2) * k, k };
    this.glide();
    this.applyView();
    n.el.classList.remove("pulse");
    void n.el.offsetWidth;
    n.el.classList.add("pulse");
    this.save();
  }

  /**
   * Distribución por niveles, como un diagrama de entidades: cada objeto queda una fila por debajo
   * de sus padres (los objetos a los que apuntan sus lookups). Dentro de cada fila se ordena por el
   * promedio de posición de sus vecinos para reducir cruces. Los objetos sin relaciones van al final.
   */
  autoLayout({ animate = true } = {}) {
    const list = [...this.nodes.values()];
    if (list.length < 2) return;
    const parents = new Map(list.map((n) => [n.name, new Set()]));
    const children = new Map(list.map((n) => [n.name, new Set()]));
    for (const e of this.edges) {
      if (e.from === e.to) continue;
      parents.get(e.from).add(e.to);
      children.get(e.to).add(e.from);
    }
    const rank = new Map();
    const visiting = new Set();
    const rankOf = (name) => {
      if (rank.has(name)) return rank.get(name);
      if (visiting.has(name)) return 0; // ciclo (A → B → A): se corta aquí
      visiting.add(name);
      let r = 0;
      for (const p of parents.get(name)) r = Math.max(r, rankOf(p) + 1);
      visiting.delete(name);
      rank.set(name, r);
      return r;
    };
    const isolated = list.filter((n) => !parents.get(n.name).size && !children.get(n.name).size).map((n) => n.name);
    const levels = [];
    list.forEach((n) => !isolated.includes(n.name) && (levels[rankOf(n.name)] ||= []).push(n.name));
    const rows = levels.filter(Boolean);
    // Orden inicial: los más conectados al centro; luego barycenter en varias pasadas.
    const degree = (n) => parents.get(n).size + children.get(n).size;
    rows.forEach((row) => row.sort((a, b) => degree(b) - degree(a) || a.localeCompare(b)));
    const posX = new Map();
    const index = () => rows.forEach((row) => row.forEach((n, i) => posX.set(n, i - (row.length - 1) / 2)));
    index();
    for (let pass = 0; pass < 6; pass++) {
      const order = pass % 2 ? [...rows].reverse() : rows;
      for (const row of order) {
        const bary = (n) => {
          const nb = [...parents.get(n), ...children.get(n)].filter((m) => posX.has(m));
          return nb.length ? nb.reduce((s, m) => s + posX.get(m), 0) / nb.length : posX.get(n);
        };
        const score = new Map(row.map((n) => [n, bary(n)]));
        row.sort((a, b) => score.get(a) - score.get(b));
        index();
      }
    }
    const MAX_PER_ROW = 7;
    const wrap = (row) => Array.from({ length: Math.ceil(row.length / MAX_PER_ROW) }, (_, i) => row.slice(i * MAX_PER_ROW, (i + 1) * MAX_PER_ROW));
    const placed = [...rows.flatMap(wrap), ...wrap(isolated)];
    const to = new Map();
    let y = 0;
    for (const row of placed) {
      const width = row.length * NODE_W + (row.length - 1) * 60;
      row.forEach((name, i) => to.set(name, { x: -width / 2 + i * (NODE_W + 60), y }));
      y += Math.max(...row.map((name) => this.nodes.get(name).h)) + 120;
    }
    if (!animate) {
      list.forEach((n) => {
        n.x = to.get(n.name).x;
        n.y = to.get(n.name).y;
        this.placeNode(n);
      });
      return this.renderEdges();
    }
    const from = new Map(list.map((n) => [n.name, { x: n.x, y: n.y }]));
    const start = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - start) / 520);
      const e = 1 - Math.pow(1 - p, 3);
      list.forEach((n) => {
        const a = from.get(n.name);
        const b = to.get(n.name);
        n.x = a.x + (b.x - a.x) * e;
        n.y = a.y + (b.y - a.y) * e;
        this.placeNode(n);
      });
      this.renderEdges();
      if (p < 1) requestAnimationFrame(step);
      else {
        this.fit(true);
        this.save();
      }
    };
    requestAnimationFrame(step);
  }

  // ───────────────────────────────────────── Encontrar relación entre dos objetos
  toggleFind(open = !this.findOpen) {
    this.findOpen = open;
    this.el.find.classList.toggle("hidden", !open);
    this.renderHead();
    if (!open) return;
    if (!this.el.find.firstChild || !this.findReady) {
      this.findReady = !!this.objects;
      this.renderFind();
    }
    const from = this.el.find.querySelector('[name="from"]');
    if (!from.value && this.selected) from.value = this.selected;
    (from.value ? this.el.find.querySelector('[name="to"]') : from).focus();
  }

  renderFind() {
    const list = [...(this.objects?.values() || [])]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((o) => `<option value="${esc(o.name)}">${esc(o.label)}</option>`)
      .join("");
    this.el.find.innerHTML = `<form class="sch-find-card" novalidate>
      <div class="sch-find-head">${icon("route")}<b>${esc(L("Encontrar relación", "Find relationship"))}</b>
        <button type="button" class="icon-btn" data-f="close" title="${esc(L("Cerrar", "Close"))}">${icon("x")}</button></div>
      <p class="sch-find-sub">${esc(
        L("Busca los caminos más cortos de lookups y master-detail entre dos objetos.", "Finds the shortest lookup and master-detail paths between two objects.")
      )}</p>
      <div class="sch-find-row">
        <input name="from" list="sch-find-objects" placeholder="${esc(L("Desde (ej. Case)", "From (e.g. Case)"))}" spellcheck="false" autocomplete="off">
        <button type="button" class="icon-btn" data-f="swap" title="${esc(L("Intercambiar", "Swap"))}">${icon("repeat")}</button>
        <input name="to" list="sch-find-objects" placeholder="${esc(L("Hasta (ej. Opportunity)", "To (e.g. Opportunity)"))}" spellcheck="false" autocomplete="off">
      </div>
      <datalist id="sch-find-objects">${list}</datalist>
      <div class="sch-find-row opts">
        <label class="field"><span>${esc(L("Saltos máx.", "Max hops"))}</span><select name="hops">${[2, 3, 4, 5]
          .map((n) => `<option value="${n}" ${n === 3 ? "selected" : ""}>${n}</option>`)
          .join("")}</select></label>
        <label class="ide-check plain" title="${esc([...HUBS, "Task", "Event", "ContentDocumentLink", "…"].join(", "))}"><input type="checkbox" name="hubs"><span>${esc(
          L("Pasar por User, Task, archivos…", "Go through User, Task, files…")
        )}</span></label>
        <button type="submit" class="primary-btn sm">${icon("search")}<span>${esc(L("Buscar", "Search"))}</span></button>
      </div>
      <div class="sch-find-res" data-fres></div>
    </form>`;
    const form = this.el.find.querySelector("form");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      this.runFind(form);
    });
    form.addEventListener("click", (e) => {
      const b = e.target.closest("[data-f]");
      if (!b) return;
      const act = b.dataset.f;
      if (act === "close") this.toggleFind(false);
      if (act === "swap") {
        const [a, c] = [form.from.value, form.to.value];
        form.from.value = c;
        form.to.value = a;
      }
      if (act === "add") this.addPath(this.foundPaths[Number(b.dataset.i)]);
      if (act === "add-all") this.addPath([...new Set(this.foundPaths.flat())]);
    });
    // Que el lienzo no se arrastre ni haga zoom al usar el formulario.
    ["pointerdown", "wheel"].forEach((t) => this.el.find.addEventListener(t, (e) => e.stopPropagation()));
  }

  /** Nombre de API a partir de lo escrito (nombre o etiqueta, sin distinguir mayúsculas). */
  resolveObject(text) {
    const t = text.trim().toLowerCase();
    if (!t || !this.objects) return null;
    for (const o of this.objects.values()) if (o.name.toLowerCase() === t) return o.name;
    for (const o of this.objects.values()) if (o.label.toLowerCase() === t) return o.name;
    return null;
  }

  /** Vecinos de un objeto ya leído: padres (sus lookups) e hijos (lookups que apuntan a él). */
  neighborsOf(name, allowHubs, keep = new Set()) {
    const d = this.describes.get(name);
    if (!d?.fields) return [];
    const ok = (o) => o !== name && this.objects.has(o) && (keep.has(o) || ((allowHubs || (!HUBS.has(o) && !GENERIC.has(o))) && !SKIP_CHILD.test(o)));
    const out = new Set();
    for (const f of d.fields) if (isRef(f) && !AUDIT_FIELDS.has(f.name) && f.referenceTo.length <= MAX_POLY) f.referenceTo.forEach((t) => ok(t) && out.add(t));
    for (const c of d.childRelationships || []) if (!c.deprecatedAndHidden && !AUDIT_FIELDS.has(c.field) && ok(c.childSObject)) out.add(c.childSObject);
    return [...out];
  }

  /**
   * BFS bidireccional sobre el grafo de relaciones, leyendo describes a medida que avanza.
   * Devuelve todos los caminos más cortos (hasta FIND_MAX_PATHS) como listas de objetos.
   */
  async findPaths(a, b, maxHops, allowHubs) {
    if (a === b) return [[a]];
    const mk = (root) => ({ dist: new Map([[root, 0]]), prev: new Map([[root, []]]), frontier: [root], depth: 0 });
    const A = mk(a);
    const B = mk(b);
    let read = 0;
    let hops = 0;
    while (hops < maxHops && A.frontier.length && B.frontier.length) {
      const side = A.frontier.length <= B.frontier.length ? A : B;
      const other = side === A ? B : A;
      if (read + side.frontier.length > FIND_MAX_DESCRIBES) throw Object.assign(new Error("limit"), { limit: true });
      await this.loadDescribes(side.frontier);
      read += side.frontier.length;
      const next = [];
      for (const n of side.frontier) {
        for (const m of this.neighborsOf(n, allowHubs, new Set([a, b]))) {
          if (!side.dist.has(m)) {
            side.dist.set(m, side.depth + 1);
            side.prev.set(m, [n]);
            next.push(m);
          } else if (side.dist.get(m) === side.depth + 1) side.prev.get(m).push(n);
        }
      }
      side.frontier = next;
      side.depth++;
      hops++;
      const meet = next.filter((m) => other.dist.has(m));
      if (meet.length) {
        const best = Math.min(...meet.map((m) => A.dist.get(m) + B.dist.get(m)));
        const paths = [];
        const walk = (s, node) => (node === (s === A ? a : b) ? [[node]] : s.prev.get(node).flatMap((p) => walk(s, p).map((path) => [...path, node])).slice(0, 40));
        for (const m of meet.filter((x) => A.dist.get(x) + B.dist.get(x) === best)) {
          for (const left of walk(A, m)) for (const right of walk(B, m)) paths.push([...left, ...right.reverse().slice(1)]);
          if (paths.length > 200) break;
        }
        const seen = new Set();
        return paths.filter((p) => !seen.has(p.join(">")) && seen.add(p.join(">"))).slice(0, FIND_MAX_PATHS);
      }
    }
    return [];
  }

  /** Campo que une dos objetos vecinos, para mostrarlo en el camino. */
  edgeLabel(x, y) {
    const dx = this.describes.get(x);
    const f = dx?.fields?.find((f) => isRef(f) && f.referenceTo.includes(y) && !AUDIT_FIELDS.has(f.name));
    if (f) return { field: f.name, dir: "up", md: isMD(f) };
    const c = dx?.childRelationships?.find((c) => c.childSObject === y && !AUDIT_FIELDS.has(c.field));
    return c ? { field: c.field, dir: "down", md: !!c.cascadeDelete } : { field: "", dir: "up", md: false };
  }

  async runFind(form) {
    const box = form.querySelector("[data-fres]");
    const a = this.resolveObject(form.from.value);
    const b = this.resolveObject(form.to.value);
    if (!a || !b) {
      box.innerHTML = `<div class="sch-find-msg err">${esc(L("Elige dos objetos de la lista.", "Pick two objects from the list."))}</div>`;
      return (a ? form.to : form.from).focus();
    }
    form.from.value = a;
    form.to.value = b;
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    box.innerHTML = `<div class="sch-find-msg"><span class="spinner"></span>${esc(L("Buscando caminos…", "Searching for paths…"))}</div>`;
    try {
      this.foundPaths = await this.findPaths(a, b, Number(form.hops.value), form.hubs.checked);
    } catch (e) {
      this.foundPaths = [];
      if (e.status === 401) return;
      box.innerHTML = `<div class="sch-find-msg err">${esc(
        e.limit
          ? L("La búsqueda se volvió demasiado grande. Baja los saltos o desmarca «Pasar por User…».", "The search grew too large. Lower the hops or untick “Go through User…”.")
          : friendlyError(e)
      )}</div>`;
      return;
    } finally {
      btn.disabled = false;
    }
    const paths = this.foundPaths;
    if (!paths.length) {
      box.innerHTML = `<div class="sch-find-msg">${esc(
        L(`No hay un camino de hasta ${form.hops.value} saltos entre ${a} y ${b}.`, `There's no path of up to ${form.hops.value} hops between ${a} and ${b}.`)
      )}</div>`;
      return;
    }
    const between = new Set(paths.flatMap((p) => p.slice(1, -1)));
    box.innerHTML = `<div class="sch-find-sum"><span>${esc(
      L(
        `${paths.length} ${paths.length === 1 ? "camino" : "caminos"} de ${paths[0].length - 1} ${paths[0].length === 2 ? "salto" : "saltos"}`,
        `${paths.length} ${paths.length === 1 ? "path" : "paths"} of ${paths[0].length - 1} ${paths[0].length === 2 ? "hop" : "hops"}`
      )
    )}</span>${
      paths.length > 1 ? `<button type="button" class="ghost-btn sm" data-f="add-all">${icon("plus")}<span>${esc(L(`Agregar todos (${between.size + 2})`, `Add all (${between.size + 2})`))}</span></button>` : ""
    }</div>${paths
      .map(
        (p, i) => `<div class="sch-path">
          <div class="sch-path-steps">${p
            .map((o, j) => {
              const step = `<span class="sch-path-obj ${this.nodes.has(o) ? "on" : ""}" title="${esc(this.meta(o).label)}">${esc(o)}</span>`;
              if (!j) return step;
              const e = this.edgeLabel(p[j - 1], o);
              return `<span class="sch-path-edge ${e.md ? "md" : ""}" title="${esc(e.dir === "up" ? `${p[j - 1]}.${e.field} → ${o}` : `${o}.${e.field} → ${p[j - 1]}`)}">${
                e.dir === "up" ? "" : "←"
              }${esc(e.field)}${e.dir === "up" ? "→" : ""}</span>${step}`;
            })
            .join("")}</div>
          <button type="button" class="ghost-btn sm" data-f="add" data-i="${i}">${icon("plus")}<span>${esc(L("Agregar", "Add"))}</span></button>
        </div>`
      )
      .join("")}`;
  }

  /** Agrega los objetos de un camino: los que faltan van en línea entre los extremos (o al centro de la vista). */
  async addPath(objs) {
    if (!objs?.length) return;
    const add = objs.filter((o) => this.objects.has(o) && !this.nodes.has(o));
    if (add.length) {
      const first = this.nodes.get(objs[0]);
      const last = this.nodes.get(objs[objs.length - 1]);
      const c = this.viewCenter();
      const from = first ? { x: first.x, y: first.y } : last ? { x: last.x - (objs.length - 1) * 300, y: last.y } : { x: c.x - ((objs.length - 1) * 300) / 2, y: c.y };
      const to = last && first ? { x: last.x, y: last.y } : { x: from.x + (objs.length - 1) * 300, y: from.y };
      objs.forEach((o, i) => {
        if (this.nodes.has(o)) return;
        const t = objs.length > 1 ? i / (objs.length - 1) : 0;
        const n = this.addNodeEl(o, from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t + (i % 2 ? 60 : 0));
        n.el.classList.add("new");
      });
      this.renderSide();
      this.renderEmpty();
      await this.loadDescribes(add);
      this.refreshBodies();
      resolveOverlaps([...this.nodes.values()], new Set(add));
      this.nodes.forEach((n) => this.placeNode(n));
      this.afterNodesChanged();
      this.fit(true);
    }
    toast(add.length ? L(`Se agregaron ${add.length} objetos`, `Added ${add.length} objects`) : L("Ya están todos en el lienzo", "They're all on the canvas already"), add.length ? "success" : "info", 2200);
    const form = this.el.find.querySelector("form");
    form?.querySelectorAll(".sch-path-obj").forEach((el) => el.classList.toggle("on", this.nodes.has(el.textContent)));
  }

  // ───────────────────────────────────────── Encabezado, lista lateral y estados
  renderHead() {
    const n = this.nodes.size;
    const rel = this.focus;
    this.el.head.innerHTML = `
      <button class="icon-btn sch-side-toggle ${this.prefs.side ? "on" : ""}" data-h="side" title="${esc(L("Mostrar u ocultar la lista de objetos", "Show or hide the object list"))}">${icon("list")}</button>
      <div class="rh-ico" style="--c:#0ea5e9">${icon(rel ? "share" : "network")}</div>
      <div class="dh-title">
        <h3>${esc(rel ? L(`Relaciones de ${rel}`, `${rel} relationships`) : "Schema Builder")}</h3>
        <p data-sub></p>
      </div>
      <div class="ide-actions sch-actions">
        <button class="ghost-btn ${this.prefs.audit ? "on" : ""}" data-h="audit" title="${esc(L("Mostrar CreatedBy / LastModifiedBy", "Show CreatedBy / LastModifiedBy"))}">${icon("history")}<span>${esc(
          L("Auditoría", "Audit")
        )}</span></button>
        <button class="ghost-btn ${this.prefs.labels ? "on" : ""}" data-h="labels" title="${esc(L("Nombre del campo sobre cada relación", "Field name on each relationship"))}">${icon("tag")}<span>${esc(
          L("Etiquetas", "Labels")
        )}</span></button>
        <button class="ghost-btn ${this.findOpen ? "on" : ""}" data-h="find" title="${esc(
          L("Buscar cómo se conectan dos objetos y agregar los que hay entre medio", "Find how two objects connect and add the ones in between")
        )}">${icon("route")}<span>${esc(L("Encontrar relación", "Find relationship"))}</span></button>
        <button class="ghost-btn" data-h="layout" ${n < 2 ? "disabled" : ""}>${icon("wand")}<span>${esc(L("Auto-organizar", "Auto-arrange"))}</span></button>
        ${
          rel
            ? `<button class="ghost-btn" data-h="reset" title="${esc(L("Volver a la distribución inicial", "Back to the initial layout"))}">${icon("undo")}<span>${esc(L("Restablecer", "Reset"))}</span></button>`
            : ""
        }
        <button class="ghost-btn" data-h="clear" ${n ? "" : "disabled"} title="${esc(L("Quitar todos los objetos del lienzo", "Remove every object from the canvas"))}">${icon("eraser")}<span>${esc(
          L("Limpiar", "Clear")
        )}</span></button>
        <button class="icon-btn" data-h="close" title="${esc(L("Cerrar (Esc)", "Close (Esc)"))}">${icon("x")}</button>
      </div>`;
    this.renderCounts();
  }

  renderCounts() {
    const sub = this.el.head.querySelector("[data-sub]");
    if (!sub) return;
    const n = this.nodes.size;
    const e = this.edges.length;
    sub.textContent = [
      `${n} ${n === 1 ? L("objeto", "object") : L("objetos", "objects")}`,
      `${e} ${e === 1 ? L("relación", "relationship") : L("relaciones", "relationships")}`,
      this.overflow ? L(`${this.overflow} hijos más en la pestaña Relacionados`, `${this.overflow} more children in the Related tab`) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }

  renderSide() {
    const list = this.el.sideList;
    if (!this.objects) {
      list.innerHTML = `<div class="ide-tree-msg"><span class="spinner"></span>${esc(L("Cargando objetos…", "Loading objects…"))}</div>`;
      return;
    }
    const q = this.el.sideSearch.value.trim();
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    const items = [...this.objects.values()]
      .filter((o) =>
        this.sideFilter === "custom" ? o.custom : this.sideFilter === "standard" ? !o.custom : this.sideFilter === "canvas" ? this.nodes.has(o.name) : true
      )
      .filter((o) => !tokens.length || tokens.every((t) => `${o.label} ${o.name}`.toLowerCase().includes(t)))
      .sort((a, b) => a.label.localeCompare(b.label));
    this.el.sideCount.textContent = items.length.toLocaleString(locale);
    list.innerHTML = items.length
      ? items
          .map((o) => {
            const on = this.nodes.has(o.name);
            return `<button type="button" class="sch-obj ${on ? "on" : ""}" data-obj="${esc(o.name)}" title="${esc(
              on ? L(`${o.name}: en el lienzo (click para ubicarlo)`, `${o.name}: on the canvas (click to locate it)`) : L(`Agregar ${o.name} al lienzo`, `Add ${o.name} to the canvas`)
            )}">
              <span class="sch-obj-check" data-toggle title="${esc(on ? L("Quitar del lienzo", "Remove from canvas") : L("Agregar", "Add"))}">${icon(on ? "check" : "plus")}</span>
              <span class="sch-obj-text"><b>${highlight(o.label, q)}</b><span>${highlight(o.name, q)}</span></span>
              ${o.custom ? '<span class="sch-obj-tag">C</span>' : ""}
            </button>`;
          })
          .join("")
      : `<div class="ide-tree-msg">${esc(L("Ningún objeto coincide", "No object matches"))}</div>`;
  }

  renderEmpty() {
    const show = !this.nodes.size && !this.loadingScene;
    this.el.empty.classList.toggle("hidden", !show);
    if (!show) return;
    this.el.empty.innerHTML = this.describes.get(this.focus)?.error
      ? `<div class="sch-empty-card"><div class="sch-empty-ico">${icon("alert")}</div><h3>${esc(
          L(`No se pudo leer ${this.focus}`, `Could not read ${this.focus}`)
        )}</h3><p>${esc(L("Tu usuario no tiene acceso a este objeto o no admite describe.", "Your user has no access to this object or it doesn't support describe."))}</p></div>`
      : `<div class="sch-empty-card">
          <div class="sch-empty-ico">${icon("network")}</div>
          <h3>${esc(L("Arma tu diagrama", "Build your diagram"))}</h3>
          <p>${esc(L("Agrega objetos desde la lista de la izquierda, o empieza con un conjunto:", "Add objects from the list on the left, or start with a set:"))}</p>
          <div class="sch-presets">
            ${
              this.focus
                ? `<button type="button" class="ghost-btn" data-preset="reset">${icon("undo")}<span>${esc(L(`Relaciones de ${this.focus}`, `${this.focus} relationships`))}</span></button>`
                : ""
            }
            ${Object.entries(PRESETS)
              .map(([k, p]) => `<button type="button" class="ghost-btn" data-preset="${k}">${icon("layers")}<span>${esc(p.label)}</span></button>`)
              .join("")}
            <button type="button" class="ghost-btn" data-preset="custom">${icon("box")}<span>${esc(L("Mis objetos custom", "My custom objects"))}</span></button>
          </div>
        </div>`;
  }

  /** Indicador de progreso sobre el lienzo. Si nada lo actualiza en BUSY_TIMEOUT se oculta solo. */
  busy(text) {
    clearTimeout(this.busyTimer);
    this.el.busy.classList.toggle("hidden", !text);
    if (!text) return;
    this.el.busy.innerHTML = `<span class="spinner"></span>${esc(text)}`;
    this.busyTimer = setTimeout(() => this.busy(null), BUSY_TIMEOUT);
  }

  // ───────────────────────────────────────── Selección y panel de campos
  select(name, { field = null } = {}) {
    const next = name && this.nodes.has(name) ? name : null;
    const changed = next !== this.selected;
    this.selected = next;
    this.renderEdges();
    if (!next) return this.closePanel();
    if (changed || this.panelObj !== next) {
      this.panelQ = "";
      this.form = null;
    }
    if (field) this.panelTab = "fields";
    this.openPanel(next, { field });
  }

  openPanel(name, { field } = {}) {
    const wasOpen = !!this.panelObj;
    this.panelObj = name;
    this.el.panel.classList.add("open");
    this.el.main.classList.add("panel-open");
    this.renderPanel({ field });
    if (!this.describes.has(name)) this.loadDescribes([name]).then(() => this.panelObj === name && this.renderPanel({ field }));
    // Si la tarjeta queda tapada por el panel, se desplaza la vista.
    const n = this.nodes.get(name);
    if (!wasOpen && n) {
      const left = this.availLeft;
      const right = left + this.availWidth;
      const x0 = n.x * this.view.k + this.view.x;
      const x1 = (n.x + n.w) * this.view.k + this.view.x;
      const shift = this.narrow ? (x0 < left + 20 ? left + 40 - x0 : 0) : x1 > right - 20 ? right - 60 - x1 : 0;
      if (shift) {
        this.view.x += shift;
        this.glide();
        this.applyView();
      }
    }
  }

  closePanel() {
    if (this.form?.busy) return;
    this.panelObj = null;
    this.form = null;
    this.el.panel.classList.remove("open");
    this.el.main.classList.remove("panel-open");
  }

  renderPanel({ field = null } = {}) {
    const name = this.panelObj;
    if (!name) return;
    const meta = this.meta(name);
    const d = this.describes.get(name);
    const head = `
      <div class="sch-p-head">
        <button class="icon-btn sch-p-back" data-p="close" title="${esc(L("Volver a la lista de objetos", "Back to the object list"))}">${icon("arrow-left")}</button>
        <span class="sch-node-ico ${meta.custom ? "custom" : ""}">${icon("box")}</span>
        <div class="dh-title"><h3>${esc(meta.label)}</h3><p>${esc(name)}${meta.prefix ? ` · ${esc(meta.prefix)}` : ""}${meta.custom ? " · Custom" : ""}</p></div>
        <button class="icon-btn sch-p-close" data-p="close" title="${esc(L("Cerrar panel (Esc)", "Close panel (Esc)"))}">${icon("x")}</button>
      </div>
      <div class="sch-p-actions">
        ${meta.url ? `<a class="ghost-btn" data-sf href="${esc(this.ctx.url(meta.url))}" title="${esc(L("Abrir en Setup", "Open in Setup"))}">${icon("external")}<span>${esc(L("Abrir en Setup", "Open in Setup"))}</span></a>` : ""}
        ${meta.queryable ? `<button class="ghost-btn" data-p="data" title="${esc(L("Ver registros", "View records"))}">${icon("database")}<span>${esc(L("Ver registros", "View records"))}</span></button>` : ""}
        <button class="ghost-btn" data-p="expand" title="${esc(L("Agregar sus relacionados más cercanos al lienzo", "Add its closest related objects to the canvas"))}">${icon("share")}<span>${esc(L("Agregar relacionados", "Add related"))}</span></button>
      </div>`;
    if (!d) return (this.el.panel.innerHTML = `${head}<div class="ide-tree-msg sch-p-msg"><span class="spinner"></span>${esc(L("Leyendo campos…", "Reading fields…"))}</div>`);
    if (d.error) return (this.el.panel.innerHTML = `${head}<div class="sch-p-list"><div class="empty error"><div class="e-ico">${icon("alert")}</div><p>${esc(friendlyError(d.error))}</p></div></div>`);
    if (this.form) return (this.el.panel.innerHTML = head + this.formHtml(meta, d));
    const rels = this.relatedGroups(name, d);
    this.el.panel.innerHTML = `${head}
      <div class="sch-tabs">
        <button type="button" class="sch-tab ${this.panelTab === "fields" ? "on" : ""}" data-tab="fields">${esc(L("Campos", "Fields"))}<b>${d.fields.length}</b></button>
        <button type="button" class="sch-tab ${this.panelTab === "rels" ? "on" : ""}" data-tab="rels">${esc(L("Relacionados", "Related"))}<b>${rels.parents.length + rels.children.length}</b></button>
      </div>
      <div class="sch-p-tools">
        <label class="sch-search">${icon("search")}<input type="text" data-p-search value="${esc(this.panelQ)}" placeholder="${esc(
          this.panelTab === "fields" ? L("Buscar campo o tipo…", "Search field or type…") : L("Buscar objeto o campo…", "Search object or field…")
        )}" spellcheck="false" autocomplete="off"></label>
        ${
          this.panelTab === "fields" && d.createable !== undefined
            ? `<button class="primary-btn sm" data-p="new-field" ${meta.custom || d.custom || d.layoutable ? "" : "disabled"}>${icon("plus")}<span>${esc(L("Nuevo campo", "New field"))}</span></button>`
            : ""
        }
      </div>
      ${
        this.panelTab === "rels"
          ? `<div class="sch-side-filter sch-rfilter">${[
              ["all", L("Todos", "All")],
              ["parents", L("Padres", "Parents")],
              ["children", L("Hijos", "Children")],
            ]
              .map(([k, l]) => `<button type="button" class="sch-chipf ${this.relFilter === k ? "on" : ""}" data-rfilter="${k}">${esc(l)}</button>`)
              .join("")}</div>`
          : ""
      }
      <div class="sch-p-list" data-p-list></div>`;
    this.renderPanelList();
    if (field) {
      const row = this.el.panel.querySelector(`[data-f="${CSS.escape(field)}"]`);
      if (row) {
        row.scrollIntoView({ block: "center" });
        row.classList.add("flash");
      }
    }
  }

  relationsOf(d) {
    const parents = d.fields.filter((f) => isRef(f) && (this.prefs.audit || !AUDIT_FIELDS.has(f.name)));
    const children = (d.childRelationships || []).filter(
      (c) => !c.deprecatedAndHidden && (this.prefs.audit || !AUDIT_FIELDS.has(c.field)) && this.objects?.has(c.childSObject) && !SKIP_CHILD.test(c.childSObject)
    );
    return { parents, children };
  }

  chip(o) {
    const on = this.nodes.has(o);
    const known = on || this.objects?.has(o);
    return `<button type="button" class="sch-chip ${on ? "on" : ""}" data-add="${esc(o)}" ${known ? "" : "disabled"} title="${esc(
      on ? L("Ubicar en el lienzo", "Locate on canvas") : L("Agregar al lienzo", "Add to canvas")
    )}">${icon(on ? "target" : "plus")}${esc(o)}</button>`;
  }

  renderPanelList() {
    const box = this.el.panel.querySelector("[data-p-list]");
    const d = this.describes.get(this.panelObj);
    if (!box || !d?.fields) return;
    const q = this.panelQ.trim();
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    const match = (...vals) => !tokens.length || tokens.every((t) => vals.some((v) => String(v || "").toLowerCase().includes(t)));
    const none = `<div class="sch-none">${esc(L("Nada coincide", "Nothing matches"))}</div>`;
    if (this.panelTab === "fields") {
      const rank = (f) => (f.type === "id" ? 0 : f.nameField ? 1 : 2);
      const fields = [...d.fields].sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label)).filter((f) => match(f.label, f.name, fieldType(f)));
      box.innerHTML = fields.length
        ? fields
            .map((f) => {
              const required = !f.nillable && f.createable && f.type !== "boolean" && !f.defaultedOnCreate;
              const flags = [
                required ? `<span class="sch-flag req" title="${esc(L("Obligatorio", "Required"))}">${esc(L("Oblig.", "Req."))}</span>` : "",
                f.unique ? '<span class="sch-flag">Unique</span>' : "",
                f.externalId ? '<span class="sch-flag">Ext ID</span>' : "",
                f.custom ? '<span class="sch-flag custom">Custom</span>' : "",
              ].join("");
              const targets = isRef(f)
                ? `<div class="sch-f-refs">${f.referenceTo.slice(0, 6).map((t) => this.chip(t)).join("")}${f.referenceTo.length > 6 ? `<span class="sch-more">+${f.referenceTo.length - 6}</span>` : ""}</div>`
                : "";
              return `<div class="sch-f ${f.custom ? "custom" : ""}" data-f="${esc(f.name)}">
                <div class="sch-f-main">
                  <b>${highlight(f.label, q)}</b>
                  <span class="sch-f-api">${highlight(f.name, q)}<button type="button" class="sch-copy" data-copy="${esc(f.name)}" title="${esc(L("Copiar nombre de API", "Copy API name"))}">${icon("copy")}</button></span>
                  ${targets}
                </div>
                <div class="sch-f-side"><span class="sch-type ${isRef(f) ? "ref" : ""}" title="${esc(fieldType(f))}">${highlight(fieldType(f), q)}</span>${flags ? `<span class="sch-flags">${flags}</span>` : ""}</div>
              </div>`;
            })
            .join("")
        : none;
      return;
    }
    const { parents, children } = this.relatedGroups(this.panelObj, d);
    const filt = (list) => list.filter((g) => match(g.obj, g.label, ...g.fields));
    const ps = this.relFilter === "children" ? [] : filt(parents);
    const cs = this.relFilter === "parents" ? [] : filt(children);
    const section = (kind, title, list) => {
      const addable = list.filter((g) => g.known && !this.nodes.has(g.obj)).length;
      return `<div class="sch-sec sch-rsec"><span>${esc(title)}</span><b>${list.length}</b>${
        addable ? `<button type="button" class="sch-addall" data-addall="${kind}" title="${esc(L("Agregar al lienzo los que faltan", "Add the missing ones to the canvas"))}">${icon("plus")}${esc(L(`Agregar ${addable}`, `Add ${addable}`))}</button>` : ""
      }</div>${list.length ? list.map((g) => this.relRow(g, q)).join("") : none}`;
    };
    box.innerHTML = [
      this.relFilter !== "children" ? section("parents", L("Padres · a los que apunta", "Parents · it points to"), ps) : "",
      this.relFilter !== "parents" ? section("children", L("Hijos · apuntan a este objeto", "Children · point to it"), cs) : "",
    ].join("");
  }

  /** Objetos relacionados agrupados por objeto (no por campo), con los campos que los conectan. */
  relatedGroups(name, d) {
    const { parents, children } = this.relationsOf(d);
    const group = (map, obj, field, extra) => {
      if (obj === name) return;
      const g = map.get(obj) || { obj, label: this.meta(obj).label, custom: this.meta(obj).custom, known: !!this.objects?.has(obj), fields: [], md: false, poly: true };
      g.fields.push(field);
      g.md ||= extra.md;
      g.poly &&= extra.poly;
      map.set(obj, g);
    };
    const pm = new Map();
    parents.forEach((f) => f.referenceTo.forEach((t) => group(pm, t, f.name, { md: isMD(f), poly: f.referenceTo.length > MAX_POLY })));
    const cm = new Map();
    children.forEach((c) => group(cm, c.childSObject, c.field, { md: !!c.cascadeDelete, poly: false }));
    // Primero los directos (no polimórficos masivos), después custom, después por etiqueta.
    const sort = (list) => list.sort((a, b) => a.poly - b.poly || b.known - a.known || b.custom - a.custom || a.label.localeCompare(b.label));
    return { parents: sort([...pm.values()]), children: sort([...cm.values()]) };
  }

  relRow(g, q) {
    const on = this.nodes.has(g.obj);
    const tip = !g.known
      ? L(`${g.obj}: no está disponible en esta org`, `${g.obj}: not available in this org`)
      : on
        ? L(`${g.obj}: en el lienzo (click para ubicarlo)`, `${g.obj}: on the canvas (click to locate it)`)
        : L(`Agregar ${g.obj} al lienzo`, `Add ${g.obj} to the canvas`);
    const via = g.fields.length > 2 ? `${g.fields.slice(0, 2).join(", ")} +${g.fields.length - 2}` : g.fields.join(", ");
    return `<button type="button" class="sch-obj sch-robj ${on ? "on" : ""}" data-robj="${esc(g.obj)}" ${g.known ? "" : "disabled"} title="${esc(`${tip}\n${g.fields.join(", ")}`)}">
      <span class="sch-obj-check" data-rtoggle>${icon(on ? "check" : "plus")}</span>
      <span class="sch-obj-text"><b>${highlight(g.label, q)}</b><span>${highlight(g.obj, q)} · ${highlight(via, q)}</span></span>
      ${g.md ? '<span class="sch-obj-tag md" title="Master-Detail">M-D</span>' : ""}${g.custom ? '<span class="sch-obj-tag">C</span>' : ""}
    </button>`;
  }

  /** Agrega objetos alrededor de otro: padres arriba, hijos abajo. Devuelve cuántos agregó. */
  async addAround(name, parents, children) {
    const c = this.nodes.get(name);
    const add = [...parents, ...children].filter((o) => this.objects.has(o) && !this.nodes.has(o));
    if (!c || !add.length) return 0;
    const place = (list, y) =>
      list.forEach((o, i) => {
        const n = this.addNodeEl(o, c.x + c.w / 2 - (Math.min(list.length, 5) * 290) / 2 + (i % 5) * 290, y + Math.floor(i / 5) * 230 * Math.sign(y - c.y || 1));
        n.el.classList.add("new");
      });
    place(parents.filter((o) => add.includes(o)), c.y - 300);
    place(children.filter((o) => add.includes(o)), c.y + c.h + 120);
    this.renderSide();
    await this.loadDescribes(add);
    this.refreshBodies();
    resolveOverlaps([...this.nodes.values()], new Set(add));
    this.nodes.forEach((n) => this.placeNode(n));
    this.afterNodesChanged();
    this.fit(true);
    return add.length;
  }

  async addAllRelated(kind) {
    const name = this.panelObj;
    const d = this.describes.get(name);
    if (!d?.fields) return;
    const groups = this.relatedGroups(name, d)[kind];
    const q = this.panelQ.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = groups
      .filter((g) => g.known && !this.nodes.has(g.obj))
      .filter((g) => !q.length || q.every((t) => [g.obj, g.label, ...g.fields].some((v) => v.toLowerCase().includes(t))))
      .map((g) => g.obj);
    if (list.length > 30 && !confirm(L(`¿Agregar ${list.length} objetos al lienzo?`, `Add ${list.length} objects to the canvas?`))) return;
    const n = await this.addAround(name, kind === "parents" ? list : [], kind === "children" ? list : []);
    if (n) toast(L(`Se agregaron ${n} objetos`, `Added ${n} objects`), "success", 2200);
    if (this.panelObj === name && !this.form) this.renderPanelList();
  }

  onPanelClick(e) {
    const tab = e.target.closest("[data-tab]");
    if (tab) {
      this.panelTab = tab.dataset.tab;
      this.panelQ = "";
      return this.renderPanel();
    }
    const rf = e.target.closest("[data-rfilter]");
    if (rf) {
      this.relFilter = rf.dataset.rfilter;
      this.el.panel.querySelectorAll("[data-rfilter]").forEach((x) => x.classList.toggle("on", x === rf));
      return this.renderPanelList();
    }
    const all = e.target.closest("[data-addall]");
    if (all) return this.addAllRelated(all.dataset.addall);
    const robj = e.target.closest("[data-robj]");
    if (robj) {
      if (robj.disabled) return;
      const o = robj.dataset.robj;
      if (this.nodes.has(o)) {
        if (!e.target.closest("[data-rtoggle]")) return this.centerOn(o);
        this.removeNode(o);
        return this.renderPanelList();
      }
      return this.addObject(o, { near: this.panelObj }).then(() => this.panelObj && !this.form && this.renderPanelList());
    }
    const add = e.target.closest("[data-add]");
    if (add) {
      const o = add.dataset.add;
      if (this.nodes.has(o)) return this.centerOn(o);
      return this.addObject(o, { near: this.panelObj }).then(() => this.panelObj && !this.form && this.renderPanelList());
    }
    const copy = e.target.closest("[data-copy]");
    if (copy) return copyText(copy.dataset.copy);
    const b = e.target.closest("[data-p]");
    if (!b || b.disabled) return;
    const act = b.dataset.p;
    if (act === "close") this.select(null);
    if (act === "expand") this.expand(this.panelObj);
    if (act === "data") {
      const name = this.panelObj;
      this.close();
      this.ctx.goToData(name);
    }
    if (act === "new-field") {
      this.form = { type: "Text", label: "", name: "", nameTouched: false, length: 255, visibleLines: 5, digits: 16, decimals: 2, required: false, fls: true, values: "" };
      this.renderPanel();
      this.el.panel.querySelector('[name="label"]')?.focus();
    }
    if (act === "cancel-form" && !this.form?.busy) {
      this.form = null;
      this.renderPanel();
    }
  }

  // ───────────────────────────────────────── Crear campo
  formHtml(meta, d) {
    const s = this.form;
    const t = s.type;
    const num = (name, label, value, min, max) =>
      `<label class="ide-fld"><span>${esc(label)}</span><input type="number" name="${name}" value="${esc(value)}" min="${min}" max="${max}"></label>`;
    const check = (name, label, on, extra = "") => `<label class="ide-check plain"><input type="checkbox" name="${name}" ${on ? "checked" : ""} ${extra}><span>${esc(label)}</span></label>`;
    const specific = {
      Text: `<div class="sch-row2">${num("length", L("Longitud", "Length"), s.length, 1, 255)}</div>
        <div class="sch-checks">${check("unique", L("Único", "Unique"), s.unique)}${check("externalId", "External ID", s.externalId)}</div>`,
      LongTextArea: `<div class="sch-row2">${num("length", L("Longitud", "Length"), s.length > 255 ? s.length : 32768, 256, 131072)}${num(
        "visibleLines",
        L("Líneas visibles", "Visible lines"),
        s.visibleLines,
        2,
        50
      )}</div>`,
      Number: `<div class="sch-row2">${num("digits", L("Dígitos enteros", "Integer digits"), s.digits, 1, 18)}${num("decimals", L("Decimales", "Decimal places"), s.decimals, 0, 17)}</div>`,
      Checkbox: `<div class="sch-checks">${check("defaultChecked", L("Marcado por defecto", "Checked by default"), s.defaultChecked)}</div>`,
      Picklist: `<label class="ide-fld"><span>${esc(L("Valores", "Values"))} <em>${esc(L("(uno por línea)", "(one per line)"))}</em></span><textarea name="values" rows="5" placeholder="${esc(
        L("Nuevo\nEn curso\nCerrado", "New\nIn progress\nClosed")
      )}">${esc(s.values || "")}</textarea></label>`,
      Lookup: `<label class="ide-fld"><span>${esc(L("Objeto relacionado", "Related object"))}</span><input name="referenceTo" list="sch-objects" value="${esc(
        s.referenceTo || ""
      )}" placeholder="Account" spellcheck="false" autocomplete="off"><datalist id="sch-objects">${[...this.objects.keys()]
        .sort()
        .map((o) => `<option value="${esc(o)}"></option>`)
        .join("")}</datalist></label>
        <div class="sch-row2">
          <label class="ide-fld"><span>${esc(L("Nombre de la relación hija", "Child relationship name"))}</span><input name="relationshipName" value="${esc(s.relationshipName || "")}" placeholder="${esc(
            L("automático", "automatic")
          )}" spellcheck="false" autocomplete="off"></label>
          <label class="ide-fld"><span>${esc(L("Etiqueta de la lista relacionada", "Related list label"))}</span><input name="relationshipLabel" value="${esc(s.relationshipLabel || "")}" placeholder="${esc(
            meta.plural || meta.label
          )}" autocomplete="off"></label>
        </div>`,
    };
    specific.Currency = specific.Number;
    specific.Percent = specific.Number;
    const canReq = CAN_REQUIRE.has(t);
    const prod = this.ctx.orgKindKey === "prod";
    return `<form class="sch-form" novalidate>
      <div class="sch-form-head">
        <button type="button" class="icon-btn" data-p="cancel-form" title="${esc(L("Volver a los campos", "Back to fields"))}">${icon("arrow-left")}</button>
        <div><h4>${esc(L("Nuevo campo", "New field"))}</h4><p>${esc(L(`en ${meta.label} (${this.panelObj})`, `on ${meta.label} (${this.panelObj})`))}</p></div>
      </div>
      <label class="ide-fld"><span>${esc(L("Tipo de dato", "Data type"))}</span><select name="type">${FIELD_TYPES.map(
        (k) => `<option value="${k}" ${k === t ? "selected" : ""}>${esc(TYPE_LABEL[k])}</option>`
      ).join("")}</select></label>
      <label class="ide-fld"><span>${esc(L("Etiqueta", "Label"))}</span><input name="label" value="${esc(s.label)}" maxlength="40" autocomplete="off" placeholder="${esc(
        L("Fecha de renovación", "Renewal date")
      )}"></label>
      <label class="ide-fld"><span>${esc(L("Nombre de API", "API name"))}</span><div class="sch-suffix"><input name="name" value="${esc(s.name)}" maxlength="40" spellcheck="false" autocomplete="off"><span>__c</span></div></label>
      ${specific[t] || ""}
      ${canReq ? `<div class="sch-checks">${check("required", L("Obligatorio", "Required"), s.required)}</div>` : ""}
      <label class="ide-fld"><span>${esc(L("Texto de ayuda", "Help text"))} <em>${esc(L("(opcional)", "(optional)"))}</em></span><input name="help" value="${esc(s.help || "")}" maxlength="255" autocomplete="off"></label>
      <label class="ide-fld"><span>${esc(L("Descripción", "Description"))} <em>${esc(L("(opcional)", "(optional)"))}</em></span><textarea name="description" rows="2">${esc(s.description || "")}</textarea></label>
      <div class="sch-fls">
        ${check("fls", L("Dar acceso de lectura y edición a mi perfil", "Give read and edit access to my profile"), s.fls && !s.required, s.required ? "disabled" : "")}
        <p>${esc(
          s.required
            ? L("Los campos obligatorios son visibles para todos: no necesitan acceso por perfil.", "Required fields are visible to everyone: they don't need profile access.")
            : L(
                "Salesforce crea los campos sin acceso (FLS). Sin esto no podrás verlo ni aquí ni en tus registros; otros perfiles se configuran en Setup.",
                "Salesforce creates fields without access (FLS). Without this you won't see it here or on your records; other profiles are set up in Setup."
              )
        )}</p>
      </div>
      ${prod ? `<div class="ide-modal-note">${icon("alert-triangle")}<span>${esc(L("Estás en producción: el campo se crea inmediatamente.", "You're in production: the field is created immediately."))}</span></div>` : ""}
      <div class="sch-form-foot">
        <div class="ide-modal-err hidden" data-err></div>
        <div class="sch-form-btns">
          <button type="button" class="ghost-btn" data-p="cancel-form">${esc(L("Cancelar", "Cancel"))}</button>
          <button type="submit" class="primary-btn sm">${icon("plus")}<span>${esc(L("Crear campo", "Create field"))}</span></button>
        </div>
      </div>
    </form>`;
  }

  captureForm() {
    const form = this.el.panel.querySelector("form");
    if (!form || !this.form) return;
    const fd = new FormData(form);
    const s = this.form;
    const str = (k) => (fd.has(k) ? String(fd.get(k)).trim() : undefined);
    const int = (k) => (fd.has(k) ? Number.parseInt(fd.get(k), 10) : undefined);
    const bool = (k) => (form.querySelector(`[name="${k}"]`) ? fd.get(k) === "on" : undefined);
    const set = (k, v) => v !== undefined && (s[k] = v);
    set("type", str("type"));
    set("label", str("label"));
    set("name", str("name"));
    set("length", int("length"));
    set("visibleLines", int("visibleLines"));
    set("digits", int("digits"));
    set("decimals", int("decimals"));
    set("unique", bool("unique"));
    set("externalId", bool("externalId"));
    set("defaultChecked", bool("defaultChecked"));
    set("required", bool("required"));
    const fls = form.querySelector('[name="fls"]');
    if (fls && !fls.disabled) s.fls = fls.checked;
    set("values", fd.has("values") ? String(fd.get("values")) : undefined);
    set("referenceTo", str("referenceTo"));
    set("relationshipName", str("relationshipName"));
    set("relationshipLabel", str("relationshipLabel"));
    set("help", str("help"));
    set("description", str("description"));
    if (s.type === "LongTextArea" && !(s.length > 255)) s.length = 32768;
    if (s.type === "Text" && s.length > 255) s.length = 255;
    if (!CAN_REQUIRE.has(s.type)) s.required = false;
  }

  validateForm(s, d) {
    if (!s.label) return [L("Escribe una etiqueta.", "Enter a label."), "label"];
    const ne = validateApiName(s.name);
    if (ne) return [NAME_ERROR[ne], "name"];
    if (d.fields.some((f) => f.name.toLowerCase() === `${s.name}__c`.toLowerCase()))
      return [L(`${this.panelObj} ya tiene un campo ${s.name}__c.`, `${this.panelObj} already has a ${s.name}__c field.`), "name"];
    const bad = (v, a, b) => !Number.isInteger(v) || v < a || v > b;
    switch (s.type) {
      case "Text":
        if (bad(s.length, 1, 255)) return [L("La longitud debe estar entre 1 y 255.", "The length must be between 1 and 255."), "length"];
        break;
      case "LongTextArea":
        if (bad(s.length, 256, 131072)) return [L("La longitud debe estar entre 256 y 131.072.", "The length must be between 256 and 131,072."), "length"];
        if (bad(s.visibleLines, 2, 50)) return [L("Las líneas visibles deben estar entre 2 y 50.", "Visible lines must be between 2 and 50."), "visibleLines"];
        break;
      case "Number":
      case "Currency":
      case "Percent":
        if (bad(s.digits, 1, 18) || bad(s.decimals, 0, 17) || s.digits + s.decimals > 18)
          return [L("Dígitos enteros + decimales no pueden superar 18.", "Integer digits + decimal places can't exceed 18."), "digits"];
        break;
      case "Picklist": {
        if (!s.values.length) return [L("Agrega al menos un valor.", "Add at least one value."), "values"];
        const seen = new Set();
        for (const v of s.values) {
          if (v.length > 255) return [L(`El valor «${v.slice(0, 30)}…» supera 255 caracteres.`, `The value “${v.slice(0, 30)}…” exceeds 255 characters.`), "values"];
          if (seen.has(v.toLowerCase())) return [L(`El valor «${v}» está repetido.`, `The value “${v}” is repeated.`), "values"];
          seen.add(v.toLowerCase());
        }
        break;
      }
      case "Lookup":
        if (!s.referenceTo) return [L("Elige el objeto relacionado.", "Pick the related object."), "referenceTo"];
        if (!this.objects.has(s.referenceTo)) return [L(`No se encontró el objeto ${s.referenceTo}.`, `Object ${s.referenceTo} wasn't found.`), "referenceTo"];
        if (validateApiName(s.relationshipName))
          return [L("Nombre de la relación hija: solo letras, números y «_», empezando con una letra.", "Child relationship name: letters, numbers and “_”, starting with a letter."), "relationshipName"];
        break;
    }
    return null;
  }

  showFormError(message, field) {
    const box = this.el.panel.querySelector("[data-err]");
    if (!box) return;
    box.innerHTML = `${icon("alert")}<span>${esc(message)}</span>`;
    box.classList.remove("hidden");
    this.el.panel.querySelectorAll(".invalid").forEach((el) => el.classList.remove("invalid"));
    const input = field && this.el.panel.querySelector(`[name="${field}"]`);
    if (input) {
      input.classList.add("invalid");
      input.focus();
    } else box.scrollIntoView({ block: "nearest" });
  }

  async submitField(form) {
    if (!this.form || this.form.busy) return;
    this.captureForm();
    const obj = this.panelObj;
    const meta = this.meta(obj);
    const d = this.describes.get(obj);
    const s = {
      ...this.form,
      values: String(this.form.values || "")
        .split("\n")
        .map((v) => v.trim())
        .filter(Boolean),
    };
    if (s.type === "Lookup") {
      s.relationshipName ||= apiNameFrom(`${s.name}_${meta.plural || obj}`);
      s.relationshipLabel ||= meta.plural || meta.label;
    }
    const invalid = this.validateForm(s, d);
    if (invalid) return this.showFormError(...invalid);
    if (this.ctx.orgKindKey === "prod" && !confirm(L(`Estás en PRODUCCIÓN. ¿Crear ${obj}.${s.name}__c ahora?`, `You're in PRODUCTION. Create ${obj}.${s.name}__c now?`))) return;

    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span><span>${esc(L("Creando…", "Creating…"))}</span>`;
    this.form.busy = true;
    try {
      const fullName = await createField(this.ctx.api, obj, s);
      let flsError = null;
      if (s.fls && !s.required) {
        try {
          if (!this.ctx.userId) throw new Error(L("usuario desconocido", "unknown user"));
          await grantFieldAccess(this.ctx.api, this.ctx.userId, obj, fullName);
        } catch (e) {
          if (e.status === 401) throw e;
          flsError = friendlyError(e);
        }
      }
      this.form = null;
      this.ctx.api.invalidateDescribe(obj);
      this.describes.delete(obj);
      await this.loadDescribes([obj]);
      const created = this.describes.get(obj)?.fields?.find((f) => f.name.toLowerCase() === `${s.name}__c`.toLowerCase());
      this.panelTab = "fields";
      this.panelQ = "";
      this.refreshBodies();
      this.renderEdges();
      if (this.panelObj === obj) this.renderPanel({ field: created?.name });
      if (created) toast(L(`Campo ${fullName} creado`, `Field ${fullName} created`), "success");
      else
        toast(
          L(
            `Se creó ${fullName}, pero tu usuario no tiene acceso a él (FLS), por eso no aparece. Dale acceso desde Setup.`,
            `${fullName} was created, but your user has no access to it (FLS), so it isn't listed. Grant access in Setup.`
          ),
          "info",
          8000
        );
      if (flsError) toast(L(`No se pudo dar acceso a tu perfil: ${flsError}`, `Could not grant access to your profile: ${flsError}`), "error", 8000);
      if (this.ctx.metadata.def?.key === "CustomField") this.ctx.metadata.sync({ manual: false });
    } catch (e) {
      if (e.status === 401) return this.ctx.sessionExpired();
      if (this.form) this.form.busy = false;
      btn.disabled = false;
      btn.innerHTML = `${icon("plus")}<span>${esc(L("Crear campo", "Create field"))}</span>`;
      this.showFormError(friendlyError(e));
    }
  }
}
