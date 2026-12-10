#!/usr/bin/env node
/**
 * Générateur d'aperçus SVG depuis les YAML de layout.
 *
 *   node tools/render-previews.mjs [layouts/01-simulation.yaml ...]
 *
 * Sans argument : tous les fichiers de `layouts/`. Chaque aperçu est écrit dans `previews/` sous le
 * même nom. Le dessin applique un modèle flexbox simplifié — une maquette de contrôle, pas un
 * moteur de rendu — et marque d'un liseré orange tout nœud dont un `target` diffère de `current`.
 *
 * Aucune dépendance hors `vendor/js-yaml.mjs`.
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "../vendor/js-yaml.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const tokens = yaml.load(readFileSync(join(root, "tokens/design-tokens.yaml"), "utf8"));

const FONT = 11;
const PAD = 4;
const COLORS = {
  container: "#f5f5f5",
  region: "#eef3ff",
  widget: "#e8f7ee",
  control: "#fff6e0",
  text: "#ffffff",
  canvas: "#f0ecff",
  changed: "#e8590c",
  edge: "#b5b5b5",
  ink: "#31313a",
  dim: "#8a8a95",
};

/** "12px" → 12 ; "50%" → { percent: 50 } ; "auto"/"none" → null. */
function length(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === "number") return value;
  const text = String(value).trim();
  if (text === "auto" || text === "none" || text === "hug") return null;
  const percent = /^(-?[\d.]+)%$/.exec(text);
  if (percent) return { percent: parseFloat(percent[1]) };
  const px = /^(-?[\d.]+)(px|rem)?$/.exec(text);
  if (!px) return null;
  const n = parseFloat(px[1]);
  return px[2] === "rem" ? n * 16 : n;
}

/** Valeur effective d'une propriété : `target` s'il existe, sinon `current`. */
function prop(node, path, fallback = undefined) {
  let cursor = node;
  for (const key of path.split(".")) {
    if (!cursor || typeof cursor !== "object") return fallback;
    cursor = cursor[key];
  }
  if (cursor && typeof cursor === "object" && !Array.isArray(cursor) && "target" in cursor) {
    return cursor.target ?? cursor.current ?? fallback;
  }
  return cursor ?? fallback;
}

function changed(node) {
  const seen = [];
  (function walk(value) {
    if (!value || typeof value !== "object") return;
    if ("current" in value && "target" in value && value.current !== value.target) seen.push(1);
    for (const key of Object.keys(value)) walk(value[key]);
  })(node.layout);
  (function walk(value) {
    if (!value || typeof value !== "object") return;
    if ("current" in value && "target" in value && value.current !== value.target) seen.push(1);
    for (const key of Object.keys(value)) walk(value[key]);
  })(node.style);
  return seen.length > 0;
}

function paddingOf(node) {
  const raw = prop(node, "layout.padding", "0px");
  const parts = String(raw).trim().split(/\s+/).map(length);
  const px = (value) => (typeof value === "number" ? value : 0);
  if (parts.length === 1) return { top: px(parts[0]), right: px(parts[0]), bottom: px(parts[0]), left: px(parts[0]) };
  if (parts.length === 2) return { top: px(parts[0]), right: px(parts[1]), bottom: px(parts[0]), left: px(parts[1]) };
  if (parts.length === 3) return { top: px(parts[0]), right: px(parts[1]), bottom: px(parts[2]), left: px(parts[1]) };
  if (parts.length === 4) return { top: px(parts[0]), right: px(parts[1]), bottom: px(parts[2]), left: px(parts[3]) };
  return { top: 0, right: 0, bottom: 0, left: 0 };
}

function gapOf(node) {
  const value = length(prop(node, "layout.gap", "0px"));
  return typeof value === "number" ? value : 0;
}

/** Taille de base d'un enfant, en px, avant répartition de l'espace restant. */
function baseSize(child, axis, available, declaredParent) {
  const rule = prop(child, `layout.size.${axis}.rule`, "hug");
  const current = length(prop(child, `layout.size.${axis}.current`, null));
  if (rule === "percent") {
    if (current && current.percent !== undefined) return (available * current.percent) / 100;
    // un pourcentage mesuré est le rapport entre la taille déclarée et celle du parent
    if (typeof current === "number" && declaredParent > 0) return (available * current) / declaredParent;
    return available;
  }
  if (rule === "fill") return null; // flexible
  if (typeof current === "number") return current;
  if (current && current.percent !== undefined) return (available * current.percent) / 100;
  return axis === "width" ? 90 : 28;
}

