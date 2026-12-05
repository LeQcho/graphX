# Stratégie de tests et critères de recette

La campagne de la **candidate 2.0.0-rc.1** dispose d’un [registre des vingt scénarios](RECETTE_2.md). Les mesures 0.4.2 et M1 ci-dessous restent les références de non-régression.

**Référence retenue au 5 décembre 2026.** La V1 désigne ici la préversion distribuée `v0.4.2` au commit `9c8473d6b7527c7eb32b6de5cde130ea4cfaa428`. Elle fournit un comportement de comparaison pour les projets, les touches, les images et les commandes déjà utilisés en régie. Les nouveaux chemins de sortie, d'audio et de contrôle ATEM ont leur propre qualification. Le registre de résultats matériels distingue l'énumération du G2 de l'essai historique du 12 novembre. [Résultats au banc](HARDWARE_VALIDATION.md)

## Référence réellement exécutée

| Exécution | Résultat et portée |
| --- | --- |
| Node.js `v24.22.3`, macOS `27.2.1` arm64 | **82/82** dans l'exécution TAP combinée, zéro échec et zéro test ignoré. 62 tests sous `tests/`, dont le contrat C++ natif exécuté sur Darwin, et 20 sous `companion/companion-module-graphx-studio/tests/`. Les clients HTTP/SSE emploient de vrais serveurs locaux selon le cas. Le moteur, le pilote ou la surface sont doubles de test dans d'autres cas. Le paquet Companion 0.4.1 déclare Node `^22.20` et l'app `>=22`. Le second passage avec le **Node 22.23.4 embarqué par Companion** obtient également 82/82, zéro échec et zéro test ignoré. L'essai du véritable module chargé dans Companion avec sa surface physique reste distinct. [TAP Node 24](preuves/tests-v042.tap) · [TAP Node 22](preuves/tests-v042-node22.tap) |
| Electron 45.1.0, fenêtre hors écran, données d'essai isolées | **13 contrôles réussis**. Démarrage transparent, signal de vie sur image statique, comparaison des pixels après édition et mise à jour live, sept modèles, quatre couches, scène groupée, proxy 960 × 540 horodaté, PNG corrompu refusé et retrait ramenant les 2 073 600 pixels à alpha zéro. La page OBS a rejoint le programme dans Chromium. L'incrustation dans un OBS installé relève d'un essai distinct. [Rapport des contrôles](preuves/rendu-v042.json) |
| Rendu 1920 × 1080 sous quatre couches | **50 images/s** au relevé court de `server.status.render` après une attente de trois secondes. `frames: 903` est un compteur cumulé depuis le démarrage du renderer. Le relevé n'établit ni percentile de temps d'image, ni cadence physique, ni endurance. La mire restitue les alphas mémoire 0, 64, 128, 192, 255 et le BGRA prémultiplié attendu. [Contrôles source](../../app/qa.cjs) |
| Helper et matériel | Compilation du helper avec Clang, `--pixel-test` réussi et signature ad hoc du bundle de préversion vérifiée. Le test C++ de négociation emploie un faux pilote et des vecteurs de pixels Ay10. Le scan réel a identifié l’ATEM Mini Extreme ISO G2 via Desktop Video 15.2 avec des en-têtes SDK 15.3. Ce passage a seulement interrogé le périphérique. Aucune sortie ou commutation matérielle n'a été activée. La phrase fixe `limits` du rapport porte sur le SDI physique, l'objet `hardware` rapporte le connecteur interne détecté. [Test natif](../../tests/native-output.cpp) · [Détail du scan](preuves/rendu-v042.json) |

### Charge observée sur le poste de référence

