# NetBioDyn Design

Maquettage et spécification ergonomique de l'interface de **NetBioDyn Forever**, indépendant du
code de l'application. Ce dépôt décrit l'interface existante en YAML, en produit des aperçus SVG,
et sert de source à un éditeur visuel de layouts.

Rien ici n'est exécuté par l'application : ces fichiers ne font que **décrire**.

## Structure

```
NetBioDyn_Design/
├── README.md                 ce fichier
├── docs/
│   ├── SCHEMA.md             contrat de données netbiodyn.design/v1 (à lire en premier)
│   ├── ARBRE-INTERFACES.md   inventaire complet des écrans, éditeurs et dialogues
│   ├── ARCHITECTURE-EDITEUR.md  architecture de l'éditeur visuel
│   └── WORKFLOW.md           boucle « je modifie → tu appliques »
├── tokens/
│   └── design-tokens.yaml    couleurs, typographie, espacements, rayons, contrôles, paliers
├── layouts/                  un fichier par écran, sous-onglet ou modale (voir docs/ARBRE-INTERFACES.md)
│   ├── 01-simulation.yaml    01…14 : simulation, modèle, paramètres, éditeurs, dialogues
│   └── index.json            liste régénérée par le générateur d'aperçus
├── components/               composants partagés par plusieurs écrans
├── annotations/              remarques datées, référencées par identifiant
├── previews/                 SVG générés depuis les YAML — ne jamais éditer à la main
├── editor/
│   ├── index.html            éditeur visuel (application statique)
│   ├── editor.css
│   ├── app.js                chargement, arbre, inspecteur, onglets, rendu, export
│   └── engine.mjs            moteur de maquette partagé avec le générateur
├── tools/
│   ├── extract-blocks.js     extracteur de blocs sémantiques (console du navigateur)
│   ├── blocks-prune.mjs      élagage commun du relevé
│   ├── blocks-to-layout.mjs  relevé → YAML (identifiants, rôles, tailles, textes i18n)
│   ├── verify-layout.mjs     contrôle comptage + position mesurée + identifiants
│   ├── render-previews.mjs   générateur YAML → SVG (Node, js-yaml vendorisé)
│   └── extract-dom.js        ancien extracteur DOM détaillé (console du navigateur)
├── vendor/
│   ├── js-yaml.mjs           js-yaml 4.1.0 (MIT), vendorisé pour un usage hors ligne
│   └── centyllion.css        feuille de style compilée de l'application (copie de
│                             web/webroot/css/centyllion.css), pour le rendu CSS
└── _measure/                 relevés bruts du DOM réel (JSON), pour mémoire
    ├── blocks/<écran>.json   arbre de blocs mesuré, source des YAML générés
    ├── screens.json          liste des écrans à générer (clé, fichier, source Kotlin)
    └── i18n.json             catalogue anglais → français extrait du code
```

## Commandes

```bash
node tools/render-previews.mjs                     # tous les layouts + régénère layouts/index.json
node tools/render-previews.mjs layouts/01-simulation.yaml   # un seul
node tools/blocks-to-layout.mjs                    # tous les écrans de _measure/screens.json
node tools/blocks-to-layout.mjs editor-agent       # un écran
node tools/verify-layout.mjs 09-editor-agent 01-simulation   # contrôle de fidélité
```

Aucune installation : Node ≥ 20 et le fichier `vendor/js-yaml.mjs` suffisent.

Éditeur visuel : servir le dossier puis ouvrir `/editor/`.

```bash
cd NetBioDyn_Design && python3 -m http.server 8096
# puis http://127.0.0.1:8096/editor/index.html
```

Pour comparer avec l'application réelle :

```bash
cd ../Centyllion/NetBioDyn_Forever/web/webroot && python3 -m http.server 8095
# puis http://127.0.0.1:8095/index.html
```

## L'éditeur visuel

Onglets latéraux de droite : **Propriétés**, **YAML**, **Diff**, **Notes**.

