# Conduire le lecteur vidéo local

## Préparer puis jouer

Le Studio et Companion lisent `GET /api/v2/state`. Le même instantané figure sous `playout` dans les événements V1, et seul dans `GET /api/v2/events`. Chaque nouvel abonné reçoit l’état courant. La sélection dans la bibliothèque est locale au poste.

Envoyer les commandes à `POST /api/v2/commands` au format JSON avec `requestId` unique, `sessionId` et `generation` lus dans l’état courant. Un doublon identique retrouve son résultat, y compris si le premier GO a été refusé. `GET /api/v2/commands/{requestId}` renseigne les 500 intentions récentes de cette session. Une nouvelle session commence en Idle avec l’audio programme coupé.

| Commande | Effet |
|---|---|
| `playout.cue` avec `assetId` | Charge la vidéo en réserve et engage le contrôle de son identité. `Preparing` suspend le GO. Le lecteur privé doit détenir une image décodée qui couvre le point IN demandé. |
| `playout.take` | Autorisé en `Cued` ou `Paused` avec première image acquittée. Le moteur réserve immédiatement le départ et passe à `Starting`. L’acquittement du lecteur passe l’état à `Playing`. |
| `playout.pause`, `playout.stop` | Pause attend la confirmation du décodeur. Stop invalide la génération, coupe le playout et libère son image. Les couches graphiques continuent. |
| `playout.seek` avec `positionMs`, `playout.restart` | Reprépare l’image demandée ou le point IN, à l’arrêt ou en pause. Un nouveau GO est requis. |
| `playout.configure` | Enregistre les points IN/OUT, `hold`, `loop`, `clipGain`, `fadeInMs`, `fadeOutMs` et les réglages de couches d’un média. `layerPolicies` est facultatif et contient huit valeurs `keep`, `hide` ou `remove`, ordonnées de la couche 1 à 8. Son absence conserve toutes les couches. `playout.cue` accepte les mêmes réglages pour un départ. Les bornes sont en millisecondes, IN inclus et OUT exclus. `outMs: null` suit la fin de fichier. La modification d’un clip cué redemande une image vérifiée. |
| `playout.cueNext` | Prépare une deuxième instance muette en mémoire. Envoyer `assetId`, les points et `expectedNextId` lu dans `nextCue.id`, ou `null` pour la première demande. La génération Programme reste stable. |
| `playout.cancelNext` | Annule uniquement le ticket `nextId` fourni. Un ticket remplacé renvoie 409. |
| `playout.promoteNext`, `playout.takeNext` | Exigent le ticket `nextId` cué, le lecteur libéré et l’autorisation de la régie. Le premier transfère l’instance au lecteur principal en CUE. Le second demande aussi le GO après confirmation du transfert et un nouveau contrôle de routage. En Split, le départ passe par la transition de régie. |
| `playout.next`, `playout.previous` | Cuent l’entrée suivante ou précédente. Enchaînement automatique et boucles nécessitent le nouvel acquittement de leur première image. |
| `playlist.create/select/rename/delete/mode/set` | Jusqu’à 100 listes nommées de 1 000 entrées. `playlist.set` envoie `playlistId`, l’ordre lu dans `expectedIds`, puis l’ordre voulu dans `ids`. Un conflit renvoie 409. `mode` vaut `manual` ou `next`. |

Les fondus sont des durées entières positives ou nulles. Chaque durée tient dans l’intervalle de lecture. En l’absence d’OUT, le décodeur compare la durée du fondu à la fin réelle du média avant de confirmer le CUE. Les anciennes archives initialisent les deux durées à zéro. L’entrée monte depuis IN et la sortie décroît jusqu’à OUT. Pendant un recouvrement, le gain suit la plus faible des deux rampes linéaires. La préécoute casque et les pistes de stinger disposent de leur propre chemin. Les fondus du CUE privé suivent le clip lors de son transfert.

Le dernier élément applique son réglage de maintien. Pendant la lecture, `playout.cueNext` charge un média indépendant. Les commandes de préparation du lecteur principal exigent sa mise en pause ou son arrêt. Une fenêtre du Studio ou d’OBS peut voir la préparation et la sortie sans prendre la propriété du décodeur. Le moteur web seul sert le catalogue et les données, et renvoie 503 au CUE quand le décodeur est absent.

## Médias et portabilité

`POST /api/v2/assets?name=Nom` reçoit le fichier binaire WebM, MP4 ou MOV avec son type MIME. Les plafonds sont de 8 Gio par fichier et de 500 médias. Le lecteur valide le codec et la durée au CUE. Le serveur stocke par SHA-256, vérifie les octets au premier CUE après relance et revalide l’identité du fichier au GO. Un fichier manquant ou remplacé déclenche un refus. Un import identique peut restaurer les octets d’origine. Les vidéos supportent les requêtes HTTP par plages.