Un deuxième passage isolé de la QA Electron a servi à la mesure sur **Apple M3 Pro, 18 Gio de mémoire unifiée**, pendant la séquence lower third + logo + ticker + score. Sur **3,57 s cumulées d'intervalles comparables**, l'arbre de processus Electron a consommé en moyenne **25,8 % d'un cœur CPU** ; le maximum observé de la somme des RSS a été de **1 206,8 Mio**. Les pages partagées peuvent être comptées dans plusieurs RSS. Ce chiffre est une mesure de résidences cumulées, pas une mesure de mémoire physique exclusive. La charge GPU, le pipe de pixels en diffusion physique, la lecture vidéo et la tenue longue restent à mesurer. [Échantillons et calcul](preuves/charge-v042.json)

Pour répéter le profilage, utiliser la même QA, un nouveau répertoire de données et un port isolé. Toutes les 0,5 s environ, relever `ps -axo pid=,ppid=,time=,rss=` et reconstituer uniquement les descendants du PID Electron de test, racine incluse. Lire l'état sur l'URL de cette instance. Garder les intervalles dont l'arbre est stable et dont les deux bornes affichent les quatre mêmes couches. Calculer `100 × somme des deltas de temps CPU / somme des durées monotones` ; convertir la somme des RSS en Mio à chaque point. Garder le maximum observé, les échantillons et la cadence du renderer. Pour une régression, répéter sur le même Mac à conditions comparables et mesurer la dispersion avant de fixer un seuil.

### Reproduire sur un Mac d'essai

Prendre le code exact du tag dans un répertoire réservé au test. Installer Node, les Command Line Tools Apple et disposer d'une session graphique macOS. Pour le second passage Node, employer le binaire 22.23.4 du bundle Companion installé sur le poste de référence ou un binaire vérifié de la même version. Pour reproduire le renderer, utiliser le runtime de développement arm64 `build/electron/Electron.app` version 45.1.0 et un helper du tag à `build/graphx-output`. Ces fichiers ignorés par Git sont à approvisionner sur un clone neuf. La commande `sh scripts/build-engine.sh` construit et signe le helper dans **ce clone d'essai**. Le pilote Desktop Video est nécessaire pour comparer un inventaire de périphériques. La machine hôte doit autoriser les sockets loopback et l'exécution du renderer natif. Une recette bloquée par ces prérequis se consigne comme non exécutée.

Depuis la racine du tag dans le même terminal, exécuter les commandes suivantes. Le dossier neuf isole l'état de régie, le verrou d'instance Electron et les médias. Le port de test proposé est celui de la campagne du 5 décembre. L'application choisit un port libre en cas de collision et consigne l'URL effective dans `url.txt`. Conserver le répertoire temporaire jusqu'à l'extraction des preuves.

```sh
set -eu
[ "$(git rev-parse v0.4.2^{commit})" = 9c8473d6b7527c7eb32b6de5cde130ea4cfaa428 ]
[ "$(git rev-parse HEAD)" = "$(git rev-parse v0.4.2^{commit})" ]
graphx_test_dir=$(mktemp -d "${TMPDIR:-/tmp}/graphx-v042.XXXXXX")
mkdir -p "$graphx_test_dir/userdata" "$graphx_test_dir/qa"
node --version
sw_vers -productVersion
uname -m
node --test --test-reporter=tap tests/*.test.cjs \
  companion/companion-module-graphx-studio/tests/*.test.js > "$graphx_test_dir/tests.tap"
tail -n 8 "$graphx_test_dir/tests.tap"
graphx_node22='/Applications/Companion.app/Contents/Resources/node-runtimes/node22/bin/node'
"$graphx_node22" --version
"$graphx_node22" --test --test-reporter=tap tests/*.test.cjs \
  companion/companion-module-graphx-studio/tests/*.test.js > "$graphx_test_dir/tests-node22.tap"
tail -n 8 "$graphx_test_dir/tests-node22.tap"

clang++ -std=c++17 -O3 -DNDEBUG -mmacosx-version-min=12.0 \
  engine/main.cpp engine/vendor/DeckLinkAPIDispatch.cpp \
  -framework CoreFoundation -pthread -o "$graphx_test_dir/graphx-output"
"$graphx_test_dir/graphx-output" --pixel-test
codesign --verify --deep --strict 'release/graphX-0.4.2.app'

GRAPHX_DATA_DIR="$graphx_test_dir/userdata" GRAPHX_QA_DIR="$graphx_test_dir/qa" \
GRAPHX_NO_OPEN=1 GRAPHX_QA=1 GRAPHX_PORT=49579 GRAPHX_URL_FILE="$graphx_test_dir/url.txt" \
  'build/electron/Electron.app/Contents/MacOS/Electron' . > "$graphx_test_dir/electron.log" 2>&1
node -e 'const r=require(process.argv[1]); if(r.result!=="PASS" || r.checks.length!==13) process.exit(1); console.log(r.result,r.checks.length,r.renderUnderFourLayers.fps)' "$graphx_test_dir/qa/report.json"
```

