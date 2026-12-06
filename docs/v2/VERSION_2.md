# GraphX 2.0.0-rc.2 — Live Graphics & Media Playout

Candidate locale pour les répétitions sur Mac Apple Silicon, macOS 13 ou ultérieur. Le kit inclut l’application, le module Companion 2.0.0 et des médias d’essai. L’application porte une signature ad hoc. La qualification de prestation dépend du câblage, du mélangeur, de l’interface son et du retour de contrôle effectivement utilisés.

La rc.2 permet de passer entre les quatre postes dans le même onglet. Graphics conserve son onglet s’il fournit le son du match ou une capture. [Guide utilisateur complet](GUIDE_UTILISATEUR.md)

## Premier essai hors antenne

Le dossier de distribution contient le ZIP Apple Silicon et son fichier `.zip.sha256`. Dans ce dossier, `shasum -a 256 -c GraphX-2.0.0-rc.2-macOS-arm64.zip.sha256` vérifie les octets avant extraction. Cette candidate est signée localement et distribuée sans notarisation Apple.

Le [dossier de recette de la rc.1](RECETTE_2.md) conserve les mesures d’endurance Full HD et les résultats des vingt scénarios. La recette de la rc.2 porte sur la navigation entre les postes.

1. Décompresser le kit, garder l’ensemble des exemples, puis ouvrir **GraphX-2.0.0-rc.2.app**. Le profil macOS s’appelle **GraphX 2**. Le lanceur indique l’adresse locale et le port à renseigner dans Companion. Recharger les onglets Studio après un changement de version.
2. Dans **Lecteur vidéo**, importer **Clip-noir-rouge.mp4**. Le clip démarre au noir et contient du son. Dans **Audio**, choisir le **bus de mesure 48 kHz** pour une répétition silencieuse. Choisir le clip puis **CUE**. L’afficheur présente la première image retenue. Un GO trop tôt est refusé avec sa raison. Au GO, la sortie indépendante affiche le noir initial puis le rouge.
3. Dans **Graphics**, envoyer un titre, puis manipuler le lecteur. Pauser, chercher un point et relancer la vidéo. Le titre reste une instance indépendante. Les graphiques V1, leurs raccourcis et les quatre profils Companion historiques conservent leurs identifiants.
4. Pour répéter le mode **B**, arrêter le clip, importer **Stinger-diagonale-25p.webm**, ouvrir **Régie**, choisir B et sélectionner cette transition en entrée et en sortie. Utiliser **640 ms** aux deux points de coupe. Autre témoin fourni, **Stinger-4444.mov** se règle à **400 ms**. Appliquer le profil, revenir au lecteur pour le CUE, puis lancer **GO entrée** depuis Régie. La fin du stinger révèle la vidéo sous les graphismes. **Retour au direct** retire le clip et restitue la transparence.
5. Pour répéter le **Preview courant**, choisir C hors sortie physique puis **Répéter sur simulateur**. Après GO entrée, modifier le Preview dans le pupitre simulé. Le retour rejoint cette nouvelle source. **Observer en lecture seule** affiche les bus d’un véritable ATEM. L’armement d’une régie physique relève de sa recette.

Le CUE reste muet sur le programme. Une image noire ou un alpha nul peuvent être des données valides. La décision repose sur le décodage, le temps de présentation et l’image conservée en mémoire. La miniature, la route écran, le rendu graphique et le Programme lu sur le mélangeur sont des observations distinctes.

## Conduite et secours

- **Lecteur** gère import, dossiers, catégories, recherche, playlists, IN/OUT, avance et recul image par image. Pendant la lecture, **CUE suivant** prépare le prochain clip en silence et conserve son image. Après retour au direct, le clip suivant peut être repris à son IN. Un MOV accepté à l’import peut demander la fabrication d’un dérivé sur le Mac. Le module Companion fournit commandes, presets et feedbacks du lecteur.
- **Régie** présente la paire graphique, la sortie vidéo propre, les bus observés et le journal. A conserve le titrage. B compose le clip sous les graphismes. C envoie la vidéo propre sur un écran secondaire réservé ou sur un périphérique Desktop Video distinct. Les routes démarrent sur action explicite. L’aperçu OBS historique affiche la composition graphique V1.
- **Audio** permet de choisir une destination disponible, régler le gain et le délai, suivre le niveau et préécouter sur une route séparée. Le bus de mesure fonctionne sans haut-parleurs. L’audio embarqué nécessite une sortie vidéo propre compatible et réservée avec ses canaux stéréo.
- **Conducteur mixte** réunit graphismes, clips, stingers, réglages audio, groupes et notes. Le retour arrière prépare la ligne à reprendre. Une prise manuelle du lecteur ou un changement du projet invalide le GO préparé.
- **Reprise au pupitre.** Si le mélangeur peut encore diffuser l’entrée du clip, un arrêt ordinaire ou la perte du décodeur conserve la dernière image propre disponible et coupe son audio. Le réalisateur peut repasser sur une source sûre. L’arrêt explicite des sorties reste accessible dans Régie. Si GraphX ou le Mac ne répond plus, reprendre la source sûre au pupitre, retirer le seul DSK affecté à GraphX puis couper sa voie à la console.

## Projets, migration et repli

Conserver l’application **0.4.2**, le profil de prestation et son export portable. Importer une copie du projet depuis le nouveau Studio. Un fichier **.graphx** contient le conducteur graphique et ses ressources. L’archive **.gxplayout** contient la bibliothèque et les playlists vidéo. **.gxshow** transporte le spectacle complet pour une restauration hors ligne vers un profil neuf. Les affectations des interfaces physiques et les autorisations de commutation se règlent sur le poste destinataire.

Pour le retour en V1, quitter la candidate hors antenne, lancer explicitement la 0.4.2 sur la copie du profil de référence, puis rouvrir le Studio et vérifier les ports. Les nouveaux médias de playout et les stingers se conservent dans le spectacle V2. Une cadence propre à V2, par exemple 29,97, doit faire l’objet d’un nouveau choix dans la V1.

Le dossier **docs/v2** du dépôt et de l’application contient la [notice du poste](CONDUITE_PLAYOUT.md), le [bilan M1](M1_STABILISATION.md), les [exigences de qualification matérielle](HARDWARE_VALIDATION.md), le [bilan des scénarios](RECETTE_2.md), les [gardes du CUT de répétition](ATEM_REPETITION_SDK.md), le [profil de régie qualifié](QUALIFICATION_ATEM.md) et la [portée du poste Windows](M10_WINDOWS.md).
