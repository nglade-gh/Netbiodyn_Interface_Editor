/**
 * blocks-to-layout.mjs — convertit un relevé de blocs DOM (`tools/extract-blocks.js`) en fichier
 * `layouts/*.yaml` conforme au contrat `netbiodyn.design/v1`.
 *
 * Usage :
 *   node tools/blocks-to-layout.mjs                 # tous les écrans de _measure/screens.json
 *   node tools/blocks-to-layout.mjs editor-agent    # un seul écran (clé)
 *
 * Pourquoi un générateur : les éditeurs de NetBioDyn empilent des centaines de champs, et un
 * écran écrit à la main en oublie toujours. Le relevé, lui, contient tout ce qui est dessiné.
 * Le générateur ne décide que de la mise en forme — identifiants, rôles, tailles — aucune valeur
 * n'est inventée : tout vient du rect et du style calculés, les libellés viennent du catalogue i18n.
 */
import fs from "node:fs";
import path from "node:path";
import { prune } from "./blocks-prune.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const BLOCKS = path.join(ROOT, "_measure", "blocks");
const LAYOUTS = path.join(ROOT, "layouts");
const I18N = JSON.parse(fs.readFileSync(path.join(ROOT, "_measure", "i18n.json"), "utf8"));
const SCREENS = JSON.parse(fs.readFileSync(path.join(ROOT, "_measure", "screens.json"), "utf8"));

/* ------------------------------------------------------------------ utilitaires */