La vérification `codesign` requiert une copie du bundle de préversion à l'emplacement indiqué et établit son intégrité de signature ad hoc. Le helper du dossier temporaire permet de tester le code recompilé. L'application lancée depuis les sources utilise le helper de `build/`. L'argument final `.` du runtime désigne le projet contenant `app/qa.cjs`. Le paquet distribué exclut ce fichier. Évaluer son installation, son démarrage et le lancement du navigateur au cours d'une recette de packaging dédiée. [Construction du helper](../../scripts/build-engine.sh) · [Composition du bundle](../../scripts/package.cjs) · [Initialisation Electron](../../app/main.cjs)

## Niveaux de preuve

| Niveau | Exécution, observation, limites |
| --- | --- |
| **Implémenté** | Identifier commit, chemin de code et point d'entrée utilisateur. Associer une exigence et une preuve d'exécution ou garder le statut « implémenté, test à réaliser ». |
| **Testé logiciellement** | Unitaires, intégrations avec processus réels, rendu sur pixels, simulation déterministe. Chaque rapport précise quel processus tourne réellement et quels périphériques sont remplacés. Une signature de fonction enregistre une intention, un callback de présentation enregistre une autre étape. |
| **Expérimental** | Une implémentation ou un prototype existe avec un risque identifié, par exemple une compensation encore non étalonnée. Consigner ce risque et limiter le profil de sortie proposé en production. |
| **Validé sur matériel** | Associer profil précis, signal mesuré après la chaîne, conditions, durée, nombre de répétitions, résultat et personne qui accepte. La détection d'un boîtier ne valide que l'énumération. |
| **À développer / à exécuter** | Un contrat ou un scénario écrit décrit la cible. Marquer la fonctionnalité non implémentée et/ou l'essai non exécuté au stade actuel. Un échec ou un résultat non concluant garde sa trace et son incident. |

### Couverture logicielle à construire par lot

