# Pilotage local et contrat Companion

Le service V1 est l'autorité de l'état. Le module livré s'appelle `graphx-studio`, version 0.4.1, runtime Companion `node22`, interface `nodejs-ipc` 2.2.2. Il se connecte au serveur graphX par HTTP/SSE sur le même poste. Les profils livrés sont LIVE PRO, MÉDIAS, COUCHES et BABY-FOOT XL. [Manifeste](../../companion/companion-module-graphx-studio/companion/manifest.json) · [Client et reconnexion](../../companion/companion-module-graphx-studio/src/client.js) · [Actions et presets](../../companion/companion-module-graphx-studio/src/definitions.js)

## Routes V1 à maintenir

Hôte `127.0.0.1`, port 4318 nominal sur Mac natif, 4317 web/Windows, ou port effectivement affiché. État de contrôle accessible aux programmes locaux du poste ; contrôles Host, Origin des mutations et types de contenu. Le serveur borne à 32 les clients SSE. Aucun port de contrôle distant n'est nécessaire pour le workflow local. [Serveur](../../app/server.cjs)

| Méthode et route V1 | Effet |
|---|---|
| GET /api/state, GET /api/events | Snapshot puis états complets SSE avec projet, live, playback, préparation, `transportToken` et diagnostic. Option heartbeat pour suivre la fraîcheur. |
| POST /api/action, GET /api/command-result?id=… | Commande typée ; `requestId` facultatif, `expectedId` selon opération et jeton de transport pour GO, advance, updateLive. Résultats acceptés en mémoire, au plus 500, non durables au redémarrage. |
| GET/POST /api/archive, GET /api/export, POST /api/import | Archive binaire, ou JSON historique. Import soumis au verrou hors antenne. |
| POST /api/media, POST /api/video, GET /api/media-library | Déposer image ou WebM ; la bibliothèque exposée par cette route liste les images. Les fichiers vidéo supportent la lecture par plages d'octets. |
| GET /api/program.png, /api/monitor.png, /api/armed-preview.png | Image de rendu, proxy horodaté, miniature d'armement par clé. Une miniature devenue obsolète renvoie 409. |
| POST /api/live-input, GET /api/events?studio=… | Signalisation des sources vidéo directes et abonnement du Studio. Le transport des images utilise WebRTC. |
| POST /api/scan, POST /api/output | Inventaire et demande démarrage/arrêt du helper natif. L'accusé HTTP de démarrage précède l'événement matériel de démarrage. |
| GET /api/backups, POST /api/restore, GET /api/journal, GET /api/diagnostics | Sauvegardes et récupération hors antenne, état et diagnostic exportable. |

## Contrat d’architecture retenu au cadrage

Pour piloter la candidate, utiliser les routes et corps effectivement servis. [Contrat livré du lecteur, du conducteur et de la régie](PLAYOUT_API_V2.md)

Conserver les routes et schémas V1 pour les clients existants. Ajouter un espace `/api/v2` commun au Studio et au module. HTTP + SSE suffit à envoyer des commandes ponctuelles et recevoir des états. Réexaminer WebSocket si une mesure démontre un besoin bidirectionnel soutenu. La commande de retour physique reste dans l'adaptateur ATEM, soumise à toutes les gardes.

| Ressource V2 | Méthode, forme et garanties |
|---|---|
| /api/v2/capabilities | GET. Version de protocole et de moteur, mode natif/web/simulation, sets de commandes, profils et limites. Les options non qualifiées restent étiquetées. |
| /api/v2/state | GET. `sessionId`, `revision`, `transportEpoch`, état préparation, couches/instances, clip, audio, sorties, ATEM avec âge de la dernière observation et alarme structurée. |
| /api/v2/events | GET SSE. Envoi initial d'un snapshot puis événements ordonnés et heartbeats. ID combinant session et séquence ; si saut, ancienne session ou curseur expiré, reprendre par snapshot complet. |
| /api/v2/commands | POST JSON. Fournir ID de requête unique par intention, session et génération, cible stable, préconditions spécifiques et paramètres validés. 200 résultat immédiat ou 202 avec operationId pour l'asynchrone. |
| /api/v2/operations/{id}, /api/v2/commands/{requestId} | GET. État accepted, running, completed, rejected, cancelled ou unknown et motif. Une opération avec effet physique ne passe en completed qu'après l'observation attendue. |
| /api/v2/projects, /api/v2/assets, /api/v2/playlists | GET index paginé avec ID stables. Chargement/mutation par la voie sérialisée. Réserver les transferts de fichiers aux routes binaires à quotas, distinctes de la conduite. |

Exemple de demande **proposée** pour un départ déjà cué. L'interface a lu les ID dans le dernier snapshot du moteur.

```json
{
  "requestId": "console-000143",
  "sessionId": "session-7",
  "transportEpoch": "transport-12",
  "type": "playout.take",
  "target": {"instanceId": "clip-42-run-3"},
  "expect": {"playerState": "Cued", "routeProfileId": "regie-split"}
}
```

