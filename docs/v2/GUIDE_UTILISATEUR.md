# GraphX 2.0 — Guide de conduite

## 1. Ouvrir le Studio et passer d’un poste à l’autre

Sur **Mac Apple Silicon**, décompresse le kit, garde les dossiers **Exemples** et **Companion**, puis ouvre l’application GraphX. Dans la petite fenêtre du moteur, clique sur **Ouvrir graphX Studio**. Le Studio s’ouvre dans ton navigateur à l’adresse locale du moteur. Utilise cette adresse si tu as enregistré un favori ou configuré Companion. Le port habituel sur Mac est **4318**.

Sur **Windows x64**, ouvre le lanceur du kit Windows. Le premier démarrage charge le tournoi de démonstration. La fenêtre du lanceur ouvre le navigateur et donne accès aux fichiers Companion via **Fichiers du tournoi**. Le port habituel est **4317**. Le kit Windows sert aux graphismes du tournoi et à sa conduite avec Companion. Le lecteur vidéo indépendant et les sorties natives Blackmagic sont disponibles dans l’application Mac.

| Poste | Quand l’utiliser |
| --- | --- |
| **Graphics** | Préparer et jouer un habillage, un titre, un score, un chrono ou une scène multicouche. |
| **Lecteur vidéo** | Importer et préparer les clips, régler leur lecture et leur son, gérer les playlists. |
| **Conducteur mixte** | Aligner les tops de la prestation et les armer dans l’ordre prévu. |
| **Régie & sorties** | Choisir le routage, préparer les stingers, observer l’ATEM ou le simulateur et utiliser les commandes de secours. |

Dans **Graphics**, les liens sont à gauche. Dans les trois autres postes, ils sont en haut. Dans **2.0.0-rc.2**, un clic ordinaire change de poste dans l’onglet courant. **⌘ + clic** sur Mac ou **Ctrl + clic** sur Windows ouvre un onglet supplémentaire. Si une caméra, un partage d’écran ou le son du match tourne dans l’onglet Graphics, le lien ouvre un autre onglet et laisse la source active. Garde aussi le conducteur ouvert si son enchaînement automatique est armé.

Avec **2.0.0-rc.1**, les liens de Graphics demandent toujours un nouvel onglet. Si le navigateur te laisse sur Graphics, vérifie sa barre d’onglets. Pour atteindre la régie directement, garde l’adresse affichée par le moteur et ajoute **/production.html** après le port. Le lecteur utilise **/playout.html** et le conducteur **/rundown.html**. Pour passer à rc.2, quitte GraphX depuis le menu de l’application, lance la nouvelle application et recharge tes onglets Studio. Les deux candidates utilisent le même profil GraphX 2.

## 2. Faire une première répétition

1. Dans **Régie & sorties**, prends le profil **A · Graphics Only** et laisse les sorties physiques fermées.
2. Dans **Graphics**, choisis un titre du conducteur. Modifie le texte à droite. Vérifie **Prévisualisation**, appuie sur **GO** et regarde le titre dans **Programme**. Appuie sur **OUT** pour le retirer.
3. Sur Mac, ouvre **Lecteur vidéo**. Dans **Audio du lecteur**, conserve le son coupé ou choisis le **bus de mesure 48 kHz** puis **Appliquer** pour suivre le niveau en silence.
4. Importe **Clip-noir-rouge.mp4** depuis **Exemples**. Sélectionne le clip, clique sur **CUE sélection** et attends **Image prête**. Le noir dans **Préparation** est la première image réelle de cette mire.
5. Clique sur **GO vidéo**, regarde le rouge apparaître dans **Sortie GraphX**, puis termine avec **Stop vidéo**. Essaie une seconde fois avec un **IN à 0,505 s**. La première image retenue couvre ce point et porte le PTS de **480 ms**. Les boutons **Image précédente** et **Image suivante** servent à avancer ou reculer à l’image près.

![Le clip noir-rouge est cué. Le lecteur indique Image prête, PTS 0 ms et GO autorisé. La vignette noire apparaît dans Préparation.](preuves/lecteur-arme-v2.png)

## 3. Préparer et envoyer les graphismes

