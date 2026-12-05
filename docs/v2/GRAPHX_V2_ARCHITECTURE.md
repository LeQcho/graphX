# Architecture logicielle proposée

**Décision demandée.** Garder le Studio web, le modèle et son serveur local, le compositor Canvas2D et l'adaptateur Desktop Video. Introduire sur macOS un chemin média natif pour les échantillons horodatés. Démontrer d'abord le mode Split en 1080p50 sur une chaîne connue. Les frontières ci-dessous sont des responsabilités à extraire progressivement. Seuls le rendu, l'accès périphérique et le décodage temps réel justifient d'emblée une frontière de processus ou de thread.

## Du clic à la sortie

```mermaid
flowchart LR
  UI[Studio et surfaces Companion] -->|HTTP local| CORE[Serveur Node et autorité de conduite]
  CORE -->|état et alarmes SSE| UI
  CORE -->|instances actives| GFX[Chromium hors écran / Canvas2D]
  CORE -->|CUE et transport horodatés| MEDIA[Décodage vidéo et PCM]
  GFX --> COMP[Composition alpha]
  MEDIA -->|stinger ou vidéo du mode B| COMP
  COMP -->|surface graphique| OUT[Gestionnaire de sorties]
  MEDIA -->|clip opaque du mode C| OUT
  MEDIA -->|PCM et PTS| AUDIO[Mixage / routage audio]
  AUDIO -->|embarqué| OUT
  AUDIO -->|CoreAudio| MIX[Console son]
  OUT -->|paire Fill et Key| DSK[DSK GraphX]
  OUT -->|sortie opaque| INPUT[Entrée vidéo du mélangeur]
  OUT -->|images programmées et terminées| CORE
  CORE <-->|observations, intention de CUT, confirmation| ATEM[Adaptateur ATEM]
```

Le moteur envoie à l'interface un proxy horodaté et les états des machines. Les pixels 1080p ne transitent pas en JSON ni en SSE. La source OBS continue à composer le programme graphique V1 via son chemin actuel. Pour tout ajout de stinger natif ou de vidéo en mode B, annoncer séparément la capacité de restitution OBS et vérifier sa parité avant de l'activer.

## Propriétaires des données et limites

| Responsabilité | Ancrage V1 et évolution proposée | Contrat ou échec attendu |
|---|---|---|
| Application Core et automation | Extraire par domaine les mutations de `app/model.cjs` et la file de `app/server.cjs`. Un seul écrivain pour conduite, leases, opérations et génération de transport. | Publie état commis + numéro de révision. Commandes urgentes invalident la génération avant toute attente. Aucun I/O audio/vidéo synchrone dans la boucle JS. |
| Project Manager et réglages | Adapter `storage.cjs`, `archive.cjs`, validation et import. Séparer contenu d'émission, profils du poste et session live. | Écriture sérialisée avec copie de secours. Restaurer les préférences et la conduite à vide. Périphérique changé = réaffectation explicite. |
| Media Asset Manager | Étendre `media.cjs` et le bac existant. Identité stable, empreinte, localisation, métadonnées, dépendances de modèles, statut de décodage par backend. | Une importation publie son index seulement quand les fichiers sont vérifiés. Les jobs bas débit (hash, thumbnails) cèdent la priorité au média cué. |
| Templates, Graphics Engine et Layer Compositor | Garder `web/render.js`, les 8 calques et les snapshots live. Séparer description du modèle, données d'instance et animation. Ordonner les couches par une liste stable. | Instance Preview isolée du Program, alpha canonique défini, deux changements dans une scène au même temps de référence. Une mise à jour conserve entrée et horloge. |
| Video Playback Engine | Conserver WebM muet comme habillage V1. Pour le playout Mac, évaluer AVFoundation en Objective-C++ à la frontière C++ existante. Lire échantillons vidéo/PCM et PTS, sortir une image préparée et une file bornée. | Clip préparé par instance, gamme IN/OUT et identité d'asset. Échec de décodage refuse le CUE/TAKE et préserve le signal antérieur. |
| Stinger Engine | Réutiliser le décodage média, avec transport, buffer de preroll et politique de fin propres au stinger. L'overlay final mélange la surface graphics et l'alpha du stinger. | Le stinger et la vidéo peuvent être actifs simultanément. Pour l'image opaque, publier index, PTS, génération, sortie et état de programmation du frame. |
| Audio Engine | Bus programme et préécoute indépendants, PCM 48 kHz, canaux et gains par source. CoreAudio pour sortie externe, planification via le propriétaire vidéo pour l'embarqué. | Pas de socket, allocation ou fichier dans le callback temps réel. Meters calculés par bloc puis échantillonnés pour l'UI. [Spécification audio](AUDIO_ARCHITECTURE.md) |
| Output Manager et Blackmagic Device Manager | Étendre `app/native.cjs` et le helper `engine/main.cpp`. Gérer propriétaires et ressources liées par profil. Adaptateurs keyer, vidéo opaque, écran propre, simulateur. | Attribution atomique de toutes les ressources demandées, libération sur échec. Aucun démarrage au branchement ou au redémarrage. [Modes et routages](BLACKMAGIC_INTEGRATION.md) |
| ATEM Integration | Adaptateur distinct de Desktop Video. État observé de la session ATEM, capacités/modèle, affectation M/E/DSK et entrée. Repli manuel et essai en lecture seule en premier. | Observations datées, expiration et génération par connexion. Pas de rejeu d'intention après reconnexion ou résultat inconnu. [Automate ATEM](ATEM_AUTOMATION_SPECIFICATION.md) |
| Rundown Manager | Réutiliser armement par ID, groupes, notes et SKIP. Basculer les anciens éléments vers des actions typées. Le lecteur et les graphismes restent utilisables depuis leurs espaces. | GO engage un seul élément ou groupe préparé. Un groupe graphique peut être atomique. Un CUT physique déjà émis ne peut être annulé par un rollback logiciel. |
| API Server et Companion | Adapter les routes HTTP/SSE et `companion-module-graphx-studio` en maintenant l'ancien protocole. | Un seul traitement pour la même intention quel que soit le client. Les retours d'état décrivent la source observée, la fraîcheur et les capacités. [API](API_SPECIFICATION.md) |
| Diagnostics | Étendre `journal.cjs` et les compteurs natifs. Corréler requestId, opération, sortie, numéro de frame, timestamp matériel et action de l'opérateur. | Tampon circulaire en mémoire, écriture disque hors callback et quota de rétention. Export volontaire avec chemins/identifiants sensibles minimisés. |

