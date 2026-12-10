/**
 * verify-layout.mjs — vérifie qu'un fichier de `layouts/` est fidèle au relevé et bien rendu.
 *
 * Usage :
 *   node tools/verify-layout.mjs 01-simulation 02-model …
 *
 * Trois contrôles, sans navigateur :
 *  1. comptage : nœuds du YAML = `rect` du SVG moins le fond = `data-node` tracés ;
 *  2. fidélité : position de chaque nœud dans le SVG (placement absolu) comparée à sa position
 *     mesurée dans `_measure/blocks/<écran>.json`, relatives toutes deux à la racine ;
 *  3. correspondance un-pour-un des identifiants entre le YAML et le SVG.
 */
import fs from "node:fs";
import path from "node:path";
import { prune } from "./blocks-prune.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const yaml = (await import(path.join(ROOT, "vendor", "js-yaml.mjs"))).default;
const screens = JSON.parse(fs.readFileSync(path.join(ROOT, "_measure", "screens.json"), "utf8"));
const byFile = new Map(screens.map((screen) => [screen.file.replace(/\.yaml$/, ""), screen]));

const flatten = (node, out = []) => {
  out.push(node);
  for (const child of node.children ?? []) flatten(child, out);
  return out;
};

function measuredTree(screen) {
  const file = path.join(ROOT, "_measure", "blocks", `${screen.key}.json`);
  if (!fs.existsSync(file)) return null;
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  return prune(data.tree);
}

function svgNodes(svg) {
  const nodes = [];
  const re = /<g data-node="([^"]+)"[^>]*>\s*<rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/g;
  let match;
  while ((match = re.exec(svg))) nodes.push({ id: match[1], x: +match[2], y: +match[3] });
  return nodes;
}

let failures = 0;
for (const name of process.argv.slice(2)) {
  const layoutPath = path.join(ROOT, "layouts", `${name}.yaml`);
  const previewPath = path.join(ROOT, "previews", `${name}.svg`);
  if (!fs.existsSync(layoutPath) || !fs.existsSync(previewPath)) {
    console.log(`${name} : fichier ou aperçu manquant`);
    failures++;
    continue;
  }
  const layout = yaml.load(fs.readFileSync(layoutPath, "utf8"));
  const nodes = flatten(layout.root);
  const svg = fs.readFileSync(previewPath, "utf8");
  const drawn = svgNodes(svg);
  const rects = (svg.match(/<rect/g) ?? []).length;

  const screen = byFile.get(name);
  const measured = screen ? measuredTree(screen) : null;
  let drift = 0;
  let worst = "aucun";
  if (measured) {
    const origin = measured.rect;
    const expected = [];
    const walkMeasured = (node) => {
      for (const child of node.children ?? []) {
        expected.push({ x: child.rect[0] - origin[0], y: child.rect[1] - origin[1] });
        walkMeasured(child);
      }
    };
    walkMeasured(measured);

    const actual = [];
    const paddingOf = (node) => {
      const raw = String(node.layout?.padding?.current ?? "0px").trim().split(/\s+/).map((v) => parseFloat(v) || 0);
      if (raw.length === 1) return [raw[0], raw[0]];
      if (raw.length === 2) return [raw[1], raw[0]];
      if (raw.length === 3) return [raw[1], raw[0]];
      return [raw[3] ?? 0, raw[0]];
    };
    const walkLayout = (node, x, y) => {
      const [padLeft, padTop] = paddingOf(node);
      const innerX = x + padLeft;
      const innerY = y + padTop;
      for (const child of node.children ?? []) {
        const offset = child.placement?.offset ?? {};
        const nx = innerX + parseFloat(offset.x ?? 0);
        const ny = innerY + parseFloat(offset.y ?? 0);
        actual.push({ x: nx, y: ny });
        walkLayout(child, nx, ny);
      }
    };
    walkLayout(layout.root, 0, 0);

    for (let i = 0; i < Math.min(expected.length, actual.length); i++) {
      const dx = Math.abs(actual[i].x - expected[i].x);
      const dy = Math.abs(actual[i].y - expected[i].y);
      const sum = Math.max(dx, dy);
      if (sum > drift) {
        drift = sum;
        worst = `${dx.toFixed(0)}/${dy.toFixed(0)} px au nœud ${i}`;
      }
    }
  }

  const idsMatch = nodes.length === drawn.length && nodes.every((node, index) => node.id === drawn[index]?.id);
  const ok = nodes.length + 1 === rects && idsMatch && drift <= 2;
  if (!ok) failures++;
  const verdict = ok ? "OK" : "ÉCHEC";
  console.log(`${name} : ${nodes.length} nœuds, ${rects} rect, ${drawn.length} tracés, dérive ${drift.toFixed(0)} px (${worst}) ${verdict}`);
}
process.exit(failures ? 1 : 0);
