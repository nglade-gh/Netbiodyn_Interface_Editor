# Contrat de données — `netbiodyn.design/v1`

Documentation, aperçus SVG et éditeur lisent et écrivent **ce seul schéma**. Toute valeur décrit
une **contrainte** de layout ; les coordonnées absolues n'existent que dans le mode `placement`
explicite, et y sont quantifiées par une grille.

## 1. Forme d'une propriété

```yaml
gap: { current: 8px, target: 12px, locked: false, notes: "respiration entre les barres" }
```

- `current` : valeur mesurée dans le code aujourd'hui.
- `target` : valeur voulue ; **égale à `current` à la création**.
- `locked` : `true` ⇒ le code fait foi, l'éditeur interdit la modification.
- `notes` : annotation libre, affichée dans l'inspecteur.

Une valeur nue (`gap: 8px`) est acceptée en lecture et normalisée en `{current, target}`.

## 2. Unités

`px`, `%`, `rem`, `none`, `auto`. Les nombres nus sont des `px`. Les tailles `rem` sont conservées
telles quelles (le rendu de la maquette suppose 1 rem = 16 px).

## 3. Nœud

```yaml
id: simulation.centerColumn        # identifiant stable, jamais renommé
role: container                    # container | region | widget | control | text | canvas
title: Zone centrale
code:
  file: web/src/jsMain/kotlin/.../ModelController.kt
  anchor: "val centerColumn = Column("
  selector: ".columns > .column:nth-child(2)"
layout: { ... }                    # §4
placement: { ... }                 # §5, absent = flux normal
style: { ... }                     # §6
annotations: [ ... ]               # §7
children: [ ... ]                  # ordre = ordre visuel
```

## 4. `layout` — contraintes de flux

| Clé | Valeurs | Rôle |
| --- | --- | --- |
| `display` | `flex`, `grid`, `block` | mode de disposition des enfants |
| `direction` | `row`, `column` | axe principal (flex) |
| `wrap` | `nowrap`, `wrap` | retour à la ligne |
| `gap` | longueur | espace entre enfants |
| `padding` | longueur ou `haut droite bas gauche` | marges intérieures |
| `margin` | idem | marges extérieures |
| `align` | `start`, `center`, `end`, `stretch`, `baseline` | alignement sur l'axe **secondaire** (vertical en `row`) |
| `justify` | `start`, `center`, `end`, `space-between`, `space-around`, `space-evenly` | alignement sur l'axe **principal** |
| `centering` | `none`, `horizontal`, `vertical`, `both` | raccourci explicite : `both` = `align: center` + `justify: center` |
| `grid` | `{columns, rows, gap}` | uniquement si `display: grid` |
| `size.width` / `size.height` | `{current, target, rule}` | `rule` ∈ `fill`, `hug`, `fixed`, `percent` |
| `size.min` / `size.max` | `{width, height}` | bornes, `none` si absente |
| `resize` | `{behaviour, notes}` | `grow`, `fixed`, `shrink`, `ratio` |

`rule` est la clé du dimensionnement : `fill` = partage l'espace restant (`flex: 1`), `hug` =
épouse le contenu, `fixed` = valeur en px, `percent` = pourcentage du parent.

### 4.1 `layout.responsive` — tailles minimales et maximales, changements de résolution

Toute zone graphique, tout bouton, tout curseur porte ses bornes, exprimées **dans le nœud** et,
si nécessaire, **par palier de largeur** :

```yaml
layout:
  size:
    width:  { current: 300px, target: 300px, rule: percent }
    height: { current: 341px, target: 341px, rule: fill }
    min:    { width: 240px, height: 200px }
    max:    { width: 420px, height: 640px }
  responsive:
    strategy: clamp            # clamp | wrap | stack | hide | scroll
    breakpoints:
      - max-width: 1024px      # vidéoprojecteur, petite fenêtre
        size:
          width:  { target: 100%, rule: percent }
          min:    { width: 180px, height: 160px }
        layout:
          direction: { target: column }    # les barres passent l'une sous l'autre
      - max-width: 768px
        layout:
          strategy: { target: stack }
```

- `strategy` décrit ce qui cède quand la place manque : `clamp` (respecter `min`/`max`),
  `wrap` (retour à la ligne), `stack` (empiler), `hide` (masquer un élément secondaire),
  `scroll` (défilement interne) ;
- les paliers se lisent du plus large au plus étroit ; une clé absente d'un palier garde la valeur
  générale ;
- les bornes **non négociables** d'un contrôle sont dans les jetons
  (`control.minTouch`: 32 px de côté, `control.button.minHeight`: 30 px) : un bouton réduit par
  `clamp` ne descend jamais sous cette valeur, et l'éditeur signale la violation ;
- l'éditeur propose un sélecteur de largeur de fenêtre (1280, 1024, 768, libre) qui applique ces
  paliers à l'aperçu, sans toucher aux YAML.

## 5. `placement` — positionnement explicite (facultatif)

Par défaut un nœud suit le flux. `placement` n'apparaît que là où l'interface positionne
réellement un élément (superposition, pastille, poignée).

```yaml
placement:
  mode: absolute            # absolute | fixed | flow
  anchor: { h: center, v: top }   # left | center | right ; top | center | bottom
  offset: { x: 8px, y: -4px }     # décalage depuis l'ancre
  snap: { grid: 8px }             # quantification appliquée au glisser-déposer
  containingBlock: simulation.canvas
```

