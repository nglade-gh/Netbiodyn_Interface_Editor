/**
 * Extracteur de blocs sémantiques pour NetBioDyn Forever.
 *
 * À injecter dans la console (ou par CDP `Runtime.evaluate`) sur la page de l'application,
 * puis : `nbdBlocks('.column.is-6')` → arbre JSON des blocs qui portent une décision de layout.
 *
 * Pourquoi ce filtre : le DOM de Bulma empile des `<div>` sans classe, un par niveau
 * d'imbrication. Un nœud du schéma `netbiodyn.design/v1` doit correspondre à ce que l'on voit et
 * manipule — un champ, une boîte, une barre, un bouton — pas à chaque `<div>`.
 *
 * Règles :
 *  - un élément est « sémantique » s'il porte une classe Bulma structurante (`field`, `control`,
 *    `box`, `level`, `tabs`, `buttons`, `modal`, `card`, `notification`, `menu`, `column`…) ou
 *    s'il est un titre, un paragraphe, un libellé ou un contrôle ;
 *  - les `<div>` sans classe ne sont traversés que pour atteindre leurs enfants sémantiques ;
 *  - les nœuds de taille nulle sont ignorés (ils ne participent pas à la mise en page).
 */
(function () {
  const STRUCT = /(^|\s)(field|field-label|field-body|control|box|level|level-item|level-left|level-right|tabs|buttons|button|modal|modal-card|modal-card-head|modal-card-body|modal-card-foot|card|notification|menu|panel|column|columns|subtitle|title|help|label|select|tags|dropdown|navbar|table|footer|header|section|container|media|tile)(\s|$)/;
  const TEXTS = ["H1", "H2", "H3", "H4", "H5", "P", "LABEL", "LI", "TH", "TD", "STRONG", "SPAN"];
  const CONTROLS = ["INPUT", "SELECT", "TEXTAREA", "BUTTON"];

  function ownText(el) {
    return [...el.childNodes]
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent.trim())
      .join(" ")
      .trim();
  }

  function firstLabel(el) {
    const label = el.querySelector(":scope > label, :scope > .label");
    if (label) return label.textContent.trim().slice(0, 80);
    const head = el.querySelector(":scope > strong, :scope > b, :scope > span");
    if (head && head.children.length === 0) return head.textContent.trim().slice(0, 80);
    return "";
  }

  function isSemantic(el) {
    const tag = el.tagName;
    if (CONTROLS.includes(tag)) return true;
    if (["H1", "H2", "H3", "H4", "H5", "P"].includes(tag)) return true;
    if (STRUCT.test(el.className.toString())) return true;
    if (tag === "LABEL" && el.className.toString().includes("label")) return true;
    if (tag === "LI" && el.closest(".tabs, .menu")) return true;
    return false;
  }

  function controlInfo(el) {
    if (el.tagName === "BUTTON") {
      return { tag: "button", type: el.type || "submit", text: el.textContent.trim().slice(0, 40), w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) };
    }
    if (!CONTROLS.includes(el.tagName)) return null;
    const r = el.getBoundingClientRect();
    const info = {
      tag: el.tagName.toLowerCase(),
      type: el.type || "",
      w: Math.round(r.width),
      h: Math.round(r.height),
      value: el.type === "checkbox" || el.type === "radio" ? (el.checked ? "on" : "off") : String(el.value ?? "").slice(0, 40),
    };
    if (el.tagName === "SELECT") info.options = [...el.options].map((o) => o.text).slice(0, 40);
    if (el.type === "range") Object.assign(info, { min: el.min, max: el.max, step: el.step });
    return info;
  }

  /** Un nœud « traverse » (div sans classe) n'est pas un bloc : il rend ses enfants au parent. */
  function unwrap(nodes) {
    const out = [];
    for (const node of nodes) {
      if (node.flatten) out.push(...node.children);
      else out.push(node);
    }
    return out;
  }

  function walk(el, depth, budget) {
    if (budget.count > 4000) return null;
    const rect = el.getBoundingClientRect();
    // un conteneur 0×0 anime ses enfants (`.animated`) : on le traverse au lieu de le sauter
    if (rect.width < 1 && rect.height < 1 && el.children.length === 0) return null;
    const tag = el.tagName;
    if (["SCRIPT", "STYLE", "SVG", "PATH", "BR", "I"].includes(tag)) return null;
    if (el.classList.contains("is-hidden")) return null;

    const semantic = isSemantic(el);
    const children = [];
    for (const child of el.children) {
      const found = walk(child, depth + 1, budget);
      if (found) children.push(found);
    }

    if (!semantic) {
      const flat = unwrap(children);
      if (!flat.length) return null;
      return flat.length === 1 ? flat[0] : { flatten: true, children: flat };
    }

    budget.count++;
    const s = getComputedStyle(el);
    const painted = rect.width >= 1 || rect.height >= 1;
    const node = {
      tag: tag.toLowerCase(),
      cls: el.className.toString().replace(/\s+/g, " ").trim().slice(0, 60),
      rect: [Math.round(rect.x), Math.round(rect.y), Math.round(rect.width), Math.round(rect.height)],
      style: {
        display: s.display,
        direction: s.display.includes("flex") ? s.flexDirection : undefined,
        gap: s.display.includes("flex") && s.gap !== "normal" ? s.gap : undefined,
        padding: s.padding !== "0px" ? s.padding : undefined,
        margin: s.margin !== "0px" ? s.margin : undefined,
        align: s.alignItems !== "normal" ? s.alignItems : undefined,
        justify: s.justifyContent !== "normal" ? s.justifyContent : undefined,
        wrap: s.flexWrap === "wrap" ? "wrap" : undefined,
        background: s.backgroundColor !== "rgba(0, 0, 0, 0)" ? s.backgroundColor : undefined,
        color: s.color !== "rgb(74, 74, 74)" ? s.color : undefined,
        border: s.borderTopWidth !== "0px" && s.borderTopStyle !== "none"
          ? `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}` : undefined,
        radius: s.borderRadius !== "0px" ? s.borderRadius : undefined,
        fontSize: s.fontSize,
        fontWeight: s.fontWeight,
        fontFamily: s.fontFamily.split(",")[0].replace(/["']/g, "").trim(),
        overflow: s.overflow !== "visible" ? s.overflow : undefined,
      },
      label: ownText(el) || firstLabel(el),
      control: controlInfo(el),
      children: unwrap(children),
    };
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") node.label = "";
    // un bloc sans surface ni enfant visible n'est pas dessiné (menus déroulants fermés)
    if (!painted && node.children.every((child) => child.rect[2] < 1 && child.rect[3] < 1)) return null;
    return node;
  }

  function lines(node, depth, out) {
    const r = node.rect;
    const c = node.control ? ` <${node.control.tag}${node.control.type ? ":" + node.control.type : ""} ${node.control.w}×${node.control.h}>` : "";
    out.push(`${"  ".repeat(depth)}${node.tag}.${node.cls.split(" ")[0] || "-"} [${r[2]}×${r[3]} @${r[0]},${r[1]}]${c}${node.label ? " « " + node.label.slice(0, 70) + " »" : ""}`);
    for (const child of node.children ?? []) lines(child, depth + 1, out);
    return out;
  }

  window.nbdBlocks = function (selector, options = {}) {
    const root = typeof selector === "string" ? document.querySelector(selector) : selector;
    if (!root) return { error: `racine introuvable : ${selector}` };
    const tree = walk(root, 0, { count: 0, max: options.maxNodes ?? 500 });
    if (options.lines) return lines(tree, 0, []).join("\n");
    return tree;
  };

  return "nbdBlocks prêt";
})();