- **Créer un élément.** Dans le conducteur de Graphics, clique sur **Ajouter** pour un titre, un logo, un bandeau, un score, un compte à rebours, un chrono, une scène ou une note. Pour ton propre habillage, importe un PNG transparent. Pour une animation qui joue comme une couche graphique, utilise **Importer une vidéo** et choisis un WebM. Pour un clip de diffusion avec son, utilise **Lecteur vidéo**.
- **Composer plusieurs couches.** Nomme les couches dans **Couches à l’antenne**. Affecte par exemple le logo, le score, le chrono et le titre à quatre couches. Une **Scène multicouche** regroupe les éléments à envoyer ensemble. Dans **Modèles graphiques**, **Tableau de match** prépare ces quatre éléments d’un coup. Les thèmes et l’import CSV/JSON évitent de ressaisir une série d’intervenants. [Modèles et import de données](MODELES_GRAPHIQUES.md)
- **Vérifier puis envoyer.** Sélectionne la ligne et contrôle son texte, sa position et ses animations en prévisualisation. **GO** ou **Espace** l’envoie. **OUT** ou **O** retire la cible. Dans **Couches à l’antenne**, tu peux vérifier quelles instances restent actives.
- **Corriger une faute en direct.** Modifie d’abord le brouillon de l’élément, puis déclenche sa **mise à jour en direct** dans l’inspecteur. La correction cible l’instance active. Dans une scène de match, corrige ainsi un titre sans refaire le GO de toute la scène.
- **Suivre une liste de tops graphiques.** En **Mode conducteur**, **Espace** joue le prochain élément armé et prépare le suivant. **G** recale le prochain sur ta sélection. **Échap** retire toutes les couches depuis le conducteur. Pendant une saisie ou dans un dialogue, il reste réservé au contexte courant. Le bouton **?** affiche les raccourcis du Studio.
- **Caméra, partage d’écran et sport.** Ajoute une **Source vidéo en direct**, puis choisis **Entrée caméra** ou **Fenêtre ou écran** dans son inspecteur. Garde l’onglet qui partage la source ouvert. Le panneau **Son du match** active localement le son de but et le buzzer du tournoi dans l’onglet Graphics. [Conduite du tournoi](../TOURNOI-BABY-FOOT.md)

Le moniteur **Programme** de Graphics représente la composition GraphX. Les vues **Alpha**, **Fill** et **Key** servent à l’inspecter. Pour connaître la source effectivement à l’antenne sur un ATEM, lis **Programme ATEM** dans Régie et vérifie le retour physique.

## 4. Préparer tes clips, playlists et son

1. **Importer et classer.** Dépose tes MP4, MOV ou WebM sur la bibliothèque, ou utilise **Importer**. **Fichier source et classement** affiche les caractéristiques disponibles et permet de renseigner le dossier et la catégorie. Si un MOV doit être converti pour la lecture, utilise **Préparer le dérivé MOV**. Lorsque l’original a été déplacé, **Relocaliser l’original** vérifie que le fichier retrouvé a la même empreinte.
2. **Choisir précisément le passage.** Dans **Préparation**, règle **IN** et **OUT** en secondes. Un OUT vide correspond à la fin du clip. Règle le gain et les fondus audio en millisecondes. **Enregistrer les réglages** les conserve. **Maintenir la dernière image** laisse un cadre au retour. **Lire en boucle** rejoue le passage prévu. Sous **Graphismes pendant le clip**, choisis par couche **Conserver**, **Masquer puis réafficher** ou **Retirer**. Ces règles prennent effet lors de l’entrée de régie.
3. **Organiser les playlists.** **Ajouter la sélection** crée une occurrence. Réordonne les lignes par glisser-déposer ou avec les flèches. **Gérer les playlists** permet de nommer, grouper et dupliquer les listes. **Attendre l’opérateur** convient à un top manuel. **Enchaîner le suivant** convient à une suite de clips préparée pour un déroulement automatique. Deux occurrences du même média partagent ses réglages de clip.
4. **Préparer, jouer et reprendre.** **CUE sélection** attend la première image décodée et garde le programme audio muet. Ensuite, **GO vidéo** joue le clip effectivement cué, même si tu as sélectionné une autre ligne. **Pause** maintient la position. **Positionner** et **CUE au point IN** exigent une nouvelle préparation. Si le bouton GO est grisé, lis l’indication à côté avant de relancer.
5. **Préparer le suivant pendant la lecture.** Dans le bloc **Clip suivant**, clique sur **CUE suivant**. Attends sa vignette. Après le retour au direct, **Charger sur le lecteur** récupère cette première image. En mode C, attends que le Programme ATEM ait quitté la source du premier clip, puis lance **GO entrée** pour la nouvelle prise.
6. **Régler l’audio du lecteur.** Garde le son coupé en choisissant la **Destination programme** et les **Canaux programme**. Clique sur **Appliquer**, contrôle les crêtes gauche et droite, puis ouvre l’audio sur un signal de répétition. Le **Retard audio** permet une correction de 0 à 500 ms. Pour le casque, sélectionne une destination distincte et utilise **Écouter le clip cué**. Pour l’audio embarqué, réserve la sortie vidéo propre et ses canaux 1–2 dans Régie. Si une console renvoie déjà le mix complet à l’ATEM, désactive l’autre arrivée audio du même clip sur l’ATEM.

