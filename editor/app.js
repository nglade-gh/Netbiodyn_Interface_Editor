/**
 * Éditeur visuel des layouts NetBioDyn.
 *
 * Charge un fichier `layouts/*.yaml`, l'affiche en SVG, permet de modifier les `target`, et exporte
 * les YAML + un `diff.md`. Aucun accès au code de l'application, aucun serveur : tout se passe
 * dans le navigateur, l'export passe par un téléchargement.
 */
import yaml from "../vendor/js-yaml.mjs";
import { FONT, COLORS, changed, length, placeChildren, prop, rootBox } from "./engine.mjs";

const state = {
  layout: null,
  tokens: null,
  layoutFile: "",
  selected: null,
  snap: 8,
  showGrid: true,
  viewport: 1280,
  dirty: false,
  locale: "fr",
  cssPosition: true,
  cssShape: false,
  cssStyle: false,
  cssText: false,
  dragMoved: false,
  collapsed: new Set(),
  leftWidth: 240,
  rightWidth: 340,
  ghostFill: "#f3f4f7",
  ghostEdge: "#c3c7d1",
  ghostInk: "#6d7180",
  viewportCustom: null,
  gridColor: "#8b90a4",
  gridStep: 0,
  zoom: 1,
};

/** Largeurs proposées dans la règle et dans le sélecteur. */
const RESOLUTIONS = [1080, 1280, 1440, 1920];

/**
 * Vrai quand la largeur simulée diffère de celle du relevé : la géométrie mesurée est alors
 * abandonnée et la feuille de style de l'application remet en page, comme dans le vrai logiciel.
 */
let reflow = false;

const el = (id) => document.getElementById(id);

/**
 * Préférences d'affichage (mode réaliste, langue) : elles survivent au rechargement de la page,
 * pas au partage du fichier — rien n'est écrit dans les YAML.
 */
const PREFS = "nbd.editor.prefs";

function readPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS) || "{}");
    if (raw.locale === "en" || raw.locale === "fr") state.locale = raw.locale;
    for (const key of ["cssPosition", "cssShape", "cssStyle", "cssText"]) {
      if (typeof raw[key] === "boolean") state[key] = raw[key];
    }
    if (typeof raw.leftWidth === "number") state.leftWidth = raw.leftWidth;
    if (typeof raw.rightWidth === "number") state.rightWidth = raw.rightWidth;
    for (const key of ["ghostFill", "ghostEdge", "ghostInk"]) {
      if (typeof raw[key] === "string") state[key] = raw[key];
    }
    if (typeof raw.gridColor === "string") state.gridColor = raw.gridColor;
    if (Number.isFinite(raw.gridStep)) state.gridStep = raw.gridStep;
    if (Number.isFinite(raw.zoom) && raw.zoom > 0) state.zoom = raw.zoom;
  } catch {
    /* stockage indisponible : les valeurs par défaut suffisent */
  }
}

function savePrefs() {
  try {
    localStorage.setItem(
      PREFS,
      JSON.stringify({
        locale: state.locale,
        cssPosition: state.cssPosition,
        cssShape: state.cssShape,
        cssStyle: state.cssStyle,
        cssText: state.cssText,
        leftWidth: state.leftWidth,
        rightWidth: state.rightWidth,
        ghostFill: state.ghostFill,
        ghostEdge: state.ghostEdge,
        ghostInk: state.ghostInk,
        gridColor: state.gridColor,
        gridStep: state.gridStep,
        zoom: state.zoom,
      }),
    );
  } catch {
    /* idem */
  }
}

readPrefs();

/* ------------------------------------------------------------------ utilitaires de schéma */

/** Feuille `{current, target, locked, notes}` au chemin donné, créée au besoin. */
function leaf(node, path, create = true) {
  const keys = path.split(".");
  let cursor = node;
  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];
    if (!cursor[key] || typeof cursor[key] !== "object") {
      if (!create) return null;
      cursor[key] = {};
    }
    cursor = cursor[key];
  }
  const last = keys[keys.length - 1];
  if (!cursor[last] || typeof cursor[last] !== "object" || !("current" in cursor[last])) {
    if (!create) return null;
    cursor[last] = { current: cursor[last] ?? null, target: cursor[last] ?? null };
  }
  return cursor[last];
}

function readLeaf(node, path, fallback = "") {
  const value = leaf(node, path, false);
  if (!value) return fallback;
  return value.target ?? value.current ?? fallback;
}

/** Historique des modifications : instantanés complets, profondeur bornée. */
const history = { past: [], future: [], limit: 60 };

function snapshot() {
  return JSON.stringify(state.layout);
}

function pushHistory() {
  if (!state.layout) return;
  history.past.push(snapshot());
  if (history.past.length > history.limit) history.past.shift();
  history.future.length = 0;
  updateHistoryButtons();
}

function updateHistoryButtons() {
  el("undoButton").disabled = history.past.length === 0;
  el("redoButton").disabled = history.future.length === 0;
}

function undo() {
  if (!history.past.length) return;
  history.future.push(snapshot());
  state.layout = JSON.parse(history.past.pop());
  afterHistoryStep();
}

function redo() {
  if (!history.future.length) return;
  history.past.push(snapshot());
  state.layout = JSON.parse(history.future.pop());
  afterHistoryStep();
}

function afterHistoryStep() {
  if (!findNode(state.layout.root, state.selected)) state.selected = state.layout.root.id;
  expandAncestors(state.selected);
  markDirty();
  renderAll();
  updateHistoryButtons();
}

function writeLeaf(node, path, value) {
  const target = leaf(node, path);
  pushHistory();
  target.target = value;
  markDirty();
}

function isLocked(node, path) {
  const value = leaf(node, path, false);
  return Boolean(value && value.locked);
}

function markDirty() {
  state.dirty = true;
  updateStatus();
}

function updateStatus() {
  const status = el("status");
  if (!state.layout) {
    status.textContent = "aucun fichier chargé";
    status.className = "status";
    return;
  }
  const changes = collectDiff().length;
  status.textContent = `${state.layoutFile} · ${changes} propriété(s) modifiée(s)`;
  status.className = "status" + (changes ? " dirty" : "");
  el("exportButton").disabled = changes === 0;
}

/* ------------------------------------------------------------------ chargement */

async function loadIndex() {
  try {
    const response = await fetch("../layouts/index.json", { cache: "no-store" });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data.files) ? data.files : [];
  } catch {
    return [];
  }
}

async function loadLayout(file) {
  const response = await fetch(`../layouts/${file}`, { cache: "no-store" });
  const text = await response.text();
  state.layout = yaml.load(text);
  state.layoutFile = file;
  state.selected = state.layout.root.id;
  state.collapsed = defaultCollapsed(state.layout.root);
  state.dirty = false;
  history.past.length = 0;
  history.future.length = 0;
  updateHistoryButtons();
  renderAll();
}

async function init() {
  try {
    const response = await fetch("../tokens/design-tokens.yaml", { cache: "no-store" });
    state.tokens = yaml.load(await response.text());
    state.snap = Number(state.tokens?.snap?.default?.replace?.("px", "")) || 8;
    el("snapSelect").value = String(state.snap);
  } catch {
    state.tokens = null;
  }

  const files = await loadIndex();
  const select = el("layoutSelect");
  select.innerHTML = "";
  for (const file of files.length ? files : ["01-simulation.yaml"]) {
    const option = document.createElement("option");
    option.value = file;
    option.textContent = file;
    select.appendChild(option);
  }
  select.addEventListener("change", () => loadLayout(select.value));
  await loadLayout(select.value || "01-simulation.yaml");
}

el("fileInput").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  state.layout = yaml.load(await file.text());
  state.layoutFile = file.name;
  state.selected = state.layout.root.id;
  state.collapsed = defaultCollapsed(state.layout.root);
  markDirty();
  renderAll();
});

/* ------------------------------------------------------------------ aperçu HTML + CSS */

function svgEl(name, attrs) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

/** Libellé traduit du nœud : `target` de la langue choisie, repli sur l'autre langue. */
function nodeText(node) {
  const text = node.text;
  if (!text) return "";
  const value = (locale) => {
    const entry = text[locale];
    if (entry && typeof entry === "object") return entry.target ?? entry.current ?? "";
    return typeof entry === "string" ? entry : "";
  };
  return value(state.locale) || value(state.locale === "fr" ? "en" : "fr");
}

const readValue = (entry) => (entry && typeof entry === "object" ? (entry.target ?? entry.current) : entry);

function paddingOfNode(node) {
  const raw = String(readValue(node.layout?.padding) ?? "0px").trim().split(/\s+/).map((v) => parseFloat(v) || 0);
  // ordre CSS : 1 valeur = quatre côtés ; 2 = haut/bas, gauche/droite ; 3 = haut, g/d, bas ; 4 = h, d, b, g
  if (raw.length === 1) return { top: raw[0], left: raw[0] };
  if (raw.length === 2) return { top: raw[0], left: raw[1] };
  if (raw.length === 3) return { top: raw[0], left: raw[1] };
  return { top: raw[0], left: raw[3] ?? 0 };
}

