# Éditeur visuel de layouts NetBioDyn — proposition d'architecture

Statut : proposition, à valider avant implémentation.
Périmètre : outil indépendant, qui lit et écrit les YAML de `NetBioDyn_Design` et ne touche jamais
au code de l'application.

---

## 1. Ce que l'outil fait et ne fait pas

Fait :

- charger les `layouts/*.yaml`, `components/*.yaml` et `tokens/*.yaml` du dépôt de design ;
- afficher une interface sous forme d'arbre de conteneurs et de zones, à l'échelle ;
- sélectionner un composant, modifier ses propriétés de layout (flex/grid, dimensions, marges,
  espacements, alignements, contraintes min/max) et ses propriétés graphiques ;
- déplacer un composant par glisser-déposer **dans son conteneur** (réordonnancement et
  changement de conteneur), sans jamais produire de coordonnées absolues ;
- mettre à jour les valeurs `target` du YAML, conserver `current` et `locked` intacts ;
- annoter un composant ou une zone ;
- afficher les différences `current` / `target` et exporter les YAML modifiés.

Ne fait pas :

- exécuter ni modifier la simulation, les modèles de données ou le code de l'application ;
- inventer des composants : l'arbre vient du YAML, l'outil ne peut pas en créer qui n'existent
  pas dans le code (il peut en revanche en proposer la spécification, marquée `status: proposed`) ;
- produire du code. La traduction `target` → code reste une étape manuelle, revue et testée.

---

## 2. Le contrat de données : un seul schéma pour la doc, les SVG et l'éditeur

C'est la décision structurante. La documentation (phases 1–5) et l'éditeur partagent exactement le
même schéma, sinon les deux divergent en une semaine.

### 2.1 Fichier de layout

```yaml
apiVersion: netbiodyn.design/v1
kind: Layout
id: simulation.workspace
title: Onglet Simulation
notes: >
  Écran principal : barre de temps, barre d'affichage, grille, journal, courbes.
source:
  files:
    - web/src/jsMain/kotlin/com/centyllion/client/controller/model/SimulationRunController.kt
    - web/src/jsMain/kotlin/com/centyllion/client/controller/model/SimulatorViewController.kt
viewport:
  reference: [1280, 720]     # taille de référence des mesures
  measured_at: 2026-12-09
root:
  id: simulation.workspace
  role: container            # container | region | widget | text | control
  code:                      # comment le retrouver dans le code
    selector: ".cent-main"
    file: web/src/jsMain/kotlin/.../ModelController.kt
    anchor: "override val container = Columns("
  layout:
    display: { current: flex, target: flex, locked: true }
    direction: { current: column, target: column, locked: true }
    gap: { current: 0px, target: 0px, locked: false }
    padding: { current: 0px, target: 0px }
    align: { current: stretch, target: stretch }
    size:
      width: { current: 1217px, target: 1217px, rule: "fill" }
      height: { current: 586px, target: 586px, rule: "fill" }
      min: { width: 0px, height: 0px }
      max: { width: none, height: none }
    resize: { behaviour: "grow", notes: "prend toute la largeur disponible" }
  style:
    background: { current: "#ffffff", target: "#ffffff" }
    fontSize: { current: 16px, target: 16px }
  children:
    - id: simulation.runBar
      ...
```

Règles du schéma :

- **une propriété = un objet** `{ current, target, locked, notes }` ; `target` vaut `current` à la
  création, `locked: true` signifie « le code fait foi, ne pas modifier » ;
- les valeurs sont **des contraintes**, pas des positions : `display`, `direction`, `flex`,
  `gap`, `padding`, `align`, `justify`, `grid`, `size.rule` (`fill` | `hug` | `fixed` | `percent`),
  `min`/`max`, `resize.behaviour` ;
- `code` porte les identifiants réels (fichier, sélecteur CSS, ancre textuelle) : c'est ce qui
  permet de retrouver le composant dans les sources et d'appliquer un `target` ;
- `children` ordonne les enfants, ce qui suffit à décrire l'ordre visuel en flex ;
- `annotations: [{author, date, text, status}]` au niveau du nœud ou du fichier.

### 2.2 Fichiers

| Fichier | Contenu |
| --- | --- |
| `tokens/design-tokens.yaml` | couleurs, échelle d'espacement, typographie, rayons, ombres, breakpoints |
| `layouts/<écran>.yaml` | un écran ou une vue (voir §4) |
| `components/<composant>.yaml` | composant réutilisé par plusieurs écrans (carte de galerie, barre de boutons, champ étiqueté…) |
| `annotations/*.yaml` | remarques datées, non structurantes, référencées par `id` |
| `previews/*.svg` | sortie générée depuis les YAML, jamais éditée à la main |

---

## 3. Technologies retenues

**Application web statique, modules ES, sans étape de build ni `node_modules`.**

