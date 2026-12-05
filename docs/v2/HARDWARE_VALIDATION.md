# Qualification matérielle et feuille de banc

## État au 5 décembre 2026

| Portée | Preuve disponible | Décision |
|---|---|---|
| V1, rendu logiciel | Les suites de référence et le rendu Electron isolé ont été rejoués. Le rapport récent contient les contrôles sur bitmaps en mémoire. | Garder comme oracle du contenu logiciel. [Rapport V1](preuves/rendu-v042.json) |
| G2 détecté physiquement en Thunderbolt, 5 décembre | Le scan de lecture seule a énuméré le G2, pilote 15.2, keying externe, connecteur intégré, YUVA 10 bits en 1080p25/30/50/59,94/60. | Détection vérifiée sur ce poste. Aucune activation ni commutation dans cette session. |
| G2, sortie transparente, essai historique du 12 novembre | Demande 1080p50, 23 puis 48 images achevées dans les relevés. Zéro retard, perte ou erreur déclarés sur cet essai bref. | Ouverture historique vérifiée sur ce matériel. Mesure réelle de cadence, signal visible et longue durée toujours ouvertes. [Compte rendu](../ATEM-THUNDERBOLT.md) |
| GraphX V2, tous flux | Recette des moteurs, du poste et de la distribution. G2 observé sur le réseau et via Desktop Video. | Les captures des 20 scénarios restent à réaliser sur la chaîne physique choisie. [Résultats logiciels par scénario](RECETTE_2.md) |

Une fiche emploi/matériel s’applique à une seule combinaison de Mac, système, build, pilote, modèle, firmware, profil, cadence, câblage et chemin de sortie. Changer une de ces données réouvre les essais impactés. Citer la capture ou le relevé mesuré avec son identifiant lors de toute annonce de compatibilité.

## Installer le banc

1. Réunir le Mac GraphX avec V1 de référence et futur build V2 séparés, un projet copie et les mêmes fixtures médias. Commencer en HD 1080p50 SDR Rec.709. Répéter aux cadences qualifiées par rôle, dont 25, 30 000/1 001 et 60 000/1 001 lorsque disponibles. Le 29,97p n’appartient pas au catalogue V1. Pour ce format, enregistrer une nouvelle référence du chemin de sortie.
2. Isoler un programme d’essai, nommer deux caméras ou générateurs CAM-A/B et une entrée CLIP bien distinctes, configurer un retour direct au pupitre et un retrait manuel du seul DSK GraphX. Sauvegarder la configuration ATEM dans la régie de test. Brancher aux voies de la [configuration choisie](BLACKMAGIC_INTEGRATION.md). Relever modèles, profils duplex, sync, câbles/convertisseurs, niveaux SDI et latences de conversion. Affecter adresses et identités du M/E et des DSK sur la fiche. DSK 1 Replay et DSK 2 GraphX seulement sur un modèle offrant les deux. Un Constellation 1 M/E HD ou 4K seul ne remplit pas ce profil.
3. Affecter un enregistreur séparé du Mac GraphX au Programme. Capturer aussi Fill, Key et sortie clip simultanément avec référence commune et entrées adaptées si le test mesure des décalages entre flux. Employer une mire flash/clic et des ruptures franches A/B, compteurs visibles d’images et motifs différents pour chaque sortie. Documenter la latence relative de la chaîne de capture par une distribution du même signal sur les voies. Comptabiliser séparément les pertes du système de mesure.
4. Préparer `examples/Mire-alpha-1080.png`, titres, rampes DN et aplats Rec.709, graphismes avec bord fin antialiasé, clip IN vert/OUT bleu avec numéro de frame incrusté, clip flash/clic long, fichier délibérément absent et stinger ProRes 4444 avec large fenêtre totalement opaque déclarée (images de début et fin). Constituer les fixtures absentes du dépôt dans le lot QA, avec empreintes et propriétés mesurées. Pour révéler la commutation derrière l’opacité, enregistrer simultanément un clean feed de fond sans DSK ou une sortie M/E appropriée, si le modèle le propose. Calibrer son délai face au Programme. Sans cette vue, le calcul du vrai instant du CUT a une incertitude supplémentaire à consigner.
5. Pour l’audio, relier une sortie indépendante à deux canaux console puis un retour de mesure. Reporter les numéros physiques et logiques. Avec un retour de console complet fourni à l’ATEM, désactiver son double son embarqué. Connecter Companion et le vrai Stream Dock XL et vérifier le trafic/feedback d’un bouton. Un émulateur Companion reste une preuve logicielle. Préparer un deuxième poste Resolve Replay et son propre périphérique pour l’essai de coexistence.
6. Documenter au départ et à la fin le chemin audio de secours, les états BKGD/USK/DSK/TIE, le seuil de stabilité attendu et la façon de revenir au programme de test. Pour chaque panne injectée, exercer la reprise via le panneau physique avant de réarmer GraphX.