/**
 * Feuille de style de l'aperçu : la vraie feuille de l'application, plus les règles qui
 * « éteignent » un axe décoché.
 *  - Formes décochées : plus de rayon, de bordure ni d'ombre ;
 *  - Style décoché : plus de fond ni de couleur ;
 *  - Texte décoché : police technique et libellés remplacés par les identifiants.
 */
const CONTROL_TAGS = new Set(["button", "input", "select", "textarea"]);
const CONTROL_CLASS = /(^|[\s-])(control|field|input|select|textarea|button|btn|checkbox|radio|switch)(?=$|[\s-])/;
const BOX_CLASS = /(^|[\s-])(box|card|modal|window|panel|notification|hero|section|table|menu|tabs|navbar|dropdown-content)(?=$|[\s-])/;
const DISPLAY_CLASS = /(^|[\s-])(journal|console|output|terminal|screen|canvas|plot|chart|graph|curve|curves|table|preview|log|logs|status|pre|textarea)(?=$|[\s-])/;

/**
 * Nature du cadre fantôme d'un bloc : `control` pour un bouton ou une zone de saisie,
 * `box` pour une fenêtre, une carte ou une zone d'affichage. Ces cadres restent visibles
 * quels que soient les axes cochés.
 */
function ghostKind(node) {
  const tag = String(readValue(node.css?.tag) ?? "").toLowerCase();
  const cls = String(readValue(node.css?.class) ?? "");
  const label = String(readValue(node.css?.labelClass) ?? "");
  if (CONTROL_TAGS.has(tag)) return "control";
  if (node.role === "control" && CONTROL_CLASS.test(cls)) return "control";
  if (node.role === "container" && BOX_CLASS.test(cls)) return "box";
  // zone d'affichage : son rôle se lit souvent dans le titre (journal-title) plutôt que
  // dans la classe du conteneur (column is-full)
  if (DISPLAY_CLASS.test(cls) || DISPLAY_CLASS.test(label)) return "box";
  return null;
}

/**
 * Écrit une taille : `layout.size` (contrainte) **et** `css.inline` (`width`/`height`),
 * comme `commitPosition()` le fait pour la position.
 */
function commitSize(node, width, height, write = { width: true, height: true }) {
  const set = (path, value) => {
    const target = leaf(node, path);
    if (target.current === null) target.current = "auto";
    if (!target.rule) target.rule = "fixed";
    target.target = value;
  };
  const before = (path) => {
    const value = leaf(node, path, false);
    return value?.current ?? value?.target ?? "auto";
  };
  const beforeW = before("layout.size.width");
  const beforeH = before("layout.size.height");
  if (write.width) set("layout.size.width", `${Math.round(width)}px`);
  if (write.height) set("layout.size.height", `${Math.round(height)}px`);
  if (!node.css || typeof node.css !== "object") node.css = {};
  const inline = node.css.inline && typeof node.css.inline === "object" ? node.css.inline : {};
  const next = { ...inline };
  if (write.width) next.width = { current: beforeW, target: `${Math.round(width)}px` };
  if (write.height) next.height = { current: beforeH, target: `${Math.round(height)}px` };
  node.css.inline = next;
}

const HANDLE_CURSOR = {
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
  nw: "nwse-resize",
  se: "nwse-resize",
};

/**
 * Poignées de redimensionnement du bloc sélectionné, dessinées dans l'aperçu.
 * Le glissement modifie la taille au pas de grille ; les côtés gauche et haut déplacent
 * aussi le bloc, pour que le bord opposé reste en place.
 */
function attachResizeHandles(frame, box) {
  const doc = frame.contentDocument;
  if (!doc || !state.layout || reflow) return;
  const node = findNode(state.layout.root, state.selected);
  if (!node) return;
  const element = doc.querySelector(`[data-node="${state.selected}"]`);
  if (!element) return;

  const view = doc.defaultView;
  const absolute = view.getComputedStyle(element).position === "absolute";
  const layer = doc.createElement("div");
  layer.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;z-index:2147483000;";
  const handles = {};

  const place = () => {
    const rect = element.getBoundingClientRect();
    const x = rect.left + view.scrollX;
    const y = rect.top + view.scrollY;
    const w = rect.width;
    const h = rect.height;
    const spots = {
      n: [x + w / 2, y],
      s: [x + w / 2, y + h],
      e: [x + w, y + h / 2],
      w: [x, y + h / 2],
      ne: [x + w, y],
      nw: [x, y],
      se: [x + w, y + h],
      sw: [x, y + h],
    };
    for (const [dir, handle] of Object.entries(handles)) {
      handle.style.left = `${spots[dir][0]}px`;
      handle.style.top = `${spots[dir][1]}px`;
    }
  };

  for (const dir of Object.keys(HANDLE_CURSOR)) {
    // sans position absolue, on ne peut pas étirer vers la gauche ou le haut sans
    // déplacer le bloc : seules les poignées droite, basse et sud-est sont proposées
    if (!absolute && (dir.includes("w") || dir.includes("n"))) continue;
    const handle = doc.createElement("div");
    handle.style.cssText =
      "position:absolute;width:9px;height:9px;margin:-5px 0 0 -5px;background:#485fc7;" +
      "border:1px solid #fff;border-radius:2px;pointer-events:auto;" +
      `cursor:${HANDLE_CURSOR[dir]};`;
    handle.dataset.dir = dir;
    handle.addEventListener("mousedown", (event) => startResize(event, dir, node, element, place));
    layer.appendChild(handle);
    handles[dir] = handle;
  }
  place();
  doc.body.appendChild(layer);
}

