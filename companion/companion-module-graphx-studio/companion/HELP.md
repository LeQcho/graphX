# graphX Studio — Companion 5.1+

## Tournoi de baby-foot · module 0.4.1

Ouvre le projet de tournoi dans la version de graphX qui inclut le **Chronomètre de match**. Dans **Buttons → Presets → graphx → 13 · Match — chrono et score**, dépose les touches sur une page libre. Joue la scène **Match en direct** pour afficher les deux graphiques.

- **Score**. Les quatre touches affichent le nom et les points de l’équipe à l’antenne. Utilise **+1** après un but et **−1** pour le corriger. Les touches de cette catégorie nécessitent un score à l’antenne. La catégorie **05 · Scores** permet également d’ajuster un graphique en préparation.
- **Temps du match**. Utilise **Démarrer / reprendre** au coup d’envoi et **Pause** à l’arrêt de jeu. Si le minuteur occupe la couche du chrono, les mêmes touches contrôlent le minuteur. Les corrections **−10 s**, **−1 s**, **+1 s** et **+10 s** agissent sur le temps affiché. **RAZ** arrête le chrono à zéro ou réarme le minuteur à la durée choisie. La touche **État** indique le mode, le temps affiché et l’état.
- **Cible**. Chaque preset vise un graphique par son identifiant. Un changement de sélection est sans effet sur sa cible. Si le match a été rejoué entre l’appui et son traitement, vérifie le nom de l’équipe et le score avant un nouvel appui.

La build graphX Régie ajoute les catégories **Bac régie — médias dynamiques** et **Vidéo — transport**. Les emplacements 1 à 8 et Dernier import sont alimentés depuis le Studio. Les touches vidéo pilotent pause, reprise, redémarrage et retrait. **TOUT COUPER** reste disponible pendant un GO en attente.

Contrôlez graphX depuis un Stream Deck ou le simulateur Companion. Ce module utilise l’API 2.2 et nécessite Companion 5.1 ou ultérieur. Les fonctions disponibles dépendent de la version du moteur graphX.

## Connexion

Lancez graphX et Companion sur **le même Mac**. Ajoutez la connexion **graphX — Studio** et indiquez le port affiché dans l’URL du studio (4318 par défaut). Le module reçoit l’état en continu et se reconnecte automatiquement. Les commandes ne sont jamais mises en attente pour être rejouées après une coupure.

## Presets

Dans Buttons → Presets → votre connexion graphX :

- **Régie — kit Stream Deck** : 15 touches prêtes à déposer. GO, dernier OUT, OUT ALL, sélection précédente/suivante, armer, mode conducteur, horloge/pause, zéro, jouer/retirer la sélection, appliquer à l’antenne, état, projet, urgence.
- **Graphiques — afficher / masquer** : un bouton par graphique, généré depuis votre conducteur. Un appui affiche, un second masque.
- **Graphiques — préparer** : sélectionner sans modifier l’antenne.
- **Comptes à rebours** : affichage du temps restant, pause/reprise, reset et ±30 secondes.
- **Scores** : ±1 point par équipe, noms et scores sur les touches.
- **Couches** : OUT par couche.

Vert : sélection de travail. Ambre : prochain armé (ou timer en pause). Rouge : à l’antenne. Gris : moteur déconnecté. Les presets de graphiques utilisent l’identifiant stable : réordonner ne change pas leur cible. Supprimer un graphique ou charger un projet différent peut invalider une touche ; elle ne joue jamais une autre ligne à sa place.

## Actions et variables

Les champs de Companion 5.1 acceptent expressions et variables. La cible peut être un identifiant, un nom exact unique, `@selected`, `@next` ou `@last`. Les noms identiques sont refusés pour éviter toute ambiguïté.

Les commandes couvrent la conduite, les graphiques, l’horloge, les minuteurs, le chrono et les scores. Les modifications de texte et d’aspect se publient en cochant **Appliquer aussi à l’antenne**. Chaque correction de score part du total visible et actualise aussi la fiche si elle avait le même total. Un score préparé séparément conserve sa valeur. La correction du compte à rebours agit sur le temps restant à l’antenne ou sur la durée préparée hors antenne.

Variables globales : `connected`, `project`, `selected`, `next`, `last`, `selected_id`, `next_id`, `live_count`, `live_names`, `clock`, `clock_running`, `follow`, `fps`, `sdi`, `last_error`.