[Conduite détaillée du lecteur et raccourcis](CONDUITE_PLAYOUT.md)

## 5. Sorties, stingers et mélangeur

| Profil | Ce que GraphX envoie | Commande de départ |
| --- | --- | --- |
| **A · Graphics Only** | Habillages. Le lecteur Mac peut être exercé sur son propre retour de contrôle. | **GO** pour les graphiques, **GO vidéo** pour l’essai du lecteur. |
| **B · Vidéo sous les graphismes** | Clip sous les couches graphiques dans la composition GraphX, avec stinger au-dessus si configuré. | **GO entrée** dans Régie, puis **Retour au direct**. |
| **C · Sorties séparées** | Graphismes et stingers sur la paire graphique, clip propre sur une autre sortie. Avec un écran secondaire, le réalisateur commute au pupitre. | **GO entrée** sur simulateur ou chaîne qualifiée. En conduite manuelle, préparer le clip et coordonner le GO avec le réalisateur. |

**Répéter un stinger en mode B.** Importe **Stinger-diagonale-25p.webm** dans le lecteur. Dans Régie, choisis B et le stinger en entrée et en sortie, règle les deux points de coupe à **640 ms**, puis applique le profil. Pour le témoin **Stinger-4444.mov**, règle **400 ms**. Cue le clip, garde si tu veux un titre déjà en Programme, puis clique sur **GO entrée**. À la fin, clique sur **Retour au direct**. Le clip quitte la composition et les couches graphiques prévues restent en place. Pour un autre master ProRes, utilise **Inspection du stinger ProRes** et choisis un instant où l’image couvre tout le cadre. Les règles plus précises d’un clip prennent le dessus sur celles de sa playlist, puis sur le réglage de la bibliothèque et celui du profil.

**Répéter un retour ATEM.** Après avoir arrêté le lecteur, choisis C, coupe l’audio physique et ouvre **Répéter sur simulateur**. Cue un clip et lance **GO entrée**. Change le Preview simulé pendant la lecture puis clique sur **Retour au direct**. Le choix **Preview courant** rejoint cette nouvelle source. Avec **Programme avant le clip** ou **Source prédéfinie**, place la source demandée en Preview avant le retour. Si le Preview ne correspond pas, le retour attend une nouvelle décision de l’opérateur.

**Préparer les vraies sorties.** Dans Graphics, **Sortie vidéo** permet de sélectionner le périphérique Blackmagic et le format de la paire graphique. Dans Régie, réserve l’écran secondaire ou la sortie vidéo propre disponible. **Observer en lecture seule** affiche les bus d’un ATEM à l’adresse IPv4 renseignée. Le CUT piloté par GraphX demande deux groupes Desktop Video distincts et les preuves de qualification de ton patch. [Qualification ATEM](QUALIFICATION_ATEM.md) · [Feuille de banc](HARDWARE_VALIDATION.md)