/** Glissement d'une poignée : aperçu en direct, écriture au relâchement. */
function startResize(event, dir, node, element, place) {
  if (event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  const doc = element.ownerDocument;
  const view = doc.defaultView;
  if (!view) return;

  const snap = state.snap > 0 ? state.snap : 1;
  const start = element.getBoundingClientRect();
  const startW = start.width;
  const startH = start.height;
  const absolute = view.getComputedStyle(element).position === "absolute";
  const baseX = parseFloat(readValue(node.placement?.offset?.x)) || 0;
  const baseY = parseFloat(readValue(node.placement?.offset?.y)) || 0;
  const startLeft = parseFloat(element.style.left) || 0;
  const startTop = parseFloat(element.style.top) || 0;
  const origin = { x: event.clientX, y: event.clientY };

  let width = startW;
  let height = startH;
  let offsetX = baseX;
  let offsetY = baseY;
  let changed = false;
  const horizontal = dir.includes("e") || dir.includes("w");
  const vertical = dir.includes("n") || dir.includes("s");

  const onMove = (move) => {
    const dx = move.clientX - origin.x;
    const dy = move.clientY - origin.y;
    if (horizontal) {
      let w = startW + (dir.includes("e") ? dx : -dx);
      w = Math.max(snap, Math.round(w / snap) * snap);
      if (w !== width) {
        width = w;
        element.style.width = `${w}px`;
        if (absolute && dir.includes("w")) {
          offsetX = Math.round(baseX + (startW - w));
          element.style.left = `${startLeft + (startW - w)}px`;
        }
        changed = true;
      }
    }
    if (vertical) {
      let h = startH + (dir.includes("s") ? dy : -dy);
      h = Math.max(snap, Math.round(h / snap) * snap);
      if (h !== height) {
        height = h;
        element.style.height = `${h}px`;
        if (absolute && dir.includes("n")) {
          offsetY = Math.round(baseY + (startH - h));
          element.style.top = `${startTop + (startH - h)}px`;
        }
        changed = true;
      }
    }
    if (changed) place();
  };

  const onUp = () => {
    view.removeEventListener("mousemove", onMove);
    view.removeEventListener("mouseup", onUp);
    state.dragMoved = true;
    if (!changed) return;
    pushHistory();
    const write = { width: horizontal && width !== startW, height: vertical && height !== startH };
    commitSize(node, width, height, write);
    if (offsetX !== baseX || offsetY !== baseY) commitPosition(node, offsetX, offsetY, baseX, baseY);
    markDirty();
    renderAll();
    setTimeout(() => {
      state.dragMoved = false;
    }, 0);
  };

  view.addEventListener("mousemove", onMove);
  view.addEventListener("mouseup", onUp);
}

function frameStyles(box) {
  const rules = [
    `html, body { margin: 0; padding: 0; background: #ffffff; overflow-x: hidden; overflow-y: hidden; }`,
    "[data-node] { cursor: grab; box-sizing: border-box; }",
    ".nbd-id { font: 10px/1 ui-monospace, monospace; color: #7a7a85; }",
    // cadres fantômes : visibles quels que soient les axes cochés
    `[data-node].nbd-ghost-control { outline: 1px solid ${state.ghostEdge} !important; outline-offset: -1px !important; }`,
    `[data-node].nbd-ghost-box { outline: 1px dashed ${state.ghostEdge} !important; outline-offset: -1px !important; }`,
  ];
  if (!state.cssShape) {
    rules.push("[data-node] { border-radius: 0 !important; box-shadow: none !important; }");
    if (state.cssStyle) rules.push("[data-node] { border-color: transparent !important; }");
  }
  if (!state.cssStyle) {
    // sans couleur : les contrôles restent des cadres remplis de gris très clair
    rules.push(
      `[data-node] { background: transparent !important; background-image: none !important;` +
        ` color: ${state.ghostInk} !important; border-color: transparent !important; }`,
    );
    rules.push(`[data-node].nbd-ghost-control, [data-node].nbd-ghost-box { background: ${state.ghostFill} !important; }`);
  }
  if (!state.cssText) {
    rules.push("[data-node] { font-family: ui-monospace, monospace !important; font-size: 11px !important; font-weight: 400 !important; }");
  }
  if (reflow) {
    // sans géométrie mesurée, un conteneur flex peut s'étirer à la largeur de son contenu :
    // on borne chaque bloc à la largeur de la fenêtre pour éviter des débordements absurdes
    rules.push("[data-node] { max-width: 100% !important; min-width: 0 !important; }");
  }
  // en dernier : la sélection doit l'emporter sur les cadres fantômes
  rules.push("[data-node].nbd-selected { outline: 2px solid #485fc7 !important; outline-offset: -2px !important; }");
  return rules.join("\n");
}

/** Largeur à laquelle le fichier a été relevé : au-delà, les positions mesurées ne valent plus. */
/** Largeur de référence du document affiché (variante ou fichier de base). */
let renderReference = 1280;

function measuredViewport(layout = state.layout) {
  const declared = Number(layout?.source?.viewport?.[0]);
  return Number.isFinite(declared) && declared > 0 ? declared : 1280;
}

/** Variante mesurée à une largeur donnée (`<nom>@<largeur>.yaml`), si elle existe. */
const variantCache = new Map();
async function loadVariant(width) {
  if (!state.layoutFile) return null;
  const base = state.layoutFile.replace(/@\d{3,4}\.yaml$/, ".yaml");
  const name = base.replace(/\.yaml$/, `@${width}.yaml`);
  if (variantCache.has(name)) return variantCache.get(name);
  let value = null;
  try {
    const response = await fetch(`../layouts/${name}`, { cache: "no-store" });
    if (response.ok) value = yaml.load(await response.text());
  } catch {
    value = null;
  }
  variantCache.set(name, value);
  return value;
}

/**
 * Pour une largeur libre : encadre la largeur demandée par les variantes mesurées voisines,
 * puis interpole linéairement les tailles et les décalages. L'application est fluide — une colonne
 * `is-6` fait la moitié de la fenêtre — donc l'interpolation entre deux relevés est fidèle à
 * quelques pixels près ; elle reste annoncée comme telle dans la note.
 */
async function bracketingVariants(width) {
  let lower = null;
  let upper = null;
  const baseWidth = measuredViewport(state.layout);
  for (const candidate of RESOLUTIONS) {
    // le fichier de base est lui-même le relevé de sa propre largeur
    const layout = candidate === baseWidth ? state.layout : await loadVariant(candidate);
    if (!layout) continue;
    if (candidate <= width && (!lower || candidate > lower.width)) lower = { width: candidate, layout };
    if (candidate >= width && (!upper || candidate < upper.width)) upper = { width: candidate, layout };
  }
  return { lower, upper };
}

const interpolatePx = (low, high, t) => {
  if (typeof low !== "string" || !low.endsWith("px")) return low;
  const a = Number.parseFloat(low);
  const b = Number.parseFloat(high);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return low;
  return `${Math.round(a + (b - a) * t)}px`;
};

function interpolateLayout(low, high, width) {
  const t = (width - low.width) / (high.width - low.width);
  const merge = (a, b) => {
    if (!a || typeof a !== "object") return a;
    if ("current" in a || "target" in a) {
      const ref = b ?? {};
      const key = "target" in a ? "target" : "current";
      return { ...a, [key]: interpolatePx(a[key], ref[key], t) };
    }
    const out = Array.isArray(a) ? [] : {};
    for (const [key, value] of Object.entries(a)) out[key] = merge(value, b?.[key]);
    return out;
  };
  const walk = (node, other) => {
    if (!node) return node;
    const twin = other?.id === node.id ? other : null;
    const copy = { ...node };
    copy.layout = merge(node.layout, twin?.layout);
    copy.placement = merge(node.placement, twin?.placement);
    const children = node.children ?? [];
    if (children.length) {
      copy.children = children.map((child, index) => walk(child, twin?.children?.[index]));
    }
    return copy;
  };
  const merged = walk(low.layout.root, high.layout.root);
  return {
    ...low.layout,
    source: { ...low.layout.source, viewport: [width, low.layout.source?.viewport?.[1] ?? 900] },
    notes: `Interpolé entre ${low.width} et ${high.width} px à partir des relevés mesurés.`,
    root: merged,
  };
}

/**
 * Règle en pixels simulés au-dessus de l'aperçu : graduation fine tous les 10 px,
 * grosse tous les 100 px, et marqueurs rouges aux résolutions courantes.
 */
function renderRuler() {
  const ruler = el("ruler");
  const host = el("rulerLabels");
  if (!ruler || !host) return;
  const custom = state.viewportCustom;
  const width = Math.max(...RESOLUTIONS, state.viewport, custom ?? 0) + 48;
  ruler.style.width = `${width}px`;
  host.textContent = "";

  for (let x = 100; x <= width; x += 100) {
    const label = document.createElement("span");
    label.className = "ruler-label";
    label.style.left = `${x}px`;
    label.textContent = String(x);
    host.appendChild(label);
  }

  const marks = [...RESOLUTIONS];
  if (custom && !RESOLUTIONS.includes(custom)) marks.push(custom);
  for (const res of marks) {
    const mark = document.createElement("span");
    mark.className = "ruler-label marker" + (res === state.viewport ? " active" : "");
    mark.style.left = `${res}px`;
    mark.textContent = res === custom ? `${res} libre` : String(res);
    host.appendChild(mark);
  }
}

let renderToken = 0;
async function renderPreview() {
  const token = ++renderToken;
  const host = el("preview");
  host.innerHTML = "";
  renderRuler();
  if (!state.layout) return;
  const viewport = Math.max(320, Math.round(Number(state.viewport) || measuredViewport()));
  // variante exacte, sinon interpolation entre les deux relevés voisins, sinon CSS
  const exact = Math.abs(viewport - measuredViewport()) > 1 ? await loadVariant(viewport) : null;
  let variant = exact;
  let interpolation = null;
  if (!exact && Math.abs(viewport - measuredViewport()) > 1) {
    const { lower, upper } = await bracketingVariants(viewport);
    if (lower && upper && upper.width > lower.width) {
      variant = interpolateLayout(lower, upper, viewport);
      interpolation = [lower.width, upper.width];
    }
  }
  if (token !== renderToken) return; // un rendu plus récent a pris la main
  const active = variant ?? state.layout;
  renderReference = measuredViewport(active);
  reflow = !variant && Math.abs(viewport - renderReference) > 1;
  const height = reflow ? 900 : rootBox(active, [viewport, 720]).h;
  const box = { x: 0, y: 0, w: viewport, h: height };
  const frame = document.createElement("iframe");
  frame.className = "html-frame";
  frame.setAttribute("scrolling", "no");
  frame.style.width = `${Math.round(box.w)}px`;
  frame.style.height = `${Math.round(box.h)}px`;
  host.appendChild(frame);
  fillFrame(frame, box, active);
  if (!variant && !reflow) attachResizeHandles(frame, box);
  if (state.showGrid && (state.snap > 0 || state.gridStep > 0)) {
    const grown = Math.round(frame.getBoundingClientRect().height);
    host.appendChild(gridOverlay({ x: 0, y: 0, w: viewport, h: grown }));
  }
  if (variant) {
    const note = document.createElement("p");
    note.className = "preview-note";
    note.textContent = interpolation
      ? `Largeur ${viewport} px — interpolée entre ${interpolation[0]} et ${interpolation[1]} px ` +
        "à partir des relevés mesurés (lecture seule)."
      : `Variante mesurée à ${renderReference} px — relevé indépendant du fichier de référence ` +
        "(lecture seule).";
    host.appendChild(note);
  } else if (reflow) {
    const note = document.createElement("p");
    note.className = "preview-note";
    note.textContent =
      `Fenêtre simulée ${viewport} px — aucune mesure à cette largeur : mise en page recalculée ` +
      `par la feuille de style (relevé à ${renderReference} px), en lecture seule.`;
    host.appendChild(note);
  }
}

/** Grille de placement : des points gris aux intersections, au-dessus de tout l'aperçu. */
function gridOverlay(box) {
  const step = state.gridStep > 0 ? state.gridStep : state.snap;
  const overlay = document.createElement("div");
  overlay.className = "grid-overlay";
  overlay.style.width = `${Math.round(box.w)}px`;
  overlay.style.height = `${Math.round(box.h)}px`;
  overlay.style.backgroundImage = `radial-gradient(circle at 0.5px 0.5px, ${state.gridColor} 1px, transparent 1.4px)`;
  overlay.style.backgroundSize = `${step}px ${step}px`;
  return overlay;
}

function fillFrame(frame, box, layout = state.layout) {
  const doc = frame.contentDocument;
  if (!doc) return;
  doc.open();
  doc.write(
    `<!doctype html><html lang="${state.locale}"><head><meta charset="utf-8">` +
      `<link rel="stylesheet" href="../vendor/centyllion.css"><style>${frameStyles(box)}</style></head><body></body></html>`,
  );
  doc.close();
  doc.body.appendChild(buildNode(doc, layout.root, box, null));
  // la hauteur du cadre suit le contenu : en mise en page mesurée, des blocs peuvent dépasser
  // la hauteur du relevé, et rien ne doit être coupé silencieusement
  const grown = Math.max(360, Math.min(6000, doc.documentElement.scrollHeight));
  if (reflow || grown > box.h + 1) frame.style.height = `${grown}px`;
}

/**
 * Un nœud devient un vrai élément HTML : balise et classes mesurées (`css`), donc la feuille de
 * l'application s'applique. Les quatre axes n'ajoutent ou ne retirent que ce qui est mesuré :
 *  - Position : géométrie mesurée en absolu (largeur, hauteur, décalages) ;
 *  - Formes / Style / Texte : règles d'extinction injectées dans `frameStyles()`.
 */
function buildNode(doc, node, box, parent) {
  const css = node.css ?? {};
  const element = doc.createElement(css.tag || "div");
  if (css.class) element.className = css.class;
  const ghost = ghostKind(node);
  if (ghost) element.classList.add(ghost === "control" ? "nbd-ghost-control" : "nbd-ghost-box");
  element.setAttribute("data-node", node.id);
  element.title = node.title ?? node.id;

  const size = node.layout?.size ?? {};
  const width = size.width?.target ?? size.width?.current;
  const height = size.height?.target ?? size.height?.current;
  const rule = size.width?.rule ?? "fixed";

  const hasPlacement = Boolean(
    node.placement && (readValue(node.placement.mode) === "absolute" || readValue(node.placement.offset)),
  );
  const applyPosition = state.cssPosition;

  if (reflow) {
    // largeur simulée différente du relevé : aucune géométrie n'est imposée, la feuille
    // de style de l'application remet en page comme dans le vrai logiciel
  } else if (!parent) {
    // la racine garde la largeur du relevé : à une autre largeur de fenêtre, l'interface
    // est simplement rognée et défile, elle ne se recompose pas (aucun relevé à cette largeur)
    const reference = renderReference || measuredViewport();
    element.style.width = width ?? `${reference}px`;
    element.style.height = `${Math.round(box.h)}px`;
  } else if (applyPosition) {
    if (hasPlacement) {
      const pad = paddingOfNode(parent);
      const offsetX = readValue(node.placement?.offset?.x) ?? "0px";
      const offsetY = readValue(node.placement?.offset?.y) ?? "0px";
      element.style.position = "absolute";
      element.style.left = `${(parseFloat(offsetX) || 0) + pad.left}px`;
      element.style.top = `${(parseFloat(offsetY) || 0) + pad.top}px`;
    }
    if (rule === "fill") element.style.width = "100%";
    else if (width) element.style.width = width;
    if (height) element.style.height = height;
  }

  // texte : le libellé réel, ou l'identifiant quand l'axe Texte est décoché
  const label = nodeText(node);
  const children = node.children ?? [];
  if (state.cssText && label && css.labelTag && children.length) {
    const caption = doc.createElement(css.labelTag);
    if (css.labelClass) caption.className = css.labelClass;
    caption.textContent = label;
    element.appendChild(caption);
  }

  if (node.control) {
    if (css.tag === "select" && node.control.options?.length) {
      for (const option of node.control.options) {
        const entry = doc.createElement("option");
        entry.textContent = option;
        element.appendChild(entry);
      }
    } else if (css.tag === "input") {
      element.setAttribute("type", node.control.type && node.control.type !== "input" ? node.control.type : "text");
      if (state.cssText && node.control.value) element.setAttribute("value", node.control.value);
      if (node.control.type === "checkbox" && node.control.value === "on") element.setAttribute("checked", "checked");
    }
  }

  for (const child of children) element.appendChild(buildNode(doc, child, box, node));

  if (!children.length) {
    if (state.cssText) {
      if (label && !["input", "select", "textarea"].includes(css.tag)) element.textContent = label;
    } else if (!["input", "select", "textarea"].includes(css.tag)) {
      element.textContent = node.id;
    }
  } else if (!state.cssText) {
    const tag = doc.createElement("span");
    tag.className = "nbd-id";
    tag.textContent = node.id;
    element.appendChild(tag);
  }

  if (node.id === state.selected) element.classList.add("nbd-selected");
  element.addEventListener("click", (event) => {
    event.stopPropagation();
    if (state.dragMoved) return;
    if (event.ctrlKey || event.metaKey) {
      state.selected = node.id;
      expandAncestors(node.id);
      openCssDialog(node.id);
    }
    selectNode(node.id);
  });
  element.addEventListener("mousedown", (event) => startDrag(event, node, element));
  return element;
}

/* ------------------------------------------------------------ glisser-déposer */

/**
 * Déplacement à la souris dans l'aperçu HTML : l'élément suit le curseur (transform), et le
 * décalage n'est écrit qu'au relâchement, quantifié par la grille. Un geste de moins de 3 px reste
 * un clic de sélection ; Ctrl+clic ouvre l'édition CSS.
 */
function startDrag(event, node, element) {
  if (event.button !== 0 || event.ctrlKey || event.metaKey) return;
  // à une largeur simulée différente du relevé, la position n'est plus celle qui est rendue
  if (reflow) return;
  event.stopPropagation();
  const doc = element.ownerDocument;
  const view = doc.defaultView;
  if (!view) return;
  const target = state.layout ? findNode(state.layout.root, node.id) : null;
  if (!target || target.id === state.layout.root.id) return;

  const origin = { x: event.clientX, y: event.clientY };
  const baseX = parseFloat(readValue(target.placement?.offset?.x)) || 0;
  const baseY = parseFloat(readValue(target.placement?.offset?.y)) || 0;
  let moved = false;

  const onMove = (move) => {
    const dx = move.clientX - origin.x;
    const dy = move.clientY - origin.y;
    if (!moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
    moved = true;
    element.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  const onUp = (up) => {
    view.removeEventListener("mousemove", onMove);
    view.removeEventListener("mouseup", onUp);
    state.dragMoved = moved;
    if (moved) {
      const snap = state.snap > 0 ? state.snap : 1;
      const x = Math.round((baseX + (up.clientX - origin.x)) / snap) * snap;
      const y = Math.round((baseY + (up.clientY - origin.y)) / snap) * snap;
      pushHistory();
      commitPosition(target, x, y, baseX, baseY);
      markDirty();
      renderAll();
    }
    setTimeout(() => {
      state.dragMoved = false;
    }, 0);
  };
  view.addEventListener("mousemove", onMove);
  view.addEventListener("mouseup", onUp);
}
/**
 * Explorateur replié par défaut : la racine reste ouverte, toutes les sections sont fermées.
 * Sélectionner un bloc déplie juste le chemin qui mène à lui ; rien ne se replie tout seul.
 */
function defaultCollapsed(root) {
  const collapsed = new Set();
  const walk = (node, depth) => {
    const children = node.children ?? [];
    if (children.length && depth > 0) collapsed.add(node.id);
    for (const child of children) walk(child, depth + 1);
  };
  if (root) walk(root, 0);
  return collapsed;
}

/** Déplie les ancêtres d'un nœud pour qu'il soit visible dans l'arbre. */
function expandAncestors(id) {
  if (!state.layout) return;
  const trail = [];
  const walk = (node, path) => {
    if (node.id === id) {
      trail.push(...path);
      return true;
    }
    for (const child of node.children ?? []) {
      if (walk(child, [...path, node.id])) return true;
    }
    return false;
  };
  if (walk(state.layout.root, [])) for (const ancestor of trail) state.collapsed.delete(ancestor);
}

/** Sélection unique : met à jour la sélection, déplie le chemin, redessine. */
function selectNode(id) {
  state.selected = id;
  expandAncestors(id);
  renderAll();
}

/* ------------------------------------------------------------------ arbre */

function walkTree(node, depth, visit) {
  visit(node, depth);
  for (const child of node.children ?? []) walkTree(child, depth + 1, visit);
}

function renderTree() {
  const host = el("tree");
  host.innerHTML = "";
  if (!state.layout) return;

  const walk = (node, depth) => {
    const children = node.children ?? [];
    const collapsed = state.collapsed.has(node.id);
    const row = document.createElement("div");
    row.className =
      "tree-node" + (node.id === state.selected ? " selected" : "") + (changed(node) ? " changed" : "");
    row.style.paddingLeft = `${4 + depth * 12}px`;
    row.title = node.title ?? "";

    if (children.length) {
      const caret = document.createElement("span");
      caret.className = "tree-caret";
      caret.textContent = collapsed ? "▶" : "▼";
      caret.title = collapsed ? "Déplier" : "Plier";
      caret.addEventListener("click", (event) => {
        event.stopPropagation();
        if (collapsed) state.collapsed.delete(node.id);
        else state.collapsed.add(node.id);
        renderTree();
      });
      row.appendChild(caret);
    } else {
      const spacer = document.createElement("span");
      spacer.className = "tree-caret empty";
      row.appendChild(spacer);
    }

    const label = document.createElement("span");
    label.className = "tree-label";
    label.textContent = node.id;
    row.appendChild(label);

    row.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey) openCssDialog(node.id);
      selectNode(node.id);
    });
    host.appendChild(row);

    if (!collapsed) for (const child of children) walk(child, depth + 1);
  };

  walk(state.layout.root, 0);
}