Les variables par graphique utilisent le préfixe `cue_<id>_`. Les noms `title` et `subtitle` viennent de la préparation. Pour un score, `team_home`, `team_away`, `score_home` et `score_away` suivent le tableau diffusé, puis la préparation hors antenne. Le chrono fournit `stopwatch_text` et `stopwatch_status`. Les champs `name`, `on_air`, `selected`, `next`, `layer`, `timer_remaining`, `timer_text` et `timecode` restent disponibles. Des alias `slot_<numéro>_...` suivent la position dans le conducteur.

GO active le mode conducteur si nécessaire. Il joue le prochain attendu et arme le suivant ; un prochain changé par une autre fenêtre annule la commande. En fin de conducteur, aucun rejeu implicite. OUT ALL utilise les transitions ; TOUT COUPER est immédiat.

## Stream Deck

Dans **Surfaces**, autorisez Companion à prendre en charge votre Stream Deck ; affectez-lui la page où vous avez déposé les presets. Vous pouvez d’abord tout tester avec le **Simulator**. Ne faites pas piloter simultanément le même appareil par Companion et par l’application Elgato.

## Périmètre comparé à H2R Graphics

Le module reprend la conduite, le show/hide dynamique, les feedbacks, les variables de contenu, les réglages visuels, timers et scores, adaptés aux fonctions réellement présentes dans graphX. Il n’ajoute pas à graphX les types de graphiques H2R absents (Google Sheets, listes, médias vidéo/audio, réseaux sociaux, téléscripteur dessiné, routage vers quatre sorties). Le contrôle réseau depuis un second ordinateur n’est pas disponible : le moteur graphX écoute uniquement en local.

Module local indépendant, non encore publié dans le catalogue Bitfocus. Sources : https://github.com/LeQcho/graphX

## graphX 0.4 / module 0.2 — conduite et préparation

Les actions et identifiants existants sont conservés. Les presets liés de Companion 5.1 suivent les mises à jour du module.

- **Scènes multicouches** : les commandes Graphique afficher/masquer/basculer et le retour ON AIR reconnaissent la scène entière. Presets dans « 07 · Scènes multicouches ».
- **Groupes** : armer le premier élément jouable d’un groupe, sans l’envoyer. Le prochain GO conducteur le joue. Presets « 09 · Groupes ».
- **SKIP** : ignorer/réintégrer un élément pendant l’enchaînement. Un GO explicite sur cet élément reste possible. Les notes ne se jouent pas.
- **Annuler/rétablir** : modifie uniquement la préparation ; ne retire pas les copies à l’antenne et ne rembobine pas l’horloge. Historique de 50 étapes, en mémoire.
- **Préparation** : feedback à choisir parmi ready, loading, error et idle. Variables `next_ready`, `selected_ready`, `next_error`, `selected_error`, et `cue_<id>_ready/error/group/skip`.
- **Santé** : `render_fps`, `render_age_ms`, `save_error`, avec presets d’état. Ces informations concernent le logiciel ; elles ne confirment pas un signal SDI physique.

La préparation native décode les images avant le GO. Si elle échoue, le programme et le prochain élément restent en place. Les commandes en cours sont protégées du double appui ; aucun renvoi automatique après une réponse réseau perdue.

Les nouveaux presets apparaissent selon le contenu du projet connecté. Créez une scène ou renseignez un groupe dans graphX pour obtenir ses boutons. Les boutons ciblent des identifiants stables et survivent au réordonnancement ; un autre projet peut avoir d’autres identifiants.

## Lecteur indépendant et conducteur mixte de GraphX 2.0

Dans **Lecteur vidéo**, CUE prépare un clip fixe ou le premier de la playlist active. GO/reprise vise le clip déjà cué. La couleur « première image prête » repose sur l’acquittement du décodeur. En lecture, le retour correspond à la sortie GraphX. Pause, Stop et mute agissent sur ce lecteur. Un média absent, une session périmée ou un GO prématuré apparaissent dans la variable `last_error`. Une commande refusée demande un nouvel appui volontaire.

Les touches **Conducteur mixte** arment une ligne graphique ou vidéo, passent à la prochaine ligne jouable et déclenchent le top affiché. La variable `rundown_v2_armed` donne sa cible. Une intervention directe sur le média cué peut obliger à réarmer. Les anciens boutons RUN, graphismes, tournoi et pads conservent leur affectation.
