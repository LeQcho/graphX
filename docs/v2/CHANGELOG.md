# Journal du programme GraphX 2.0

## Candidate locale 2.0.0-rc.3

- Le lecteur permet de retirer un média de sa bibliothèque et de supprimer une playlist. Un média cué ou référencé par un stinger ou un top reste protégé jusqu’à sa libération.
- Graphics affiche **Retirer la sélection** près du conducteur et permet de retirer les habillages inutilisés de sa médiathèque. Les copies sur disque restent disponibles pour les sauvegardes.

## Candidate locale 2.0.0-rc.2

- Graphics, le lecteur, le conducteur et Régie s’ouvrent dans l’onglet courant. Quand Graphics porte une capture ou le son du match, l’ouverture d’un autre poste préserve son onglet.
- Le guide donne un parcours de répétition complet avec les médias du kit, la conduite du spectacle et les procédures de secours. [Guide utilisateur](GUIDE_UTILISATEUR.md)

## Candidate locale 2.0.0-rc.1

- Le CUE prépare un clip en silence et conserve son image au point IN. Les dossiers, les catégories de médias, les playlists et leurs points sont portables.
- Le lecteur prépare aussi le clip suivant pendant la diffusion du premier. Les fondus audio au point IN et au point OUT sont réglables par clip.
- Les modèles graphiques typés, le conducteur mixte et les commandes Companion partagent les mêmes instances que les postes de conduite.
- La régie propose la composition sous stinger et une sortie vidéo indépendante. Le retour peut viser le Preview courant, l’ancienne source Programme ou une entrée désignée. Le réalisateur garde la main sur le Preview. Un écart de source bloque la coupe.
- Le kit Mac Apple Silicon comporte son propre profil, les quatre helpers natifs, le module Companion et des exemples. Le kit Windows x64 réunit la conduite graphique du tournoi, son runtime Node et la page Companion XL. [Notes opérateur](VERSION_2.md) · [État des validations](RECETTE_2.md)

## 5 décembre 2026 — M1, candidate locale 0.4.3

- Architecture M0 approuvée. Échap respecte désormais la saisie et les dialogues du Studio. Le Studio et le lanceur indiquent la version servie par le moteur.
- Corpus de projets V1 gelé par SHA-256. Retour à la 0.4.2 testé avec les projets du corpus et les applications macOS isolées. [Bilan et preuves](M1_STABILISATION.md)

## 5 décembre 2026 — cadrage, phases 0 à 3

- Référence de départ : `main` et tag `v0.4.2` pointaient sur `9c8473d6b7527c7eb32b6de5cde130ea4cfaa428`. Le dépôt suivi était propre. Création de la branche documentaire `docs/graphx-v2-cadrage`.
- Exécution locale des suites Node et Companion, compilation du helper dans un répertoire temporaire, test des pixels, contrôle de signature de l'application distribuée et passage du banc Electron sur un profil temporaire. [Résultats et reproduction](TEST_STRATEGY.md)
- Audit du serveur, de la conduite, du Studio, du renderer, des sorties et des formats de données ; comparaison avec les outils d'habillage, de playout, d'orchestration et de replay. [Audit](GRAPHX_V1_AUDIT.md) · [Benchmark](COMPETITIVE_BENCHMARK.md)
- Ajout des exigences, propositions d'architecture et d'interface, plan de migration, stratégie de recette et décisions en attente. [Index et état](DEVELOPMENT_STATUS.md)

Le changement livré porte sur la documentation et les preuves du jalon. La version exécutable de référence reste la préversion 0.4.2. L'ouverture du développement V2 dépend de la validation de l'architecture par le propriétaire.
