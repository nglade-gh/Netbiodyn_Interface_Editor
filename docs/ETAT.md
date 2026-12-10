# État du projet — reprise de session

À lire en premier avec `README.md`, puis `docs/SCHEMA.md` et `docs/ARBRE-INTERFACES.md`.

## Ce qui existe

`NetBioDyn_Design/` — indépendant du code applicatif, non versionné (aucun dépôt git).

| Élément | État |
| --- | --- |
| `docs/SCHEMA.md` | contrat `netbiodyn.design/v1` : propriétés `{current, target, locked, notes}`, `layout`, `responsive`, `placement`, `style`, `text`, **`css`** (projection HTML) |
| `docs/ARBRE-INTERFACES.md` | inventaire complet : écrans, éditeurs, dialogues, et ce qui reste à relever |
| `docs/ARCHITECTURE-EDITEUR.md`, `docs/WORKFLOW.md` | architecture de l'éditeur, boucle « tu modifies target → j'applique » |
| `tokens/design-tokens.yaml` | couleurs, typo, espacements, rayons, contrôles, paliers, `snap.default: 8px` |
| `layouts/01` … `layouts/14` | 14 fichiers : simulation, modèle (normal et expert), paramètres (écran et cartes), quatre éditeurs, deux dialogues — détail dans le README |
| `_measure/blocks/*.json` | arbre de blocs mesuré pour chaque écran généré |
| `_measure/screens.json`, `_measure/i18n.json` | liste des écrans à générer, catalogue EN→FR extrait du code |
| `tools/extract-blocks.js` | extracteur de blocs sémantiques (console / CDP) |
| `tools/blocks-prune.mjs` | élagage partagé par le générateur et le vérificateur |
| `tools/blocks-to-layout.mjs` | relevé → YAML (ids, rôles, tailles, `css`, `placement`, textes i18n) |
| `tools/verify-layout.mjs` | comptage + fidélité de position (0 px exigé) + identifiants |
| `tools/render-previews.mjs`, `tools/extract-dom.js` | SVG de contrôle, ancien extracteur détaillé |
| `editor/` | schéma / réaliste / **CSS**, grille en points, déplacement au clavier, aide, inspecteur, YAML, diff, export |
| `vendor/centyllion.css` | feuille compilée de l'application, copiée pour le rendu CSS |

## Décisions actées

- périmètre : **tout** ce qui est dessiné — écrans, sous-onglets, éditeurs, dialogues ;
- **la mesure fait foi** : les YAML générés viennent du DOM réel, jamais d'une lecture du code ;
  un écran = un relevé, un fichier, un rendu, une vérification (`verify-layout.mjs`) ;
- **position mesurée** : chaque nœud porte un `placement` absolu relatif à son parent, ce qui rend
  le rendu fidèle au pixel ; les contraintes de flux restent décrites (`display`, `direction`,
  `gap`…) pour comprendre l'intention ;
- **un fichier = un écran ou une carte de sous-onglet** ; une barre d'onglets partagée n'est
  décrite qu'une fois ; un sous-composant (ligne de réaction, ligne de propriété) est décrit dans
  son parent, pas dans un fichier séparé ;
- **quatre axes CSS indépendants, appliqués à un rendu HTML réel** : l'aperçu est une iframe qui
  charge la feuille compilée de l'application (`vendor/centyllion.css`) et rejoue chaque bloc avec
  sa balise et ses classes mesurées. Les cases n'ajoutent pas du CSS, elles **éteignent une couche**
  quand on les décoche : Position (géométrie mesurée en absolu, sinon flux Bulma), Formes (rayon,
  bordure, ombre), Style (fond, couleur), Texte (libellés réels, sinon identifiants) ;
- **édition CSS par bloc** : `Ctrl+clic` dans l'aperçu ou l'explorateur, ou l'onglet CSS, ouvrent la
  même popup et écrivent des `target` ;
- `target = current` à la création ; une proposition (traduction, correction) va en `annotations`,
  pas en `target` ;
- réglages d'outil (mode, langue, grille) dans `localStorage`, jamais dans les YAML ;
- synchronisation : option 1 — le miroir `sync_from_chouette.sh` écrase les YAML locaux, donc on
  édite puis on **exporte** avant de resynchroniser.

## Prochaine séance

1. Relever les surfaces qui manquent, dans cet ordre : galerie (page plein écran), sélecteur de
   couleur (popover HSV), aide (`help.html`), un tutoriel, l'export de captures
   (`WorkFolderController`). Même méthode : `extract-blocks.js`, entrée dans `screens.json`,
   `blocks-to-layout.mjs`, `verify-layout.mjs`.
2. Descendre au niveau des sous-composants déjà identifiés : ligne de réaction complète (réactif,
   direction, produit, transfert de propriété), prédicat de comptage, changement de champ.
3. Glisser-déposer : le déplacement d'un bloc est fait (`placement.offset`) ; reste le
   réordonnancement des enfants et le changement de conteneur.
4. Comparer les quatre axes avec l'application et noter les écarts structurels dus à l'élagage
   (Bulma attend des enveloppes que le schéma ne décrit pas).

## Pièges rencontrés, à ne pas répéter

- **YAML** : un `:` suivi d'une espace casse une valeur simple ; une note contenant « : » doit être
  un scalaire de bloc `>`. Un titre valant `-` ou `?` doit être quoté — le générateur n'écrit un
  scalaire nu que s'il commence par une lettre ou un chiffre.
- **Un conteneur 0×0 anime ses enfants** (`.animated.fadeIn`) : l'extracteur doit le traverser au
  lieu de le sauter, sinon tout un éditeur disparaît du relevé.