function clampOf(child, axis) {
  const min = length(prop(child, `layout.size.min.${axis}`, null)) ?? 0;
  const max = length(prop(child, `layout.size.max.${axis}`, null));
  return { min: typeof min === "number" ? min : 0, max: typeof max === "number" ? max : Infinity };
}

/**
 * Place les enfants d'un nœud dans la boîte intérieure (x, y, w, h) et renvoie les boîtes.
 * Modèle simplifié : axe principal réparti entre `fixed`/`percent`/`hug` puis `fill` ;
 * alignement secondaire selon `align`/`centering`.
 */
function placeChildren(node, box) {
  const children = node.children ?? [];
  if (!children.length) return [];
  const pad = paddingOf(node);
  const inner = {
    x: box.x + pad.left,
    y: box.y + pad.top,
    w: Math.max(0, box.w - pad.left - pad.right),
    h: Math.max(0, box.h - pad.top - pad.bottom),
  };
  const display = prop(node, "layout.display", "flex");
  const direction = prop(node, "layout.direction", "row");
  const gap = gapOf(node);
  const isRow = display === "grid" ? true : direction !== "column";

  const mainAxis = isRow ? "width" : "height";
  const crossAxis = isRow ? "height" : "width";
  const mainAvailable = (isRow ? inner.w : inner.h) - gap * (children.length - 1);
  const declaredW = length(prop(node, "layout.size.width.current", null));
  const declaredH = length(prop(node, "layout.size.height.current", null));
  const declaredParent = (isRow ? declaredW : declaredH);

  const sizes = children.map((child) => baseSize(child, mainAxis, mainAvailable, declaredParent));
  const flexible = sizes.filter((s) => s === null).length;
  const fixedSum = sizes.reduce((sum, s) => sum + (s ?? 0), 0);
  const share = flexible ? Math.max(0, (mainAvailable - fixedSum) / flexible) : 0;
  const finalMain = sizes.map((s, i) => {
    const raw = s === null ? share : s;
    const { min, max } = clampOf(children[i], mainAxis);
    return Math.min(max, Math.max(min, raw));
  });

  const justify = prop(node, "layout.justify", "start");
  const centering = prop(node, "layout.centering", "none");
  const align = prop(node, "layout.align", "stretch");
  const totalMain = finalMain.reduce((sum, s) => sum + s, 0) + gap * (children.length - 1);
  let cursor = isRow ? inner.x : inner.y;
  let spacing = gap;
  if (justify === "center" || (isRow && centering === "horizontal") || (!isRow && centering === "vertical")) {
    cursor += Math.max(0, (mainAvailable - totalMain + gap * (children.length - 1)) / 2);
  } else if (justify === "end") {
    cursor += Math.max(0, mainAvailable - totalMain + gap * (children.length - 1));
  } else if (justify === "space-between" && children.length > 1) {
    spacing = gap + Math.max(0, (mainAvailable - totalMain + gap * (children.length - 1)) / (children.length - 1));
  }

  return children.map((child, i) => {
    const main = finalMain[i];
    const crossRaw = baseSize(child, crossAxis, isRow ? inner.h : inner.w, isRow ? declaredH : declaredW);
    const { min: crossMin, max: crossMax } = clampOf(child, crossAxis);
    const crossAvailable = isRow ? inner.h : inner.w;
    let cross = crossRaw === null ? crossAvailable : crossRaw;
    if (align === "start" || align === "center" || align === "end") {
      cross = Math.min(cross, crossAvailable);
    }
    cross = Math.min(crossMax, Math.max(crossMin, cross));
    let crossOffset = 0;
    const crossCentering = isRow ? centering === "vertical" : centering === "horizontal";
    if (align === "center" || crossCentering) crossOffset = Math.max(0, (crossAvailable - cross) / 2);
    else if (align === "end") crossOffset = Math.max(0, crossAvailable - cross);

    const boxChild = isRow
      ? { x: cursor, y: inner.y + crossOffset, w: main, h: cross }
      : { x: inner.x + crossOffset, y: cursor, w: cross, h: main };
    cursor += main + spacing;

    const placement = child.placement;
    if (placement && prop(placement, "mode", "flow") !== "flow") {
      const anchorH = prop(placement, "anchor.h", "left");
      const anchorV = prop(placement, "anchor.v", "top");
      const offX = length(prop(placement, "offset.x", "0px")) ?? 0;
      const offY = length(prop(placement, "offset.y", "0px")) ?? 0;
      if (anchorH === "center") boxChild.x = inner.x + (inner.w - boxChild.w) / 2;
      if (anchorH === "right") boxChild.x = inner.x + inner.w - boxChild.w;
      if (anchorV === "center") boxChild.y = inner.y + (inner.h - boxChild.h) / 2;
      if (anchorV === "bottom") boxChild.y = inner.y + inner.h - boxChild.h;
      boxChild.x += offX;
      boxChild.y += offY;
    }
    return { child, box: boxChild };
  });
}

