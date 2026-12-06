# Témoins de la première image et du point de coupe

Les médias sont synthétiques et libres de données de prestation.

| Fichier | Signal et résultat attendu | SHA-256 |
| --- | --- | --- |
| `noir-rouge-son.mp4` | AVC 64 × 36, 25 i/s, 1,2 s. Les dix premières images sont noires, les vingt suivantes rouges. Une sinusoïde 900 Hz en AAC 48 kHz accompagne le clip. Un IN à 505 ms doit retenir la trame rouge de PTS 480 ms, valable jusqu’à 520 ms. | `7bcd70e0d362fba52bb93b46da36a65fb65e6fbf22f7e25e853e8329010f0e39` |
| `stinger-4444.mov` | ProRes 4444 sans audio, 160 × 90, 25 i/s, 1 s. Un volet vert apparaît puis disparaît. À 80 ms, les abscisses 10, 43 et 110 ont pour alpha 255, 128 et 0. À 400 ms tous les pixels sont opaques. La dernière image est transparente. | `d25715c1be268f18c4ea78e600e44411c81aca651f137691b3573b107480226c` |
| `cadence-2997.mp4` | AVC à 30000/1001 i/s. IN 555 ms, trame 533,867 ms. | `b6b39048aa1dc809bd976085d78e564626c1c95b32197f7bfda92d5df89088f2` |
| `cadence-5994.mp4` | AVC à 60000/1001 i/s. IN 555 ms, trame 550,55 ms. | `771137b010f18d0932e86fca5168ae88e35dd565121c9d7f7a635ddbf6f5aa1e` |
| `cadence-50.mp4` | AVC à 50 i/s. IN 555 ms, trame 540 ms. | `6c13f4b20dbd5e393a3cc18b046c652ded5bcef9945ad2ff72b69b3dc7308d41` |
| `cadence-vfr.mp4` | AVC à cadence variable, sauts distincts de PTS. La trame 520–760 ms contient le point 620 ms. | `e694446c4e3d83555f4ad7c8e4da652bf2e81ba36294ed1b6fd3087b39437484` |
| `noir-rouge-hevc.mp4` | Même signal noir/rouge et son, vidéo HEVC. CUE/GO/OUT avec la pile Chromium sur ce Mac. | `809bd602fca9674f2f339c564574798dcece1dc5e52b7065638b9b7ea644bb16` |
| `noir-rouge-prores422.mov` | Même signal noir/rouge en ProRes 422 et PCM. Dérivé de travail macOS AVC/AAC, original relu mot pour mot. | `42a847407dfc66e677add1f44ce3fd06073c24cbacb0aee3bcfc50dd7c196d6d` |
| `stinger-son-4444.mov` | Même volet ProRes 4444 et sinusoïde 1 100 Hz en PCM. Le mix Programme doit contenir le son pendant les deux moitiés de la transition, et rendre le silence pendant le maintien ou après annulation. | `f14aa70515e7975222ce21220819a554bf10dc62a76d54845260185fa9b3a874` |

La recette Electron retarde réellement la réponse HTTP du média pour vérifier le refus de GO en préparation. Elle contrôle ensuite les pixels du décodeur propriétaire, le silence en CUE et la lecture du signal sur le bus de mesure 48 kHz. Elle exerce également le WebM alpha de l’archive M1 et le cache du stinger ProRes préparé par la régie. [Test](../../deck-native-qa.cjs) · [Preuve logicielle](../../../docs/v2/preuves/playout-v2.json)

Sur macOS, depuis la racine du dépôt, construire le helper puis exécuter la recette sur un profil neuf. Le paquet de développement doit contenir le runtime Electron dans `build/electron/`.

```sh
sh scripts/build-avframes.sh
graphx_deck_qa=$(mktemp -d "${TMPDIR:-/tmp}/graphx-playout.XXXXXX")
GRAPHX_NO_OPEN=1 GRAPHX_PLAYOUT_QA=1 GRAPHX_DATA_DIR="$graphx_deck_qa/profil" \
GRAPHX_QA_DIR="$graphx_deck_qa/rapport" GRAPHX_PORT=49595 \
  build/electron/Electron.app/Contents/MacOS/Electron .
build/graphx-avframes tests/fixtures/playout/noir-rouge-son.mp4 505
```

[Échantillons AVFoundation indépendants](../../../docs/v2/preuves/avfoundation-v2.json)