const slug = (text) =>
  String(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .map((word, index) => (index === 0 ? word.toLowerCase() : word[0]?.toUpperCase() + word.slice(1).toLowerCase()))
    .join("")
    .slice(0, 34) || "bloc";

const px = (n) => `${Math.round(n)}px`;
const ALIGN = { "flex-start": "start", start: "start", center: "center", "flex-end": "end", end: "end", stretch: "stretch", baseline: "baseline", normal: "stretch" };
const JUSTIFY = {
  "flex-start": "start", start: "start", center: "center", "flex-end": "end", end: "end",
  "space-between": "space-between", "space-around": "space-around", "space-evenly": "space-evenly", normal: "start",
};

/** Largeur intérieure d'un bloc : sa largeur moins ses marges intérieures gauche/droite. */
function innerWidth(node) {
  const raw = node.style?.padding;
  if (!raw) return node.rect[2];
  const parts = raw.split(/\s+/).map((v) => parseFloat(v) || 0);
  const left = parts.length === 4 ? parts[3] : parts.length === 2 ? parts[1] : parts[0];
  const right = parts.length === 4 ? parts[1] : parts.length === 2 ? parts[1] : parts[0];
  return Math.max(0, node.rect[2] - left - right);
}

function roleOf(node) {
  const cls = node.cls ?? "";
  if (node.control) return "control";
  if (/^(h1|h2|h3|h4|h5|p)$/.test(node.tag)) return "text";
  if (/(^|\s)(tabs|level|level-left|level-right|buttons|menu|dropdown|navbar|journal-panel)(\s|$)/.test(cls)) return "widget";
  if (/(^|\s)(field|label)(\s|$)/.test(cls)) return "control";
  if (["label", "span", "strong", "li", "th", "td"].includes(node.tag)) return "text";
  return "container";
}

const EPHEMERAL = new Set(["is-active", "is-hidden", "animated", "fadeIn", "faster", "hit", "selected", "changed"]);
const cssClass = (node) => (node.cls ?? "").split(" ").filter((c) => c && !EPHEMERAL.has(c)).join(" ");

/* ------------------------------------------------------------------ élagage */

// `prune` vit dans `tools/blocks-prune.mjs` : le générateur et le vérificateur doivent voir le
// même arbre, sinon la comparaison position par position n'a plus de sens.

const countNodes = (node) => 1 + (node.children ?? []).reduce((sum, child) => sum + countNodes(child), 0);

/* ------------------------------------------------------------------ impression YAML */

const quote = (value) => {
  const text = String(value);
  if (text === "") return '""';
  const plain = /^[A-Za-z0-9@][A-Za-z0-9_@.-]*$/.test(text) && !/^(true|false|null|yes|no|on|off)$/i.test(text);
  return plain ? text : `'${text.replace(/'/g, "''")}'`;
};

const leaf = (current, rule = null) =>
  `{ current: ${quote(current)}, target: ${quote(current)}${rule ? `, rule: ${rule}` : ""} }`;

function textOf(node) {
  const key = (node.label ?? "").trim();
  if (!key) return null;
  const entry = I18N[key];
  return { key, en: entry?.en ?? key, fr: entry?.fr ?? key };
}

/** Origine intérieure d'un bloc : son coin plus ses marges internes (ordre CSS haut/droite/bas/gauche). */
function innerOrigin(node) {
  const raw = node.style?.padding;
  if (!raw) return [node.rect[0], node.rect[1]];
  const parts = raw.split(/\s+/).map((v) => parseFloat(v) || 0);
  // 1 valeur : les quatre côtés ; 2 : haut/bas puis gauche/droite ; 3 : haut, gauche/droite, bas
  const top = parts[0];
  const left = parts.length === 4 ? parts[3] : parts.length >= 2 ? parts[1] : parts[0];
  return [node.rect[0] + left, node.rect[1] + top];
}

const KIND_SUFFIX = { text: "Input", input: "Input", range: "Slider", checkbox: "Switch", radio: "Radio", select: "Select", button: "Button", submit: "Button", textarea: "Area" };

/**
 * Bloc `style:` d'un nœud, tiré du style calculé du DOM : c'est ce qui permet à l'éditeur d'
 * « appliquer le CSS » au layout (formes, couleurs, texte) sans iframe. Les valeurs par défaut de
 * Bulma (fond transparent, texte #4a4a4a, 16 px, Avenir, pas de bordure) ne sont pas écrites.
 */
function styleLines(node, cont) {
  const s = node.style ?? {};
  const out = [];
  if (s.background) out.push(`${cont}  background: ${leaf(s.background)}`);
  if (s.color) out.push(`${cont}  color: ${leaf(s.color)}`);

  const border = /^([\d.]+px)\s+(\w+)\s+(.+)$/.exec(s.border ?? "");
  const borderParts = [];
  if (border) {
    borderParts.push(`width: ${leaf(border[1])}`, `style: ${leaf(border[2])}`, `color: ${leaf(border[3].trim())}`);
  }
  if (s.radius) borderParts.push(`radius: ${leaf(s.radius)}`);
  if (borderParts.length) out.push(`${cont}  border: { ${borderParts.join(", ")} }`);

  const fontParts = [];
  if (s.fontFamily && s.fontFamily !== "Avenir") fontParts.push(`family: ${leaf(s.fontFamily)}`);
  if (s.fontSize && s.fontSize !== "16px") fontParts.push(`size: ${leaf(s.fontSize)}`);
  if (s.fontWeight && s.fontWeight !== "400") fontParts.push(`weight: ${leaf(s.fontWeight)}`);
  if (fontParts.length) out.push(`${cont}  font: { ${fontParts.join(", ")} }`);

  return out.length ? [`${cont}style:`, ...out] : [];
}

/** Rendu d'un nœud et de ses enfants, indentation et tiret compris. */
function render(node, ctx, parent, indent, dash) {
  const pad = " ".repeat(indent);
  const head = dash ? `${pad}- ` : `${pad}`;
  const cont = dash ? `${pad}  ` : pad;
  const box = node.rect;
  const style = node.style ?? {};
  const role = roleOf(node);
  const classes = cssClass(node);

  // identifiant : le libellé quand il y en a un, sinon le libellé du parent et la nature du contrôle
  const kind = node.control ? (KIND_SUFFIX[node.control.type] ?? KIND_SUFFIX[node.control.tag] ?? "Control") : "";
  const base =
    node.label && node.label.length > 1
      ? slug(node.label)
      : node.control && parent?.label
        ? slug(parent.label) + kind
        : slug(classes || node.tag);
  let id = `${ctx.prefix}.${base}`;
  if (ctx.used.has(id)) {
    let i = 2;
    while (ctx.used.has(`${id}-${i}`)) i++;
    id = `${id}-${i}`;
  }
  ctx.used.add(id);

  const widthRule = parent && Math.abs(box[2] - innerWidth(parent)) <= 2 ? "fill" : "fixed";
  const display = style.display === "flex" || style.display === "grid" ? style.display : "block";
  const layout = [`display: ${leaf(display)}`];
  if (display === "flex" && style.direction) layout.push(`direction: ${leaf(style.direction)}`);
  if (display === "flex" && style.wrap) layout.push(`wrap: ${leaf(style.wrap)}`);
  if (display === "flex" && style.gap) layout.push(`gap: ${leaf(style.gap)}`);
  if (display === "flex" && style.align) layout.push(`align: ${leaf(ALIGN[style.align] ?? "stretch")}`);
  if (display === "flex" && style.justify) layout.push(`justify: ${leaf(JUSTIFY[style.justify] ?? "start")}`);
  if (style.padding && style.padding !== "0px") layout.push(`padding: ${leaf(style.padding)}`);
  if (style.margin && style.margin !== "0px") layout.push(`margin: ${leaf(style.margin)}`);

  const lines = [];
  lines.push(`${head}id: ${id}`);
  lines.push(`${cont}role: ${role}`);
  lines.push(`${cont}title: ${quote(node.label || classes || node.tag)}`);
  lines.push(`${cont}css: { tag: ${node.tag}${classes ? `, class: ${quote(classes)}` : ""}${node.control ? `, type: ${quote(node.control.type || node.control.tag)}` : ""}${node.labelTag ? `, labelTag: ${quote(node.labelTag)}, labelClass: ${quote(node.labelClass ?? "")}` : ""} }`);
  lines.push(`${cont}layout:`);
  for (const entry of layout) lines.push(`${cont}  ${entry}`);
  lines.push(`${cont}  size:`);
  lines.push(`${cont}    width: ${leaf(px(box[2]), widthRule)}`);
  lines.push(`${cont}    height: ${leaf(px(box[3]), "fixed")}`);

  // position mesurée, relative au coin intérieur du parent : le rendu reste fidèle au pixel
  if (parent) {
    const [ox, oy] = innerOrigin(parent);
    lines.push(`${cont}placement:`);
    lines.push(`${cont}  mode: absolute`);
    lines.push(`${cont}  anchor: { h: left, v: top }`);
    lines.push(`${cont}  offset: { x: ${px(box[0] - ox)}, y: ${px(box[1] - oy)} }`);
    lines.push(`${cont}  snap: { grid: 1px }`);
  }

  lines.push(...styleLines(node, cont));

  const text = textOf(node);
  if (text) {
    lines.push(`${cont}text:`);
    lines.push(`${cont}  key: ${quote(text.key)}`);
    lines.push(`${cont}  en: { current: ${quote(text.en)}, target: ${quote(text.en)} }`);
    lines.push(`${cont}  fr: { current: ${quote(text.fr)}, target: ${quote(text.fr)} }`);
  }

  const children = node.children ?? [];
  if (children.length) {
    lines.push(`${cont}children:`);
    const childIndent = indent + (dash ? 4 : 2);
    for (const child of children) {
      lines.push(...render(child, ctx, node, childIndent, true));
    }
  }
  return lines;
}

function header(screen, viewport) {
  return [
    "apiVersion: netbiodyn.design/v1",
    "kind: Layout",
    `id: ${screen.id}`,
    `title: ${quote(screen.title)}`,
    "notes: >",
    `  ${(screen.note ?? "Relevé du DOM réel.").replace(/\n/g, "\n  ")}`,
    `  Relevé et conversion automatiques (\`tools/extract-blocks.js\` puis`,
    `  \`tools/blocks-to-layout.mjs\`) : chaque nœud correspond à un bloc mesuré, rien n'est déduit`,
    "  à la main. Les hauteurs sont `fixed` à la valeur mesurée, le moteur de maquette ne calculant",
    "  pas les hauteurs automatiques ; les libellés reprennent le catalogue i18n du code.",
    "source:",
    "  files:",
    `    - ${screen.source}`,
    `  measured_at: ${screen.measured_at}`,
    `  viewport: [${viewport[0]}, ${viewport[1]}]`,
    "",
  ];
}

/* ------------------------------------------------------------------ programme */

const args = process.argv.slice(2);
const widthArg = args.find((arg) => /^\d{3,4}$/.test(arg));
const wanted = args.find((arg) => arg !== widthArg);
const BLOCK_DIR = widthArg ? path.join(BLOCKS, widthArg) : BLOCKS;
const outName = (file) => (widthArg ? file.replace(/\.yaml$/, `@${widthArg}.yaml`) : file);
let written = 0;
for (const screen of SCREENS) {
  if (wanted && screen.key !== wanted) continue;
  const blockFile = path.join(BLOCK_DIR, `${screen.key}.json`);
  if (!fs.existsSync(blockFile)) {
    console.warn(`! relevé absent : ${screen.key}${widthArg ? ` @ ${widthArg}` : ""}`);
    continue;
  }
  const data = JSON.parse(fs.readFileSync(blockFile, "utf8"));
  const root = prune(data.tree);
  const ctx = { prefix: screen.prefix, used: new Set() };
  const body = render(root, ctx, null, 0, false);
  body[0] = `id: ${screen.prefix}.page`;
  const lines = [...header(screen, data.viewport), "root:", ...body.map((line) => `  ${line}`), ""];
  const target = path.join(LAYOUTS, outName(screen.file));
  fs.writeFileSync(target, lines.join("\n"));
  console.log(`${outName(screen.file)} — ${countNodes(root)} nœuds`);
  written++;
}
console.log(`${written} fichier(s) écrit(s)`);
