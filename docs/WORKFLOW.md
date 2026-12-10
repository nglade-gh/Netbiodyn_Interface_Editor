# Boucle de travail

## 1. Tu modifies

- tu ouvres un fichier de `layouts/` (ou tu passes par l'éditeur visuel) ;
- tu changes des valeurs **`target`**, tu ajoutes des `annotations` ;
- tu ne touches ni `current`, ni les `id`, ni `locked` ;
- tu régénères les aperçus si tu veux voir le résultat hors éditeur :
  `node tools/render-previews.mjs`.

## 2. Tu me transmets

Les fichiers YAML modifiés (ou l'archive exportée par l'éditeur, qui contient les YAML et un
`diff.md`).

## 3. J'applique

1. je lis le `diff.md` : `id`, propriété, `current` → `target` ;
2. je vérifie que chaque `id` existe encore dans le code et que la propriété n'est pas `locked` ;
3. j'applique les changements **dans le code source**, un écran à la fois, sans toucher au
   fonctionnement (simulation, modèles, interactions) ;
4. je construis, je lance les tests, je mesure au navigateur ;
5. je mets à jour `current` dans les YAML avec les valeurs réellement mesurées, et je remets
   `target = current` là où le changement est appliqué ;
6. je te renvoie la liste des propriétés appliquées, celles qui ont dû être adaptées et celles qui
   restent en attente, avec la raison.

## 4. Règles

- une modification de layout n'est **jamais** une demande de modification fonctionnelle : si un
  `target` implique un changement de comportement, je le signale au lieu de l'appliquer ;
- une propriété `locked: true` n'est pas appliquée : je te le dis ;
- un `id` inconnu ou un nœud disparu est signalé, jamais deviné ;
- aucune suppression de composant sans accord explicite ;
- les identifiants et les relations fonctionnelles existantes sont conservés.
