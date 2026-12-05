# Transférer ou restaurer un spectacle complet

Le fichier **.gxshow** réunit le projet graphique actif, les images et WebM de sa médiathèque, la bibliothèque vidéo avec ses originaux, les playlists, les points de lecture et les gains de clips, les règles de stingers, les modèles graphiques personnels et le conducteur mixte. Les identifiants sont conservés pour retrouver les clips et les scènes depuis le conducteur. Pour transférer uniquement les graphismes vers GraphX 0.4.2, utiliser l’export **.graphx** du Studio. Pour transférer uniquement le lecteur, utiliser l’archive **.gxplayout** de sa bibliothèque.

## Exporter

Quitter GraphX avant l’opération. Le profil de travail est le dossier contenant `project.json`, `media/` et éventuellement `playout/`. Sur macOS, GraphX 2 utilise par défaut `~/Library/Application Support/GraphX 2`. Un lancement avec `GRAPHX_DATA_DIR` utilise le dossier indiqué par cette variable.

Depuis le dépôt avec Node 22 ou ultérieur, utiliser un nouveau nom d’archive.

```sh
node scripts/show-archive.cjs export "$HOME/Library/Application Support/GraphX 2" "$HOME/Documents/Spectacle.gxshow"
```

L’export vérifie les empreintes des fichiers par blocs. Le manifeste contrôle les relations entre conducteur, modèles, graphismes, médias et playlists. Si un top pointe vers un autre projet, le message désigne sa ligne. Ouvrir le bon projet graphique ou retirer le top devenu obsolète, puis recommencer après fermeture de GraphX.

## Restaurer et vérifier

Choisir un nom de **dossier neuf** dans un dossier parent existant. La restauration vérifie le manifeste et les empreintes SHA-256 de chaque média, reconstruit le spectacle dans un dossier temporaire voisin, puis publie le profil complet. Une archive altérée échoue avant la publication. Le fichier d’origine et un profil déjà présent sont préservés.

```sh
node scripts/show-archive.cjs restore "$HOME/Documents/Spectacle.gxshow" "$HOME/Documents/GraphX-répétition"
```

Avec l’application macOS contenant l’outil, son exécutable embarque aussi le runtime utilisé par la commande. Adapter le chemin de l’application installée.

```sh
graphx_bundle="/Applications/GraphX-2.0.0-rc.1.app"
graphx_cli="$graphx_bundle/Contents/Resources/app/scripts/show-archive.cjs"
ELECTRON_RUN_AS_NODE=1 "$graphx_bundle/Contents/MacOS/graphX" "$graphx_cli" restore "$HOME/Documents/Spectacle.gxshow" "$HOME/Documents/GraphX-répétition"
GRAPHX_DATA_DIR="$HOME/Documents/GraphX-répétition" "$graphx_bundle/Contents/MacOS/graphX"
```

Au premier lancement, vérifier le nombre de tops, les playlists et leurs points, puis cuer un clip hors antenne. Le conducteur repart désarmé. Réaffecter les sorties et les périphériques son du poste, confirmer le patch ATEM et tester en répétition avant d’activer une diffusion. Préparer les dérivés MOV dans le lecteur lorsque nécessaire.

La destination ATEM du retour, les routes et réservations matérielles, autorisations, identifiants de périphériques, calibrations de la console, profils Companion, sons locaux du navigateur, journaux de prestation, caches et proxys sont propres au poste. Si la prestation utilise des pages Companion personnalisées ou des sons de match du navigateur, les sauvegarder avec la procédure du poste. Les règles de stingers du spectacle conservent leurs références aux médias et leurs points.

L’essai automatisé ouvre le profil restauré avec le vrai serveur de GraphX, vérifie le format de son export V1, contrôle les médias et les liens, puis répète l’opération sur des archives endommagées et une destination existante. [Test d’aller-retour](../../tests/show-archive.test.cjs) · [Rapport](preuves/recette-archive-spectacle.tap)