| Brique | Choix | Justification |
| --- | --- | --- |
| Langage | JavaScript ES2022 (modules ES) | aucun transpileur ; le navigateur exécute directement |
| Rendu | SVG natif pour les zones + DOM HTML pour l'inspecteur | sélection, glisser-déposer et édition natives, sans framework |
| YAML | `js-yaml` vendorisé (fichier unique, licence MIT) | lecture/écriture fiable, hors ligne, pas de CDN |
| Style | CSS du projet réutilisé (`css/centyllion.css`) + une feuille d'appoint | l'éditeur ressemble à NetBioDyn sans dupliquer le thème |
| État | un store observable minimal (~80 lignes) | historique annuler/rétablir et diff `current`/`target` |
| Chargement | `fetch()` des YAML du dossier de design | aucune donnée en dur |
| Export | `Blob` + `<a download>` (+ ZIP seulement si nécessaire) | fonctionne sur tous les navigateurs, pas d'API Chrome-only |

Alternatives écartées :

- **Kotlin/JS + Gradle** : cohérent avec NetBioDyn, mais impose une chaîne Gradle et une
  bibliothèque YAML JVM/JS peu commode ; le gain de cohérence ne compense pas le coût.
- **React/Vite** : agréable, mais introduit `node_modules`, un build et une chaîne de mise à jour
  pour un outil interne de quelques écrans ; le DOM direct suffit.
- **Serveur Python (Flask)** : ajoute un processus à lancer et un état serveur, alors que tout le
  travail est local au navigateur.

Si l'outil grossit au-delà de ~3 000 lignes, migration possible vers Vite + TypeScript **sans
réécriture** : le code est déjà en modules ES, seul le chargement change.

---

## 4. Découpage de l'éditeur

Six modules, un fichier chacun :

1. `loader.js` — lit les YAML, vérifie `apiVersion`, résout les `components` référencés, normalise
   les propriétés (une valeur nue devient `{current, target}`).
2. `store.js` — arbre courant, sélection, historique, abonnements ; une seule source de vérité.
3. `renderer.js` — dessine l'arbre en SVG (une zone par nœud, libellée par `id`), applique les
   `target` et marque visuellement les propriétés modifiées (`current ≠ target`).
4. `inspector.js` — panneau latéral : champs numériques et menus pour `layout` et `style`,
   verrou `locked`, notes, bouton « revenir à current ».
5. `dnd.js` — glisser-déposer entre conteneurs compatibles ; refuse une cible dont le `display`
   ne peut pas l'accueillir ; met à jour `children` et, quand le nœud est en `placement.mode:
   absolute`, son `placement.offset` **quantifié par `snap.grid`** (magnétisme réglable : 1, 2, 4,
   8, 16, 24 px ou aucun) avec affichage optionnel de la grille de placement.
6. `export.js` — écrit les YAML avec `target` à jour, produit un `diff.md` lisible
   (`id`, propriété, current → target) destiné à la demande d'application dans le code.

Interface : bandeau (charger / exporter / état des modifications / **largeur de fenêtre simulée**),
arbre à gauche, maquette au centre, inspecteur à droite, zone d'annotations en bas.

L'inspecteur expose, pour le nœud sélectionné :

- **centrage** : boutons `gauche / centre / droite` (axe horizontal) et `haut / centre / bas` (axe
  vertical), qui écrivent `layout.justify`, `layout.align` ou `layout.centering` selon le mode ;
- **dimensions** : `rule` (fill / hug / fixed / percent), valeur, puis **minimum et maximum** ;
  l'éditeur refuse une valeur hors bornes et signale un contrôle sous sa taille minimale
  (`control.minTouch`, `control.button.minHeight`) ;
- **paliers de résolution** : un sélecteur 1280 / 1024 / 768 / libre applique les `responsive.breakpoints`
  à l'aperçu, sans modifier les YAML ; un palier peut être édité comme une surcharge de `target` ;
- **placement** : mode, ancre (9 positions), décalage, grille de magnétisme ;
- **style** : couleurs (avec jetons), police, bordure, rayon, ombre ;
- **verrou et notes**, avec retour à `current` propriété par propriété.

---

## 5. Boucle de travail avec toi

1. Tu ouvres l'éditeur, tu charges les YAML.
2. Tu modifies `target` (ou tu annotes), l'aperçu suit immédiatement.
3. Tu exportes : YAML modifiés + `diff.md`.
4. Tu me transmets l'archive ou les fichiers.
5. Je lis `diff.md`, je vérifie `locked`, j'applique dans le code source, je teste et je mesure au
   navigateur, puis je remets les `current` à jour dans les YAML.

---

## 6. Points à valider avant d'implémenter

Validés :

1. **Périmètre** : tout — écrans principaux, sous-onglets, éditeurs (grain, comportement, réaction,
   modificateur, champ), dialogues, galerie, aide, à propos, tutoriels.
2. **Glisser-déposer** : réordonnancement et changement de conteneur, jamais de pixels libres ;
   le seul positionnement en pixels passe par `placement` et reste quantifié par `snap.grid`.
3. **Écriture** : export par téléchargement (YAML + `diff.md`), aucun serveur.

Reste à trancher : la grille de placement par défaut (proposée à 8 px, choix 1/2/4/8/16/24/aucun).