/* ------------------------------------------------------------------ inspecteur */

function fieldRow(label, control) {
  const row = document.createElement("div");
  row.className = "field-row";
  const name = document.createElement("span");
  name.textContent = label;
  row.appendChild(name);
  row.appendChild(control);
  return row;
}

function textControl(value, onCommit, { disabled = false, placeholder = "" } = {}) {
  const input = document.createElement("input");
  input.type = "text";
  input.value = value ?? "";
  input.disabled = disabled;
  input.placeholder = placeholder;
  input.addEventListener("change", () => onCommit(input.value.trim()));
  return input;
}

function selectControl(options, value, onCommit, { disabled = false } = {}) {
  const select = document.createElement("select");
  for (const option of options) {
    const item = document.createElement("option");
    item.value = option.value ?? option;
    item.textContent = option.label ?? option;
    select.appendChild(item);
  }
  select.value = value;
  select.disabled = disabled;
  select.addEventListener("change", () => onCommit(select.value));
  return select;
}

/** Résout `@categorie.nom` depuis les jetons ; renvoie la valeur brute sinon. */
function resolveToken(value) {
  if (!value || !String(value).startsWith("@")) return value;
  const path = String(value).slice(1).split(".");
  let cursor = state.tokens;
  for (const key of path) {
    if (!cursor || typeof cursor !== "object") return value;
    cursor = cursor[key];
  }
  return typeof cursor === "string" ? cursor : value;
}

