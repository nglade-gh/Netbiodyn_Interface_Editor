# Arbre des interfaces de NetBioDyn Forever

Inventaire de **tout ce qui est dessiné** par l'application, et de son état dans cette maquette.
Établi par inspection du code (`web/src/jsMain/kotlin/com/centyllion/client/…`) et par relevé du
DOM réel. Un fichier de `layouts/` couvre un écran, un sous-onglet ou une boîte modale ; un
sous-composant réutilisé (ligne de réaction, ligne de propriété) est décrit dans son parent.

## 1. Cadre permanent

| Bloc | Contenu | Fichier de maquette |
| --- | --- | --- |
| Barre principale | NetBioDyn · Gallery · New Model · Import · Save As · Tutorial · Help · About · Expert Mode | `01-simulation` (présente sur tous les écrans) |
| Onglets principaux | Simulation · Model · Settings | `01`, `02`, `03` |
| Colonne de structure | Agents · Fields · Behaviours · **Simulation modifiers** (mode expert uniquement) | `02`, `02b` |

**Mode normal / mode expert** : la case « Expert Mode » de la barre principale déplie la section
« Simulation modifiers » et ses commandes, et rend visibles les blocs de programmation. Le mode
expert est le **sur-ensemble** : `02b-model-expert.yaml` le décrit intégralement, `02-model.yaml`
décrit le mode normal.

## 2. Onglet Simulation — `01-simulation.yaml` (247 nœuds)

- barre d'état de simulation : pas courant, 0–50 fps, saturation, « Display others » ;
- barre d'outils de dessin : Fill, pinceau Fine / Small / Medium / Large, Copy, Cut, Paste,
  Stencil, Erase, Deselect, Toric, Overwrite ;
- colonne des compteurs : Step, effectifs par agent et par champ ;
- journal (`journal-panel`) et canevas de simulation.

## 3. Onglet Model — `02-model.yaml` (148) et `02b-model-expert.yaml` (153)

- en-tête d'édition (actions sur l'élément sélectionné : ajouter, dupliquer, supprimer) ;
- colonne de structure : une carte par agent, par champ, par comportement, par modificateur ;
- zone d'édition : « Select a element to edit it » tant que rien n'est sélectionné, puis l'un des
  cinq éditeurs ci-dessous.

### 3.1 Éditeur d'agent — `09-editor-agent.yaml` (60)

Informations (nom, identifiant) · Affichage (couleur, forme, taille, invisible) · Description ·
Behaviours of the agent (demi-vie) · Movement (vitesse, direction) · Boundary conditions
(gauche, droite, haut, bas) · Productions (un réactif par ligne, avec curseur) · Influences ·
Permeability · Properties (liste + « Add a property », identifiant 0 = âge).

### 3.2 Éditeur de comportement — `10-editor-behaviour.yaml` (71)

Nom · Description · Conditions (âge de simulation, seuils de champs, nombre de voisins — avec le
prédicat de comptage) · Boundary conditions · **Réactions** (réactif, direction, produit,
propriétés/transfert, `reactive → product`) · Speed · Field influences.

Une réaction n'a pas d'écran propre : `ReactionEditController` dessine une **ligne** dans la
section « Reactions ». Ajouter un réactif, choisir une direction ou copier une propriété sont des
commandes de cette ligne (`SourceReactiveSelectController`, `DirectionController`,
`PropertyTransferController`) — elles sont donc décrites dans ce fichier, pas dans un fichier
séparé.

Le relevé `10` correspond à un comportement simple. Pour les lignes elles-mêmes — trois réactions,
plusieurs lignes « Propriétés », plusieurs prédicats (âge, seuil de champ, nombre de voisins) et
leurs boutons d'ajout et de suppression — c'est `10b-editor-behaviour-rich.yaml` (124 nœuds) qui
sert de référence, variantes `@1080`, `@1440` et `@1920` comprises. Il a été relevé sur
« Agregation_PA » complété à trois réactions, deux transferts et quatre prédicats.

De même, `09b-editor-agent-rich.yaml` (96 nœuds, variantes comprises) montre l'éditeur d'agent avec
trois propriétés ajoutées : lignes nom / type / valeur par défaut et bouton « Add a property ».

### 3.3 Éditeur de champ — `11-editor-field.yaml` (25)

Nom · identifiant · Affichage (couleur, invisible) · Description · Demi-vie · Movement
(vitesse, torique) · Formula (formule d'évolution + aide) · Opacity.

### 3.4 Éditeur de modificateur — `12-editor-modifier.yaml` (19, mode expert)

Nom · identifiant · Description · Probability · Active · Condition (aide) · Actions (aide,
`FieldChangeController`). Le modificateur agit hors cellule, une fois par pas.

## 4. Onglet Settings — `03` puis `04` à `07`

| Sous-onglet | Fichier | Nœuds |
| --- | --- | --- |
| Écran Paramètres (structure, barre des cinq sous-onglets, carte Simulation) | `03-settings.yaml` | 154 |
| Environment | `04-settings-environment.yaml` | 33 |
| Curves | `05-settings-curves.yaml` | 4 |
| Model | `06-settings-model.yaml` | 2 |
| Records | `07-settings-records.yaml` | 16 |

## 5. Dialogues et surfaces flottantes

| Dialogue | État | Fichier |
| --- | --- | --- |
| À propos (« About NetBioDyn ») | relevé + généré | `13-dialog-about.yaml` (8) |
| Pochoir (« Load a stencil ») | relevé + généré | `14-dialog-stencil.yaml` (14) |
| Galerie (page plein écran, `GalleryController`/`ShowPage`) | identifié, **non relevé** | — |
| Sélecteur de couleur (popover HSV dans `.dropdown-menu`, `ColorSelectController`) | identifié, **non relevé** | — |
| Aide (`help.html`) | page statique hors application | — |
| Tutoriels (`TutorialLayer` + 8 tours) | identifié, **non relevé** | — |
| Journal détaillé, export de captures (`WorkFolderController`) | identifié, **non relevé** | — |

## 6. Comment ces fichiers sont produits

1. `tools/extract-blocks.js` — injecté dans la page de l'application, il rend un arbre de **blocs
   sémantiques** (champ, boîte, barre, contrôle) avec rect, style calculé, libellé et type réel du
   contrôle. Le brut va dans `_measure/blocks/<écran>.json`.
2. `tools/blocks-prune.mjs` — élague : un libellé de champ devient le texte de son bloc, une
   enveloppe d'un seul bloc sans texte disparaît.
3. `tools/blocks-to-layout.mjs` — écrit le YAML : identifiant dérivé du libellé, rôle, classe CSS
   d'origine, tailles mesurées, `placement` absolu (position relative au parent) et textes EN/FR
   tirés du catalogue i18n.
4. `tools/render-previews.mjs` — SVG de contrôle.
5. `tools/verify-layout.mjs` — vérifie que chaque nœud du SVG est **à sa position mesurée**
   (dérive 0 px exigée), que les comptages concordent et que les identifiants se correspondent.

Les écrans `01`, `02`, `02b` et `03` à `14` passent tous cette vérification ; il n'y a plus de
fichier écrit à la main.