Règles :

- l'ancre décide du point de référence : `center` en horizontal centre l'élément dans son
  conteneur, `center` en vertical le centre en hauteur — c'est la façon de décrire un centrage
  absolu sans connaître les dimensions ;
- `offset` est toujours exprimé **par rapport à l'ancre**, jamais par rapport au coin ;
- l'éditeur écrit `offset.x` / `offset.y` en **propriétés** `{current, target}` : la position
  mesurée reste `current`, le déplacement demandé va dans `target`, et l'écart apparaît dans le
  `diff` comme les autres ;
- `snap.grid` est la grille de placement : le glisser-déposer et les champs numériques arrondissent
  à ce pas. `8px` par défaut, `0px` = aucun magnétisme ;
- l'éditeur masque la grille de placement par défaut et l'affiche quand elle est réglée ou sur
  demande.

## 5.1 `text` — contenu traduisible

```yaml
text:
  key: Model information              # clé i18n du code : page.i18n("Model information")
  en: { current: Model information, target: Model information }
  fr: { current: Informations du modèle, target: Informations du modèle }
```

`key` est la chaîne passée à `page.i18n(...)` dans le code ; `en` et `fr` sont les deux libellés
du catalogue (`core/src/commonMain/kotlin/com/centyllion/i18n/`). Modifier un `target` de langue
est une demande de **traduction**, pas de layout : elle suit le même circuit, mais elle est
appliquée dans les fichiers de langue et non dans le composant.

## 6. `style` — propriétés graphiques
```yaml
style:
  background: { current: "#ffffff", target: "#ffffff" }
  color: { current: "#4a4a4a", target: "#4a4a4a" }
  font: { family: Avenir, size: 16px, weight: 400, lineHeight: 1.5 }
  border: { width: 1px, style: solid, color: "#dbdbdb", radius: 4px }
  shadow: { current: none, target: none }
  opacity: { current: 1, target: 1 }
```

Les valeurs de couleur acceptent un jeton de `tokens/design-tokens.yaml` : `@color.primary`,
résolu à l'affichage et conservé tel quel à l'écriture ; les valeurs mesurées sont écrites telles
que le navigateur les rend (`rgb(...)`, `rgba(...)`), et les valeurs par défaut de Bulma (fond
transparent, texte `rgb(74, 74, 74)`, 16 px, Avenir, pas de bordure) sont omises.

L'éditeur applique ce bloc au layout par **trois axes indépendants** — formes (bordure, rayon),
style (fond, couleur de texte) — et le complète par un axe texte (libellés `text:`), sans charger
de feuille de style : ce qui est dessiné est exactement ce qui est écrit ici.

## 6 bis. `css` — projection HTML d'un nœud

```yaml
css: { tag: div, class: field is-horizontal }
# ou, pour un contrôle :
css: { tag: input, class: input, type: text }
```

`css` est **facultatif** et sert uniquement au rendu « CSS » de l'éditeur : il rejoue le nœud en
HTML avec sa classe Bulma d'origine, dans une iframe qui charge la feuille compilée de
l'application. Il ne remplace ni `role`, ni `layout`, ni `style` — c'est une trace de la structure
réelle, utile pour vérifier le rendu final, pas une deuxième source de vérité.

- `tag` : balise d'origine (`div`, `label`, `input`, `select`, `button`, `h1`, `p`…) ;
- `class` : liste de classes mesurée, sans les états éphémères (`is-active`, `is-hidden`,
  `animated`, `fadeIn`) ;
- `type` : type du contrôle (`text`, `range`, `checkbox`, `radio`, `submit`…) ;
- `labelTag` / `labelClass` : balise et classe du libellé d'origine, quand le texte du bloc vient
  d'un enfant `label.label` fondu dans le nœud (le rendu doit pouvoir le redessiner) ;
- `inline` : projection CSS de la position, écrite par l'éditeur à chaque déplacement
  (`left` / `top`, en `{current, target}`). C'est la valeur que le développeur reportera dans le
  code ; elle double `placement.offset` pour que l'onglet CSS et le `diff` parlent la même langue
  que la feuille de style.

Sans `css`, le rendu CSS retombe sur un `div` et sur les valeurs de `style`.

## 7. Annotations

```yaml
annotations:
  - author: Nicolas
    date: 2026-12-09
    status: open        # open | accepted | rejected
    text: "La barre du bas est trop dense ; regrouper les boutons de vue."
```

## 8. Fichier de layout — en-tête

```yaml
apiVersion: netbiodyn.design/v1
kind: Layout
id: simulation
title: Onglet Simulation
source: { files: [...], measured_at: 2026-12-09, viewport: [1280, 720] }
notes: >
  ...
root: { ... }            # le nœud racine, §3
```

## 9. Règles d'écriture (ce que l'éditeur ne fait jamais)

- modifier `current` : seul le cycle « appliquer puis re-mesurer » le met à jour ;
- modifier un nœud `locked: true` ;
- supprimer ou renommer un `id` ;
- changer l'ordre des `children` sans passer par le glisser-déposer ;
- écrire autre chose que des `target`, des `annotations` et `snap.grid` (réglage d'outil).