function toHexColor(value) {
  const text = String(value ?? "").trim();
  if (/^#[0-9a-f]{6}$/i.test(text)) return text;
  if (/^#[0-9a-f]{3}$/i.test(text)) return "#" + text.slice(1).split("").map((c) => c + c).join("");
  return "#ffffff";
}

/** Couleur : pastille native, valeur textuelle (jeton accepté) et liste des jetons de couleur. */
function colorControl(value, onCommit) {
  const wrap = document.createElement("div");
  wrap.className = "color-row";
  const picker = document.createElement("input");
  picker.type = "color";
  picker.value = toHexColor(resolveToken(value));
  const text = document.createElement("input");
  text.type = "text";
  text.value = value ?? "";
  const tokens = document.createElement("select");
  tokens.innerHTML = '<option value="">jeton…</option>';
  const colorTokens = state.tokens?.color ?? {};
  for (const name of Object.keys(colorTokens)) {
    const option = document.createElement("option");
    option.value = `@color.${name}`;
    option.textContent = name;
    tokens.appendChild(option);
  }
  picker.addEventListener("input", () => {
    text.value = picker.value;
    onCommit(picker.value);
  });
  text.addEventListener("change", () => {
    picker.value = toHexColor(resolveToken(text.value));
    onCommit(text.value);
  });
  tokens.addEventListener("change", () => {
    if (!tokens.value) return;
    text.value = tokens.value;
    picker.value = toHexColor(resolveToken(tokens.value));
    onCommit(tokens.value);
  });
  wrap.append(picker, text, tokens);
  return wrap;
}

function centeringButtons(node) {
  const wrap = document.createElement("div");
  wrap.className = "centering";
  const current = readLeaf(node, "layout.centering", "none");
  const apply = (value) => {
    writeLeaf(node, "layout.centering", value);
    if (value === "horizontal" || value === "both") writeLeaf(node, "layout.justify", "center");
    if (value === "vertical" || value === "both") writeLeaf(node, "layout.align", "center");
    renderAll();
  };
  const buttons = [
    ["gauche", "start", "horizontal"],
    ["centre", "center", "horizontal"],
    ["droite", "end", "horizontal"],
    ["haut", "start", "vertical"],
    ["milieu", "center", "both"],
    ["bas", "end", "vertical"],
  ];
  for (const [label, justify, centering] of buttons) {
    const button = document.createElement("button");
    button.textContent = label;
    const active =
      (centering === "horizontal" && readLeaf(node, "layout.justify") === justify) ||
      (centering === "vertical" && readLeaf(node, "layout.align") === justify) ||
      (centering === "both" && current === "both");
    if (active) button.className = "active";
    button.addEventListener("click", () => {
      if (centering === "both") apply("both");
      else if (centering === "horizontal") {
        writeLeaf(node, "layout.justify", justify);
        writeLeaf(node, "layout.centering", justify === "center" ? "horizontal" : "none");
        renderAll();
      } else {
        writeLeaf(node, "layout.align", justify);
        writeLeaf(node, "layout.centering", justify === "center" ? "vertical" : "none");
        renderAll();
      }
    });
    wrap.appendChild(button);
  }
  return wrap;
}

function renderInspector() {
  const host = el("tab-props");
  host.innerHTML = "";
  if (!state.layout || !state.selected) return;
  let target = null;
  walkTree(state.layout.root, 0, (node) => {
    if (node.id === state.selected) target = node;
  });
  if (!target) return;

  const title = document.createElement("div");
  title.className = "group-title";
  title.textContent = target.id;
  host.appendChild(title);

  if (target.title) {
    const subtitle = document.createElement("div");
    subtitle.style.cssText = "color:#7a7a85;font-size:12px;margin-bottom:8px";
    subtitle.textContent = target.title;
    host.appendChild(subtitle);
  }

  const group = (name) => {
    const heading = document.createElement("div");
    heading.className = "group-title";
    heading.textContent = name;
    host.appendChild(heading);
  };

  group("Disposition");
  host.appendChild(
    fieldRow(
      "display",
      selectControl(["flex", "grid", "block"], readLeaf(target, "layout.display", "flex"), (value) => {
        writeLeaf(target, "layout.display", value);
        renderAll();
      }),
    ),
  );
  host.appendChild(
    fieldRow(
      "direction",
      selectControl(["row", "column"], readLeaf(target, "layout.direction", "row"), (value) => {
        writeLeaf(target, "layout.direction", value);
        renderAll();
      }),
    ),
  );
  host.appendChild(
    fieldRow(
      "justify",
      selectControl(
        ["start", "center", "end", "space-between", "space-around", "space-evenly"],
        readLeaf(target, "layout.justify", "start"),
        (value) => {
          writeLeaf(target, "layout.justify", value);
          renderAll();
        },
      ),
    ),
  );
  host.appendChild(
    fieldRow(
      "align",
      selectControl(["start", "center", "end", "stretch", "baseline"], readLeaf(target, "layout.align", "stretch"), (value) => {
        writeLeaf(target, "layout.align", value);
        renderAll();
      }),
    ),
  );
  host.appendChild(fieldRow("gap", textControl(readLeaf(target, "layout.gap", "0px"), (value) => {
    writeLeaf(target, "layout.gap", value);
    renderAll();
  })));
  host.appendChild(fieldRow("padding", textControl(readLeaf(target, "layout.padding", "0px"), (value) => {
    writeLeaf(target, "layout.padding", value);
    renderAll();
  })));

  group("Centrage");
  host.appendChild(centeringButtons(target));

  group("Taille");
  for (const axis of ["width", "height"]) {
    const rule = readLeaf(target, `layout.size.${axis}.rule`, "hug");
    host.appendChild(
      fieldRow(
        `${axis} · règle`,
        selectControl(["fill", "hug", "fixed", "percent"], rule, (value) => {
          writeLeaf(target, `layout.size.${axis}.rule`, value);
          renderAll();
        }),
      ),
    );
    host.appendChild(
      fieldRow(
        `${axis} · valeur`,
        textControl(readLeaf(target, `layout.size.${axis}.current`, ""), (value) => {
          writeLeaf(target, `layout.size.${axis}.target`, value);
          renderAll();
        }),
      ),
    );
    host.appendChild(
      fieldRow(
        `${axis} · min`,
        textControl(readLeaf(target, `layout.size.min.${axis}`, ""), (value) => {
          writeLeaf(target, `layout.size.min.${axis}`, value);
          renderAll();
        }, { placeholder: "0px" }),
      ),
    );
    host.appendChild(
      fieldRow(
        `${axis} · max`,
        textControl(readLeaf(target, `layout.size.max.${axis}`, ""), (value) => {
          writeLeaf(target, `layout.size.max.${axis}`, value);
          renderAll();
        }, { placeholder: "none" }),
      ),
    );
  }

  group("Responsive");
  host.appendChild(
    fieldRow(
      "stratégie",
      selectControl(["clamp", "wrap", "stack", "hide", "scroll"], readLeaf(target, "layout.responsive.strategy", "clamp"), (value) => {
        writeLeaf(target, "layout.responsive.strategy", value);
        renderAll();
      }),
    ),
  );
  const breakpoints = target.layout?.responsive?.breakpoints ?? [];
  for (const [index, breakpoint] of breakpoints.entries()) {
    host.appendChild(
      fieldRow(
        `≤ ${breakpoint["max-width"]}`,
        textControl(breakpoint.size?.width?.target ?? breakpoint.layout?.direction?.target ?? "", (value) => {
          const bp = target.layout.responsive.breakpoints[index];
          bp.size = bp.size ?? {};
          bp.size.width = bp.size.width ?? { current: null, target: null };
          bp.size.width.target = value;
          markDirty();
          renderAll();
        }),
      ),
    );
  }

  group("Placement");
  host.appendChild(
    fieldRow(
      "mode",
      selectControl(["flow", "absolute", "fixed"], readLeaf(target, "placement.mode", "flow"), (value) => {
        writeLeaf(target, "placement.mode", value);
        renderAll();
      }),
    ),
  );
  if (readLeaf(target, "placement.mode", "flow") !== "flow") {
    host.appendChild(
      fieldRow(
        "ancre h",
        selectControl(["left", "center", "right"], readLeaf(target, "placement.anchor.h", "left"), (value) => {
          writeLeaf(target, "placement.anchor.h", value);
          renderAll();
        }),
      ),
    );
    host.appendChild(
      fieldRow(
        "ancre v",
        selectControl(["top", "center", "bottom"], readLeaf(target, "placement.anchor.v", "top"), (value) => {
          writeLeaf(target, "placement.anchor.v", value);
          renderAll();
        }),
      ),
    );
    host.appendChild(
      fieldRow(
        "offset x",
        textControl(readLeaf(target, "placement.offset.x", "0px"), (value) => {
          writeLeaf(target, "placement.offset.x", snapLength(value));
          renderAll();
        }),
      ),
    );
    host.appendChild(
      fieldRow(
        "offset y",
        textControl(readLeaf(target, "placement.offset.y", "0px"), (value) => {
          writeLeaf(target, "placement.offset.y", snapLength(value));
          renderAll();
        }),
      ),
    );
    host.appendChild(fieldRow("snap", textControl(`${state.snap}px`, () => {} , { disabled: true })));
  }

  group("Style");
  host.appendChild(
    fieldRow(
      "fond",
      colorControl(readLeaf(target, "style.background", ""), (value) => {
        writeLeaf(target, "style.background", value);
        renderAll();
      }),
    ),
  );
  host.appendChild(
    fieldRow(
      "texte",
      colorControl(readLeaf(target, "style.color", ""), (value) => {
        writeLeaf(target, "style.color", value);
        renderAll();
      }),
    ),
  );
  host.appendChild(
    fieldRow(
      "bordure",
      colorControl(readLeaf(target, "style.border.color", ""), (value) => {
        writeLeaf(target, "style.border.color", value);
        renderAll();
      }),
    ),
  );
  host.appendChild(
    fieldRow(
      "épaisseur",
      textControl(readLeaf(target, "style.border.width", ""), (value) => {
        writeLeaf(target, "style.border.width", value);
        renderAll();
      }, { placeholder: "1px" }),
    ),
  );
  host.appendChild(
    fieldRow(
      "opacité",
      textControl(readLeaf(target, "style.opacity", ""), (value) => {
        writeLeaf(target, "style.opacity", value);
        renderAll();
      }, { placeholder: "1" }),
    ),
  );
  host.appendChild(
    fieldRow(
      "police",
      textControl(readLeaf(target, "style.font.family", ""), (value) => {
        writeLeaf(target, "style.font.family", value);
        renderAll();
      }, { placeholder: "@typography.family" }),
    ),
  );
  host.appendChild(
    fieldRow(
      "taille",
      textControl(readLeaf(target, "style.font.size", ""), (value) => {
        writeLeaf(target, "style.font.size", value);
        renderAll();
      }, { placeholder: "16px" }),
    ),
  );
  host.appendChild(
    fieldRow(
      "graisse",
      selectControl(["400", "500", "600", "700"], String(readLeaf(target, "style.font.weight", "400")), (value) => {
        writeLeaf(target, "style.font.weight", Number(value));
        renderAll();
      }),
    ),
  );

  if (target.text) {
    group("Texte");
    const key = document.createElement("div");
    key.style.cssText = "font-family:ui-monospace,monospace;font-size:11px;color:#7a7a85;margin-bottom:6px";
    key.textContent = `clé i18n : ${target.text.key ?? "—"}`;
    host.appendChild(key);
    for (const locale of ["en", "fr"]) {
      host.appendChild(
        fieldRow(
          locale,
          textControl(readLeaf(target, `text.${locale}`, ""), (value) => {
            writeLeaf(target, `text.${locale}`, value);
            renderAll();
          }),
        ),
      );
    }
    const preview = document.createElement("div");
    preview.style.cssText = "font-size:12px;color:#4a4a4a;border-left:3px solid #d5d5dd;padding-left:8px;margin:4px 0 8px";
    preview.textContent = `aperçu : « ${readLeaf(target, "text.fr", "")} » / « ${readLeaf(target, "text.en", "")} »`;
    host.appendChild(preview);
  }
  host.appendChild(
    fieldRow(
      "rayon",
      textControl(readLeaf(target, "style.border.radius", ""), (value) => {
        writeLeaf(target, "style.border.radius", value);
        renderAll();
      }),
    ),
  );

  group("Notes");
  const notes = document.createElement("textarea");
  notes.className = "notes-area";
  notes.value = target.notes ?? "";
  notes.addEventListener("change", () => {
    target.notes = notes.value;
    markDirty();
  });
  host.appendChild(notes);

  const annotations = target.annotations ?? [];
  for (const annotation of annotations) {
    const line = document.createElement("div");
    line.style.cssText = "font-size:11px;color:#7a7a85;margin-top:6px";
    line.textContent = `${annotation.author ?? ""} ${annotation.date ?? ""} · ${annotation.text ?? ""}`;
    host.appendChild(line);
  }
  const add = document.createElement("button");
  add.textContent = "Ajouter une annotation";
  add.style.marginTop = "6px";
  add.addEventListener("click", () => {
    const text = window.prompt("Annotation :");
    if (!text) return;
    target.annotations = target.annotations ?? [];
    target.annotations.push({
      author: "Nicolas",
      date: new Date().toISOString().slice(0, 10),
      status: "open",
      text,
    });
    markDirty();
    renderAll();
  });
  host.appendChild(add);

  if (target.id === state.layout.root.id) {
    const locked = document.createElement("div");
    locked.className = "locked-note";
    locked.textContent = "Nœud racine : la taille suit la fenêtre.";
    host.appendChild(locked);
  }
}

/* ------------------------------------------------------------------ YAML, diff, export */

function renderYaml() {
  if (!state.layout) return;
  const view = el("yamlView");
  view.value = yaml.dump(state.layout, { noRefs: true, lineWidth: 120, sortKeys: false });
}

function collectDiff() {
  const rows = [];
  if (!state.layout) return rows;
  walkTree(state.layout.root, 0, (node) => {
    const walk = (value, path) => {
      if (!value || typeof value !== "object") return;
      if ("current" in value && "target" in value && value.current !== value.target) {
        rows.push({ id: node.id, path, current: value.current, target: value.target });
        return;
      }
      for (const key of Object.keys(value)) walk(value[key], path ? `${path}.${key}` : key);
    };
    walk(node.layout, "layout");
    walk(node.style, "style");
    walk(node.placement, "placement");
    walk(node.text, "text");
    walk(node.css, "css");
  });
  return rows;
}

function renderDiff() {
  const rows = collectDiff();
  const host = el("diffView");
  if (!rows.length) {
    host.innerHTML = '<p class="diff-empty">Aucune différence entre current et target.</p>';
    return;
  }
  const table = document.createElement("table");
  table.innerHTML = "<thead><tr><th>composant</th><th>propriété</th><th>current</th><th>target</th></tr></thead>";
  const body = document.createElement("tbody");
  for (const row of rows) {
    const tr = document.createElement("tr");
    tr.innerHTML =
      `<td>${row.id}</td><td>${row.path}</td>` +
      `<td class="from">${row.current}</td><td class="to">${row.target}</td>`;
    body.appendChild(tr);
  }
  table.appendChild(body);
  host.innerHTML = "";
  host.appendChild(table);
}

function diffMarkdown() {
  const rows = collectDiff();
  const lines = [
    `# Diff — ${state.layoutFile}`,
    "",
    `Généré le ${new Date().toISOString().slice(0, 10)} par l'éditeur de layouts.`,
    "",
    "| composant | propriété | current | target |",
    "| --- | --- | --- | --- |",
  ];
  for (const row of rows) lines.push(`| ${row.id} | ${row.path} | ${row.current} | ${row.target} |`);
  if (!rows.length) lines.push("| — | — | — | — |");
  lines.push("", "Rappel : seules les propriétés `target` sont à appliquer ; `current` décrit le code existant.", "");
  return lines.join("\n");
}

function download(name, content) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

el("exportButton").addEventListener("click", () => {
  if (!state.layout) return;
  download(state.layoutFile, yaml.dump(state.layout, { noRefs: true, lineWidth: 120, sortKeys: false }));
  download("diff.md", diffMarkdown());
});

el("copyYaml").addEventListener("click", async () => {
  await navigator.clipboard.writeText(el("yamlView").value);
});

el("downloadYaml").addEventListener("click", () => {
  if (!state.layout) return;
  download(state.layoutFile, yaml.dump(state.layout, { noRefs: true, lineWidth: 120, sortKeys: false }));
});

/* ------------------------------------------------------------------ contrôles globaux */

function snapLength(value) {
  if (!state.snap) return value;
  const match = /^(-?[\d.]+)(px)?$/.exec(String(value).trim());
  if (!match) return value;
  const px = Math.round(parseFloat(match[1]) / state.snap) * state.snap;
  return `${px}px`;
}

el("undoButton").addEventListener("click", undo);
el("redoButton").addEventListener("click", redo);
window.addEventListener("keydown", (event) => {
  if (!(event.ctrlKey || event.metaKey)) return;
  if (event.key.toLowerCase() === "z") {
    event.preventDefault();
    event.shiftKey ? redo() : undo();
  } else if (event.key.toLowerCase() === "y") {
    event.preventDefault();
    redo();
  }
});

el("snapSelect").addEventListener("change", (event) => {
  state.snap = Number(event.target.value);
  renderPreview();
});

el("showGrid").addEventListener("change", (event) => {
  state.showGrid = event.target.checked;
  renderPreview();
});

/* ------------------------------------------------------- les quatre axes CSS */

const CSS_AXES = [
  ["cssPosition", "positionToggle"],
  ["cssShape", "shapeToggle"],
  ["cssStyle", "styleToggle"],
  ["cssText", "textToggle"],
];

for (const [key, id] of CSS_AXES) {
  const input = el(id);
  input.checked = state[key];
  input.addEventListener("change", (event) => {
    state[key] = event.target.checked;
    savePrefs();
    renderPreview();
  });
}

el("localeSelect").value = state.locale;
el("localeSelect").addEventListener("change", (event) => {
  state.locale = event.target.value === "fr" ? "fr" : "en";
  savePrefs();
  renderPreview();
});

/* ------------------------------------------------------- aide et déplacement clavier */

function openHelp() {
  const dialog = el("helpDialog");
  if (dialog && typeof dialog.showModal === "function") dialog.showModal();
}

el("helpButton").addEventListener("click", openHelp);

/**
 * Écrit une position : `placement.offset` (la contrainte de layout) **et** `css.inline`
 * (sa projection CSS, `left`/`top`), pour que l'onglet CSS et le `diff` montrent la modification
 * sous la forme que le développeur appliquera. Appelé à chaque dépôt de souris et à chaque appui
 * de flèche.
 */
function commitPosition(node, x, y, baseX, baseY) {
  const snap = state.snap > 0 ? state.snap : 1;
  const placement = node.placement ?? {};
  const originOf = (leaf, fallback) => (leaf && typeof leaf === "object" && leaf.current ? leaf.current : fallback);
  // `current` reste la position mesurée d'origine : seul `target` bouge, sinon le diff perd sa référence
  const originX = originOf(placement.offset?.x, `${Math.round(baseX)}px`);
  const originY = originOf(placement.offset?.y, `${Math.round(baseY)}px`);
  node.placement = {
    ...placement,
    mode: placement.mode ?? "absolute",
    anchor: placement.anchor ?? { h: "left", v: "top" },
    snap: placement.snap ?? { grid: `${snap}px` },
    offset: {
      x: { current: originX, target: `${Math.round(x)}px` },
      y: { current: originY, target: `${Math.round(y)}px` },
    },
  };
  if (!node.css || typeof node.css !== "object") node.css = {};
  const inline = node.css.inline && typeof node.css.inline === "object" ? node.css.inline : {};
  node.css.inline = {
    ...inline,
    left: { current: originOf(inline.left, originX), target: `${Math.round(x)}px` },
    top: { current: originOf(inline.top, originY), target: `${Math.round(y)}px` },
  };
}

function nudge(stepsX, stepsY) {
  if (!state.layout) return;
  const node = findNode(state.layout.root, state.selected);
  if (!node || node.id === state.layout.root.id) return;
  const snap = state.snap > 0 ? state.snap : 1;
  const read = (value) => (value && typeof value === "object" ? (value.target ?? value.current) : value);
  const currentX = parseFloat(read(node.placement?.offset?.x) ?? 0) || 0;
  const currentY = parseFloat(read(node.placement?.offset?.y) ?? 0) || 0;
  pushHistory();
  commitPosition(node, currentX + stepsX * snap, currentY + stepsY * snap, currentX, currentY);
  markDirty();
  renderAll();
}

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

window.addEventListener("keydown", (event) => {
  const target = event.target;
  const typing =
    target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable);
  if (typing) return;
  if ((event.key === "h" || event.key === "H") && !event.ctrlKey && !event.metaKey) {
    openHelp();
    return;
  }
  const move = ARROWS[event.key];
  if (!move) return;
  event.preventDefault();
  const step = event.shiftKey ? 10 : 1;
  nudge(move[0] * step, move[1] * step);
});

el("viewportSelect").addEventListener("change", (event) => {
  const custom = event.target.value === "custom";
  el("viewportCustom").hidden = !custom;
  if (custom) {
    const value = Math.max(320, Math.round(Number(el("viewportCustom").value) || state.viewport));
    el("viewportCustom").value = String(value);
    state.viewport = value;
    state.viewportCustom = value;
  } else {
    state.viewport = Number(event.target.value);
  }
  renderPreview();
});

el("viewportCustom").addEventListener("change", (event) => {
  const value = Math.max(320, Math.round(Number(event.target.value) || 1280));
  event.target.value = String(value);
  state.viewport = value;
  state.viewportCustom = value;
  renderPreview();
});

for (const button of document.querySelectorAll(".side-tabs button")) {
  button.addEventListener("click", () => {
    for (const other of document.querySelectorAll(".side-tabs button")) other.classList.toggle("active", other === button);
    for (const name of ["props", "yaml", "css", "settings", "diff", "notes"]) {
      const panel = el(`tab-${name}`);
      if (panel) panel.hidden = name !== button.dataset.tab;
    }
    if (button.dataset.tab === "yaml") renderYaml();
    if (button.dataset.tab === "css") renderCssTab();
    if (button.dataset.tab === "diff") renderDiff();
    if (button.dataset.tab === "notes") renderNotes();
  });
}

function renderNotes() {
  const host = el("notesView");
  host.innerHTML = "";
  if (!state.layout) return;
  const rows = [];
  walkTree(state.layout.root, 0, (node) => {
    if (node.notes) rows.push({ id: node.id, notes: node.notes });
    for (const annotation of node.annotations ?? []) {
      rows.push({ id: node.id, notes: `${annotation.author ?? ""} · ${annotation.text ?? ""}` });
    }
  });
  for (const row of rows) {
    const block = document.createElement("div");
    block.style.cssText = "margin-bottom:8px;font-size:12px";
    block.innerHTML = `<strong style="font-family:ui-monospace,monospace">${row.id}</strong><br>${row.text ?? row.notes}`;
    host.appendChild(block);
  }
  if (!rows.length) host.innerHTML = '<p class="diff-empty">Aucune note.</p>';
}

/* ------------------------------------------------------------------ CSS du nœud */

/** Valeur « cible » d'une propriété, que la feuille soit nue ou `{current, target}`. */
function plainValue(value) {
  if (Array.isArray(value)) return value.map(plainValue);
  if (value && typeof value === "object") {
    if ("current" in value || "target" in value) return value.target ?? value.current;
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, plainValue(entry)]));
  }
  return value;
}