## Scénarios et critères de décision

Le numéro correspond au scénario obligatoire du brief. Le résultat initial de chaque ligne est « à exécuter ». Les invariants fonctionnels sont testables immédiatement. Les budgets temporels et de ressources deviennent des seuils de recette par profil après établissement de la référence. Un incident avec impact programme, CUT supplémentaire, confusion de DSK, son en CUE ou frame noire imprévue suspend la qualification du profil concerné.

| N° | Manipulation au banc | Preuve et critère |
|---|---|---|
| 1 | Lancer logo, score, chrono et lower third en couches individuelles. Retirer et réordonner les couches autorisées. | Capturer Fill, Key et Programme. Vérifier ordre, transparence, continuité et indépendance de chaque couche. |
| 2 | Modifier le texte hors antenne puis envoyer la mise à jour en direct à plusieurs reprises. | Avant commande, absence de changement sur le PGM. À l’UPDATE, texte et autres couches intacts, aucune disparition intermédiaire. |
| 3 | CUE clip muet, préparer le stinger d’entrée, lancer TAKE depuis le Studio puis depuis le Stream Dock. | Enregistrer première frame, flash/clic, alpha, état M/E et horodatages. Un seul CUT par TAKE pendant la couverture. Début valide et cadence convenue. |
| 4 | En sortie, préparer CAM-B en Preview et laisser le clip finir. | Maintien d’une image valide, CUT masqué, CAM-B au PGM, restauration des seules couches prévues, DSK protégés intacts. |
| 5 | Passer CAM-A → CAM-B → CAM-A en Preview pendant le clip. Changer aussi juste avant puis pendant la fenêtre opaque. | Aucun écrasement du Preview en lecture. La source courante atteinte est vérifiée. En course réseau ambiguë, état signalé et aucun deuxième CUT. |
| 6 | Presser Stop Video en lecture, puis pendant une transition d’entrée et une transition de sortie. | Documenter l’état au moment de la commande et son retour. Son coupé, ordres restants invalidés, aucune commutation supplémentaire, image maintenue lorsque le clip reste au PGM. |
| 7 | Au panneau, quitter l’entrée clip avant la fin. Répéter en revenant manuellement dessus avant la fin. | L’automatisme reste désarmé pour cette lecture, même après retour manuel sur l’entrée. |
| 8 | Couper la liaison de contrôle ATEM avant TAKE, pendant le clip, avant le CUT et juste après son émission. Rétablir la liaison. | État dégradé et takeover visibles, aucune répétition d’un ordre à issue incertaine ni CUT à la reconnexion, puis réarmement neuf. |
| 9 | Retirer le lien Thunderbolt de l’UltraStudio pendant un graphique, puis un stinger. Rebrancher, puis essayer un périphérique portant un autre identifiant. | Noter ce que l’ATEM conserve réellement, le délai de détection et d’action au panneau. Reprise silencieuse, nouvelle réservation du bon appareil et validation de route explicite. |
| 10 | Relocaliser ou rendre indisponible un clip avant CUE puis pendant préchargement. Tester également une lecture dont les données sont tronquées. | État du défaut avec fichier identifié, TAKE inhibé, programme en cours intact. Relocalisation suivie d’une vérification du média et d’un nouveau CUE. |
| 11 | Appuyer deux fois sur TAKE via Stream Dock et envoyer simultanément TAKE via l’interface. Perdre une réponse de test. | Associer les IDs aux feedbacks, au journal et au Programme capturé. Un seul passage d’état et une seule commande au mélangeur. |
| 12 | En mode C, diffuser des graphismes mobiles puis un clip avec un compteur différent. Tester politiques maintenir/masquer/retirer. | Faire aussi CUE du clip suivant pendant le premier clip, avec tally connu puis inconnu. Image et son du premier restent intacts. Les deux compteurs évoluent indépendamment et les sorties conservent leurs contenus. Vérifier après sortie les modifications opérateur effectuées pendant le clip. |
| 13 | Au poste Replay, lancer un replay sur DSK 1 et vérifier ses commandes. Utiliser sur GraphX titres puis stingers sur DSK 2, sous contrôle du réalisateur. Essayer aussi DSK Replay TIE armé et transitions occupées. | Comparer les sources et états des DSK avant/après, enregistrer PGM. Un TIE ou une transition incompatible empêche le départ. Aucun changement de contrôle du DSK Replay par GraphX. |
| 14 | Lire un média long flash/clic depuis des pistes à 48 kHz, puis depuis un média nécessitant rééchantillonnage. Essayer embarqué, interface USB, DVS disponible et double route le cas échéant. | Mesurer décalage quand le flash et le clic atteignent la capture, au départ, à intervalles réguliers et à la fin. Reporter moyenne, minimum, maximum, pente en ms/h, pertes et changements de remplissage. |
| 15 | Répéter plusieurs heures le jeu de charge V1 et celui de V2. Proposition de départ pour le devis de recette : 4 h, puis durée réelle de la prestation la plus longue. | Tracer mémoire résidente, CPU, GPU si mesurable, distribution des durées de rendu, images reçues/achevées/répétées/perdues, files A/V et délais réseau. Analyser toute croissance continue et toute anomalie du Programme capturé. |
| 16 | Simuler séparément l’arrêt brutal de l’UI, du moteur et du Mac sur la régie de test. Reprendre via panneau ATEM ou Companion sur hôte séparé et couper l’audio GraphX à la console. Relancer sur copie du projet. | Mesurer le temps de retour au direct et la perte de données. Le projet se récupère hors antenne et ne rejoue aucun TAKE. Archiver les signaux réellement laissés aux sorties en panne. |
| 17 | Mesurer Fill et Key de la mire aux niveaux 0/64/128/192/255, en prémultiplié puis straight avec réglage DSK correspondant. Essayer fond blanc puis noir et animation rapide près du bord. | Captures planes séparées et incrustation finale, rampes dans le bon sens, aucune frange, pas de décalage pair/impair ou d’inversion Fill/Key. Comparer niveaux au format mémoire et à la plage du signal réellement émis. |
| 18 | Envoyer barres/paliers Rec.709 et son de référence mesuré L seul, R seul, L/R. Tester gain clip, gain global, mute, PFL et saturation. | Waveform conforme au profil, niveaux numériques et console consignés, aucun signal programme en CUE/PFL et aucun son doublé au mix final. |
| 19 | Alterner deux images numérotées et des stingers de différentes durées en entrée/sortie. Répéter sous charge et avec une fenêtre opaque trop courte. | Analyser chaque image Programme et le clean feed disponible. Zéro noir ou mauvaise première image, tous les CUT acceptés contenus dans la fenêtre opaque. Interdiction de l’automatisation si la fenêtre est insuffisante. |
| 20 | Dupliquer un flash horodaté vers chaque chemin vidéo et un clic vers chaque route audio. Capturer toutes les voies sur référence commune. Refaire après un cycle de déconnexion et au changement de cadence. | Archiver décalages par paires et dispersion. Répéter les CUT après compensation, contrôler marge restante. Le profil de calibration porte le matériel, le routage, la cadence et la date. |