| Domaine et point de départ | Méthode et oracle |
| --- | --- |
| Modèles, médias et migration | Prendre le corpus V1, restaurer sur poste vierge, exporter puis rouvrir dans V2. Comparer ordre, identifiants stables, liens de scène, durées, alpha, médias par empreinte, résultats des commandes Companion et captures de référence. Ajouter fichiers VFR, ratio différent, absence de piste audio/alpha, alpha mal déclaré, fichier tronqué, doublons et fichiers manquants. Vérifier la lisibilité de l'original V1 après échec. [Corpus de migration](MIGRATION_PLAN.md) |
| Rendu et composition | Figer polices, facteurs d'échelle, espace, écran et horloge d'animation. Comparer exactement les régions invariantes et les échantillons de la mire. Tolérance documentée dans les régions anticrénelées si versions de polices/renderer diffèrent. Comparer toute la séquence de frames d'un UPDATE, pas seulement la dernière image. |
| États et horloges | Horloge monotone injectée, PTS rationnels, horloges audio et vidéo indépendantes. Parcourir chaque transition autorisée, chaque commande illégale, double TAKE, divergence manuelle, timeout après émission, annulation et ancien callback livré après reconnexion. Vérifier zéro émission d'un ordre périmé, une seule transaction propriétaire, conservation de l'instance ou fin explicite. Inclure 25/50 et 30000/1001, 60000/1001, trims à l'image, loop, HOLD et pause/reprise. |
| API, concurrence et Companion | Tester via les entrées utilisateur, API V1/V2, WS si retenu, SSE et module Companion. Effectuer simultanément un TAKE identique et deux commandes incompatibles, perdre la réponse au premier envoi, rouvrir les abonnements, changer de cible en vol et lancer panic pendant le préchargement. Comparer le nombre d'effets, la cible, la révision, le retour sur touche et l'état final. Tester rejet d'origine, jetons LAN si activés, limites de débit et absence de données sensibles dans les journaux. [Contrat API](API_SPECIFICATION.md) |
| Ressources, périphériques et reprise | Débrancher dans les doubles de test, saturer les files bornées, injecter refus de format, buffers tardifs/flushés, perte de l'interface audio, décodage lent et indisponibilité du stockage. Vérifier retour d'erreur visible, stabilité UI, libération des ressources acquises et restauration hors antenne. Répéter sur autorisation au banc. |
| Usage, packaging et accessibilité | Exercer en répétition hors antenne les mêmes parcours à la souris, au clavier, sur surface et avec le focus dans un champ texte. Vérifier libellés accessibles, double appui maîtrisé et état obsolète visible. Tester installation/macOS pris en charge, démarrage avec répertoire vide puis migré, OBS réel et édition Windows pour ses fonctions V1. |

**Simulateur ATEM/sorties à construire.** Utiliser les interfaces normales de l'orchestrateur avec un adaptateur de test en mémoire, une horloge avançable image par image et une graine enregistrée. Exposer des entrées/ME/DSK et une file de présentation avec profondeur paramétrable. Chaque événement porte génération de connexion et ID d'image ou d'opération. Injecter changements de bus au pupitre, RTT variable, ACK perdu, mouvement du Preview après le dernier contrôle, échec/répétition de frame et dérive audio. Enregistrer commandes demandées, commandes appliquées, états observés et effets concurrents. Le profil de simulation affiche « SIMULATION » et n'ouvre aucun SDK de sortie ou de contrôle. Les assertions portent sur l'ordre des événements et l'état des files. Les mesures de gigue, de synchronisation physique, d'impulsion audio ou de signal Key & Fill proviennent du banc. [Machine ATEM](ATEM_AUTOMATION_SPECIFICATION.md) · [Contrat audio](AUDIO_ARCHITECTURE.md)

## Commandes de sécurité à soumettre à la recette

Contrat **proposé pour la V2**. Exercer chaque commande depuis le Studio et l'API/Companion au repos, en préchargement, en transition avant envoi du CUT, après envoi, en lecture, puis avec un périphérique indisponible. Répéter la même commande. Un ordre déjà accepté par le mélangeur ou des échantillons déjà engagés dans un buffer ne peuvent pas être annulés rétroactivement. Le journal distingue annulation locale, état matériel confirmé et résultat encore inconnu.

