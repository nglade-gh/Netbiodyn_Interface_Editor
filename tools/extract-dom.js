/**
 * Extracteur de structure DOM pour la mesure des écrans NetBioDyn.
 *
 * À coller dans la console du navigateur (ou via CDP `Runtime.evaluate`) sur la page de
 * l'application, puis :
 *
 *     const tree = nbdExtract(".cent-main");          // objet complet
 *     copy(JSON.stringify(tree));                     // à coller dans _measure/<écran>.json
 *     nbdExtract(".cent-main", { lines: true });      // arbre compact lisible (console)
 *
 * Options : `depth` (12 par défaut), `maxNodes` (700), `lines` (false), `root` (sélecteur).
 *
 * Ce que l'outil capture, et pourquoi :
 *  - rect en pixels arrondis : la seule mesure fiable, indépendante du CSS ;
 *  - display / direction / justify / align / gap / flex-grow : les contraintes réelles ;
 *  - padding, margin, min/max, overflow, fond : ce qui explique les tailles observées ;
 *  - texte propre au nœud seulement (pas le texte des descendants), pour ne pas dupliquer ;
 *  - les nœuds de taille nulle sont ignorés : ils ne participent pas à la mise en page.
 *
 * Ne modifie jamais la page : aucune écriture, aucun écouteur.
 */
(function () {
  const SKIP = ["script", "style", "svg", "path", "circle", "rect", "line", "polyline", "polygon", "br", "i"];

  function styleOf(el) {
    const s = getComputedStyle(el);
    const out = { display: s.display };
    if (s.position !== "static") out.position = s.position;
    if (s.display.includes("flex")) {
      out.direction = s.flexDirection;
      if (s.justifyContent !== "normal") out.justify = s.justifyContent;
      if (s.alignItems !== "normal") out.align = s.alignItems;
      if (s.flexWrap !== "nowrap") out.wrap = s.flexWrap;
      if (s.gap !== "normal") out.gap = s.gap;
      if (s.flexGrow !== "0" || s.flexShrink !== "1" || s.flexBasis !== "auto") {
        out.flex = `${s.flexGrow} ${s.flexShrink} ${s.flexBasis}`;
      }
    }
    if (s.display.includes("grid")) {
      out.grid = s.gridTemplateColumns;
      if (s.gap !== "normal") out.gap = s.gap;
    }
    if (s.padding !== "0px") out.padding = s.padding;
    if (s.margin !== "0px") out.margin = s.margin;
    for (const key of ["minWidth", "maxWidth", "minHeight", "maxHeight"]) {
      const value = s[key];
      if (value && value !== "none" && value !== "0px") out[key] = value;
    }
    if (s.overflow !== "visible") out.overflow = s.overflow;
    if (s.backgroundColor !== "rgba(0, 0, 0, 0)") out.background = s.backgroundColor;
    if (s.borderTopWidth !== "0px" && s.borderTopStyle !== "none") {
      out.border = `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`;
    }
    if (s.borderRadius !== "0px") out.radius = s.borderRadius;
    if (s.fontSize !== "16px") out.fontSize = s.fontSize;
    if (s.fontWeight !== "400") out.fontWeight = s.fontWeight;
    return out;
  }

  function ownText(el) {
    return [...el.childNodes]
      .filter((node) => node.nodeType === 3)
      .map((node) => node.textContent.trim())
      .join(" ")
      .trim();
  }

  function walk(el, depth, budget) {
    if (budget.count >= budget.maxNodes) return null;
    if (SKIP.includes(el.tagName.toLowerCase())) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 && rect.height < 1) return null;
    budget.count++;
    const node = {
      tag: el.tagName.toLowerCase(),
      cls: [...el.classList].slice(0, 5).join(" "),
      rect: [Math.round(rect.x), Math.round(rect.y), Math.round(rect.width), Math.round(rect.height)],
      style: styleOf(el),
    };
    if (el.id) node.id = el.id;
    const text = ownText(el);
    if (text) node.text = text.slice(0, 60);
    if (depth < budget.maxDepth) {
      const children = [];
      for (const child of el.children) {
        const found = walk(child, depth + 1, budget);
        if (found) children.push(found);
      }
      if (children.length) node.children = children;
    }
    return node;
  }

  function lines(node, depth, out) {
    const rect = node.rect;
    const style = node.style;
    const marks = [
      style.display.startsWith("flex") ? `flex:${style.direction}` : style.display,
      style.gap ? `gap=${style.gap}` : "",
      style.padding ? `pad=${style.padding}` : "",
      style.overflow ? `overflow=${style.overflow}` : "",
    ].filter(Boolean).join(" ");
    out.push(
      `${"  ".repeat(depth)}${node.tag}.${node.cls} [${rect[2]}×${rect[3]}] ${marks}` +
        (node.text ? ` « ${node.text} »` : ""),
    );
    for (const child of node.children ?? []) lines(child, depth + 1, out);
    return out;
  }

  window.nbdExtract = function (selector = ".cent-main", options = {}) {
    const root = typeof selector === "string" ? document.querySelector(selector) : selector;
    if (!root) return { error: `racine introuvable : ${selector}` };
    const budget = {
      count: 0,
      maxDepth: options.depth ?? 12,
      maxNodes: options.maxNodes ?? 700,
    };
    const tree = walk(root, 0, budget);
    if (options.lines) return lines(tree, 0, []).join("\n");
    return tree;
  };

  return "nbdExtract prêt";
})();