function escape(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function renderNode(node, box, out, depth) {
  const role = node.role ?? "container";
  const fill = COLORS[role] ?? COLORS.container;
  const modified = changed(node);
  out.push(
    `<g data-node="${escape(node.id)}" data-role="${escape(role)}" data-depth="${depth}">`,
    `<rect x="${box.x.toFixed(1)}" y="${box.y.toFixed(1)}" width="${box.w.toFixed(1)}" height="${box.h.toFixed(1)}"` +
      ` fill="${fill}" stroke="${modified ? COLORS.changed : COLORS.edge}" stroke-width="${modified ? 1.6 : 1}"` +
      `${modified ? ' stroke-dasharray="4 3"' : ""} rx="2"/>`,
  );
  const label = node.title ? `${node.id} — ${node.title}` : node.id;
  const room = box.w - 2 * PAD;
  if (box.h >= 18 && room > 20) {
    const max = Math.max(6, Math.floor(room / (FONT * 0.55)));
    out.push(
      `<text x="${(box.x + PAD).toFixed(1)}" y="${(box.y + FONT + 2).toFixed(1)}" font-size="${FONT}"` +
        ` fill="${COLORS.ink}" font-family="ui-monospace, monospace">${escape(label.slice(0, max))}</text>`,
    );
  }
  if (box.h >= 34 && room > 60) {
    out.push(
      `<text x="${(box.x + PAD).toFixed(1)}" y="${(box.y + 2 * FONT + 4).toFixed(1)}" font-size="${FONT - 1}"` +
        ` fill="${COLORS.dim}" font-family="ui-monospace, monospace">${Math.round(box.w)}×${Math.round(box.h)}</text>`,
    );
  }
  for (const { child, box: childBox } of placeChildren(node, box)) {
    renderNode(child, childBox, out, depth + 1);
  }
  out.push("</g>");
}

function renderLayout(layout) {
  const viewport = layout.source?.viewport ?? tokens.layout?.referenceViewport ?? [1280, 720];
  const rootNode = layout.root;
  const width = length(prop(rootNode, "layout.size.width.current", viewport[0]));
  const height = length(prop(rootNode, "layout.size.height.current", viewport[1]));
  const w = typeof width === "number" ? width : viewport[0];
  const h = typeof height === "number" ? height : viewport[1];
  const margin = 24;
  const out = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w + 2 * margin}" height="${h + 2 * margin + 28}"` +
      ` viewBox="0 0 ${w + 2 * margin} ${h + 2 * margin + 28}" font-family="ui-monospace, monospace">`,
    `<rect width="100%" height="100%" fill="#ffffff"/>`,
    `<text x="${margin}" y="18" font-size="13" fill="${COLORS.ink}">${escape(layout.id)} — ${escape(layout.title ?? "")}</text>`,
    `<text x="${margin}" y="${h + 2 * margin + 14}" font-size="10" fill="${COLORS.dim}">` +
      `viewport ${viewport[0]}×${viewport[1]} · racine ${Math.round(w)}×${Math.round(h)} · ` +
      `liseré orange = target ≠ current</text>`,
    `<g transform="translate(${margin}, ${28})">`,
  );
  renderNode(rootNode, { x: 0, y: 0, w, h }, out, 0);
  out.push("</g></svg>");
  return out.join("\n");
}

const args = process.argv.slice(2);
const files = args.length
  ? args
  : readdirSync(join(root, "layouts")).filter((f) => f.endsWith(".yaml")).map((f) => join(root, "layouts", f));

mkdirSync(join(root, "previews"), { recursive: true });
for (const file of files) {
  const layout = yaml.load(readFileSync(file, "utf8"));
  if (layout.kind !== "Layout") {
    console.warn(`ignoré (kind=${layout.kind}): ${file}`);
    continue;
  }
  const svg = renderLayout(layout);
  const target = join(root, "previews", basename(file).replace(/\.yaml$/, ".svg"));
  writeFileSync(target, svg);
  console.log(`${target} (${svg.length} octets)`);
}

// l'index des layouts suit toujours le contenu du dossier : c'est lui que lit l'éditeur
const layoutFiles = readdirSync(join(root, "layouts")).filter((f) => f.endsWith(".yaml")).sort();
writeFileSync(join(root, "layouts", "index.json"), JSON.stringify({ files: layoutFiles }, null, 2) + "\n");
console.log(`layouts/index.json (${layoutFiles.length} fichiers)`);
