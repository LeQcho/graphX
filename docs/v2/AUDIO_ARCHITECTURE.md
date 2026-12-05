# Architecture audio

**Décision à valider.** Livrer d’abord une route Programme stéréo 48 kHz sélectionnée explicitement, un bus de préécoute isolé et un transport lié à la vidéo. Qualifier l’audio embarqué et le périphérique macOS séparément. Activer leur diffusion simultanée uniquement sur les combinaisons dont la dérive et le comportement de panne ont été mesurés.

## Livraison logicielle 2.0 RC1

Le lecteur macOS décode le PCM dans un graphe Web Audio à 48 kHz. Programme stéréo, gain du clip persisté dans la bibliothèque, gain général et retard de 0 à 500 ms par destination, crêtes gauche/droite et RMS sont raccordés au poste de conduite. Après relance, le son repart muet et la destination doit être sélectionnée. L’écoute casque utilise son propre décodeur en CUE. L’autorisation de détection audio est demandée uniquement par une action opérateur. [Conduite](CONDUITE_PLAYOUT.md) · [Routage et compteurs](../../web/deck-audio.mjs)

Une règle de stinger peut activer sa piste sonore et son gain en entrée ou en retour. Le décodeur la prépare avant le déclenchement et la mélange avec le clip sur la route Programme déjà sélectionnée. L’image de couverture maintenue et l’annulation ramènent la contribution du stinger au silence. Un essai avec un MOV ProRes 4444 sonore a vérifié ces étapes dans les blocs PCM en amont du matériel. [Banc de recette des stingers sonores](../../tests/stinger-sound-qa.cjs)

Le banc Electron a utilisé un vrai MP4 AVC/AAC. Pour 100 ms demandées, le départ du signal a été décalé de 4 792 échantillons, soit 99,83 ms, dans les blocs PCM remis à l’IPC. Avec le gain source divisé par deux, la crête collectée est passée de 0,072 à 0,037 de la pleine échelle. Le bus de préécoute a reçu du signal en CUE pendant que le programme restait silencieux. Le test vérifie les blocs stéréo int16 LE de 960 frames et la révocation de la route à sa perte. [Rapport PCM](preuves/recette-audio-v2.json) · [Banc de mesure](../../tests/playout-audio-electron.cjs)

Le casque physique, les canaux embarqués SDI/HDMI, la latence de la console, la dérive sur une longue lecture et la synchronisation mesurée jusqu’au mélangeur restent à qualifier sur les routes retenues.

Sur une sortie locale, GraphX interroge le nombre de canaux annoncé par la destination Web Audio après sélection de son identifiant Core Audio. Le séparateur et le mélangeur multicanal acheminent gauche et droite vers les deux indices choisis. Le banc `OfflineAudioContext` à 48 kHz a produit les signaux 0,25 et −0,50 sur les paires 1/2, 3/4 et 7/8, et exactement zéro sur tous les autres canaux de chaque rendu. Le serveur refuse une paire hors limites et conserve une alarme au niveau numérique maximal pour le clip. [Mesures des paires et du PCM](preuves/recette-audio-v2.json)

## Point de départ

Dans la V1, `web/match-audio.mjs` déclenche le son de but et le buzzer par Web Audio dans le poste Studio activé. Les remplacements WAV/MP3 et les points IN/OUT se conservent dans IndexedDB du navigateur. Les événements récents sont dédoublonnés et Web Locks limite les onglets actifs d’une même origine quand disponible. Les commandes de test aboutissent à la destination audio du navigateur. Les clips de `web/video.mjs` sont muets. `engine/main.cpp` programme seulement des images. L’audio du match existe et doit rester utilisable pendant la migration. Le routage professionnel du son d’un clip, ses vumètres et la synchro avec la sortie physique sont des développements V2.

## Signaux et responsabilités

```text
Clip / stinger / son de match
       │ pistes horodatées, disposition des canaux et points IN/OUT
       ▼
Décodage → PCM float interne, 48 kHz → gain et enveloppes par source
       ├─ bus Programme → gain général / mute → compteurs de crête → route PGM
       └─ bus préécoute → niveau casque / solo de préécoute → route casque
Route PGM
       ├─ embarquée → ordonnanceur de la session vidéo → SDI/HDMI
       └─ externe → file bornée → périphérique Core Audio → console
```