Une réponse `202 {"operationId":"op-918","state":"accepted"}` signifie que le moteur a accepté l'intention. Un feedback « à l'antenne » du mode C exige une observation fraîche du Program ATEM sur l'entrée configurée. Le retour « sorti par GraphX » indique seulement l'état local du moteur. L'API peut distinguer « état du mélangeur » et « signal de sortie mesuré sur capture ».

## Commandes et retours

| Domaine | Familles de commandes V2 | Feedback attendu |
|---|---|---|
| Projet et médias | project.load hors antenne, asset.select, playlist.select, playout.select/next/previous | Nom projet, liste et clip cués, disponibilité, erreur associée, asset/instance et révision |
| Graphismes | graphics.select/show/hide, field.set (destination draft/live explicite), layer.setVisible, clearGraphics | Couche, instance live, scène, contenu armé, visibilité et transition |
| Transport vidéo | playout.cue/take/play/pause/stop/restart/seek, playout.hold | État, média, points IN/OUT, position/horodatage, restant et route, première image disponible |
| Stinger et mélangeur | stinger.trigger, transition.abort, emergencyReturnToLive | Stinger, direction et frame, CUT envoyé/confirmé/incertain, M/E, PGM/PVW, santé et âge d'observation |
| Audio | audio.setGainDb, audio.setMute(bus, bool), audio.cueMonitor | Périphérique et canaux, niveaux, peak/clip, mute, offset/dérive, erreur |
| Conduite | rundown.go/next/back/hold/skip/stop | Armé/suivant, groupe, ID d'instance, statut prévu/réel. La navigation seule ne produit aucun TAKE. |
| Sécurité | panic, sortie.disable, playout.stop (Stop Video), clearGraphics, transition.abort, audio.setMute, emergencyReturnToLive | État confirmé par sous-système, intervention opérateur requise si effet inconnu. Effets décrits dans la [stratégie](TEST_STRATEGY.md). |

## Ordonnancement et erreurs

- Une demande acceptée réserve l'instance ou le verrou de transition **avant** de lancer les E/S. Enregistrer l'empreinte de sa charge et son état dans la session. Même ID/contenu = même opération, y compris si elle est en cours ; même ID/contenu différent = conflit. Un nouveau double appui avec un autre ID rencontre la garde `Cued → Transitioning In` ou la cible périmée.
- Une mutation de brouillon sur un autre panneau ne doit pas invalider une prise valable. Tester génération d'armement, instance/snapshot de la cible et profil ; la révision globale sert à la diffusion de l'état. Revalider juste avant l'effet physique. Les protections contre les changements manuels après envoi ont des limites matérielles. [Automate](ATEM_AUTOMATION_SPECIFICATION.md)
- Refus documentés : 400 message mal formé, 403 origine/rôle, 404 cible absente, 409 conflit d'état ou de clé, 413 volume, 415 type, 422 média/paramètre incompatible, 429 surcharge, 503 sous-système indisponible. Corps `{code, message, operationId?, currentState?, recoverable}`. Une perte de réponse après CUT peut aboutir à `unknown`. Lire les observations et demander une nouvelle décision. Aucun renvoi automatique.
- Le libellé de sécurité Stop Video et la commande playout.stop désignent la même opération. Panic annule les ordres dépendants, demande la transparence des graphiques, coupe le son du programme et tient une image valide du clip si elle reste exposée. Il ne commande aucun CUT. Les commandes urgentes invalident la génération et court-circuitent les préparations en attente. Un ACK tardif ou une opération mémorisée dans une ancienne session ne provoque aucune action. Une panne entre écriture de journal et CUT donne un résultat incertain ; au redémarrage le journal sert au diagnostic, jamais au rejeu.
- Pour les compteurs, publier position de référence + horodatage et état de pause ; Companion interpole localement entre snapshots. Borne de débit par abonné. Un client lent se reconnecte sur un snapshot sans retarder le moteur.

## Déploiement Companion et accès

Étendre les IDs existants sans changer le sens de `clear`, des commandes sport, de `run` ou du toggle WebM. Ajouter des actions distinctes pour le playout, les sécurités et les presets écran. Désactiver les touches incompatibles et afficher « déconnecté / inconnu » si un état est périmé. Tester sur le runtime Node 22 déclaré, importer les quatre profils dans un Companion de recette, vérifier libellés, couleurs et temporisation, puis sur la référence exacte du Stream Dock XL. Un Stream Deck XL et un Stream Dock XL sont deux références à qualifier individuellement.

Par défaut liaison locale uniquement, contrôle de l'origine et authentification proportionnée à la frontière du poste. Pour un LAN futur, prévoir liaison explicite à une interface choisie, secret appairé et révocable, rôles lecture/conduite/configuration, transport chiffré selon le déploiement, limites de connexions et journal des mutations. Les endpoints de programme public et d'administration ont des autorisations différentes. Aucun accès Internet requis. Tester les refus et les limites sur des fixtures locales. [Exigences](GRAPHX_V2_REQUIREMENTS.md)