Le helper AVFoundation peut inspecter hors antenne un point IN et son premier bloc PCM stéréo à 48 kHz. Le lecteur Programme utilise le décodeur Chromium et détient sa première image. macOS prépare à l’import des MOV un dérivé HD AVC/AAC, séparé du master et vérifié par SHA-256. Après restauration d’une archive sur un nouveau poste, la bibliothèque peut le reconstruire à la demande. Le moteur de stingers utilise AVFoundation pour préparer les masters MOV ProRes 4444 et 4444 XQ. Il enregistre les PTS et les PNG alpha dans un dossier temporaire privé, puis le renderer compose les images aux dates indiquées. Le manifeste publie les intervalles entièrement opaques mesurés dans le master 16:9. Le renderer revérifie les 2 073 600 pixels au point de coupe dans sa surface 1080p. Le cache accepte des séquences progressives orientées à l’export, de dimensions HD au plus, d’une durée maximale de 10 s et de 300 images, dans les limites de 768 Mio décodés et 256 Mio de PNG par master. La fermeture du serveur libère le cache disque.

Une règle de stinger s’enregistre dans la bibliothèque portable, pour l’entrée ou pour le retour. Le clip prime sur sa playlist, puis sur le défaut du projet. Une coupe franche explicite désactive l’animation pour la direction choisie. Le point IN et le point OUT bornent la lecture. Le CUT des masters ProRes doit appartenir à un intervalle entièrement opaque. Le son opt-in est préparé en PCM à 48 kHz et rejoint le même bus Programme que le clip, avec son propre gain, le mute Programme et le délai de la route. Le maintien met la piste de stinger en silence. La confirmation de la transition la reprend au point de coupe. Une annulation la retire définitivement. La preuve logicielle intercepte des paquets de 960 images d’échantillons stéréo à la frontière IPC. Les délais physiques de sortie et les buffers du périphérique sont à mesurer sur le banc. [Recette sonore de transition](../../stinger-sound-qa.cjs)

AVAssetReader rend les échantillons décompressés en ordre de présentation. Le contrôle de pixels côté Chromium croise la notification au compositeur et la surface VideoFrame détenue. [Apple, AVAssetReaderTrackOutput](https://developer.apple.com/documentation/avfoundation/avassetreadertrackoutput) · [W3C, VideoFrame](https://www.w3.org/TR/webcodecs/#videoframe-interface) · [WHATWG, vidéo et présentation](https://html.spec.whatwg.org/multipage/media.html#dom-htmlvideoelement-requestvideoframecallback)
## Mire d’endurance HD

La recette de deux heures utilise une source AVC de 1920 × 1080 à 25 images/s et une piste AAC stéréo à 48 kHz. Une mire animée occupe le centre du cadre. Un flash et une salve à 1 kHz reviennent toutes les huit secondes. Pour reproduire la source, exécuter les commandes dans un dossier de travail vide avec FFmpeg et libx264.

```sh
ffmpeg -f lavfi -i 'color=c=0x203044:s=1920x1080:r=25:d=8' \
  -f lavfi -i 'testsrc2=s=320x180:r=25:d=8' \
  -filter_complex "[0:v][1:v]overlay=(W-w)/2:(H-h)/2,drawbox=x=880:y=460:w=160:h=160:color=white:t=fill:enable='lt(t,0.16)'" \
  -an -c:v libx264 -preset veryfast -crf 26 -g 50 -pix_fmt yuv420p \
  -colorspace bt709 -color_trc bt709 -color_primaries bt709 -movflags +faststart cycle-1080.mp4
ffmpeg -stream_loop -1 -i cycle-1080.mp4 \
  -f lavfi -i 'sine=frequency=1000:sample_rate=48000:duration=7204' \
  -map 0:v:0 -map 1:a:0 -c:v copy -af "volume='if(lt(mod(t,8),0.16),0.8,0)':eval=frame" \
  -c:a aac -ac 2 -b:a 96k -t 7204 -movflags +faststart endurance-HD-1080p25.mp4
```

Le script `scripts/soak-playout.cjs` reçoit le chemin de l’exécutable Mac, la mire, la durée de lecture en secondes et le chemin JSON de sortie. Il ouvre un profil temporaire, utilise le bus de mesure interne et vérifie l’identité de l’instance pendant la lecture. Les seuils de surveillance de position et de présence audio servent à détecter une interruption logicielle prolongée. La mesure fine du décalage flash/clic utilise un essai distinct. [Mesure de synchronisation](../../../docs/v2/SYNCHRONISATION_LOGICIELLE.md)

Pour la seconde mire, le cycle vidéo comprend exactement 480 images à `60000/1001` i/s, soit 8,008 s. Dans les deux filtres d’entrée, remplacer `r=25:d=8` par `r=60000/1001`, fixer `-frames:v 480 -g 120` et porter le flash à 0,40 s. Dans la seconde commande, régler la durée à 3 605 s et utiliser `mod(t,8.008)` avec une salve de 0,40 s. L’essai utilise l’application issue du ZIP de diffusion et dure 3 600 s. Le rapport distingue la cadence de cette source de celle du compositeur.

La mire flash/clic du scénario 14 est synthétisée à chaque recette. Le contrôle redécode indépendamment le MP4, puis mesure la peinture et le PCM du lecteur aux repères du fichier. [Sources, durées et résultats de synchronisation](../../../docs/v2/SYNCHRONISATION_LOGICIELLE.md)