`GET /api/v2/playout/preview.png?generation=N` donne l’aperçu de la première image retenue et `GET /api/v2/playout/frame.png` la sortie locale du lecteur. Le ticket privé publie ses points et son état dans `nextCue`. Son image est disponible sur `GET /api/v2/playout/next-preview.png?nextId=UUID`. Les champs `nextGates.promote` et `nextGates.take` valent `null` si la commande est accessible, sinon ils donnent le motif du verrou. Un chargement peut renvoyer 503. Le paramètre de génération permet d’écarter un aperçu périmé avec 409.

`GET /api/v2/archive` exporte la bibliothèque, l’ordre des playlists et les médias dans un fichier `.gxplayout` portable. Sa taille maximale est de 32 Gio. `POST /api/v2/archive` reçoit ce fichier en `application/octet-stream` et remplace la bibliothèque à l’arrêt. Le lecteur vérifie l’index, la longueur, les signatures de conteneur et chaque empreinte avant de publier le nouvel index. Une copie de secours reste disponible dans `playout/library.json.bak`. Pour transférer également le conducteur graphique et les ressources V1, conserver l’archive `.graphx` du Studio. Pour transporter tous les réglages de régie, conserver le profil complet selon le [plan de migration](MIGRATION_PLAN.md).

La réception des événements, les réglages de transport et la restauration se testent sans équipement via les [tests API](../../tests/playout-api.test.cjs) et les [tests de transport](../../tests/playout-transport.test.cjs). Les essais sur un décodeur réel complètent les assertions qui utilisent un double du moteur.

### Conducteur mixte

`GET /api/v2/rundown` renvoie les entrées ordonnées, `sessionId`, `epoch`, `armedId`, le verdict `ready` et son motif, ainsi que `timing`, `previous` et les durées des tops terminés dans `completed`. Les compteurs de durée sont en millisecondes.

`POST /api/v2/rundown/commands` accepte `{type,sessionId,epoch,requestId}` à partir de l’état observé. Les éditions `add`, `edit`, `move`, `remove` utilisent les identifiants stables de ligne. Pour ignorer un top, envoyer `edit` avec `skip: true`. Une entrée accepte `label`, `notes`, `group` et `plannedMs`. Les tops `graphic` portent la cible graphique et le projet, `video` et `transition.in` portent l’empreinte du clip. `transition.out` utilise la destination de retour du profil Régie. La commande `configure` de `/api/v2/production` accepte `profile.returnMode` parmi `preview` (défaut), `previous` et `fixed`. En mode `fixed`, fournir `profile.returnInput`, identifiant numérique de l’entrée ATEM. L’état `returnTarget` donne la politique, l’entrée, son libellé et le motif d’attente du Preview. Les cibles permises d’un top `audio` sont `mute` et `unmute`. Un top `action` accepte `marker`. Les lignes `group` et `note` sont informatives.

`arm` et `go` identifient la ligne avec `id`. `next` et `previous` préparent uniquement le top choisi. `hold`, `resume`, `stop` et `disarm` pilotent le conducteur. Un départ de transition emploie la même autorité et les mêmes vérifications de présentation que le poste Régie. Un nouveau lancement du moteur restaure les lignes désarmées.

Pour l’enchaînement automatique, le poste ouvre `/api/events?heartbeat=1&conductor={uuid}`. Il fournit le même `operatorId` à `auto.arm` avec l’identifiant de la première ligne, puis au premier `go` manuel. Les confirmations `auto.pulse` portent la session et l’époque du dernier état SSE. Elles renvoient `{ok:true}`. En parallèle, la page répond aux battements SSE avec `auto.present`, qui maintient la présence pendant une préparation longue sans avancer dans le conducteur. Le moteur vérifie l’ordre, la durée et les gardes avant chaque départ et revient en manuel après trois secondes sans confirmation. Le champ `automation` expose la phase `Manual`, `Armed`, `Preparing` ou `Running` et son motif. Le droit d’enchaîner expire à la fermeture du flux. Une autre page peut intervenir à tout moment avec un HOLD, un Stop ou un désarmement.

### Catalogue et classement

`GET /api/v2/assets/{sha256}/metadata` lit les dimensions, le codec, la cadence nominale et les pistes son du média lorsque ces informations sont disponibles. Le moteur Mac analyse MP4 et MOV avec AVFoundation. Les données de pistes WebM proviennent de son en-tête Matroska. Une vignette de catalogue reste indépendante de l’acquittement du CUE. Pour retrouver un original manquant, fournir `replace={sha256}` à l’import. Une empreinte différente renvoie 422.

La commande `asset.organize` accepte `assetId`, `folder` et `category`. Les valeurs vides effacent le classement. `playlist.group` prend `playlistId` et `group`. `playlist.duplicate` prend `playlistId` et un nouveau `name`, et conserve les règles du spectacle sans changer la playlist sélectionnée. Pour réordonner les occurrences, `playlist.set` contrôle la liste précédente `expectedIds`.

`playout.step` prend `direction` égal à 1 ou −1. En état Cued, le lecteur part du PTS réel et de la fin de la trame retenue. La nouvelle génération suit la même validation d’image que le CUE.