/** `css` + `style` d'un nœud en YAML : le contenu de l'onglet CSS. */
function cssSnippet(node) {
  const data = {};
  if (node.css) data.css = plainValue(node.css);
  if (node.style) data.style = plainValue(node.style);
  return Object.keys(data).length
    ? yaml.dump(data, { lineWidth: 110, noRefs: true })
    : "# ce nœud ne porte ni css ni style\n";
}

function renderCssTab() {
  const view = el("cssView");
  if (!view) return;
  const node = state.layout ? findNode(state.layout.root, state.selected) : null;
  view.value = node ? cssSnippet(node) : "";
}

const CSS_FIELDS = [
  ["css.tag", "Balise"],
  ["css.class", "Classes"],
  ["css.type", "Type"],
  ["style.background", "Fond"],
  ["style.color", "Texte"],
  ["style.border.width", "Bordure · épaisseur"],
  ["style.border.style", "Bordure · style"],
  ["style.border.color", "Bordure · couleur"],
  ["style.border.radius", "Rayon"],
  ["style.font.size", "Police · taille"],
  ["style.font.weight", "Police · graisse"],
  ["style.font.family", "Police · famille"],
];

let cssDialogNode = null;

/** Popup d'édition CSS d'un nœud : Ctrl+clic dans l'aperçu, dans l'arbre, ou bouton de l'onglet CSS. */
function openCssDialog(nodeId) {
  const node = state.layout ? findNode(state.layout.root, nodeId ?? state.selected) : null;
  if (!node) return;
  cssDialogNode = node.id;
  el("cssDialogTitle").textContent = node.id;
  const body = el("cssDialogBody");
  body.innerHTML = "";
  for (const [path, label] of CSS_FIELDS) {
    const row = document.createElement("label");
    row.className = "css-row";
    const caption = document.createElement("span");
    caption.textContent = label;
    const input = document.createElement("input");
    input.type = "text";
    input.value = String(prop(node, path, "") ?? "");
    input.dataset.path = path;
    row.append(caption, input);
    body.appendChild(row);
  }
  const dialog = el("cssDialog");
  if (dialog && typeof dialog.showModal === "function") dialog.showModal();
}

