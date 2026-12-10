/**
 * Moteur de maquette partagé par le générateur d'aperçus et l'éditeur.
 *
 * Modèle volontairement simplifié : flexbox une dimension, `fill` réparti à parts égales,
 * pourcentages résolus depuis la taille déclarée du parent. Ce n'est pas un moteur de rendu HTML :
 * c'est un outil de contrôle, qui doit rester stable et lisible.
 */

export const COLORS = {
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

export const FONT = 11;
const PAD = 4;

/** "12px" → 12 ; "50%" → { percent: 50 } ; "auto"/"none" → null. */
export function length(value) {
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
export function prop(node, path, fallback = undefined) {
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

/** Vrai si un `target` diffère d'un `current` dans le layout ou le style du nœud. */
export function changed(node) {
  let found = false;
  const walk = (value) => {
    if (!value || typeof value !== "object" || found) return;
    if ("current" in value && "target" in value && value.current !== value.target) {
      found = true;
      return;
    }
    for (const key of Object.keys(value)) walk(value[key]);
  };
  walk(node.layout);
  walk(node.style);
  walk(node.placement);
  walk(node.text);
  walk(node.css);
  return found;
}

export function paddingOf(node) {
  const raw = prop(node, "layout.padding", "0px");
  const parts = String(raw).trim().split(/\s+/).map(length);
  const px = (v) => (typeof v === "number" ? v : 0);
  if (parts.length === 1) return { top: px(parts[0]), right: px(parts[0]), bottom: px(parts[0]), left: px(parts[0]) };
  if (parts.length === 2) return { top: px(parts[0]), right: px(parts[1]), bottom: px(parts[0]), left: px(parts[1]) };
  if (parts.length === 4) return { top: px(parts[0]), right: px(parts[1]), bottom: px(parts[2]), left: px(parts[3]) };
  return { top: 0, right: 0, bottom: 0, left: 0 };
}

export function gapOf(node) {
  const value = length(prop(node, "layout.gap", "0px"));
  return typeof value === "number" ? value : 0;
}

function baseSize(child, axis, available, declaredParent) {
  const rule = prop(child, `layout.size.${axis}.rule`, "hug");
  const current = length(prop(child, `layout.size.${axis}.current`, null));
  if (rule === "percent") {
    if (current && current.percent !== undefined) return (available * current.percent) / 100;
    if (typeof current === "number" && declaredParent > 0) return (available * current) / declaredParent;
    return available;
  }
  if (rule === "fill") return null;
  if (typeof current === "number") return current;
  if (current && current.percent !== undefined) return (available * current.percent) / 100;
  return axis === "width" ? 90 : 28;
}

function clampOf(child, axis) {
  const min = length(prop(child, `layout.size.min.${axis}`, null));
  const max = length(prop(child, `layout.size.max.${axis}`, null));
  return {
    min: typeof min === "number" ? min : 0,
    max: typeof max === "number" ? max : Infinity,
  };
}

/**
 * Place les enfants d'un nœud dans la boîte intérieure et renvoie `[{ child, box }]`.
 * `box` comme `declared` sont en pixels, dans le repère du document.
 */
export function placeChildren(node, box, declared = {}, options = {}) {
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
  const declaredW = declared.width ?? length(prop(node, "layout.size.width.current", null));
  const declaredH = declared.height ?? length(prop(node, "layout.size.height.current", null));
  const declaredParent = isRow ? declaredW : declaredH;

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
  const freeMain = mainAvailable - totalMain + gap * (children.length - 1);
  let cursor = isRow ? inner.x : inner.y;
  let spacing = gap;
  const mainCentered = isRow ? centering === "horizontal" : centering === "vertical";
  if (justify === "center" || mainCentered) cursor += Math.max(0, freeMain / 2);
  else if (justify === "end") cursor += Math.max(0, freeMain);
  else if (justify === "space-between" && children.length > 1) spacing = gap + Math.max(0, freeMain / (children.length - 1));

  return children.map((child, i) => {
    const main = finalMain[i];
    const crossRaw = baseSize(child, crossAxis, isRow ? inner.h : inner.w, isRow ? declaredH : declaredW);
    const { min: crossMin, max: crossMax } = clampOf(child, crossAxis);
    const crossAvailable = isRow ? inner.h : inner.w;
    let cross = crossRaw === null ? crossAvailable : crossRaw;
    if (align === "start" || align === "center" || align === "end") cross = Math.min(cross, crossAvailable);
    cross = Math.min(crossMax, Math.max(crossMin, cross));
    let crossOffset = 0;
    const crossCentering = isRow ? centering === "vertical" : centering === "horizontal";
    if (align === "center" || crossCentering) crossOffset = Math.max(0, (crossAvailable - cross) / 2);
    else if (align === "end") crossOffset = Math.max(0, crossAvailable - cross);

    const boxChild = isRow
      ? { x: cursor, y: inner.y + crossOffset, w: main, h: cross }
      : { x: inner.x + crossOffset, y: cursor, w: cross, h: main };
    cursor += main + spacing;

    const placement = options.placement === false ? null : child.placement;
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

/** Aplatit l'arbre : [{ node, box, depth }]. */
export function flatten(root, box, declared = {}, depth = 0, out = []) {
  out.push({ node: root, box, depth });
  for (const { child, box: childBox } of placeChildren(root, box, declared)) {
    flatten(child, childBox, {
      width: box.w,
      height: box.h,
    }, depth + 1, out);
  }
  return out;
}

/** Racine : taille déclarée `current` de largeur/hauteur, ou celle du viewport. */
export function rootBox(layout, viewport) {
  // la largeur simulée prime dès que la racine est en `fill` : c'est tout l'intérêt du sélecteur
  const rule = prop(layout.root, "layout.size.width.rule", "fill");
  const width = length(prop(layout.root, "layout.size.width.current", null));
  const height = length(prop(layout.root, "layout.size.height.current", null));
  const filled = rule === "fill" || rule === "percent";
  return {
    x: 0,
    y: 0,
    w: filled || typeof width !== "number" ? viewport[0] : width,
    h: typeof height === "number" ? height : viewport[1],
  };
}