Le moteur audio décode, mixe, mesure et planifie hors du thread d’interface. Le gestionnaire de sorties ouvre les périphériques et garde une seule session pour la vidéo et l’audio embarqués du même appareil. Le contrôleur du transport associe un identifiant de lecture, une génération et un instant de départ à chaque TAKE, seek, reprise ou boucle. Les blocs et événements des générations précédentes sont écartés. Le projet enregistre le gain de chaque source et ses points de lecture. Le profil de poste enregistre les UIDs de routes, paires de canaux et délais calibrés. Un changement de poste exige une résolution explicite de la route.

Le mix interne stéréo garde la disposition des canaux en métadonnées. Un fichier mono peut alimenter les deux canaux selon la politique de gain spécifiée. Un multicanal sans matrice de réduction approuvée ne passe pas en prêt. Les gains sont exprimés en dB, avec 0 dB de gain unitaire. Indiquer crête numérique post-gain en dBFS, saturation et maintien de crête par canal, avec reset explicite. Le niveau en sortie analogique dépend aussi de l’interface et de la console. L’ingénieur du son fixe le niveau d’alignement de la prestation et l’archive dans le profil. Les fondus des clips et des stingers sont réglés par source, en échantillons, avec rampes courtes sur changements de gain et mute. La normalisation optionnelle reste un gain de préparation calculé hors ligne, réversible et visible dans le projet.