| Commande | Effet attendu et observation à faire |
| --- | --- |
| **Stop Video** | Arrêter l'avancement et le son du clip, annuler les futurs enchaînements/CUT de cette lecture, maintenir une image valide tant que l'entrée clip est au Programme ou que cet état est inconnu. Conserver les habillages indépendants. Vérifier au pupitre l'absence de nouvelle commutation et à la console le silence du clip. |
| **Clear Graphics** | Annuler les départs graphiques en attente. Avant émission du CUT, invalider son autorisation et retirer le stinger avec les couches. Si le CUT est déjà parti, tenir brièvement la couverture jusqu'à l'observation du PGM ou l'expiration de la borne de sécurité du profil, sans réémettre. Attendre alpha zéro sur la paire dédiée après cette résolution. En mode combiné, un clip plein écran actif continue selon sa propre politique. Vérifier le son du clip et les DSK protégés. |
| **Abort Transition** | Invalider l'autorisation de poursuivre et les ordres non émis, tenir la source valide, observer le mélangeur si un CUT est en vol. Libérer la couverture selon son délai qualifié et rendre la main au réalisateur. Un CUT incertain déclenche une indication explicite et zéro nouvel envoi. |
| **Mute Audio** | Forcer le silence sur les bus programme GraphX visés, y compris les routes simultanées configurées, dans le budget de vidage des buffers. Conserver l'état du transport et de la vidéo. Un démutage est explicite. Tester les deux canaux et le bus de préécoute selon sa configuration dédiée. |
| **Emergency Return to Live** | Sur action explicite, interrompre l'automatisation. Si le clip est encore au PGM, vérifier M/E, transition, DSK protégés, Preview valide distinct du clip ou source de secours configurée et autorisée. Effectuer au plus une commutation sûre et contrôler le PGM réel avant de libérer l'image clip. Si le réalisateur est déjà sorti, ne rien commuter. En cas d'incertitude, indiquer reprise au panneau. |
| **Disable GraphX Output** | Inhiber les nouvelles émissions et commandes automatiques, produire silence et transparence sur les sorties capables de les porter, observer les buffers/callbacks disponibles puis libérer les périphériques. Sur la sortie clip opaque, indiquer la perte de signal possible après libération. Ne pas commuter l'ATEM. Contrôler que les sorties restent désarmées après réapparition d'un périphérique. |
| **Panic** | Une opération prioritaire interrompt la file, annule préparations, ordres et automatisations, efface les graphismes/stinger et coupe le son programme GraphX. Arrêter le transport et garder une image de repli sur la sortie clip opaque si encore prise à l'antenne. En mode combiné neutraliser aussi la couche vidéo pour rendre la paire transparente. Garder les sorties ouvertes si le moteur fonctionne. Aucun CUT, aucune action sur un DSK extérieur. Réarmement explicite. Mesurer prise en compte et retour au silence/alpha sur la chaîne physique. |

Après arrêt complet du moteur, la transparence et le silence physiques dépendent du dernier buffer et du comportement des équipements. Exercer la reprise par le panneau du mélangeur ou une connexion Companion indépendante du Mac défaillant et le mute du canal à la console. L'effet observé au moment de la perte de signal dépend du boîtier et du mélangeur. L'interface V1 « TOUT COUPER » et ses anciens identifiants restent soumis aux essais de migration avant toute évolution de portée. [Secours ATEM](ATEM_AUTOMATION_SPECIFICATION.md)

## Matrice des vingt scénarios obligatoires

Tous les scénarios V2 restent à exécuter. « Héritage V1 » signale seulement une preuve partielle réutilisable comme comparaison. Pour chaque ligne, conserver la trace logicielle et la preuve matérielle indiquées, avec les mêmes numéros que les fiches de banc. [Manipulations, câblage et relevés physiques](HARDWARE_VALIDATION.md)

