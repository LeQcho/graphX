# Corpus de référence GraphX V1

Ce corpus fige les entrées lues par la V1 et leur état de préparation après import. Le [manifeste](manifest.json) identifie les fichiers par chemin depuis la racine, longueur et SHA-256. Les empreintes de projet normalisé ont été calculées avec le validateur du tag `v0.4.2` (`9c8473d6b7527c7eb32b6de5cde130ea4cfaa428`). Le calcul trie récursivement les clés d'objets et conserve l'ordre des tableaux. Il couvre donc le texte, les IDs, les champs en option, les scènes, les couches et les emplacements média. Les UUID créés par la démonstration historique sont figés dans son export.

| Projet | Origine et usage |
|---|---|
| [Première lumière](schema1.graphx) | Export réel du projet de démonstration neuf par `GET /api/export` du moteur 0.2.1, commit `eddb7894d15a902b0eb198a3321f966ed52df4b6`, lancé sur loopback dans un dossier temporaire. JSON de schéma 1, sept types graphiques. Cette copie a été produite pour M1. |
| [Tournoi de baby-foot](../../../examples/Tournoi-baby-foot.graphx) | Exemple de prestation versionné dans le tag 0.4.2. JSON de schéma 2, scènes nommant le score, le chrono ou le minuteur, notes, cibles SKIP et huit noms de couche. Le manifeste fige également les quatre pages Companion, le CSV et les deux PNG distribués avec le dépôt. |
| [Régie — médias partagés](media.graphx) | Archive portable exportée par `GET /api/archive` du tag 0.4.2 à partir d'une conduite synthétique. La scène `habillage` réunit `mire` en couche 3 et `boucle` en couche 2. Quatre cues référencent deux fichiers distincts. Deux portent le libellé Mire et deux le libellé Mire animée ; les IDs, les quatre slots, la dernière affectation, le thème, la cadence et l'ordre doivent survivre au retour. |
| [Régie — 250 repères](limite-250.graphx) | JSON synthétique de schéma 2 au maximum admis, cadence 59,94, alpha droit, accents et libellés identiques en tête et en fin de liste. |
| [Cas de refus](rejets.graphx) | Échantillon négatif séparé des quatre projets utilisables. Il contient une scène imbriquée, un membre orphelin et une référence image absente. La lecture du modèle V1 accepte ces références ; la prise d'une scène invalide doit échouer sans altérer la couche active et l'archive portable doit refuser le média manquant. |

## Mire vidéo incluse dans l'archive

La mire est un WebM VP9 alpha sans piste son, 32 × 16, 25 images à 25 i/s. La source brute est planaire YUVA420P. Les images 0 à 11 ont des plans Y/U/V constants de 85/80/210, puis de 110/180/85 jusqu'à l'image 24. Sur chaque ligne, le plan alpha vaut 0 sur les colonnes 0 à 7, 128 sur 8 à 23 et 255 sur 24 à 31. Le PNG est l'exemple de mire du dépôt.

La mire a été encodée par FFmpeg 7.1/libvpx-vp9 (`-lossless 1 -pix_fmt yuva420p -auto-alt-ref 0`). Le 5 décembre 2026, son décodage avec `-c:v libvpx-vp9` a rendu les 25 images planaires strictement identiques aux octets source. Le SHA-256 du flux brut décodé figure dans `videoReference` du manifeste.

Sur le même Mac, Electron 45.1.0 / Chromium 156.0.8078.49 a ouvert une copie de l'archive et appelé les fonctions `prepareVideo` et `videoFrame` de la V1. La durée était de 1 000 ms, le média muet. Le Canvas2D a lu les alpha 0/128/255 aux trois plages prévues à 0 et à 640 ms. La couleur opaque est passée de RGBA (211,32,0,255) à (41,124,213,255). Lors du premier lancement de la sonde, la lecture immédiate après `loadeddata` a aussi renvoyé un canvas entièrement transparent à 0 ms. Deux autres ouvertures ont restitué la mire dès le premier prélèvement. Le préchargement logiciel V1 ne démontre donc pas une première image prête sur une sortie physique.

## Typographie et périmètre des preuves

Pour reproduire les témoins titre et compteur, conserver la version du système, le runtime Electron et les piles de fontes de [render.js](../../../web/render.js). Sur macOS 27.2.1 arm64, Chromium a résolu la pile du titre en `.SF NS` pour « Première lumière », celle du compte à rebours en `Menlo-Bold` pour « 00:03:00 ». Le relevé provient de deux éléments texte avec les mêmes déclarations CSS que le Canvas. Les binaires de fontes appartiennent au poste. Un changement de machine ou un visuel de prestation demande sa propre comparaison de rendu.

Depuis la racine, `node --test tests/v1-corpus.test.cjs` vérifie les empreintes des fichiers témoins, le contenu normalisé, l'intégrité des médias extraits, l'état initial et les cas de refus. Le test lit les sources et extrait dans des dossiers temporaires. Un profil de production, ses sons personnalisés et sa configuration privée pourront étendre le banc dans une campagne distincte. La reprise sur copie de profil avec projet endommagé et sauvegarde valide relève de l'[exercice de retour V1](../../../docs/v2/MIGRATION_PLAN.md).