### Conditions propres à certaines routes

- **Sortie HDMI macOS.** Débrancher/rebrancher l’écran, changer le focus, pousser une notification d’essai, déplacer le pointeur et solliciter Mission Control sur le banc. Enregistrer toute apparition d’UI, renégociation EDID, image manquante ou changement de cadence. Si la propreté du signal requise ne tient pas, retenir la route Desktop Video dédiée pour ce profil.
- **Multicanal / multi-sortie.** Faire alterner le contenu d’un seul canal pendant que les autres diffusent des motifs différents. Enclencher et retirer une capture sur l’appareil prévu. Confirmer l’indépendance des sous-périphériques et l’absence de reconfiguration du pilote. Ne généraliser les résultats qu’à la combinaison testée.
- **Panne audio distincte.** Retirer l’interface audio sans interrompre la vidéo, puis reconnecter une interface différente. Observer silence, alarmes, absence de bascule sonore vers le Mac et comportement de récupération. Valider que le casque ne reçoit la préécoute que sur le routage prévu.

## Relevé reproductible

À chaque essai, relever les champs suivants dans la fiche d’exécution du lot. Joindre des traces horodatées et les captures ou leur emplacement contrôlé.

| Groupe | Valeurs à renseigner |
|---|---|
| Identification | ID essai, scénario, date, opérateur, réviseur régie, commit/empreinte du binaire, résultat logiciel ou matériel |
| Équipements | Mac/SoC/mémoire, OS, SDK de compilation, pilote, firmware, modèle et profil des appareils, référence commune, appareils de capture, câblage détaillé |
| Configuration | Projet/empreinte des médias, mode A/B/C/D, cadence rationnelle, pixel format/alpha, profil couleur, affectations M/E et DSK, mapping audio, taille des buffers et délais |
| Chronologie | Action, état initial et final, ID de transaction, PTS média, horodatage de présentation, émission/confirmation ATEM, timecode ou compteur à la capture, anomalie |
| Mesures | Nombre de répétitions, durée et charge, dérive A/V, jitter et pires valeurs, marge opaque en images, compteurs d’erreur, écart capteur/chaîne de mesure |
| Conclusion | Réussi / échec / non concluant / non exécuté, preuve, limites exactes, incidents et décision de retest ou d’ouverture en production |