| N° | Scénario | Oracle logiciel / simulation | Observation de qualification |
| --- | --- | --- | --- |
| 1 | Titres simultanés | Héritage V1, quatre couches. Ajouter réordonnancement et retrait d'une seule couche. | Ordre et indépendance visibles sur Fill, Key et PGM. |
| 2 | Mise à jour à l'antenne | Brouillon inchangé sur le live, remplacement explicite, animation et horloge voisines conservées. Héritage V1 sur bitmaps. | Vérifier image par image l'absence de flash ou de trou. |
| 3 | Vidéo avec stinger d'entrée | CUE silencieux, première image disponible, un seul CUT dans la plage autorisée, envoi d'un clip correctement identifié. | PGM, fond sans incrustation si disponible, Key, sortie dédiée et audio enregistrés ensemble. |
| 4 | Retour vers Preview avec stinger de sortie | Garder la frame OUT jusqu'à confirmation du retour, puis terminer la couverture et restaurer les couches prévues. | Caméra choisie au PGM et absence de discontinuité de contenu avant le CUT. |
| 5 | Preview changé pendant la vidéo | Parcourir Preview A→B→A, puis changement juste avant/après envoi. Aucune écriture du Preview pendant la lecture. | Retour vers source effectivement choisie à la coupe. En cas de course, constater l'état et vérifier l'absence de coupe corrective. |
| 6 | Arrêt manuel de la vidéo | Stop en lecture et pendant chaque phase de transition. Annuler les ordres à venir et tenir la frame si la source est encore diffusée. | Clip silencieux, source valide, aucun CUT supplémentaire. |
| 7 | Retour manuel avant la fin | Retirer le clip du Program par événement pupitre puis le resélectionner. L'autorisation initiale de fin reste caduque. | Le réalisateur choisit le PGM, aucun retour automatique à l'échéance initiale. |
| 8 | Perte de contrôle ATEM | Couper la connexion avant/après envoi puis rejouer un ACK tardif. Nouvel instantané et nouvelle génération à la reconnexion. | Observer état inconnu, recours au panneau, zéro CUT automatique lors de la reconnexion. |
| 9 | Déconnexion UltraStudio | Simuler disparition et réapparition avec nouveau profil. Annuler le stinger/CUT et les réservations impactées. | Observer le signal résiduel, défaut visible, reprise manuelle et nouveau préroll. |
| 10 | Média absent ou corrompu | Héritage V1 sur PNG invalide. Tester absence, troncature vidéo et problème audio pendant la préparation. | Refus avant TAKE, conservation du programme précédent, relocalisation puis nouveau CUE. |
| 11 | Double appui Companion | Héritage V1 sur les IDs répétés. Deux clients, cible périmée ou reprise après réponse perdue. Compter les effets. | Un seul départ et au plus un CUT, surface à jour avec l'instance réellement active. |
| 12 | Vidéo et graphiques simultanés | Comparer les modes A/B/C et les règles conserver/masquer/retirer sur une couche qui change pendant la lecture. | Clips et couches sur les routes prévues, restauration respectant les dernières interventions. |
| 13 | Graphiques et Replay simultanés | Modéliser DSK GraphX et Replay distincts, TIE et ordre de composition, interdire les commandes qui affecteraient Replay. | Faire fonctionner les deux postes et vérifier états DSK, couverture effective et son au PGM. |
| 14 | Lecture longue et synchro A/V | Comparer PTS et numéros d'échantillon sous dérive simulée, sources à cadences différentes et 48 kHz. | Enregistrer flash/clic au début puis périodiquement jusqu'à la fin, mesurer décalage et dérive pour chaque route. |
| 15 | Service continu plusieurs heures | Boucler conduites, imports et changements d'état, relever files et mémoire en charge stable. | Publier durée réellement tenue, images manquées, sous-alimentations audio, CPU/GPU/mémoire et évolution. |
| 16 | Récupération après crash | Interrompre en sauvegarde, en lecture, avant/après CUT. Restaurer un projet cohérent sans restaurer la propriété de l'antenne. | Exercer secours indépendant, redémarrage désarmé, présence/intégrité des médias et absence de commande différée. |
| 17 | Key & Fill | Héritage V1 sur cinq niveaux d'alpha et Ay10. Vérifier BGRA/ARGB/YUVA selon la route, stride et association alpha. | Contrôler Fill, Key et incrustation sur fonds contrastés, plateaux et contours. |
| 18 | Niveaux vidéo et audio | Vérifier conversion Rec.709 et plage, gains, mute, saturation, voies L/R et séparation casque. | Waveform et niveau de référence à la console, canaux corrects et absence de doublage ou de son en CUE. |
| 19 | Transitions sans image noire | Injecter un média ou stinger en retard, trop peu d'images opaques ou premier frame manquant. Refuser avant émission. | Compter les images noires non prévues et premières images incorrectes sur toutes les transitions acceptées. |
| 20 | Différence de latence entre sorties | Injecter un décalage connu par route, valider signe de la compensation et invalidation après changement de profil. | Capturer le même flash/clic sur toutes les voies avec une référence commune, mesurer au pire cas et refaire après reconnexion. |