**Installer le titrage dans OBS.** Dans Graphics, clique sur **Sortie OBS**, puis **Copier le lien OBS**. Dans OBS, ajoute une source **Navigateur** au-dessus de ta caméra, colle le lien et règle **1920 × 1080** à la cadence de la régie. Garde la source chargée pendant les changements de scène. En répétition, joue un titre, vérifie sa présence et retire-le pour vérifier la transparence. Sur le poste de recette avec OBS 33.0.1, le navigateur intégré est resté transparent après le GO. Contrôle le résultat sur ton poste avant usage. [Résultat de la recette OBS](RECETTE_2.md#obs-sur-macos)

## 6. Conduire la prestation et piloter depuis Companion

Dans **Conducteur mixte**, ajoute les tops **Graphique**, **Clip vidéo direct**, **Entrée clip avec transition de régie**, **Retour selon le profil de régie**, **Audio programme** ou **Action locale** pour marquer le journal. Regroupe les lignes avec des notes et renseigne les durées prévues. En manuel, sélectionne une ligne, clique sur **Armer la sélection**, lis le motif d’attente s’il y en a un, puis clique sur **GO du top armé**. Les flèches arment les voisins. **HOLD conduite** suspend la conduite. **Stop conduite** désarme la séquence. Utilise les commandes de la régie ou de Graphics pour retirer ce qui est déjà visible.

Pour répéter en automatique, pars hors antenne avec les graphismes retirés, les sorties physiques libérées, le lecteur arrêté et l’audio muet ou dirigé vers le bus de mesure. Sélectionne le premier top, clique sur **Armer l’enchaînement automatique depuis la sélection**, puis lance le premier **GO du top armé**. Garde cet onglet ouvert. Les clips simples attendent leur première image puis leur fin. Les graphismes et repères utilisent leur durée prévue. Les tops de transition de régie et d’audio attendent une action manuelle.

Dans Companion, importe **graphx-studio-2.0.0.tgz** depuis le dossier **Companion** du kit, puis configure la connexion GraphX sur le port local affiché. Tu peux importer la page **BABY-FOOT XL** ou créer tes propres touches avec les presets du module. Prévois des touches distinctes pour le **GO graphique**, le **GO vidéo**, le **GO mixte**, et le **Mute** ou le **Stop** nécessaires à ton poste. Exerce chaque touche avec les sorties fermées et lis le retour **prêt** avant le départ vidéo. [Guide des touches du tournoi](../TOURNOI-BABY-FOOT.md)

## 7. Sauvegarder, diagnostiquer et reprendre la main

| Situation | Geste |
| --- | --- |
| Sauvegarder les titres et leurs médias | **Graphics → Projet & sauvegarde → Exporter .graphx**. Les sauvegardes datées sont accessibles au même endroit. |
| Transférer les clips et les playlists | **Lecteur vidéo → Archive vidéo** et export **.gxplayout**. Restaure l’archive avec le lecteur arrêté. |
| Transférer le spectacle complet | Quitte GraphX, puis exporte **.gxshow** avec l’outil inclus. Restaure dans un nouveau dossier et vérifie les sorties propres à cette machine. [Commandes d’export et de restauration](ARCHIVE_SPECTACLE.md) |
| Le GO vidéo est verrouillé | Vérifie que le moteur et le décodeur sont connectés, le média local lisible et le clip effectivement cué. En régie, lis aussi la cause liée au routage, au stinger ou au Preview. |
| Le retour GraphX diverge du Programme ATEM | Vérifie la source au pupitre, l’entrée, les DSK et la réservation de sortie. **Diagnostic du moteur** et **Télécharger le journal** aident à dater le dernier événement. |
| Interrompre un geste en cours | Dans Régie, utilise **Annuler la transition**, **Mute audio**, **Stop vidéo** ou **Retirer les graphismes** selon ce que tu veux couper. |
| Perte du lecteur ou reprise manuelle à l’antenne | Reprends une source sûre au pupitre et coupe la voie audio du clip. GraphX peut garder la dernière image tant que l’entrée du clip est potentiellement au Programme. **Désactiver les sorties** libère explicitement les routes. En cas de panne du Mac, retire le DSK dédié à GraphX au pupitre. |
| Retour à GraphX V1 | Quitte GraphX 2 hors antenne. Rouvre la 0.4.2 et une copie du profil d’origine ou de l’export graphique compatible. [Recette de retour à la V1](M1_STABILISATION.md) |

Pour une conduite confortable, garde **Graphics** et **Régie & sorties** ouverts côte à côte, et place le **Lecteur vidéo** ou le **Conducteur mixte** sur l’autre écran selon ton rôle. Dans ces trois postes, **Disposition et raccourcis de ce poste** règle la largeur des panneaux et les touches. Dans le lecteur, **Alt + Maj + 1** cue la sélection et **Alt + Maj + 2** lance le GO par défaut. Dans Régie, ces deux raccourcis commandent **GO entrée** et **Retour au direct**.