function applyCssDialog() {
  const node = state.layout ? findNode(state.layout.root, cssDialogNode) : null;
  if (!node) return;
  const inputs = [...el("cssDialogBody").querySelectorAll("input[data-path]")];
  const changes = inputs.filter((input) => String(prop(node, input.dataset.path, "") ?? "") !== input.value.trim());
  if (changes.length) {
    pushHistory();
    for (const input of changes) {
      const entry = leaf(node, input.dataset.path);
      entry.target = input.value.trim();
    }
    markDirty();
    renderAll();
  }
  el("cssDialog").close();
}

/* ------------------------------------------------------------------ panneaux redimensionnables */

function initResizers() {
  const workspace = document.querySelector(".workspace");
  if (!workspace) return;
  const apply = () => {
    workspace.style.gridTemplateColumns = `${state.leftWidth}px 6px minmax(0, 1fr) 6px ${state.rightWidth}px`;
  };
  apply();
  const handles = [
    ["resizeLeft", "leftWidth", 1],
    ["resizeRight", "rightWidth", -1],
  ];
  for (const [id, key, sign] of handles) {
    const handle = el(id);
    if (!handle) continue;
    handle.addEventListener("mousedown", (event) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = state[key];
      document.body.classList.add("resizing");
      const move = (move) => {
        const delta = (move.clientX - startX) * sign;
        state[key] = Math.max(160, Math.min(720, Math.round(startWidth + delta)));
        apply();
      };
      const up = () => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
        document.body.classList.remove("resizing");
        savePrefs();
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    });
  }
}