## Mesure, seuils et passage au lot suivant

- **Invariants fonctionnels.** Tolérance proposée de zéro CUT automatique à la reconnexion, de zéro CUT dupliqué, de zéro intervention sur le DSK réservé, de zéro échantillon programme issu d'un CUE silencieux dans le domaine numérique et de zéro image noire **imprévue** sur une transition acceptée. À la console analogique, comparer le résidu de silence au bruit de fond mesuré. Les médias d'essai identifiés distinguent noir voulu et noir de défaut. Chaque violation suspend la qualification du profil concerné.
- **Cadence et performances.** Enregistrer cadence rationnelle demandée, rendus uniques, répétitions programmées, écarts de transfert, completions tardives/perdues/flushées, buffers audio et vidéo. À 50p une image couvre 20 ms, à 60000/1001 elle couvre environ 16,68 ms. Une répétition nécessaire à la conversion 25→50 se distingue d'un retard de décodage. Sous charge fixe, relever p50/p95/p99, pire valeur et `n` pour durée de rendu, préparation CUE et délai des actions opérateur. Suivre mémoire résidente, occupation CPU/GPU et pente mémoire après échauffement. Relever matériels et polices pour chaque comparaison.
- **Synchronisation et stinger.** Calculer le décalage signé audio moins vidéo sur chaque flash/clic après correction du décalage propre à la capture. Reporter maximum absolu et pente en ms/h. Pour le stinger, mesurer sur la même base de temps début/fin d'opacité, présentation locale confirmée, CUT émis, changement visible sur le fond et confirmation ATEM. La marge de sécurité est le plus petit écart du CUT aux deux bords de la fenêtre opaque, diminué de l'incertitude du banc. Si le fond sous un stinger opaque n'est pas observable, classer l'exactitude du CUT comme non concluante.
- **Protocole proposé à valider avec la régie.** Répéter à froid et à chaud, puis sous charge média/graphismes et contention réseau représentatives. Un lot pilote de 30 transitions par sens, route et cadence sert à repérer les écarts. Une répétition sur la durée d'une prestation, puis un essai d'endurance d'au moins quatre heures, caractérisent les longues lectures. Ce sont des conditions proposées. Figureront dans le procès-verbal la durée/nombre réellement exécutés, les anomalies et les limites statistiques. Les enveloppes acceptables de latence, dérive, marge de couverture et délai de secours doivent être arrêtées avec la régie après la première mesure sur sa chaîne. Le relevé 50 fps V1 ne suffit pas à les fixer.

| Porte | Éléments à produire avant la suite |
| --- | --- |
| Étude → développement | Acceptation de l'architecture et du périmètre, conservation de la référence V1, désignation du profil et du responsable de la recette matérielle. |
| Lot logiciel → intégration | Suites V1 vertes, exigences modifiées testées via les entrées normales, preuves du rendu et de migration, états et erreurs visibles, liste des défauts résiduels. |
| Intégration → expérimentation au banc | Scénarios de concurrence et de reprise passants en simulation, première image et son sur sorties de test, routes et secours documentés. Les nouveautés gardent le statut expérimental. |
| Banc → répétition complète | Essais du profil avec captures externes, calibrations reproduites après reconnexion, seuils acceptés, test physique du clavier de conduite et des interfaces retenues. |
| Répétition → usage en prestation | Répétition bout en bout avec opérateur graphismes, réalisation et son, essai de secours indépendant, retour à la V1 exercé, versions et périphériques identifiés, décision nominative et périmètre publié. Toute modification du routage, du firmware, d'une horloge ou de la cadence rouvre les essais affectés. |
