# Régie du tournoi de baby-foot

Pour le tournoi du **vendredi 4 décembre 2026**, un seul GO affiche les deux équipes, leurs joueurs, le score et le temps de jeu. Le chrono attend le coup d’envoi à **00:00**. L’opérateur compte les buts et commande les arrêts de jeu depuis Companion ou le Studio. Le [projet à ouvrir](../examples/Tournoi-baby-foot.graphx) contient deux équipes et quatre prénoms d’exemple, à remplacer avant le direct.

![Studio pendant un match à 2–1. Le chrono est en pause dans Programme, les commandes se trouvent juste sous les moniteurs.](baby-foot-studio.png)

## Mise en route sur le poste du tournoi

Avec le **kit 2.0.0-rc.1**, ouvrir **GraphX-2.0.0-rc.1-Windows-x64.exe** et importer **graphx-studio-2.0.0.tgz** depuis **Fichiers du tournoi**. La page XL conserve les affectations du tournoi. Les noms de fichiers du 4 décembre ci-dessous correspondent au kit V1 utilisé ce jour-là. [Installation du kit Windows 2.0](v2/M10_WINDOWS.md)

1. **Démarrer graphX.** Sur Windows x64, ferme l’ancienne fenêtre **graphX · Moteur Windows**, puis ouvre **graphX-Windows-x64-Edition-Audio.exe**. L’exécutable embarque Node.js et ouvre le Studio dans le navigateur par défaut. Garde la fenêtre **graphX · Moteur Windows** ouverte pendant le tournoi. **Fichiers du tournoi** ouvre le dossier contenant le projet, le module et la page XL à importer dans Companion. Pour lancer le Studio depuis les sources sur Mac ou PC, utilise `npm run preview` avec Node.js 22 ou ultérieur. La sortie matérielle Blackmagic nécessite l’application Mac reconstruite avec ces sources. [Architecture de l’application](ARCHITECTURE.md)
2. **Ouvrir le conducteur.** Le premier démarrage de l’exécutable Windows charge le tournoi. La V1 retrouve le projet dans `%LOCALAPPDATA%\graphX\Studio`. Le lanceur GraphX 2 utilise un profil distinct dans `%LOCALAPPDATA%\GraphX 2\Studio`. Pour reprendre un tournoi V1 sur GraphX 2, exporter son .graphx dans la V1 puis l’ouvrir dans le nouveau Studio. Si tu veux reprendre un projet préparé dans l’ancien aperçu, exporte-le depuis cet aperçu puis ouvre-le dans **Projet → Ouvrir un projet** hors antenne. Le fichier **Tournoi-baby-foot.graphx** du pack permet aussi de repartir de l’exemple. Laisse **Mode conducteur** décoché pour la conduite manuelle décrite ici.
3. **Saisir la feuille de match.** Clique sur la ligne **Équipes et joueurs**. Remplis les équipes domicile et visiteuse, puis les joueurs dans le même ordre que sur les touches. Pour un double, écris par exemple **Camille / Alex**. Pour un simple, mets un seul prénom. Laisse les deux champs joueurs vides pour afficher seulement les équipes. Vérifie les deux scores de départ. Aucun logo ni fichier média n’est nécessaire.
4. **Vérifier le cadrage.** Sélectionne **Match en direct** pour voir la composition entière en prévisualisation. Regarde si les noms se lisent sur la caméra du baby-foot sans couvrir les buts. Pour ajuster le placement, sélectionne le score ou le chrono, puis règle **Position**, **Taille** et **Décalage** dans l’inspecteur.
5. **Brancher OBS.** Dans **Sortie OBS**, copie le lien. Sur le même ordinateur, ajoute une source **Navigateur** au-dessus de la caméra, colle le lien et choisis **1920 × 1080**, à la cadence de la régie. Le projet propose 50 images/s. Décoche l’arrêt de la source quand elle est invisible et son actualisation à l’activation. Le damier du Studio représente la transparence sur la caméra. [Réglages de la source OBS](PREMIER-ESSAI.md#sortie-obs-depuis-021)

## Installer les touches dans Companion

Dans Companion **5.1 ou ultérieur**, utilise **Modules → Import module package** pour importer le [module graphx-studio-0.4.1.tgz](../companion/companion-module-graphx-studio/graphx-studio-0.4.1.tgz) fourni dans le pack du tournoi. Dans **Connections**, sélectionne cette version sur la connexion **graphx** et indique le port du Studio. Les valeurs habituelles sont **4317** pour le serveur web et **4318** pour l’application Mac. Companion et graphX tournent sur le même ordinateur. Depuis un clone des sources, le paquet se reconstruit avec la [procédure du module](REGIE.md#installer-le-pack-stream-deck).

Ouvre le projet de tournoi dans graphX. Dans **Import / Export**, importe la [page BABY-FOOT XL](../companion/profiles/graphX-BABY-FOOT-XL.companionconfig) sur une page libre et associe-la à ta connexion **graphx**. Depuis **Surfaces**, affecte cette page au **Stream Deck XL**. Tu peux essayer la page à la souris dans **Buttons → Press**.

### Disposition du Stream Deck XL

Les huit colonnes sont vues de face. « — » indique une touche libre. Les noms d’équipes sur les touches suivent la fiche à l’antenne.

| Rangée | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **1 · Antenne** | Match avec chrono ON/OFF | Match avec minuteur ON/OFF | — | Mode, temps et état | — | — | Plein écran ON/OFF | OUT C8 |
| **2 · Score** | Domicile +1 | Domicile −1 | — | — | — | — | Visiteur −1 | Visiteur +1 |
| **3 · Chrono** | Départ / reprise | Pause chrono | — | −10 s | −1 s | +1 s | +10 s | — |
| **4 · Réinitialiser** | — | — | — | — | — | — | — | RAZ / réarmer |

Pour personnaliser une autre page, ouvre **Buttons → Presets → graphx → 13 · Match — chrono et score**. Les touches apparaissent pour chaque tableau de score et chaque chrono du conducteur. Un preset est lié à l’identifiant de son graphique. Tu peux modifier le nom d’une équipe ou réordonner le conducteur. Si tu dupliques le score pour un autre terrain, choisis les presets de cette nouvelle fiche.

Les touches de temps suivent le graphique à l’antenne sur la couche du chrono, **C2** dans le projet du tournoi. La touche en **rangée 1, colonne 4** affiche **CHRONO** ou **MINUTEUR**, le temps écoulé ou restant, et l’état. Les touches de la troisième rangée et **RAZ** servent dans les deux modes. Sur une page existante avec des presets liés, mets la connexion à jour en **0.4.1** et ajoute le preset **Match avec minuteur** en deuxième position, ou importe la page complète sur une page libre.

### Animation et son de but

Les touches **+1** de la page XL et les boutons **+1** sous Programme affichent **BUT !** et le nom de l’équipe pendant 1,8 seconde dans le graphisme du score. Le jingle part sur le poste de régie si le son du match y est actif. Les touches **−1** corrigent le total. Les fichiers et presets Companion déjà installés pilotent la nouvelle version.

Dans les réglages **Son → Sortie** de Windows ou macOS, sélectionne ton enceinte Bluetooth. Dans le Studio, ouvre **Son du match** sous Programme puis clique sur **Activer le son sur ce poste**. Garde cet onglet ouvert pendant la régie. Les réglages **Son de but** et **Buzzer de fin** permettent de choisir chacun un WAV ou un MP3, de l’écouter hors match et de remettre le son d’origine. Le navigateur conserve une copie des fichiers choisis sur ce poste. Réactive le son après avoir rechargé ou rouvert le Studio.

Sous chaque son, la forme d’onde te permet de placer **IN** au début du passage et **OUT** à la fin. La zone claire correspond au passage joué. Clique sur **Écouter** pour vérifier la coupe. Les points sont conservés séparément pour le but et le buzzer. Ramène-les aux extrémités de la piste pour retrouver le son entier.

Sous Windows, démarre **graphX-Windows-x64-Edition-Audio.exe**. Sous macOS, démarre la version reconstruite depuis ces sources pour Key + Fill, ou lance `npm run preview` avec Node.js 22 ou ultérieur pour le Studio et la sortie OBS. Sur un Mac en mode natif, le son du Studio suit la sortie audio macOS.

Si ton **ATEM Mini Extreme ISO G2** reçoit l’image du PC en HDMI, ajoute graphX à la composition OBS puis envoie le **Projecteur plein écran (Programme)** sur cette sortie HDMI. L’image part à l’ATEM et le jingle sort du PC vers l’enceinte. Pour faire entendre aussi le jingle dans le mix ou l’enregistrement de l’ATEM, il faut une seconde route audio vers le mélangeur, par exemple une sortie ligne du PC vers une entrée **Line** de l’ATEM et un routage qui conserve l’écoute Bluetooth. [Projecteurs OBS](https://obsproject.com/kb/power-of-projectors) · [Connectique de l’ATEM Mini Extreme ISO G2](https://www.blackmagicdesign.com/products/atemmini/techspecs)

Pour un PNG trop grand, sélectionne sa ligne dans le conducteur puis règle **Position & couche → Taille**. Les images et logos descendent jusqu’à **1 %**. Si l’image est déjà diffusée, clique sur **Mettre à jour à l’antenne**.

### Chronomètre ou minuteur

- **Chronomètre**. Sélectionne **Chrono du match** et saisis le **Temps de départ (MM:SS)**, par exemple `00:00` ou `02:15` pour reprendre un match interrompu. Joue **Match en direct**, puis démarre le chrono au coup d’envoi. Il compte vers le haut.
- **Minuteur**. Sélectionne **Minuteur du match** et saisis la **Durée du minuteur (MM:SS)**, par exemple `03:30`. Joue **Match avec minuteur** avant le coup d’envoi. La durée reste affichée et figée. Appuie sur **Démarrer / reprendre** au coup d’envoi. Le buzzer sonne une fois à **00:00**. Pour modifier la durée d’un minuteur à l’antenne, publie la nouvelle valeur avec **Mettre à jour à l’antenne**, puis clique sur **Réarmer le minuteur** dans le Studio ou **RAZ** sur le XL. Appuie de nouveau sur **Démarrer / reprendre** quand le jeu repart.
- **Projet déjà préparé**. Si nécessaire, ajoute un **Compte à rebours** sur **C2**, règle sa durée et choisis **Au bouton Démarrer** dans le champ **Démarrage du minuteur**. Crée une scène qui regroupe ce minuteur et ton score actuel. Les commandes de temps du XL suivent le minuteur lorsqu’il est sur C2. Les touches **+1 / −1** restent liées à la même fiche de score.

| Touche | Effet sur le direct |
| --- | --- |
| **Domicile +1 / −1**, **visiteur +1 / −1** | Le nom de l’équipe et ses points figurent sur la touche. Un appui modifie uniquement son total à l’image. Le score reste entre 0 et 999. Les quatre touches de la catégorie Match nécessitent un score à l’antenne. |
| **Démarrer / reprendre** | Lance le chrono au temps choisi ou le minuteur à la durée affichée. Après une pause, reprend au temps conservé. |
| **Pause** | Fige le temps de jeu. Le score reste modifiable. |
| **−10 s / −1 s / +1 s / +10 s** | Corrige le temps écoulé. Un chrono en marche continue, un chrono en pause conserve la valeur corrigée. Le minimum est 00:00. |
| **RAZ** | Arrête le chrono à 00:00 ou remet le minuteur à sa durée de départ, en attente du prochain départ. |
| **État** | Affiche le temps de jeu et l’état du chrono. Cette touche sert de retour visuel. |

Les touches de l’ancienne catégorie **05 · Scores** permettent aussi de préparer des points hors antenne. Pour un compte à rebours de pause, **04 · Comptes à rebours** propose ses propres touches de pause/reprise, de remise à la durée initiale et de correction **±30 s**. Le bouton **Horloge conducteur** et le raccourci **T** pilotent le temps de la régie.

## Conduire un match

| Moment | Geste de régie | À vérifier dans Programme |
| --- | --- | --- |
| Avant le coup d’envoi | Clique sur **↗** sur la ligne **Match en direct**. | Score en haut à gauche, joueurs sous les équipes, chrono en haut à droite à **00:00**. |
| Coup d’envoi | Appuie sur **Démarrer / reprendre** dans Companion ou **Démarrer** sous Programme. | Le temps défile en minutes et secondes. La prévisualisation du modèle reste à zéro. |
| But ou erreur de comptage | Appuie sur **+1** ou **−1** du bon côté. Les mêmes boutons sont sous Programme, même si une autre ligne est sélectionnée. | Seuls les points de cette équipe changent. Un but se corrige sans GO. |
| Faute de frappe dans un nom | Sélectionne **Équipes et joueurs**, corrige le texte, relis la prévisualisation, puis clique sur **Mettre à jour à l’antenne**. | Le nom change. Le chrono poursuit sa course. Ce bouton publie toute la fiche préparée, y compris ses scores. |
| Temps mort | Appuie sur **Pause**. Si tu veux masquer le terrain et le score, joue **Pause plein écran**. À la reprise, ouvre **Couches à l’antenne**, retire **C8** puis reprends le chrono. | Le score et le chrono retrouvent leurs valeurs. Un plein écran seul laisse le chrono continuer sous l’image. |
| Fin du match | Mets le chrono en pause. Note le résultat, ou exporte le projet sous un nom propre à ce match. Ôte C8 si nécessaire, sélectionne **Match en direct**, puis **OUT**. | La caméra redevient visible sans l’habillage du match. |
| Match suivant | Modifie les quatre champs de noms et remets les **deux** scores à zéro dans l’inspecteur. Rejoue la scène, puis démarre au nouveau coup d’envoi. | Nouvelles équipes, **0–0**, chrono prêt à **00:00**. |

Pour préparer le prochain match pendant que l’actuel est à l’antenne, duplique la fiche **Équipes et joueurs** et compose une scène par rencontre avec sa fiche et le chrono. Les commandes sous Programme suivent toujours les éléments joués. Dans Companion, chaque fiche de score a ses propres presets.

## Comprendre les huit couches

**C1** est au fond, **C8** devant. Un GO sur une couche occupée remplace le graphique de cette couche avec sa transition. Sur deux couches différentes, les graphiques coexistent. Deux graphiques peuvent donc être actifs et se cacher si leurs pixels se superposent. Pour les éloigner à l’écran, règle leur position. Pour choisir lequel passe devant, règle leur couche.

| Couche du projet | Affectation | Effet pratique |
| --- | --- | --- |
| **C1 · Fond** | Libre | Un fond opaque masque la caméra mais laisse les graphiques des couches supérieures visibles. |
| **C2 · Chrono** | Chrono du match | Lui réserver cette couche. Un autre GO sur C2 retire le chrono. |
| **C3 · Présentations** | Libre | Un titre temporaire pour présenter un joueur ou annoncer le vainqueur. |
| **C4 · Score et joueurs** | Tableau de score | Les noms, les joueurs et les points appartiennent au même graphique. |
| **C5 · Bandeau** | Libre | Une annonce ou le prochain match peut défiler en bas. |
| **C6 · Logo** | Libre | Un logo peut être ajouté. L’angle supérieur droit accueille déjà le chrono, donc vérifier le placement en prévisualisation. |
| **C7 · Média libre** | Libre | Une image ou un clip ponctuel, à placer selon sa transparence. |
| **C8 · Pause plein écran** | Carton opaque de temps mort | Recouvre tout. **OUT C8** révèle le match en dessous. |

Une **scène multicouche** regroupe des graphiques, chacun sur une couche différente. Son GO les joue ensemble et préserve les autres couches. **OUT** sur la scène retire ses membres encore actifs. Un nouveau GO sur la scène recrée aussi le chrono à zéro. Pour corriger les données, utilise les touches de match ou **Mettre à jour à l’antenne**. Pour déplacer un graphique déjà diffusé vers une autre couche, retire l’ancienne instance puis rejoue-le.

Le **conducteur** fixe l’ordre de départ. **SKIP** exclut une ligne de l’enchaînement automatique, elle reste jouable avec **↗**. Les huit **emplacements du Bac régie** sont des raccourcis pour les médias. Le média du bouton 3 peut, par exemple, être réglé sur C7. En mode conducteur, **O** retire le dernier élément envoyé. Pour un retrait précis, utilise **Couches à l’antenne → OUT** sur la ligne voulue. Le bouton **Tout couper** retire immédiatement l’ensemble des graphiques. En conduite, **Échap** a le même effet. Le Studio 0.4.3 protège la saisie du score et des noms. Sur une build 0.4.2 antérieure au correctif, Échap peut retirer les graphiques pendant la saisie.

## Inventaire des assets et limites de production

| Disponible dans le dépôt | Usage pour le tournoi |
| --- | --- |
| [Projet Tournoi](../examples/Tournoi-baby-foot.graphx) | Habillage dessiné par graphX avec texte, points et chrono modifiables en direct. Les deux équipes fictives servent à répéter avant la saisie de la feuille officielle. |
| [Mire alpha 1080](../examples/Mire-alpha-1080.png) | PNG RGBA 1920 × 1080 pour vérifier la transparence et les contours sur la sortie finale. À retirer après l’essai. |
| [Titrage transparent 1080](../examples/Titrage-transparent-1080.png) | Exemple de placement d’un PNG plein cadre, centré à 100 %. Le texte incorporé à l’image est fixe. |
| [Intervenants.csv](../examples/Intervenants.csv) | Modèle pour préparer des présentations individuelles sur C3. Les lignes du CSV créent des graphiques indépendants du score. |
| [Profils Companion](../companion/profiles) | Pages de régie, médias et couches. Les presets de match proviennent du module 0.4.1 connecté au projet. |

Pour une identité de club, importe ton logo en PNG transparent. Le Studio accepte aussi JPEG et WebP, jusqu’à 25 Mio par image. Pour un jingle, il accepte le WebM muet jusqu’à 1920 × 1080, 250 Mio et 30 minutes. **Bac régie → Importer en régie** ajoute les médias hors enchaînement. Vérifie leur couche et leur encombrement avant leur GO. Les logos et les effectifs réels du tournoi sont à fournir. [Guide des médias](REGIE.md)

Le comptage des buts, les temps morts, le vainqueur et le passage au match suivant relèvent de l’opérateur. Le dépôt ne fournit ni détection de but sur la table, ni classement automatique, ni tableau d’élimination. L’export conserve les données du projet et les médias. Le chrono écoulé appartient à l’instance à l’antenne et repart à zéro après un OUT suivi d’un GO ou un redémarrage du moteur. Après une interruption, le temps relevé peut être rétabli avec les touches de correction.

## Répétition avant l’ouverture

1. Dans la **sortie finale**, affiche une caméra et joue la scène. Fais lire à quelqu’un le nom des quatre joueurs et les deux scores à la distance de visionnage prévue.
2. Depuis Companion, marque un but de chaque côté, corrige le dernier, mets le chrono en pause et ajoute dix secondes. Vérifie **1–0**, le temps corrigé en pause, puis la reprise. Essaie aussi un appui pendant qu’une autre ligne du conducteur est sélectionnée.
3. Joue le plein écran, retire **seulement C8**, puis termine la répétition avec **OUT** sur la scène. Vérifie le retour à la caméra et remets les scores à zéro avant le premier match.
4. Si tu utilises Key + Fill, vérifie la cadence, l’alpha et les contours sur le mélangeur avec la mire. Le dépôt rapporte un bref essai matériel transparent sur l’ATEM Mini Extreme ISO G2. Le rendu du match sur cet ATEM et la sortie physique de l’UltraStudio restent à contrôler sur place. [Essai ATEM](ATEM-THUNDERBOLT.md) · [Validation des sorties](VALIDATION.md)

## Vérifications de cette version

Sur Windows, le projet a été ouvert par le sélecteur de fichiers du Studio. Dans Chrome, la lecture des pixels de **/obs.html** a confirmé la transparence au centre du cadre, les changements de score et de joueurs, l’arrêt et la reprise du chrono, la couverture par C8 et le retour au transparent après retrait.

Dans **Companion 5.1.3**, une configuration vierge a chargé le module 0.4.1. Les boutons logiciels ont joué les scènes chrono et minuteur, puis commandé le départ, la pause, les corrections, le réarmement et le score. Les vérifications automatiques couvrent aussi les buts rapprochés, la répétition d’une même requête, la cible après un nouveau GO et la réouverture d’une archive. Le Stream Deck physique, la composition dans OBS Studio et le mélangeur restent à essayer sur le poste du tournoi.