/* ------------------------------------------------------------------ boucle */

function renderAll(refreshYaml = true) {
  renderPreview();
  renderTree();
  renderInspector();
  if (refreshYaml) renderYaml();
  renderCssTab();
  renderDiff();
  updateStatus();
}

/**
 * Relit le YAML saisi dans l'onglet YAML et met à jour la maquette.
 * En cas d'erreur, la maquette reste sur le dernier état valide et l'erreur est affichée.
 */
function applyYamlText(text) {
  const error = el("yamlError");
  try {
    const parsed = yaml.load(text);
    if (!parsed || parsed.kind !== "Layout" || !parsed.root) {
      throw new Error('le document doit être un Layout avec une clé "root"');
    }
    state.layout = parsed;
    if (!findNode(parsed.root, state.selected)) state.selected = parsed.root.id;
    expandAncestors(state.selected);
    error.hidden = true;
    error.textContent = "";
    markDirty();
    renderAll(false);
    return true;
  } catch (failure) {
    error.hidden = false;
    error.textContent = `YAML invalide : ${failure.message.split("\n")[0]}`;
    return false;
  }
}

function findNode(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

let yamlTimer = null;
el("yamlView").addEventListener("input", () => {
  clearTimeout(yamlTimer);
  yamlTimer = setTimeout(() => applyYamlText(el("yamlView").value), 400);
});
el("applyYaml").addEventListener("click", () => applyYamlText(el("yamlView").value));

el("cssDialogApply").addEventListener("click", applyCssDialog);
el("cssDialogClose").addEventListener("click", () => el("cssDialog").close());
el("cssEditButton").addEventListener("click", () => openCssDialog(state.selected));

/* Couleurs du fantôme (onglet Réglages) */
for (const key of ["ghostFill", "ghostEdge", "ghostInk", "gridColor"]) {
  el(key).value = state[key];
  el(key).addEventListener("input", (event) => {
    state[key] = event.target.value;
    savePrefs();
    renderPreview();
  });
}
el("gridStep").value = String(state.gridStep);

el("ghostReset").addEventListener("click", () => {
  Object.assign(state, {
    ghostFill: "#f3f4f7",
    ghostEdge: "#c3c7d1",
    ghostInk: "#6d7180",
    gridColor: "#8b90a4",
    gridStep: 0,
  });
  for (const key of ["ghostFill", "ghostEdge", "ghostInk", "gridColor", "gridStep"]) el(key).value = state[key];
  savePrefs();
  renderPreview();
});

/* Grille : couleur et espacement des points */
el("gridColor").addEventListener("input", (event) => {
  state.gridColor = event.target.value;
  savePrefs();
  renderPreview();
});

el("gridStep").addEventListener("change", (event) => {
  const value = Math.max(0, Math.min(120, Math.round(Number(event.target.value) || 0)));
  event.target.value = String(value);
  state.gridStep = value;
  savePrefs();
  renderPreview();
});

/* Zoom : grossissement ou réduction, appliqué à la scène (règle + aperçu). */
const ZOOM_MIN = 0.1;
const ZOOM_MAX = 4;

function applyZoom() {
  const stage = el("stage");
  if (stage) stage.style.zoom = String(state.zoom);
  const percent = Math.round(state.zoom * 100);
  el("zoomCustom").value = String(percent);
  // le menu ne peut afficher une valeur libre : il montre « libre » et le champ donne le chiffre
  const known = [...el("zoomSelect").options].some((option) => option.value && Number(option.value) === state.zoom);
  el("zoomSelect").value = known ? String(state.zoom) : "";
  el("zoomSelect").classList.toggle("free", !known);
}

function setZoom(value) {
  const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(Number(value) * 100) / 100));
  if (!Number.isFinite(zoom)) return;
  state.zoom = zoom;
  savePrefs();
  applyZoom();
}

el("zoomSelect").addEventListener("change", (event) => {
  if (event.target.value === "") return; // ligne « libre » : le champ numérique fait foi
  setZoom(Number(event.target.value));
});

el("zoomCustom").addEventListener("change", (event) => {
  const percent = Number(event.target.value);
  if (!Number.isFinite(percent) || percent <= 0) {
    applyZoom();
    return;
  }
  setZoom(percent / 100);
});

el("zoomSelect").value = String(state.zoom);
applyZoom();

initResizers();
init();
