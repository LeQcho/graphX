# M1 — stabilisation de GraphX V1

**5 décembre 2026.** L’architecture a été approuvée. La branche `feat/m1-stabilisation-v1` fournit la candidate locale **0.4.3**. Le tag `v0.4.2` et l’application macOS distribuée constituent le point de retour. Le schéma projet, le format d’archive et la version du module Companion restent compatibles.

## Conduite et saisie

Dans le Studio 0.4.3, Échap est laissé au champ, à l’éditeur de texte, au sélecteur ou au dialogue qui a le focus. Une composition IME ou un événement déjà traité par le contrôle n’envoie pas de commande de régie. Un brouillon saisi dans l’inspecteur continue à se sauvegarder. En conduite, un appui sur Échap retire toujours les couches. Maintenir la touche après avoir fermé un dialogue ne déclenche pas ce retrait. Le bouton **Tout couper** et la commande Companion restent disponibles.

**À chaque changement de version, recharger tous les onglets Studio avant la conduite.** Un onglet laissé ouvert peut se reconnecter au moteur tout en gardant son ancien code clavier. Vérifier la version dans le Studio et le lanceur. La 0.4.2 distribuée affichait 0.4.1 dans ces écrans ; pour le retour arrière, identifier la version courte dans les propriétés de l’application et dans le diagnostic. De retour en 0.4.2, utiliser la souris pour terminer une saisie hors dialogue : le risque Échap de cette version redevient applicable.

Test de non-régression sur le véritable Studio dans une fenêtre Chromium/Electron cachée : saisie et sauvegarde d’un libellé, champ texte, zone multiligne, recherche, liste, contenu éditable, composition signalée, fermeture de dialogue, répétition, puis un seul retrait autorisé. Le test vérifie les commandes reçues et les instances live. Le cas IME injecte l’état de composition ; une séance avec un clavier système particulier reste un essai opérateur. [Test clavier](../../tests/studio-escape.cjs) · [Rapport natif](preuves/rendu-m1.json)

## Projets figés

| Témoin | Usage dans la recette |
|---|---|
| Première lumière, schéma 1, 7 éléments | Export obtenu avec le moteur historique. Vérifier champs par défaut, normalisation et identifiants. |
| Tournoi de baby-foot, schéma 2, 6 éléments | Scènes, score/joueurs et horloges. Le projet reste à son emplacement public dans les exemples. |
| Archive portable GRAPHX2, 6 éléments | Deux ressources uniques, un PNG et un petit WebM VP9 avec alpha. Plusieurs cues partagent les mêmes octets. Vérifier liens, slots, empreintes et absence de duplication. |
| Conducteur à la limite, 250 éléments | Préserver l’ordre, les identifiants et les libellés, vérifier que le 251e est refusé. |
| Cas de rejet complémentaires | Scène imbriquée ou orpheline, média absent, archive corrompue et copie de secours après corruption du projet actif. |

Le manifeste fige les octets de douze fichiers, dont les quatre profils Companion et les exemples. Les empreintes de projets normalisés sont calculées avec le lecteur de référence. Les polices sont identifiées sur le Mac de test et la mire WebM est vérifiée au décodage. Aucun export personnel de prestation n’a été fourni. [Manifeste](../../tests/fixtures/v1/manifest.json) · [Provenance du corpus et limites](../../tests/fixtures/v1/README.md) · [Assertions](../../tests/v1-corpus.test.cjs)

## Retour arrière réellement exercé

1. **Serveurs V1 et M1.** Le banc extrait le serveur et les ressources du commit exact de `v0.4.2`. Chaque ouverture se fait dans un nouveau processus sur un port local éphémère. Le tag importe chaque projet et produit un profil témoin. La candidate vérifie sa copie, la modifie, l’exporte et redémarre hors antenne après une conduite simulée. La V1 reprend une copie du témoin, relit tous les médias, joue la cible attendue et la retire. Elle ouvre ensuite l’export modifié sur profil vierge. Le profil de départ et les fixtures gardent leurs empreintes. Les quatre récupérations depuis `.bak` passent. [Rapport par projet et chronométrage](preuves/rollback-m1.json)
2. **Applications macOS.** Le bundle distribué 0.4.2 et le bundle de la candidate démarrent successivement sur ce Mac, avec profils temporaires séparés. Le témoin portable multimédia est rouvert. La mire PNG rendue et la trame transparente donnent les mêmes empreintes dans les deux moteurs, puis après retour. Le renommage effectué sur la candidate est conservé à l’import de son archive dans un profil vierge de 0.4.2. Le témoin conserve son nom d’origine. La scène de tournoi avec score et minuteur en pause est comparée sur les deux versions. [Preuve de retour des paquets](preuves/paquets-m1.json)
3. **Régression.** **90 tests réussis** sous Node 24.22.3, puis les mêmes 90 sous le Node 22.23.4 de Companion. **14 contrôles Electron réussis**, incluant le clavier, les pixels alpha, le programme multicouche et la page de sortie OBS. Dans ce dernier essai les compteurs ont indiqué 50 images/s sur la fenêtre courte à quatre couches. Le G2 a été énuméré en lecture seule. [Node 24](preuves/tests-m1.tap) · [Node 22](preuves/tests-m1-node22.tap) · [Electron](preuves/rendu-m1.json)
4. **Hôte du lanceur Windows.** Le point d’entrée livré `app/windows-host.cjs` a été lancé avec le Node 22 de ce Mac dans la disposition de fichiers attendue par le paquet Windows. Sur profil neuf, il a annoncé READY, chargé le tournoi de six éléments puis émis LIVE et IDLE lors d’un GO/OUT. À la fermeture de son entrée standard, il a quitté avec le code 0. Une seconde ouverture a restitué le projet renommé, hors antenne. Le démarrage de l’exécutable WinForms sur Windows reste une validation distincte.

