/**
 * blocks-prune.mjs — élagage commun d'un relevé de blocs (`tools/extract-blocks.js`).
 *
 * Partagé par le générateur et le vérificateur : les deux doivent voir exactement le même arbre,
 * sinon la comparaison position par position n'a plus de sens.
 */

/**
 * Ne garde que les blocs qui portent une décision de layout :
 *  - le libellé d'un champ (`label.label`) devient le texte de son bloc, il n'est pas un nœud ;
 *  - une enveloppe d'un seul bloc et sans texte est supprimée, sauf si c'est une surface visible
 *    (`.box`, `.card`, `.modal`, `.tabs`) : le bloc enfant reprend sa place.
 *  - un bloc sans texte, sans contrôle et sans enfant n'est pas dessiné.
 */
export function prune(node) {
  if (node.flatten) {
    node = { ...node, flatten: undefined, children: node.children, rect: node.children[0]?.rect ?? [0, 0, 0, 0], cls: "", tag: "div", label: "" };
  }
  let kids = (node.children ?? []).map((child) => prune(child)).filter(Boolean);
  const cls = node.cls ?? "";

  const labelChild = kids.find((child) => child.tag === "label" && /(^|\s)label(\s|$)/.test(child.cls ?? ""));
  if (labelChild && !node.label) {
    node.label = labelChild.label ?? "";
    node.labelTag = labelChild.tag;
    node.labelClass = labelChild.cls;
    kids = kids.filter((child) => child !== labelChild);
  }

  if (kids.length === 1 && !node.label && !node.control && !/(^|\s)(box|card|modal|tabs)(\s|$)/.test(cls)) {
    return kids[0];
  }
  if (!node.control && !node.label && kids.length === 0) return null;
  node.children = kids;
  return node;
}