L'onglet **YAML** est éditable : le texte saisi est relu (400 ms après la dernière frappe, ou sur
« Appliquer ») et la maquette se met à jour. Un YAML invalide laisse la maquette sur le dernier
état valide et affiche l'erreur. Les deux sens fonctionnent donc : inspecteur → YAML → maquette, et
YAML → maquette.

- gauche : arbre des composants (un point orange signale un écart `current`/`target`) ;
- centre : maquette SVG cliquable, grille de placement optionnelle (pas de 1 à 24 px) ;
- droite : inspecteur du nœud sélectionné — `display`, `direction`, `justify`, `align`, `gap`,
  `padding`, boutons de **centrage** (6 positions), tailles avec `rule`, **minimum** et
  **maximum**, palier de résolution, **placement** (mode, ancre, décalage quantifié par la grille),
  **style** (couleur de fond et de texte avec pastille + jetons, bordure, épaisseur, rayon,
  opacité, police, taille, graisse), **texte EN/FR** quand le nœud en porte, notes et annotations ;
- bandeau : largeur de fenêtre simulée (1280 / 1024 / 768 / libre) et **export** des YAML + `diff.md` ;
- bandeau, **quatre axes CSS** indépendants, cumulables :
  - **Position (css)** (coché) : chaque bloc est posé à sa position mesurée (`placement` relatif au
    parent) ; décoché, la maquette retombe sur le flux calculé ;
  - **Formes (css)** : rayon, épaisseur et couleur de bordure mesurés ;
  - **Style (css)** : fond et couleur de texte mesurés ;
  - **Texte** : libellé réel du bloc (bouton, champ, titre) au lieu de l'identifiant et de la taille.
  Sans aucun axe : maquette annotée (rôle par couleur, identifiant, dimensions). Le sélecteur
  **EN / FR** choisit la langue des textes (`text:` du schéma) ; les préférences sont conservées
  dans le navigateur, jamais dans les YAML ;
- **fantôme** : les boutons, champs et fenêtres portent un cadre toujours tracé — trait plein pour
  les contrôles, pointillés pour les fenêtres, cartes et zones d'affichage (journal, console,
  courbes, tables) — quels que soient les axes cochés ; quand « Style (css) » est décoché, ces zones
  sont en plus remplies de gris très clair. Les trois couleurs se règlent dans l'onglet **Réglages** ;
- **zoom** : loupe sur la règle et l'aperçu, de 25 à 300 % par le menu et de 10 à 400 % par le champ
  numérique (réglage fin) ; une valeur libre s'affiche comme telle dans le menu ; la préférence est
  conservée ;
- **fenêtre simulée** : à la largeur du relevé (1280), la géométrie mesurée est exacte ; aux autres
  largeurs, l'éditeur charge la **variante mesurée** (`layouts/<nom>@1080.yaml`, `@1440`, `@1920`) —
  tous les écrans ont désormais leurs trois variantes, relevées dans la même session que le fichier
  de base ; à une largeur libre il interpole entre les deux relevés voisins. Dans tous les cas
  l'aperçu hors 1280 est en lecture seule ; une note sous l'aperçu le rappelle ;
- **règle** : au-dessus de l'aperçu, graduations tous les 10 px, hautes tous les 100 px avec la
  valeur, et marqueurs rouges aux quatre résolutions plus la largeur libre ; elle suit le
  défilement horizontal ;
- **grille** : points gris aux intersections, au-dessus de l'aperçu ; le pas du bandeau règle la
  finesse, la couleur et un espacement propre se règlent dans l'onglet **Réglages** ;
- **glisser-déposer** dans l'aperçu : le bloc suit la souris, le décalage est quantifié par la
  grille et écrit dans `placement.offset` au relâchement ; le clavier (flèches, `Maj` = 10 pas)
  fait la même chose ;
- **redimensionnement** : huit poignées sur le bloc sélectionné, taille quantifiée par la grille ;
  les poignées gauche et haute déplacent le bloc pour garder le bord opposé, et n'apparaissent que
  sur les blocs positionnés en absolu. La taille s'écrit dans `layout.size` et `css.inline` ;