**Observation pour le futur lecteur.** Sur l’habillage WebM du corpus, un prélèvement effectué immédiatement après `loadeddata` a donné une image entièrement transparente lors d’un lancement à froid. Les niveaux 0/128/255 ont ensuite été retrouvés. M4 devra acquitter une première image réellement prête à être présentée avant d’annoncer Cued. [Conditions de l’essai](../../tests/fixtures/v1/README.md)

Pour rejouer le test logiciel depuis le dépôt disposant du tag puis exécuter les suites :

```sh
node scripts/verify-v1-rollback.cjs
node --test tests/*.test.cjs companion/companion-module-graphx-studio/tests/*.test.js
```

Le premier script affiche le rapport JSON après vérification de toutes les assertions. Ses dossiers de travail sont temporaires. Pour rejouer la recette clavier sur le Mac depuis les sources M1 avec le runtime Electron et le helper de `build/`, utiliser un profil neuf et un port local libre.

```sh
graphx_m1_qa=$(mktemp -d "${TMPDIR:-/tmp}/graphx-m1-qa.XXXXXX")
mkdir -p "$graphx_m1_qa/profil"
GRAPHX_DATA_DIR="$graphx_m1_qa/profil" GRAPHX_QA_DIR="$graphx_m1_qa/rendu" \
GRAPHX_NO_OPEN=1 GRAPHX_QA=1 GRAPHX_PORT=49588 GRAPHX_URL_FILE="$graphx_m1_qa/url.txt" \
  build/electron/Electron.app/Contents/MacOS/Electron .
node -e 'const r=require(process.argv[1]); require("node:assert/strict").deepEqual([r.result,r.checks.length],["PASS",14])' "$graphx_m1_qa/rendu/report.json"
```

Le rapport historique de la 0.4.2 compte 13 contrôles. [Procédure et prérequis du témoin historique](TEST_STRATEGY.md)

## Repli opérateur

- Hors antenne, quitter proprement l’ancienne application et conserver une copie du profil de prestation complet, de son magasin de médias, de l’archive portable, des pages Companion et des sons personnalisés du navigateur. Conserver une copie intacte du témoin et réserver un dossier de données différent à la candidate.
- Si le repli intervient en prestation, reprendre d’abord une source sûre depuis le mélangeur, retirer le DSK GraphX et isoler la voie audio concernée. Quitter la candidate, puis ouvrir explicitement l’application **0.4.2** avec une copie de travail du témoin. Dans un terminal macOS avec la variable `GRAPHX_DATA_DIR` affectée à ce dossier, lancer le binaire `Contents/MacOS/graphX` du bundle voulu. Le double-clic seul suit le profil habituel du poste.
- Rouvrir les Studios, vérifier le port de Companion et l’URL OBS, le nom du projet, le prochain GO, le nombre de couches actives et les médias. Tester sur le retour hors antenne avant de réaffecter la sortie. Conserver séparément les changements de la candidate pour la réconciliation. [Procédure complète](MIGRATION_PLAN.md)

## Décision de sortie

Le correctif clavier, le gel du corpus et la restauration logicielle sont validés sur ce poste. La vérification d’OBS porte sur sa page de rendu et celle de Companion sur le client et ses tests. Windows natif, la surface physique, le repli au pupitre et sa durée de bout en bout requièrent un essai sur la régie cible et la validation de sa fiche de câblage. La candidate macOS est signée ad hoc pour essais locaux. Le lecteur vidéo indépendant appartient à un lot ultérieur.