- **`.editor` est en `display: contents`** : rectangle nul ; viser la carte visible
  (`.column.is-6 > div > div.editor > div > .box:not(.is-hidden)`), pas `.editor`.
- **Cinq cartes de sous-onglet dans le DOM**, une seule sans `is-hidden` : mesurer la visible.
- **Le mode expert ajoute des blocs** (« Simulation modifiers ») : relever le sur-ensemble (`02b`),
  comparer avec le mode normal (`02`).
- **Ne pas déduire la nature d'un contrôle de son intitulé** : lire `tagName` et `type` réels (les
  « huit préréglages de taille » étaient un seul `<select>` de 89 px).
- **Élagage partagé** : générateur et vérificateur doivent importer le même `blocks-prune.mjs`,
  sinon la comparaison position par position porte sur deux arbres différents et signale une
  dérive fantôme de plusieurs centaines de pixels.
- **Identifiants** : le libellé d'un champ donne l'identifiant (`agent.name`) ; pour un contrôle
  sans texte, le libellé du parent et la nature du contrôle (`agent.nameInput`, `agent.sizeSlider`).
- **Rayons « pilule »** : Bulma donne `border-radius: 290486px` aux boutons ronds ; toujours borner
  le rayon à la moitié de la boîte, sinon le SVG déborde.
- **Glisser-déposer** : ne rien écrire avant le relâchement (transform sur le groupe pendant le
  geste), ignorer un déplacement de moins de 3 px pour qu'un clic reste un clic, et quantifier par
  la grille au moment du commit.
- **`style:` généré** : le générateur écrit fond, couleur, bordure, rayon et police mesurés ; les
  valeurs par défaut de Bulma sont omises, donc un nœud sans `style:` a bien un fond transparent.
- **Variantes de largeur** : `_measure/blocks/<largeur>/*.json` sont produits par
  `node tools/blocks-to-layout.mjs 1440`, qui lit ce dossier et écrit `layouts/<nom>@1440.yaml`.
  Pour rejouer une mesure : servir `Centyllion/NetBioDyn_Forever/web/webroot`, fixer la fenêtre avec
  `Emulation.setDeviceMetricsOverride`, injecter `tools/extract-blocks.js`, charger le modèle
  `Gallery/Autopulse2.nbd2` via l'`input[type=file]` (DataTransfer), puis appeler `nbdBlocks` sur
  `div.columns.is-multiline.is-centered` (écrans entiers), la `div.box` la plus large (cartes
  Paramètres), la `div.column.is-6` visible (éditeurs) ou `.modal-card` visible (dialogues). Sans
  charger ce modèle, l'arbre est vide (74 nœuds au lieu de 272) : la mesure serait fausse.
- **Padding CSS à trois valeurs** : `0px 8px 8px` vaut haut, gauche/droite, bas — la gauche est la
  **deuxième** valeur. Les quatre outils qui lisent cette chaîne (`blocks-to-layout.mjs`,
  `render-previews.mjs`, `verify-layout.mjs`, `paddingOfNode` de `editor/app.js`) doivent appliquer
  la même règle, sinon un décalage de 6 ou 8 px apparaît sur les enfants et la vérification échoue.
- **Fenêtre simulée** : à la largeur de `source.viewport` (1280), la géométrie mesurée est rendue
  exactement. À une autre largeur, `reflow` désactive toute injection de géométrie et laisse la
  feuille de style remettre en page, avec `max-width:100%` sur chaque bloc — sans cette borne, un
  `.columns` imbriqué s'étire à la largeur de son contenu (4162 px observés). L'aperçu est alors
  en lecture seule : déplacer ou redimensionner écrirait une position qui n'est pas celle rendue.
- **Fantôme** : les cadres sont tracés par `outline` (aucun effet sur la géométrie) et non par
  `border`, qui décalerait les boîtes de 2 px ; `ghostKind()` les limite aux contrôles, aux
  fenêtres et aux zones d'affichage — cette dernière nature se lit souvent dans `labelClass`
  (`label journal-title`) et non dans la classe du conteneur (`column is-full`). La règle de
  sélection passe en dernier pour l'emporter.
- **Position écrite deux fois** : chaque déplacement (dépôt de souris, flèche) passe par
  `commitPosition()`, qui écrit `placement.offset` **et** `css.inline` (`left`/`top`) ; `current`
  garde la valeur mesurée d'origine, seul `target` bouge, sinon le diff perd sa référence.
- **Taille** : `commitSize()` écrit `layout.size.width/height` (+ `rule: fixed` si absent) et
  `css.inline.width/height`, et **seulement** les dimensions réellement tirées — sinon on inscrit
  une hauteur identique et le `diff` se remplit de bruit. Les poignées gauche et haute ne sont
  proposées qu'aux blocs en position absolue : ailleurs, elles ne pourraient pas déplacer le bloc.
- **Explorateur replié** : `defaultCollapsed()` ferme toutes les sections à l'ouverture du fichier ;
  `selectNode()` déplie les ancêtres du bloc choisi. Ne jamais recalculer l'ensemble replié à chaque
  rendu : les branches ouvertes à la main se refermeraient.
- **Hauteur** : la colonne des paramètres suit la fenêtre (576 px à 720, davantage avec Records) ;
  toujours épingler la fenêtre avec `Emulation.setDeviceMetricsOverride` et noter la valeur.
- **Vérification** : `node tools/verify-layout.mjs <fichiers>` jusqu'à 0 px de dérive, puis charger
  le fichier dans l'éditeur et contrôler les trois modes (schéma, réaliste, CSS).
- **Contexte** : un écran = un relevé + un fichier + un rendu + une vérification. Ne pas en ouvrir
  deux à la fois.