Comparer V1 et V2 sur le même montage pour les chemins communs. Pour les nouveaux chemins, mesurer d’abord les appareils isolément puis ensemble et valider avec la régie les seuils de latence, dérive, temps de reprise et marge opaque. Conserver la valeur maximale et la taille de l’échantillon en plus des percentiles. Réouvrir la qualification après toute modification ayant un effet sur les horloges, la disposition physique ou les formats.

## Mesures V2 et limites de la candidate

Le SDK Switchers a lu le modèle **ATEM Mini Extreme ISO G2**, le M/E 1, ses bus Programme et Preview, 33 entrées et les états des deux DSK sur l’adresse déjà configurée dans ATEM Software Control. Un DSK était en service. Les essais logiciels se sont déroulés sur des profils temporaires. [Observation matérielle en lecture seule](preuves/atem-lecture-v2.json)

Un premier inventaire conservé de Desktop Video 15.2 a énuméré le connecteur interne du G2 avec le keying externe et cinq formats en YUVA 10 bits. Lors d’un contrôle ultérieur le même pilote n’a énuméré aucun appareil. Le catalogue logiciel de la candidate traite aussi 29,97 i/s. La cadence, le format et la présence de chaque ressource doivent être relus sur la régie au démarrage. Aucun deuxième périphérique de sortie propre n’a été observé. [Deux relevés Desktop Video](preuves/desktop-video-v2.json)

Le mode C avec deux cartes, la capture physique du PGM, les voies audio de la console, le pupitre Stream Dock et la coexistence Replay nécessitent la répétition de la configuration cible. Le retour opérateur et la durée de repli sur cette chaîne sont ouverts.