## Projet, session et contrats interprocessus

- **Persistant dans le projet** — ID, version du format, modèles et instances, données, assets par empreinte, couches et ordre, playlists et entrées par ID, IN/OUT, choix de fin, rundown, références de stingers. Priorité des stingers de la plus spécifique à la plus large : entrée/clip, playlist, défaut du projet. « Désactivé » est une valeur explicite, distincte de « hériter ».
- **Persistant sur le poste** — profils des périphériques, association logique ↔ identité stable des ressources, canaux audio, latences mesurées pour un mode exact, écran/extrémité réseau et disposition des panneaux. Un projet portable référence des rôles tels que « Graphics » et « Playout ».
- **Volatil** — génération de session, instance en cours, lecteur et horloges, bus PGM/PVW réellement observés, réservation, permission de piloter, transition et position audio. Un projet ne restaure jamais une autorisation de commutation.
- **Contrôle** — un message porte version de contrat, génération, identifiants de demande et de sortie. `Prepare(asset, in, out, format)` retourne métadonnées, première image disponible et quantité de PCM préparée. `Arm`, `StartAt`, `Hold`, `Cancel` portent un ID d'instance. Les événements incluent `Prepared`, `FrameScheduled`, `FrameCompleted(result)`, `Underflow`, `DeviceLost`, `ObservedSwitcherState`. Une réponse tardive de l'ancienne génération est ignorée.
- **Pixels** — décrire largeur, hauteur, stride, format, espace/transfert, plage, alpha, PTS et durée. Préférer un premier contrat fixe HD SDR Rec.709. La surface V1 BGRA prémultipliée est testée. Normaliser une source droite une seule fois à l'entrée, puis convertir selon la destination. Ne pas traiter une 4:2:2 YUVA comme quatre octets BGRA.
- **Transport local** — maintenir le pipe V1 jusqu'au profilage. Un stinger rendu dans un autre processus exige des buffers identifiés et un chemin de composition réellement implémenté. Étudier une surface partagée si les copies dépassent le budget. La dernière image de titrage peut être répétée, mais une frame de stinger remplacée ne peut pas justifier un CUT.

## Temps, buffers et retours opérateur

Le moteur garde le temps média en valeurs rationnelles. Pour chaque présentation vidéo, convertir l'index de sortie vers un PTS, choisir l'échantillon dont l'intervalle le contient, jouer l'audio selon sa propre chronologie continue. À 50 i/s un intervalle vaut 20 ms. À 60000/1001 il vaut 1001/60000 s. Un libellé de timecode, le temps système et l'horloge de sortie sont trois mesures distinctes. Conserver la lecture des repères non-drop de V1 et rendre tout futur affichage drop-frame explicite. [Core Media, CMTime](https://developer.apple.com/documentation/CoreMedia/CMTime) · [Lecture de pistes AVFoundation](https://developer.apple.com/documentation/avfoundation/avassetreadertrackoutput)