- **onglet CSS** : `css` (balise, classes, type) et `style` (fond, texte, bordure, rayon, police)
  du bloc sélectionné ; **Ctrl+clic** sur un bloc, dans l'aperçu comme dans l'explorateur, ouvre la
  popup d'édition qui écrit des `target` ;
- **explorateur** : triangle `▶`/`▼` pour plier chaque bloc non feuille ; l'arbre s'ouvre replié
  (racine + sections) et déplie seulement le chemin du bloc sélectionné — une branche ouverte à la
  main ne se referme jamais toute seule ;
- **panneaux redimensionnables** : les deux séparateurs verticaux s'attrapent à la souris, les
  largeurs sont conservées ;
- les interactions sont identiques quel que soit l'axe : clic pour sélectionner, arbre, inspecteur,
  historique et export.

Limites assumées de cette version :

- un seul fichier de layout est chargé à la fois ; l'export produit ce fichier et le `diff.md` ;
- dans l'onglet YAML, le texte est réécrit à chaque modification faite dans l'inspecteur : la
  position du curseur n'est pas conservée si l'on édite à la main puis dans l'inspecteur ;
- l'export réécrit le YAML complet : les commentaires YAML ne sont pas conservés (les `notes` et
  `annotations` du schéma, eux, le sont) ;
- il n'y a pas de lien temps réel avec l'application : c'est une maquette de contrôle, pas un
  aperçu du rendu HTML final ;
- l'aperçu est du **HTML rendu par la feuille de style de l'application** (iframe, `vendor/centyllion.css`) :
  ce qui manque n'est donc pas le CSS mais ce que l'élagage a retiré — les icônes FontAwesome
  (chargées depuis un CDN par l'application) et quelques enveloppes Bulma intermédiaires, ce qui
  peut décaler un bloc de quelques pixels ;
- « Position (css) » décoché rend la mise en page de Bulma, pas celle de NetBioDyn : les blocs sans
  `placement` retombent dans le flux, ce qui sert à lire la structure, pas à juger le rendu ;
- le texte affiché est le libellé du bloc, pas la valeur d'un contrôle (le schéma ne décrit ni les
  options d'une liste ni la valeur d'un curseur).
- le glisser-déposer déplace un bloc (`placement.offset`) ; il ne réordonne pas encore les enfants
  ni ne change un bloc de conteneur.

## Versionnage

Le dossier est un dépôt git (branche `main`) ; le push vers le dépôt distant est fait à la main.

Sont versionnés : les `layouts/`, les `previews/` SVG, l'éditeur, les outils, les relevés de
`_measure/` (source des YAML générés) et la copie `vendor/centyllion.css`, indispensable au rendu.
Ne le sont pas : sorties temporaires, `node_modules/`, `.venv/`, et les sauvegardes
`_backup-netbiodyn-design/` qui vivent hors du dossier (voir `.gitignore`).

`vendor/centyllion.css` est un artefact de compilation de l'application : la recopier depuis
`../Centyllion/NetBioDyn_Forever/web/webroot/css/centyllion.css` après un changement de style.

Le dossier parent `NetBioDyn_Simulators/` n'est pas versionné ; `sync_from_chouette.sh` copie ce
dossier en excluant `.git`, donc l'historique ne voyage pas par rsync — le dépôt distant en est la
seule copie.

Depuis l'ajout de ce dépôt à la liste du script, il est traité comme les autres :

1. la première fois, dans `NetBioDyn_Simulators/NetBioDyn_Design` :
   `git init -b main` puis
   `git remote add origin https://github.com/nglade-gh/Netbiodyn_Interface_Editor.git` ;
2. `../sync_from_chouette.sh --push` : le script récupère l'historique de chouette — sur un dépôt
   sans commit il l'adopte tel quel, sans réécrire quoi que ce soit — synchronise les fichiers,
   puis pousse sur `origin`.

