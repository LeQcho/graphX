# Recette de GraphX 2.0.0-rc.1

**Destination du kit Apple Silicon : répétition hors antenne.** Le GO exige une image réellement décodée du clip et de l’instance au point IN. Pour un clip dont IN vaut 505 ms, le lecteur a conservé la trame rouge de PTS 480 ms, valable jusqu’à 520 ms. Pour le clip qui commence au noir, il a conservé ce noir au PTS 0 et l’a rendu opaque seulement après le GO. Un fichier sélectionné, une miniature ou la fin de l’import ne suffisent pas à armer le transport. [Mesures du lecteur](preuves/playout-v2.json) · [Contre-mesure AVFoundation](preuves/avfoundation-v2.json)

## Lots livrés et qualification

| Lot | Résultat dans la candidate | Vérification |
| --- | --- | --- |
| M0–M1 · Référence et repli | Architecture approuvée puis M1 validé côté logiciel par le propriétaire. Référence distribuée 0.4.2, checkpoint M1 0.4.3. Échap préserve les couches lors de la saisie et de la composition de texte. | [Corpus et recette M1](M1_STABILISATION.md) |
| M2 · Graphics | Modèles réutilisables, variantes, champs typés, import/export avec dépendances, correction ciblée à l’antenne. Logo, score, horloge et titre rendus simultanément en HD. | [Mode d’emploi des modèles](MODELES_GRAPHIQUES.md) · [Recette sur pixels](preuves/rendu-2.json) |
| M3 · Sorties | Réservation des ressources Desktop Video par groupe matériel, paire graphique et vidéo propre, écran secondaire choisi explicitement. Les modes et compteurs proviennent des périphériques. | [Formats et garde de présentation](../../tests/output-confirmation.test.cjs) · [Périphérique observé](HARDWARE_VALIDATION.md) |
| M4 · Lecteur | Bibliothèque, classement, recherche, CUE silencieux, IN/OUT, maintien, boucle, pause et playlists. Repréparation après perte du décodeur. MP4 AVC/HEVC, WebM alpha, MOV ProRes et sources VFR exercés. | [Lecteur sur médias réels](preuves/playout-v2.json) · [Corpus reproductible](../../tests/fixtures/playout/README.md) |
| M5 · Audio | Bus stéréo à 48 kHz, gain global et par clip, PFL séparé, destinataire CoreAudio ou PCM embarqué, compensation par route, son optionnel des stingers. Avec 100 ms demandées, le début du signal PCM s’est déplacé de 4 792 échantillons, soit 99,83 ms. | [Mesures du PCM](preuves/recette-audio-v2.json) · [Audio du stinger](preuves/playout-v2.json) |
| M6 · Régie et stingers | Modes A/B/C, fenêtre opaque contrôlée sur les pixels. En C qualifié, contrôle de la première trame propre, de la couverture et du Preview courant avant un CUT identifié. Mode simulation distinct. | [Conditions SDK hors ligne](preuves/atem-cut-conditions-v2.json) · [Gardes du mode qualifié](QUALIFICATION_ATEM.md) |
| M7 · Postes | Le lanceur ouvre Graphics, le lecteur, le conducteur et Régie. Les panneaux et les raccourcis sont réglables par poste. L’opérateur voit l’image retenue, son temps de présentation et la cause d’un GO refusé. | [Parcours Electron](preuves/recette-poste-v2.json) |
| M8 · Conduite et Companion | Conducteur mixte, API locale, reçus de commande, module Companion 2.0.0 et quatre profils historiques. Un bouton Companion a refusé le GO pendant la retenue de l’acquittement puis a piloté la lecture réelle. | [Hôte Companion](preuves/companion-hote-v2.json) · [Contrat livré](PLAYOUT_API_V2.md) |
| M9 · Recette | Suites logicielles, rendu HD, commande réelle par Companion, lectures chronométrées et vérification en lecture seule du G2. La chaîne physique de prestation reste à qualifier. | [Vingt scénarios ci-dessous](#vingt-scénarios-du-plan) · [Banc requis](HARDWARE_VALIDATION.md) |
| M10 · Distribution | Candidate locale Mac Apple Silicon, signature ad hoc, profil séparé. Retour à la 0.4.2 sur les projets de référence. Hôte Windows du tournoi exercé avec Node 22 sur Mac. Le lanceur x64 demande un essai natif Windows. | [Installation](VERSION_2.md) · [Transfert du spectacle](ARCHIVE_SPECTACLE.md) · [Portée Windows](M10_WINDOWS.md) |

## Vingt scénarios du plan

| Nº | Vérification logicielle ou observation | À mesurer sur la chaîne physique |
| --- | --- | --- |
| 1 | Quatre couches réelles en 1920 × 1080. | Incrustation finale et ordre sur le DSK. |
| 2 | La correction du titre modifie sa zone de pixels et conserve les instances des autres couches. | Scintillement et continuité sur la capture Programme. |
| 3 | Entrée B complète sous stinger WebM et ProRes 4444. Le point CUT du ProRes est à 400 ms. | Capture simultanée Programme, Fill/Key et clip en C. |
| 4 | Retour sous stinger et restitution du fond transparent en B. Retour sur le Preview courant en C simulé et avec doublure du SDK. | Délai réel du CUT, couverture et repli au pupitre. |
| 5 | Le réalisateur simulé change le Preview pendant la vidéo. Le retour rejoint la nouvelle source. | Répéter depuis le pupitre de la régie. |
| 6 | Stop et mute exercés. Une sortie propre potentiellement exposée conserve une image disponible sur perte du décodeur. | Signal réel tenu par la carte et coupure console. |
| 7 | Reprise manuelle du Programme et aller-retour entre deux sondes SDK simulés. L’automatisme se désarme. | Geste et délai du réalisateur. |
| 8 | Déconnexion, ancien acquittement et issue inconnue invalident la transaction. La reconnexion demande un nouvel armement. | Câble réseau retiré dans chacune des phases de CUT. |
| 9 | Perte du helper et absence d’acquittement de trame testées. Aucune présentation physique déduite d’un timeout. | Débranchement réel de l’UltraStudio et nouvelle réservation. |
| 10 | Source absente, altérée ou illisible refusée. La relocalisation exige des octets de même SHA-256 et conserve les playlists. | Refaire avec les médias et le volume de la prestation. |
| 11 | GO concurrent et requête rejouée traités une seule fois. La page XL est exercée dans le véritable hôte Companion. | Boutons, cadence d’appui et retour d’état du Stream Dock physique. |
| 12 | En Split simulé la préparation privée du clip suivant préserve le vert et le 750 Hz du clip courant. La promotion du même élément décodé conservé à IN 505 ms est testée après retour. En B les politiques par couche préservent les reprises manuelles. [Mesures](preuves/preparation-suivante-v2.json) | Capture des deux sorties indépendantes, actions opérateur en parallèle. |
| 13 | G2 lu avec deux DSK dont un actif. Les gardes synthétiques refusent le TIE Replay, les transitions occupées et les mauvaises affectations. | Session simultanée DaVinci Replay sur son DSK, capture de son Programme. |
| 14 | Mire flash/clic et sorties du lecteur instrumentées au niveau logiciel. | Enregistrement A/V commun en sortie de console, SDI/HDMI et après resynchronisation. |
| 15 | Lecture longue avec position, rendu et niveau audio échantillonnés. | Endurance de la configuration réelle avec la charge et la durée de prestation. |
| 16 | Perte du processus de décodage, invalidation de l’ancienne génération et reprise du profil hors antenne. | Arrêt du Mac, secours autonome et délai de reprise opérateur. |
| 17 | Alpha mémoire vérifié à 0, 64, 128, 192, 255 et conversion de pixels native testée. | Comparer Fill et Key enregistrés et bord final incrusté sur fond clair et sombre. |
| 18 | Gain, PFL, mute, échantillons stéréo, délais et conversion Rec.709 testés dans les moteurs. | Waveform et niveaux gauche/droite à la console. |
| 19 | La couverture incomplète bloque le CUT. Le vrai noir d’ouverture reste une première image valide. | Examiner toutes les images du Programme lors de CUT sous charge. |
| 20 | Acquittements datés contrôlés par sortie. La compensation PCM a un effet mesuré. | Délai relatif des deux sorties et du chemin audio, à mesurer sur référence commune. |

## Périmètre du poste

La machine a signalé un **ATEM Mini Extreme ISO G2**. Le SDK a lu 33 entrées, les bus Programme et Preview et les deux DSK. Desktop Video a énuméré une ressource de sortie intégrée lors du premier relevé et aucune lors du dernier. Aucun CUT, aucun démarrage de SDI et aucun changement des DSK physiques n’ont été nécessaires aux essais. Le kit ne contient aucune fiche autorisant une commutation sur une régie de prestation. [Observation du mélangeur](preuves/atem-lecture-v2.json) · [Procédure d’armement](QUALIFICATION_ATEM.md)

Les projets utilisés sont les références synthétiques du dépôt. Le propriétaire ne disposait pas d’un export client anonymisé. Les modes UHD et multi-sorties avancées D restent des évolutions. La sortie via bureau étendu dépend des réglages macOS et du moniteur. La qualification d’une régie avec Replay, console et pupitre exige des captures synchronisées de ses propres voies. [Feuille de qualification des quatre régies](HARDWARE_VALIDATION.md)

### OBS sur macOS

Le rendu de la page OBS dans Chromium conserve la rampe alpha et les instances graphiques. Dans OBS Studio 33.0.1, le navigateur intégré a signalé un échec d’initialisation CEF code 21 sur le profil d’essai isolé. Sa capture est restée transparente après le GO. L’affichage dans l’application OBS reste à qualifier. Lors de ce lancement, OBS a journalisé le remplacement et l’activation autonomes de son extension système de caméra virtuelle, de 32.0.4 vers 33.0.1. La scène d’essai était dépourvue de capture, d’enregistrement et de diffusion. [Rapport OBS natif](preuves/obs-natif-v2.json)