| Route | Contrat d’implémentation | Acceptation |
|---|---|---|
| Embarquée SDI/HDMI | Programmer les échantillons du clip sur le temps du périphérique vidéo avec `EnableAudioOutput`, préroll, `ScheduleAudioSamples` et suivi du nombre réellement écrit et mis en file. Maintenir le signal vidéo requis. Choisir la sortie clip en mode C. Si le mode B utilise la paire, identifier au banc le câble contenant le son. | Capturer le SDI/HDMI avec ses canaux. Si un désembeddeur alimente la console, contrôler son délai et ses L/R, y compris au HOLD/STOP. [API de sortie Blackmagic](https://sdk-doc.blackmagicdesign.com/decklink-sdk/DeckLinkAPI/interfaces/idecklinkoutput.html) |
| Externe macOS | Énumérer les périphériques de sortie, UID, canaux et formats. Ouvrir directement l’UID choisi et une paire précise sans modifier le périphérique par défaut du système. Callback HAL alimenté par tampon préalloué, sans allocation, verrou bloquant ou accès disque. Le callback expose à la fois position en échantillons et temps hôte si valides. | Valider chaque modèle et pilote, par exemple Scarlett, MOTU ou l’interface USB d’une XR18/X32. Vérifier la paire côté console, la latence et la déconnexion. [Callback Core Audio](https://developer.apple.com/documentation/coreaudio/audiodeviceioproc?language=objc) |
| Dante Virtual Soundcard | Présenter DVS dans la liste des périphériques Core Audio. Résoudre sa fréquence et ses canaux comme pour une interface. Les abonnements au réseau Dante relèvent de la configuration de la régie. | Identifier le périphérique DVS, l’état de son service, le récepteur et les canaux. Une présence système seule ne confirme aucune réception sur la console. [Guide Audinate](https://dev.audinate.com/GA/dvs/userguide/webhelp/content/choosing_an_audio_application.htm) |
| Préécoute | Route casque distincte par paire de canaux, y compris si elle appartient à la même interface. L’opérateur arme explicitement l’écoute PFL. Avertir et refuser le PFL si l’affectation recouvre le programme. | Le clip peut être écouté et parcouru alors que la capture de tous les canaux programme reste silencieuse. |
| Embarquée + externe | Un seul mix, deux lecteurs de files et deux estimations de temps, niveaux/délais liés au profil. Si un désembeddeur du SDI suffit à distribuer le mix, une seule horloge de lecture simplifie la qualification. | Mesurer décalage et dérive aux deux destinations, confirmer la politique si l’une disparaît. Pour un périphérique agrégé macOS, configurer l’horloge primaire et la correction de dérive des unités non synchronisées. [Configuration Audio et MIDI](https://support.apple.com/en-asia/guide/audio-midi-setup/ams094c7edb4/mac) |

Si la console renvoie déjà le mix complet à l’ATEM, désactiver dans son mixeur l’entrée embarquée qui contient le doublon et vérifier la configuration Audio Follow Video. Une dérivation de mesure avec deux copies actives dans le programme peut produire un écho ou un filtrage en peigne. Documenter les sources autorisées et le repli sur la feuille de patch.

## Horloge et transport

- Utiliser des PTS rationnels pour les médias, un index d’échantillon entier à 48 000 Hz et la cadence exacte de la sortie. À 50 i/s, une image vaut 960 échantillons. À 30 000/1 001 i/s, la moyenne vaut 1 601,6 échantillon par image. Distribuer le reste par accumulation rationnelle, sans arrondir isolément chaque image. Un média à cadence variable suit ses PTS média.
- Pour la sortie embarquée, utiliser la même origine de temps pour audio et vidéo. Pour une interface externe, établir une correspondance entre temps monotone hôte, horloge du périphérique vidéo et temps échantillon audio. Enregistrer latence fixe de chaque branche, profondeur moyenne et gigue. Compenser le chemin le plus rapide par un délai positif. Toute modification matérielle invalide la calibration.
- Si les périphériques ne sont pas verrouillés à la même référence, estimer la pente de dérive sur une fenêtre longue à partir d’horodatages valides. Un rééchantillonnage adaptatif borné peut suivre l’horloge vidéo maîtresse. Limiter sa vitesse de correction et instrumenter le ratio, excursions de files et discontinuités. Mesurer sa transparence et fixer les seuils avec la régie. Le mot « 48 kHz » affiché sur deux appareils ne prouve pas une horloge partagée.
- **CUE / seek en préparation** décodent en mémoire. Le clip en préparation reste silencieux sur le bus Programme ; le mix des sources déjà diffusées se poursuit. Le PFL est indépendant. **TAKE** planifie ensemble l’image et le premier échantillon audible, en tenant compte du point de commutation et de la politique du stinger. **Pause/Hold** maintiennent une image valide et émettent du silence sur le clip après une courte rampe. **Reprise/seek live** purgent les blocs périmés et établissent de nouveaux PTS. **Fin/loop** respectent IN/OUT, enveloppe et politique d’enchaînement. **Stop Video** retire seulement le son du clip et conserve les autres sources. **Panic** invalide les lectures engagées, coupe tous les bus de diffusion et signale les échantillons déjà remis aux buffers physiques.
- Le transport sépare l’indicateur de lecture de la confirmation de route et des vumètres après gain. Publier profondeur, underruns, nombre de sample frames, UID, fréquence réelle si disponible, âge du dernier callback, latence estimée et dernier défaut. En cas de perte d’interface, passer en erreur, conserver la possibilité de reprendre la main, inhiber tout TAKE qui exige cette route. Le retour du périphérique se fait silencieusement, suivi d’un contrôle de l’affectation. Aucune bascule vers le haut-parleur du Mac par défaut.

## Fondus du clip

Le lecteur programme, sur la référence du contexte audio 48 kHz, une enveloppe linéaire calculée à partir des PTS du média. Le gain de cette enveloppe s’applique à la source du clip avant la compensation de délai et le gain de mixage. Le moteur recalcule les rampes lors de la reprise du média. Le stinger conserve son propre gain et son point de coupe. Avec les deux durées à zéro, le son emprunte le chemin direct existant. La comparaison de 16 384 valeurs flottantes stéréo avec le chemin antérieur a mesuré zéro différence binaire. [Preuve PCM, mesures pendant la lecture et après seek](preuves/fondus-audio-v2.json)

## Lot et preuves attendues

1. Instrumenter l’horloge et l’écart A/V avant d’ajouter des commandes de mixage. Avec un clip flash/clic, enregistrer l’image sortie et les deux canaux sur une référence commune au début, au milieu et à la fin.
2. Tester logiciellement silence en CUE, séquences pause/seek/loop, 29,97 et 59,94, gains infinis négatifs/mute, duplication de TAKE, changement de route, clips mono/multicanaux et protection du PFL. Vérifier le transfert du rôle audio du match sur un seul poste pendant la migration.
3. Qualifier route embarquée puis Core Audio. Capturer dérive en ms/h, erreur maximale en ms et en images, pertes audio, crêtes et temps de retour au silence. Le profil retenu inclut les valeurs mesurées, le niveau de référence et le budget accepté après mesure de référence. [Fiches de qualification](HARDWARE_VALIDATION.md)