Pour chaque sortie, maintenir une file bornée dont la cible sera fixée par les mesures de jitter à M3. La sortie SDI fournit l'échéance matérielle. Un affichage HDMI système ou une interface CoreAudio peut avoir une autre horloge. Prendre deux horodatages par mesure, estimer l'offset puis la dérive, corriger progressivement le débit audio si nécessaire. Un changement de périphérique invalide la calibration. Compter séparément frames répétées par conversion, frames de rendu non transférées, late/dropped/flushed SDK, underruns audio et pertes de capture de test. [Recette matérielle](HARDWARE_VALIDATION.md)

Un 1080p BGRA occupe 8 294 400 octets par image, soit 414,72 Mo/s à 50 Hz avant les copies. Le mode C ajoute un second chemin média. Mesurer CPU, GPU, empreinte mémoire cumulée des processus, temps de copie, décodage et profondeur réelle sur le Mac cible avant de retenir un budget. Rejeter le CUE si les réserves indispensables au clip et aux deux stingers ne sont pas disponibles. Les frames Program, proxy et Preview ne doivent pas se bloquer mutuellement.

## Automates et cas d'erreur

| État lecteur proposé | Événement accepté et effet | Si la garde échoue |
|---|---|---|
| Idle / Completed | Sélection puis préparation → Loading | Rester hors antenne et identifier l'asset |
| Loading | Métadonnées, accès et décodeur validés → Ready | Error avec motif et nouvelle préparation possible |
| Ready | CUE + première image, son en réserve, routes disponibles → Cued | Conserver l'autre instance en diffusion |
| Cued | TAKE acquiert le verrou et vérifie l'instance → Transitioning In ou Playing selon profil | Rester Cued si bénin, désarmer si ressource perdue |
| Transitioning In | Fenêtre valide, commande ATEM si requise, observation Program attendue → Playing | Abort avant envoi. Après envoi ambigu, conserver le signal, afficher reprise manuelle |
| Playing / Paused | Pause/Reprise conserve PTS. Fin, OUT manuel ou règle de bouclage → Holding, Transitioning Out ou cue suivant | Sortie manuelle du réalisateur annule la sortie automatique |
| Holding | Dernière image valide, politique son explicite, attente d'un TAKE/retour | Jamais de retour temporisé après reconnexion |
| Transitioning Out | Conserver le clip jusqu'à confirmation du Program attendu, libérer puis → Completed | Inhiber les nouvelles transitions, retour à la conduite manuelle |
| Error | Diagnostic, réévaluation des ressources et nouveau CUE sur demande | Aucune reprise antenne implicite |

Une transition porte un propriétaire et un identifiant. Le changement de Program manuel préempte l'automate. La perte d'une sortie graphique pendant un stinger interdit toute nouvelle commande de CUT. Pour un TAKE automatisé sous stinger, contrôler l’état récent du mélangeur, le mode actif et la marge d’opacité **mesurée**. Un CUT franc explicitement choisi conserve les gardes du mélangeur. L’automate local du mode B travaille sur la paire sans commuter l’ATEM. L'autorisation n'est jamais déduite d'un délai JavaScript. Le détail des comportements en course avec un contrôle physique figure dans la [spécification ATEM](ATEM_AUTOMATION_SPECIFICATION.md).

## Alternatives et conditions de réexamen

| Choix proposé | Alternative étudiée | Moment de réexamen |
|---|---|---|
| Garder Node/Electron/Canvas2D pour l'opération et les titres | Réécriture SwiftUI/Metal ; intégration de CasparCG comme moteur unique | Une réécriture impose de requalifier le rendu, OBS, Windows, les projets et Companion. Prototyper un autre compositor uniquement si le profilage du mode cible révèle un blocage mesurable. |
| Échantillons AVFoundation dans une extension native macOS | Élément vidéo Chromium ou décodeur FFmpeg/GStreamer | Chromium sert déjà le WebM alpha muet. Comparer cadence, seek déterministe, accès PCM/alpha et coût de distribution. Évaluer un décodeur supplémentaire si un format exigé échoue sur le corpus. |
| HTTP + événements SSE pour le contrôle | WebSocket bidirectionnel | Garder la compatibilité tant que latence et volume mesurés suffisent. Aucun transport de contrôle ne remplace le callback de présentation vidéo. |
| Un fichier de projet et un magasin d'assets par empreinte | Base de données pour toute la conduite | Introduire un index local reconstruisible seulement si la bibliothèque mesurée dépasse le budget de recherche/import. Garder l'archive portable indépendante du cache. |
| Mode C d'abord, profil A de secours | Mode B seul ou multi-sortie D d'emblée | Le mode C isole l'entrée vidéo et laisse le second DSK disponible quand le mélangeur le permet. Qualifier les ressources physiques et la charge avant d'étendre aux modes B et D. |

La frontière d'approbation est le [registre de décisions](DEVELOPMENT_STATUS.md). À ce stade ces contrats sont des propositions de conception.