Sans dépôt initialisé, le script le signale et ignore l'étape git pour ce dossier.

## Comment modifier une interface

1. Ouvrir le YAML de l'écran dans `layouts/`.
2. Repérer le nœud par son `id` (les identifiants ne changent jamais).
3. Changer les valeurs **`target`** uniquement. `current` décrit ce qui existe dans le code :
   il n'est mis à jour qu'après application et nouvelle mesure.
4. Passer `locked: true` sur une propriété pour signifier « le code fait foi, ne pas y toucher ».
5. Ajouter une annotation sous le nœud concerné :

```yaml
annotations:
  - author: Nicolas
    date: 2026-12-09
    status: open
    text: "Regrouper les boutons de vue à droite de la barre d'affichage."
```

6. Régénérer les aperçus, puis transmettre les YAML.

## Conventions

- **Une propriété = `{ current, target, locked, notes }`** ; `target` vaut `current` à la création.
- Les tailles sont des **contraintes** (`rule: fill | hug | fixed | percent`), pas des coordonnées.
- Le positionnement en pixels n'existe que dans un bloc `placement` explicite, avec une ancre et une
  grille de magnétisme (`snap.grid`).
- Un jeton de design s'écrit `@catégorie.nom` (résolu depuis `tokens/design-tokens.yaml`).
- Un nœud décrit ce qui est **visible et manipulable**, pas chaque `<div>` de Bulma : la hiérarchie
  s'arrête au niveau où une décision de layout est prise.
- Une **carte de sous-onglet** est la racine de son fichier (`04` à `07`) ; la barre des
  sous-onglets est décrite une seule fois, dans `03-settings.yaml`.
- `code` (fichier, ancre, sélecteur) est obligatoire sur tout nœud que l'on veut pouvoir appliquer.

## État d'avancement

| Élément | État |
| --- | --- |
| Contrat de schéma v1 | écrit (`docs/SCHEMA.md`), étendu de `css` (projection HTML) |
| Jetons de design | écrits, valeurs relevées dans le CSS compilé |
| Générateur SVG | opérationnel, modèle flexbox simplifié |
| Chaîne de mesure | `extract-blocks.js` → `blocks-to-layout.mjs` → `render-previews.mjs` → `verify-layout.mjs` |
| Simulation | `01-simulation.yaml`, 247 nœuds, dérive 0 px |
| Modèle (normal / expert) | `02-model.yaml` 148 nœuds, `02b-model-expert.yaml` 153 nœuds |
| Paramètres | `03-settings.yaml` (écran complet, 154 nœuds) + `04`…`07` (cartes Environment, Curves, Model, Records) |
| Éditeurs agent / comportement / champ / modificateur | `09` 74, `10` 79, `11` 44, `12` 34 nœuds ; variantes riches `09b` 98, `10b` 110 |
| Dialogues À propos / Pochoir | `13-dialog-about.yaml`, `14-dialog-stencil.yaml` |
| Galerie, sélecteur de couleur, aide, tutoriels, captures | identifiés dans `docs/ARBRE-INTERFACES.md`, **non relevés** |
| Composants partagés | `components/button.yaml` (les lignes de réaction et de propriété sont décrites dans leur éditeur) |
| Éditeur visuel | quatre axes CSS (position, formes, style, texte), onglet CSS, popup Ctrl+clic, glisser-déposer, flèches, grille en points, aide, panneaux redimensionnables, arbre pliable |
| Glisser-déposer dans l'éditeur | déplacement d'un bloc par `placement.offset` ; réordonnancement et changement de conteneur à écrire |

Les mesures proviennent d'un relevé au navigateur à 1280 × 900 (fenêtre épinglée par
`Emulation.setDeviceMetricsOverride`) ; le viewport réel de chaque écran est noté dans son `source`.
Les fichiers `01`, `02`, `02b` et `03` à `14` sont générés depuis `_measure/blocks/` et vérifiés à
0 px de dérive par `tools/verify-layout.mjs`.
