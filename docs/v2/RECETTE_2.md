# Recette de GraphX 2.0.0-rc.1

**Destination du kit Apple Silicon : répétition hors antenne.** Le GO exige une image réellement décodée du clip et de l’instance au point IN. Pour un clip dont IN vaut 505 ms, le lecteur a conservé la trame rouge de PTS 480 ms, valable jusqu’à 520 ms. Pour le clip qui commence au noir, il a conservé ce noir au PTS 0 et l’a rendu opaque seulement après le GO. Un fichier sélectionné, une miniature ou la fin de l’import ne suffisent pas à armer le transport. [Mesures du lecteur](preuves/playout-v2.json) · [Contre-mesure AVFoundation](preuves/avfoundation-v2.json)

## Lots livrés et qualification

| Lot | Résultat dans la candidate | Vérification |
| --- | --- | --- |
| M0–M1 · Référence et repli | Architecture approuvée puis M1 validé côté logiciel par le propriétaire. Référence distribuée 0.4.2, checkpoint M1 0.4.3. Échap préserve les couches lors de la saisie et de la composition de texte. | [Corpus et recette M1](M1_STABILISATION.md) |
| M2 · Graphics | Modèles réutilisables, variantes, champs typés, import/export avec dépendances, correction ciblée à l’antenne. Logo, score, horloge et titre rendus simultanément en HD. | [Mode d’emploi des modèles](MODELES_GRAPHIQUES.md) · [Recette sur pixels](preuves/rendu-2.json) |
| M3 · Sorties | Réservation des ressources Desktop Video par groupe matériel, paire graphique et vidéo propre, écran secondaire choisi explicitement. Les modes et compteurs proviennent des périphériques. | [Essais d’acquittement et de perte de sortie](preuves/tests-2-node24.tap) · [Périphérique observé](HARDWARE_VALIDATION.md) |
| M4 · Lecteur | Bibliothèque, classement, recherche, CUE silencieux, IN/OUT, maintien, boucle, pause, pas à pas et playlists. Un deuxième décodeur peut préparer le clip suivant. MP4 AVC/HEVC, WebM alpha, MOV ProRes et sources VFR exercés. | [Lecteur sur médias réels](preuves/playout-v2.json) · [Préparation du suivant](preuves/preparation-suivante-v2.json) |
| M5 · Audio | Bus stéréo à 48 kHz, gain global et par clip, fondus IN/OUT, PFL séparé, destinataire CoreAudio ou PCM embarqué, son optionnel des stingers. Avec 100 ms demandées, le début du signal PCM s’est déplacé de 4 792 échantillons, soit 99,83 ms. | [Mesures du PCM](preuves/recette-audio-v2.json) · [Fondus et reprise en cours de clip](preuves/fondus-audio-v2.json) |
| M6 · Régie et stingers | Modes A/B/C, fenêtre opaque contrôlée sur les pixels. En C qualifié, contrôle de la première trame propre, de la couverture et du Preview courant avant un CUT identifié. Mode simulation distinct. | [Conditions SDK hors ligne](preuves/atem-cut-conditions-v2.json) · [Gardes du mode qualifié](QUALIFICATION_ATEM.md) |
| M7 · Postes | Le lanceur ouvre Graphics, le lecteur, le conducteur et Régie. Les panneaux et les raccourcis sont réglables par poste. L’opérateur voit l’image retenue, son temps de présentation et la cause d’un GO refusé. | [Parcours Electron](preuves/recette-poste-v2.json) |
| M8 · Conduite et Companion | Conducteur mixte manuel ou automatique sur armement explicite. La fermeture du poste pendant une préparation annule le GO à venir. Un bouton du véritable hôte Companion a refusé le GO tant que l’image n’était pas acquittée. | [Conducteur automatique](preuves/conducteur-automatique-v2.json) · [Hôte Companion](preuves/companion-hote-v2.json) |
| M9 · Recette | Suites logicielles, rendu HD, commande réelle par Companion, lectures chronométrées et vérification en lecture seule du G2. La chaîne physique de prestation reste à qualifier. | [Vingt scénarios ci-dessous](#vingt-scénarios-du-plan) · [Banc requis](HARDWARE_VALIDATION.md) |
| M10 · Distribution | Application Mac Apple Silicon signée ad hoc et lanceur WinForms x64 compilé. Retour à la 0.4.2 sur les projets de référence. Le moteur du tournoi extrait de l’EXE a été exercé avec Node 22 sur Mac. Le lancement sur un poste Windows reste à confirmer. | [Installation](VERSION_2.md) · [Transfert du spectacle](ARCHIVE_SPECTACLE.md) · [Vérifications Windows](M10_WINDOWS.md) |

## Vingt scénarios du plan

La suite comprend **162 cas distincts**, réussis sous Node 22.23.4 et Node 24.22.3. Les essais Electron vérifient également le décodeur sur médias réels, le Studio et le programme HD. La vérification des applications Mac signées compare les pixels de la mire V1, les médias du projet et le spectacle réimporté. [Résultats Node 22](preuves/tests-2-node22.tap) · [Résultats Node 24](preuves/tests-2-node24.tap) · [Application installable et repli](preuves/paquet-mac-qualifie-v2.json) · [Poste avec le GO armé](preuves/lecteur-arme-v2.png)

| Nº | Vérification logicielle ou observation | À mesurer sur la chaîne physique |
| --- | --- | --- |
| 1 | Quatre couches réelles en 1920 × 1080. | Incrustation finale et ordre sur le DSK. |
| 2 | La correction du titre modifie sa zone de pixels et conserve les instances des autres couches. | Scintillement et continuité sur la capture Programme. |
| 3 | Entrée B complète sous stinger WebM et ProRes 4444. Le point CUT du ProRes est à 400 ms. | Capture simultanée Programme, Fill/Key et clip en C. |
| 4 | Retour sous stinger et restitution du fond transparent en B. Retour sur le Preview courant en C simulé et avec doublure du SDK. | Délai réel du CUT, couverture et repli au pupitre. |
| 5 | Par défaut le retour rejoint le Preview choisi pendant la vidéo. En mode « source précédente » ou « source prédéfinie », un Preview différent bloque le CUT et maintient l’image. | Répéter depuis le pupitre de la régie. |
| 6 | Stop et mute exercés. Une sortie propre potentiellement exposée conserve une image disponible sur perte du décodeur. | Signal réel tenu par la carte et coupure console. |
| 7 | Reprise manuelle du Programme et aller-retour entre deux sondes SDK simulés. L’automatisme se désarme. | Geste et délai du réalisateur. |
| 8 | Déconnexion, ancien acquittement et issue inconnue invalident la transaction. La reconnexion demande un nouvel armement. | Câble réseau retiré dans chacune des phases de CUT. |
| 9 | Perte du helper et absence d’acquittement de trame testées. Aucune présentation physique déduite d’un timeout. | Débranchement réel de l’UltraStudio et nouvelle réservation. |
| 10 | Source absente, altérée ou illisible refusée. La relocalisation exige des octets de même SHA-256 et conserve les playlists. | Refaire avec les médias et le volume de la prestation. |
| 11 | GO concurrent et requête rejouée traités une seule fois. La page XL est exercée dans le véritable hôte Companion. | Boutons, cadence d’appui et retour d’état du Stream Dock physique. |
| 12 | En Split simulé la préparation privée du clip suivant préserve le vert et le 750 Hz du clip courant. La promotion du même élément décodé conservé à IN 505 ms est testée après retour. En B les politiques par couche préservent les reprises manuelles. [Mesures](preuves/preparation-suivante-v2.json) | Capture des deux sorties indépendantes, actions opérateur en parallèle. |
| 13 | G2 lu avec deux DSK dont un actif. Les gardes synthétiques refusent le TIE Replay, les transitions occupées et les mauvaises affectations. | Session simultanée DaVinci Replay sur son DSK, capture de son Programme. |
| 14 | Deux lectures de 30 min ont restitué 122 flashs et autant de clics. L’audio arrive en moyenne 5,57 ms après l’image à 48 kHz, et 2,85 ms après conversion de 44,1 vers 48 kHz. L’écart absolu maximal mesuré est de 22,33 ms. [Mesures et résolution](SYNCHRONISATION_LOGICIELLE.md) | Enregistrement A/V commun en sortie de console, SDI/HDMI et après resynchronisation. |
| 15 | Deux heures sur une source Full HD à 25 i/s avec le moteur figé. Une heure sur une source Full HD à 59,94 i/s depuis le ZIP Mac décompressé. Les deux essais ont abouti au retrait du clip, sorties physiques fermées. [Rapport 25 i/s](preuves/endurance-hd-2h.json) · [Rapport 59,94 i/s](preuves/endurance-zip-5994.json) | Endurance de la configuration réelle avec la charge et la durée de prestation. |
| 16 | Perte du décodeur et invalidation de l’ancienne génération. Un gel du compositeur rend le moniteur indisponible. Un nouveau signal de vie suivi d’une image HD rétablit le contrôle, les sorties physiques restent désarmées. | Arrêt du Mac, secours autonome et délai de reprise opérateur. |
| 17 | Alpha mémoire vérifié à 0, 64, 128, 192, 255 et conversion de pixels native testée. | Comparer Fill et Key enregistrés et bord final incrusté sur fond clair et sombre. |
| 18 | Gain, PFL, mute, échantillons stéréo, délais et conversion Rec.709 testés dans les moteurs. | Waveform et niveaux gauche/droite à la console. |
| 19 | La couverture incomplète bloque le CUT. Le vrai noir d’ouverture reste une première image valide. | Examiner toutes les images du Programme lors de CUT sous charge. |
| 20 | Acquittements datés contrôlés par sortie. La compensation PCM a un effet mesuré. | Délai relatif des deux sorties et du chemin audio, à mesurer sur référence commune. |

## Périmètre du poste

La machine a signalé un **ATEM Mini Extreme ISO G2**. Le SDK a lu 33 entrées, les bus Programme et Preview et les deux DSK. Desktop Video a énuméré une ressource de sortie intégrée lors du premier relevé et aucune lors du dernier. Aucun CUT, aucun démarrage de SDI et aucun changement des DSK physiques n’ont été nécessaires aux essais. Le kit ne contient aucune fiche autorisant une commutation sur une régie de prestation. [Observation du mélangeur](preuves/atem-lecture-v2.json) · [Procédure d’armement](QUALIFICATION_ATEM.md)

Les projets utilisés sont les références synthétiques du dépôt. Le propriétaire ne disposait pas d’un export client anonymisé. Les modes UHD et multi-sorties avancées D restent des évolutions. La sortie via bureau étendu dépend des réglages macOS et du moniteur. La qualification d’une régie avec Replay, console et pupitre exige des captures synchronisées de ses propres voies. [Feuille de qualification des quatre régies](HARDWARE_VALIDATION.md)

### Choix de conduite de la candidate

- **CUE et sortie physique.** La préparation locale reste disponible avec les sorties fermées. En C, le réalisateur place le clip en Preview. Pour une prise pilotée depuis GraphX, deux groupes Desktop Video distincts doivent confirmer la trame propre et la couverture. Un écran HDMI du bureau s’utilise avec une commutation manuelle. [Qualification ATEM](QUALIFICATION_ATEM.md)
- **Audio.** Une seule destination Programme stéréo est active à la fois. La paire 1/2 de la sortie propre peut transporter le PCM embarqué. En sortie externe, le pilote détermine les paires disponibles. La préécoute porte sur le clip cué du lecteur principal et utilise un périphérique distinct. La normalisation automatique de niveau et la double sortie simultanée restent à développer. [Architecture audio](AUDIO_ARCHITECTURE.md)
- **Médias.** Les occurrences répétées d’un même fichier partagent son trim, son gain et les réglages propres au clip. Les règles de transition peuvent aussi être fixées au niveau du projet ou d’une playlist. [Conduite du lecteur](CONDUITE_PLAYOUT.md)
- **Mélangeur.** L’opérateur renseigne l’IPv4 de l’ATEM. L’observation lit le premier M/E et ses identifiants de Programme et Preview. La reprise d’urgence indépendante est celle du pupitre. [Fonctionnement du mode qualifié](QUALIFICATION_ATEM.md)

### OBS sur macOS

Le rendu de la page OBS dans Chromium conserve la rampe alpha et les instances graphiques. Dans OBS Studio 33.0.1, le navigateur intégré a signalé un échec d’initialisation CEF code 21 sur le profil d’essai isolé. Sa capture est restée transparente après le GO. L’affichage dans l’application OBS reste à qualifier. Lors de ce lancement, OBS a journalisé le remplacement et l’activation autonomes de son extension système de caméra virtuelle, de 32.0.4 vers 33.0.1. La scène d’essai était dépourvue de capture, d’enregistrement et de diffusion. [Rapport OBS natif](preuves/obs-natif-v2.json)

## Endurance du lecteur Mac

| Source AVC 1920 × 1080, PCM de mesure à 48 kHz | Durée écoulée après confirmation de lecture | Avance de la position du clip | Relevés du compositeur après démarrage |
| --- | ---: | ---: | --- |
| 25 i/s, application de qualification | 7 200,155 s | 7 199,800 s | Médiane 50 i/s, plage 47–51 |
| 60 000/1 001 i/s, ZIP définitif décompressé | 3 600,055 s | 3 599,830 s | Médiane 50 i/s, plage 50–51 |

Le moteur a conservé la même instance de clip jusqu’au STOP final à chaque essai. Les écarts de 355 et 225 ms comparent l’horloge monotone à la position publiée par le transport. Le compositeur était réglé à 50 i/s. La cadence SDI et la dérive entre sorties physiques demandent une capture sur l’installation cible. [Mesures 25 i/s](preuves/endurance-hd-2h.json) · [Mesures 59,94 i/s](preuves/endurance-zip-5994.json)

Le vumètre a relevé du son dans les 119 fenêtres d’une minute après le démarrage de l’essai à 25 i/s. Sur cette mire, les salves durent 160 ms toutes les huit secondes. L’interrogation périodique du niveau a laissé jusqu’à 63,964 s entre deux détections. Le nombre exact de salves reçues pendant les deux heures reste indéterminé. La mire à 59,94 i/s comporte des salves de 400 ms et présente au plus 8,053 s entre deux détections. Les essais flash/clic distincts comptent directement les repères dans le PCM. [Méthode de synchronisation](SYNCHRONISATION_LOGICIELLE.md)

Une seconde lecture du segment de 4 à 76 s de la même mire 25 i/s a comparé les échantillons du master aux paquets PCM du moteur et aux niveaux publiés. Les neuf salves attendues se retrouvent dans le PCM, dans les publications du vumètre et dans les lectures de l’API. L’intervalle de 63,964 s observé sur deux heures reste inexpliqué. [Contrôle des neuf salves](preuves/controle-salves-hd-v2.json)

Sur l’essai de deux heures, 116 prélèvements de l’arbre de processus donnent une médiane de 33,75 % d’un cœur CPU et une mémoire résidente cumulée médiane de 704,6 Mio, avec un maximum de 1 173,2 Mio. La somme peut compter plusieurs fois les pages partagées. Les essais antérieurs sur source 192 × 108 ont duré deux heures sur la base de décodage isolée et une heure sur le premier bundle. [CPU et mémoire du moteur final](preuves/endurance-hd-processus.json) · [Base isolée](preuves/endurance-base-2h.json) · [Premier bundle](preuves/endurance-bundle-1h.json)

## Archives distribuées

| Kit | Octets | SHA-256 du ZIP |
| --- | ---: | --- |
| Mac Apple Silicon | 121 919 164 | `ccd4e00ed8d38f29eaf98f4341a7c2bbedb53491f1116d4db4f60a90a396577a` |
| Windows x64, poste du tournoi | 33 301 453 | `14c89b4cf936b355b117290073064afb6908d2a6d38d929c996298482d858c82` |

Après décompression du ZIP Mac, la signature et les 84 fichiers du moteur, du Studio et des helpers ont été vérifiés. Cette application a joué le clip sous stinger et restauré le spectacle, puis la 0.4.2 a relu le projet graphique et ses médias. Les empreintes des modules embarqués correspondent à celles de l’application d’endurance. Le lanceur Windows a été construit deux fois avec des résultats identiques. [Vérification du ZIP Mac](preuves/paquet-macos-distribue-v2.json) · [Vérification de l’exécutable Windows](preuves/paquet-windows-v2.json)
