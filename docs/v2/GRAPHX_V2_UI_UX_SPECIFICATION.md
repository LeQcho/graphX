# Interface opérateur de GraphX 2.0

Proposition de conception à valider · 5 décembre 2026. Les libellés, maquettes de disposition et critères ci-dessous décrivent la cible. Les [captures annotées dans l’audit](GRAPHX_V1_AUDIT.md#audit-des-écrans-et-opérations) documentent la V1.

**En conduite, l’opérateur doit pouvoir nommer d’un regard ce qui est préparé, ce que le prochain appui va envoyer, ce qui sort de GraphX et ce que le mélangeur déclare en Programme.** Ces quatre réponses peuvent être différentes. Sélectionner une ligne pour corriger son texte doit rester possible pendant qu’un autre élément est armé.

## Charte existante et organisation proposée

Conserver le mot-symbole graphX, l’accent corail, le fond sombre, le damier d’alpha, la lecture gauche-droite Prévisualisation/Programme, les chiffres à chasse fixe et les lignes du conducteur. Les titres de projet surdimensionnés, l’avatar générique « Q », les slogans, les flèches décoratives et le décor LIVE STUDIO consomment une place nécessaire au transport. Le masquage de la couche sous 600 px et la disparition de l’état du moteur sur certaines largeurs sont particulièrement coûteux en régie. [Studio initial](preuves/ux-v042/01-studio.jpg) · [Conduite actuelle](preuves/ux-v042/09-programme-web.jpg)

Proposer **Production** comme ouverture du dernier espace, avec trois destinations de conduite immédiatement accessibles. Les réglages de ligne restent explicites dans **Connexions**, accessibles depuis le statut. Pas d’écran d’accueil intermédiaire lorsqu’un opérateur relance un projet.

| Espace | Travail et informations permanentes |
| --- | --- |
| Graphics | Bibliothèque et préparation des titres, formes, scènes, thèmes et données. Deux états indépendants par cue, préparé et diffusé. Couches avec ordre, nom, contenu, visibilité et portée des actions. Fonctionne sans conducteur. |
| Playout | Catalogue, playlists et lecteur. CUE prépare un média, TAKE déclenche le trajet armé. IN/OUT non destructifs, durée restante, boucle, maintien, politique de fin et stingers associés dans l’inspecteur. Fonctionne avec un clip unique. |
| Conducteur | Ordre des tops, groupe, suivi manuel/auto, durée prévue/réelle, notes et cible du prochain GO. Le mode éteint conserve l’accès indépendant à Graphics et Playout. |
| Stingers | Médiathèque alpha, vues couleur/clé, navigation image par image, IN/OUT, points et plage de couverture. Aperçu d’entrée/sortie en répétition hors antenne. Accès direct depuis la politique de transition d’un clip. |
| Audio | Bus programme et préécoute, appareil, canaux, niveaux crête/peak hold, saturation, mute, délai et vumètres. Activer l’écoute de contrôle est un choix explicite. |
| Connexions | Profil A/B/C/D, sortie graphique et vidéo, niveau/range, cadence et alpha, identité physique, état Desktop Video et réseau ATEM, M/E, DSK GraphX et DSK réservé. Matrice des capacités détectées et derniers résultats de qualification. |
| Réglages | Clavier, taille de caractères, disposition, données locales, politiques des fins et de reprise, versions et diagnostic exportable. L’historique des incidents reste accessible depuis la production. |

## Deux dispositions à essayer avec le même projet

Ouvrir la [planche de revue hors ligne](MAQUETTES_REGIE.html) pour comparer les deux dispositions au même instant de conduite fictif. Elle distingue le titre en édition, le clip armé, le logo en sortie graphique et la caméra au Programme ATEM.

Les tableaux représentent l’occupation de la fenêtre. Chaque colonne correspond à une zone redimensionnable, les lignes indiquent l’ordre de lecture. Les proportions sont des points de départ pour les essais.

### A · Poste unique de prestation, proposition par défaut

| Partie gauche · 26 % | Centre · 46 % | Partie droite · 28 % |
| --- | --- | --- |
| **Projet** et espace actif | **Profil Split • 1080p50 • Automatisation armée/manuelle** | **Sorties • Audio • ATEM** avec alerte la plus sévère |
| Sélection et recherche. Onglets clips, titres ou conducteur | Deux moniteurs côte à côte. « Préparation GraphX — Interview Lucie » et « Sortie GraphX — Retour moteur, âge… ». Chaque origine est nommée | « ATEM M/E 1 », Programme, Preview, DSK GraphX et état Replay en lecture seule. La source annoncée peut être un texte sans image |
| Liste avec nom complet, groupe, type, état, durée et prochaine cible | Bandeau transport fixe. « CUE Interview Lucie », puis « TAKE Interview Lucie », état de transition, écoulé et restant | Inspecteur de la **sélection**, titre « Brouillon ». Si diffusé, commande ciblée « Mettre à jour C3 — Nom intervenant » |
| Notes et prochain top | Couches actives, média en lecture, politique « Retour vers le Preview actuel » et gain programme | Commandes de retrait ciblées, journal de l’incident actif et reprise manuelle |

Le transport reste dans la fenêtre lorsque l’on fait défiler la liste ou l’inspecteur. Le choix d’un autre onglet ne réarme pas le clavier. Dans la vue Graphics, le transport affiche « GO Graphisme » et « OUT C3 — [nom] ». Dans la vue Playout, il affiche CUE et TAKE, l’état de préparation du clip et sa politique de retour. Un seul bouton reçoit le raccourci de conduite actif. Une boîte de dialogue explicitant l’armement reste réservée aux changements de routage à conséquence d’antenne.

### B · Poste à deux écrans

| Écran opérateur · contrôle | Écran de retour · supervision |
| --- | --- |
| Bibliothèque ou conducteur en pleine largeur, cible armée fixe, inspecteur, transport et retrait par couche. Taille compacte des moniteurs ajustable | Moniteurs choisis, noms des sorties, âge de la dernière donnée, état Programme/Preview ATEM, temps restant, niveaux audio. Aucun départ depuis la surface « retour seul ». |
| Les touches et mises à jour Companion utilisent la même cible que le moteur. Un voyant avec texte distingue « conduite active » de « vue seule » | L’écran branché comme **sortie vidéo propre** est attribué au gestionnaire de sorties. Les panneaux opérateur et fenêtres de retour doivent s’ouvrir sur une autre surface. |
| Une disposition nommée retient emplacements, proportions, taille et rôle | Si un écran disparaît, ramener les panneaux de contrôle sur un écran valide. Suspendre et signaler la sortie manquante. Toute réaffectation nécessite un choix d’appareil. |

En mode Graphics Only, privilégier la pile des couches et masquer les transports hors profil. En Combined, indiquer que clip, stinger et titres utilisent la même paire, avec leur ordre. En Split, distinguer la sortie graphique transparente et la sortie clip propre, puis afficher la source réellement lue sur le mélangeur. En Multi Output, chaque destination porte nom, capacité et propriétaire. La sélection du profil exige un résultat de qualification correspondant avant la promesse d’exploitation.

## Sémantique des retours et des commandes

| Indication visible | Signification et contrat |
| --- | --- |
| « Sélection • Intervenant B » | Objet que l’inspecteur édite. Le changer ne modifie ni l’antenne ni la cible armée du conducteur. |
| « Fichier présent », « Analyse en cours », « Prêt », « CUE confirmé » | Distinguer existence, analyse du format, décodage, puis première image et audio préparés pour la destination. Inclure la cause en cas d’échec et une commande de relocalisation ou de nouvelle analyse. |
| « PRÉPARATION » et nom, vert | Image/cible locale du prochain travail. Toujours qualifier séparément « Preview ATEM • CAM 4 » et « PROCHAIN GO • … » lorsque la sélection diffère. |
| « EN SORTIE GRAPHX » | Instance envoyée au compositeur ou au transport vidéo identifié. Si un retour image n’est qu’un proxy logiciel, afficher « retour moteur » et son âge. Si le mélangeur fournit le nom de sa source uniquement, indiquer « état du bus » et laisser l’image indisponible. |
| « PROGRAMME ATEM • Clip GraphX », rouge | Dernier état du M/E reçu, avec identité, instant de mise à jour et état du DSK concerné. Sur rupture, afficher « Inconnu • dernière valeur … » et retirer l’autorisation des transitions automatiques. Si aucun ATEM n’est configuré, l’UI peut déclarer une sortie GraphX active sans affirmer sa présence à l’antenne du mélangeur. |
| « En préparation », « Manuel », « Couverture en cours », « CUT envoyé », « En attente de confirmation » | Texte plus repère visuel fixe, ambre pour attente/avertissement. L’état d’un CUT déjà émis reste visible même si l’opérateur interrompt la suite de l’automatisation. |
| « Perte de retour », « Média manquant », « Périphérique occupé » | Incidents persistants, avec cible, heure, effet sur l’antenne, commande disponible et journal. Acquitter marque l’alerte comme lue. Revalider teste la condition. Un toast seul convient pour une copie de lien ou une sauvegarde réussie. |

## Parcours à prototyper

| Scénario | Gestes et feedback attendus |
| --- | --- |
| Préparer puis corriger un titre | Choisir le modèle ou le CSV, visualiser le texte complet et la position. GO cible le cue/titre armé. Une modification ultérieure signale « Brouillon modifié » et laisse la copie d’antenne intègre. « Mettre à jour C3 » garde la même instance et horloge. OUT retire uniquement cette couche/instance. |
| Logo, score, timer et titre ensemble | Préparer la scène ou jouer les quatre couches indépendamment. Afficher l’ordre et le nom de chaque occupant. Lors de toute collision de couche, annoncer le nom remplacé. L’opérateur retire le titre en un geste depuis sa ligne active. |
| CUE/TAKE Split avec stingers | Sélectionner un clip, lancer CUE. Voir état vidéo, clip cué silencieux sur le bus programme, mix actuel préservé, stingers et préconditions ATEM. TAKE devient disponible à l’acquittement. Pendant l’entrée, exposer couverture et confirmation. Pendant la lecture afficher écoulé/restant et les deux bus observés. La sélection Preview du réalisateur peut changer librement. |
| Retour de clip | Afficher « Fin • vers Preview actuel » avec le nom renseigné en temps réel. Au déclenchement documenter la cible/révision retenue par la machine. Si le réalisateur est déjà sorti, passer à « Reprise manuelle » et garder le suivi sans nouveau CUT. Sur Preview invalide ou identique, avertir et maintenir image valide selon politique. [Spécification des transitions](ATEM_AUTOMATION_SPECIFICATION.md) |
| Calibration stinger | Sélectionner l’actif, visualiser canal alpha sur fond de référence, parcourir en images, aligner point/plage opaque et latences mesurées pour le profil. Présenter unité, cadence de sortie et intervalle validé. « Répéter hors antenne » exige une destination d’essai identifiée et une automatisation sans accès au bus de production. |
| Média absent, perte ATEM, reconnexion | Nommer l’élément bloqué, conserver le programme courant et proposer une correction locale. Restaurer le fichier ou le lien, relire les états, retester le clip puis réarmer explicitement. Les pressions précédentes restent invalidées. Afficher le dernier état connu jusqu’à l’acquisition des données fraîches. |
| Routine tournoi V1 | Conserver la saisie des équipes/joueurs et le panneau de score directement actionnable en instance active. Un but met à jour le bon score et déclenche un seul événement sonore sur le poste choisi. L’opérateur peut préparer la manche suivante pendant le direct. |
| Companion et Stream Dock | Même identité et même libellé de cible dans le studio, sur la touche armée et dans la réponse API. Distinguer indisponible/initialisation, prêt, actif et défaut par texte ou pictogramme en plus de la couleur. La reconnexion rafraîchit l’ensemble. Une touche tenue/reçue deux fois n’enchaîne pas deux prises. |

## Clavier, accessibilité et commandes de sécurité

Proposer un profil **Conduite** sélectionnable et un profil **Compatibilité V1** explicitement signalé. Les profils consignent touches, portée et cible. En saisie, Échap annule l’édition ou ferme le dialogue. Une touche de sécurité affectée sur une surface matérielle garde une cible stable. Proposer une touche physique ou une combinaison volontaire pour le retrait global et tester son accessibilité en urgence. Préserver la vitesse des opérations répétées en réservant les confirmations au changement d’assignation active et à l’arrêt du moteur lorsqu’il alimente une sortie.

| Commande | Effet opérateur à annoncer |
| --- | --- |
| Stop Video | Désarme la fin automatique, coupe l’audio du clip selon le contrat et conserve une image valide si l’entrée clip est encore au Programme. Afficher ce qui est effectivement maintenu. |
| Clear Graphics | Vise les couches graphiques et la couverture selon la transaction en cours. Invalider tout CUT futur. Après un CUT déjà envoyé, montrer « attente de confirmation » pendant le maintien borné du stinger. Le panic explicite peut préempter ce maintien. Identifier les couches concernées. |
| Abort Transition | Afficher « annulée avant CUT » ou « CUT émis • résultat à vérifier ». Rendre la main au réalisateur et verrouiller la relance automatique. |
| Mute Audio | Cible explicite du bus de diffusion, niveau et mute mémorisés avec retour visible. L’écoute de contrôle garde son propre état. |
| Emergency Return to Live | Expose la destination vérifiée sur le mélangeur. Exécution volontaire, indépendante du GO et du raccourci de fermeture. Afficher constat Programme ou résultat inconnu. |
| Disable GraphX Output | Rendre transparent et silencieux puis libérer les sorties selon le profil. Exposer le dispositif de secours direct ATEM ou Companion lors d’une panne complète de GraphX. |

Dimensionner les lignes, boutons et champs pour l’affichage disponible et garder les touches immédiates accessibles sans précision extrême. Proposer chiffres tabulaires, libellés complets pour le focus, repères sous forme et texte, couleur réservée à l’état. Le libellé complet et la cible sont accessibles au clavier, même après troncature dans la liste. Éviter les annonces vocales du timecode à chaque image. Réserver les annonces importantes à la perte de connexion, au changement de statut et à l’échec d’une commande. Respecter l’option de réduction du mouvement pour l’interface de contrôle. Les animations programmées d’un habillage appartiennent au contenu diffusé.

## Essai opérateur et arbitrages

Les cibles suivantes sont **proposées pour la maquette**, à confronter à la prise de temps sur le poste V1. Faire jouer la même feuille de dix tops à un opérateur Graphics et à un réalisateur avec Preview libre, sur projet d’essai. Enregistrer durée, geste supplémentaire, erreur de cible, annulation et demande d’aide.

1. Un GO à partir d’un titre armé et un OUT de la couche identifiée prennent chacun une action. Zéro déclenchement sortant de GraphX sur changement de sélection et sur annulation de saisie.
2. En taille de fenêtre de 1440 × 900 puis 1280 × 720, la cible du transport, les noms Programme/Preview et l’incident actif restent lisibles avec le conducteur défilé. Essayer aussi le grossissement des caractères, le clavier seul, VoiceOver et un affichage dépourvu de couleur. Consigner ce qui dégrade la conduite.
3. En double écran, retirer le moniteur de contrôle puis la sortie HDMI propre par deux scénarios distincts. Aucune commande ne part au mélangeur et la destination manquante est identifiable. Vérifier physiquement absence de bureau, curseur et notification sur la sortie configurée avant de la qualifier.
4. Durant un clip, changer plusieurs fois le Preview ATEM, sortir manuellement, interrompre la connexion et la rétablir. L’opérateur doit identifier quel bus est actif, quel événement déclencherait le retour et qui a la main. Aucun GO en attente n’est rejoué.
5. Avec le profil physique de touches convenu, vérifier OUT ciblé, retrait global et reprise indépendante au mélangeur. Un observateur consigne si les légendes du logiciel, de la surface et les effets vus à la sortie concordent.

**Décisions du responsable de régie.** Valider la disposition A comme défaut ou privilégier B, la portée du GO clavier par contexte, l’affectation du retrait global, les termes « Programme GraphX » / « Programme ATEM », les seuils de fraîcheur du retour par profil et la compatibilité des habitudes du tournoi. L’activation de l’automatisation et le profil de référence relèvent des décisions matérielles communes. [Plan de validation](HARDWARE_VALIDATION.md) · [Roadmap](DEVELOPMENT_ROADMAP.md)
