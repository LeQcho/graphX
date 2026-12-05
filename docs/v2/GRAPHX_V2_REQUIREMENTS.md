# GraphX 2.0 — exigences produit

**Architecture approuvée le 5 décembre 2026.** Les statuts de départ du tableau documentent la V1. La [recette 2.0](RECETTE_2.md) indique les réalisations et les exigences encore soumises au banc. Le premier service visé est un poste qui envoie les habillages et les stingers sur un DSK, joue une vidéo avec son sur une entrée indépendante et rend le direct à la source actuellement choisie en Preview. Le réalisateur peut reprendre la main à chaque étape. Un opérateur titres doit aussi pouvoir travailler avec la seule V1 pendant la transition.

## Lire le carnet

P0 conditionne le service correspondant en prestation. P1 améliore la préparation, l'exploitation ou la récupération. P2 demande un cas d'usage et un nouveau lot. Un élément V1 à préserver garde sa priorité de non-régression même si son enrichissement est P1. **Existant** décrit le comportement présent dans les sources, **partiel** une base à étendre, **à créer** un besoin sans chemin de production correspondant. Les tests et qualifications sont consignés séparément. [Audit V1](GRAPHX_V1_AUDIT.md) · [Preuves de référence](TEST_STRATEGY.md)

| ID | Priorité et point de départ | Livraison et comportement observable |
|---|---|---|
| V1-01 | P0 · existant | Rouvrir les projets JSON et archives portables avec leurs médias, huit couches, scènes, notes, groupes, SKIP, favoris, slots, thèmes et ordre. Identifiants et touches Companion conservés. Comparer les rendus et démarrer à vide. |
| V1-02 | P0 · existant | Maintenir Studio web, OBS transparent, hôte Windows du tournoi, sport (score, joueurs, chronos, buzzer et son de but), sources caméra/écran et réglages locaux. Rejouer chaque parcours de l'opérateur. |
| GR-01 | P0 · partiel | Titre simple ou multiple, lower third, bandeau fixe/défilant, logo, filigrane, score, chrono, compte à rebours, image et plein écran. Préparer, dupliquer, éditer les champs par instance, corriger à l'antenne sur ordre. |
| GR-02 | P0 · partiel | Composition simultanée avec identifiant/ordre explicite, visibilité et commandes par couche. Entrée, sortie, durée, interpolation, mise à jour sans redépart, maintien manuel. Scène atomique, stinger au-dessus de toute couche. Test logo + score + chrono + titre. |
| GR-03 | P1 · partiel | Bibliothèque de modèles réutilisables, dossiers/catégories, variantes, association portrait/logo, thèmes, couleurs, polices, positions, animations distinctes et import/export du modèle et de ses dépendances. Un projet V1 conserve son apparence avec la même police. |
| GR-04 | P1 · partiel | Données locales CSV/JSON, liste d'intervenants, colonnes et champs typés, recherche/filtre, aperçu des erreurs par ligne, création en lot avant le direct. Une ligne invalide ne doit pas produire un titre partiel. Flux externes continus P2. |
| OUT-01 | P0 · partiel | Choisir le périphérique réel, négocier le mode HD progressif, cadence rationnelle et format alpha. Vérifier prémultiplication/droit, Rec.709, niveaux et transparence totale par capture sur mélangeur. |
| OUT-02 | P0 · à créer pour Split | Un seul propriétaire par ressource matérielle. A habillages seuls, B paire partagée, C paire graphics/stingers et vidéo propre indépendante avec audio. Refuser avant CUE une combinaison indisponible. Écran HDMI Mac admis après qualification du bureau et de sa latence. |
| OUT-03 | P0/P1/P2 · partiel | P0 détection de déconnexion, désarmement immédiat de l’automatisation et réarmement manuel. P1 sauvegarde et vérification des profils au démarrage. P2 UHD, mode D, plusieurs flux/ports ou opérateurs après essai croisé du modèle exact. |
| MED-01 | P0 · partiel | Import multiple/glisser-déposer, préanalyse réelle, première image disponible, média absent/endommagé identifiable, relocalisation contrôlée, refus de TAKE avec maintien du programme. Négocier décodage vidéo, pistes audio et alpha. |
| MED-02 | P1 · partiel | Miniatures, recherche, dossiers, catégories, filtres, durée, résolution, cadence, codec, canaux et taille. Indexer sans bloquer la conduite. Signaler toute substitution de fichier non identique. |
| VID-01 | P0 · à créer comme sortie indépendante | Sélection, CUE silencieux, TAKE, play/pause, stop, restart, seek, IN/OUT non destructifs, boucle, maintien dernière image, temps écoulé/restant et timecode. Décoder une première image valide avant d'annoncer Cued. |
| VID-02 | P0 · à créer | Plusieurs playlists, ordre par glisser, duplication, groupes, média suivant, état et transitions par entrée. Lecture manuelle/auto, enchaînement explicite, API et touches. La fin de liste applique la règle affichée. Pas de lecture surprise au rechargement. |
| VID-03 | P0 · à créer | 25, 50, 30000/1001, 60000/1001 et autres modes qualifiés. Documenter la conversion de cadence par PTS, répétitions/sauts attendus distincts des pertes, traitement VFR et audio. Pas à pas en préparation P1. |
| ST-01 | P0 · à créer | Bibliothèque de stingers alpha (candidat ProRes 4444), miniatures, aperçu alpha image par image, IN/OUT distincts, défaut global, surcharge playlist puis clip, désactivation. Sélectionner un point et une plage de couverture complète sur l'image de sortie. |
| ST-02 | P0 · à créer | Déclencher à partir d'une image identifiée du moteur, qualifier la fenêtre opaque et le délai sortie/réseau/ATEM. Aucune occupation du Media Pool ATEM. Sur doute, conserver une image valide et rendre la décision à l'opérateur. |
| MX-01 | P0 · à créer | Connexion manuelle, découverte si prise en charge, modèle, entrées, M/E, PGM/PVW, transition, USK/DSK et affectations. Lecture seule à la reconnexion. Aucun routage écrasant le Preview pendant la vidéo. |
| MX-02 | P0 · à créer | TAKE avec préchargement vidéo/audio, stinger entrant, CUT gardé, lecture puis sortie sous stinger vers le Preview courant. Tester changements de Preview, prise en main manuelle, double appui, panne, timeout et DSK Replay. |
| MX-03 | P0/P1 · à créer | P0 fin sur Preview courant, maintien dernière image, boucle, suivant, TAKE manuel, arrêt sans commutation. P1 retour à l'ancienne source ou à une source prédéfinie explicitement choisie, affichée et validée. |
| AU-01 | P0 · à créer | Sortie PCM 48 kHz stéréo, routage vers canaux CoreAudio ou audio embarqué SDI/HDMI selon capacités. Console via interface USB, désembeddeur ou Dante Virtual Soundcard si présent. Choix explicite du couple de canaux. |
| AU-02 | P0 · à créer | Gain global/par média, mute, fondus, son du stinger, vumètres avec saturation et peak hold. Préécoute casque séparée sur action explicite. CUE et recherche en préparation silencieux sur le bus de diffusion. |
| AU-03 | P0/P1/P2 · à créer | P0 mesurer offset et dérive lors d'une lecture longue, régler délai, signaler perte de périphérique. P1 normalisation non destructive et monitoring indépendant étendu. P2 double sortie simultanée et multicanal selon horloges, mesures et besoin. |
| RD-01 | P1 · partiel | Conducteur facultatif combinant vidéo, graphisme/titre, stinger, action ATEM, audio, action personnalisée prédéfinie ou groupe. GO/NEXT/BACK/HOLD/SKIP/STOP, notes, état, temps prévu/réel/restant, sauvegarde et tri. Back prépare un item et ne rembobine pas l'antenne. |
| UI-01 | P0 · partiel | Préparation et Program séparés, indication « rendu GraphX » distincte de « Program ATEM », états libellés, erreur actionnable, TAKE protégé des doubles départs, sorties/audio visibles. Action directe avec souris, clavier et Companion. |
| UI-02 | P1 · partiel | Espaces Production, Graphics, Playout, Stingers, Rundown, Audio, Connexions, Réglages selon proposition UX. Raccourcis configurables, panneaux redimensionnables, disposition par écran, clavier seul, focus visible, retour d'état sans dépendre de la couleur. |
| API-01 | P0 · partiel | API locale et module Companion existant étendus, identifiants stables, commande idempotente et cible attendue, sérialisation, interrogation du résultat et instantané après reconnexion. Conserver les anciens profils et leurs sémantiques. |
| API-02 | P1/P2 · partiel | P1 feedbacks, variables et presets avancés avec compte à rebours et diagnostic, validation du modèle exact de surface Stream Dock XL. P2 LAN opt-in, rôles multi-opérateurs, télémétrie réseau étendue. |
| OPS-01 | P0 · partiel | Stop Video, Clear Graphics, Abort Transition, Mute Audio, Emergency Return to Live, Disable GraphX Output et panic à effets documentés. Procédure indépendante sur mélangeur. Aucun CUT implicite du watchdog. |
| OPS-02 | P0/P1 · partiel | P0 autosauvegarde, copie de secours, reprise hors antenne, validation des médias, erreurs visibles sans interruption du reste. P1 journal structuré exportable et indicateurs CPU/GPU/mémoire, buffers, images, dérive et RTT par sortie. |
| REL-01 | P0 · partiel | Corpus V1, tests unitaires/intégration, rendu sur pixels, simulation marquée, campagnes prévues pour les quatre régies et tests physiques obligatoires sur chaque profil annoncé, livraison installable, retour à la V1 exercé. État de qualification publié par chaîne et combinaison de versions. |

## Règles à valider sur tout le produit

- Une sélection ou une modification de brouillon ne change ni les pixels Programme, ni le son d'antenne, ni le bus Preview du mélangeur. Une opération autorisée sur la couche en direct est ciblée par instance.
- Un CUE peut préparer les sorties locales. La préparation du Preview ATEM est une option opérateur explicite. À la fin du clip, le Preview courant choisi en régie est la destination par défaut.
- Un seul propriétaire ordonne une transition. Les clients (interface, touche, playlist ou API) partagent la même file et les mêmes gardes. Un état incertain est affiché comme tel.
- Une panne du Mac doit rester traitable depuis l'ATEM. Les capacités des équipements et les garanties visibles sont limitées aux combinaisons essayées. Les clients web/Windows affichent leurs propres capacités.
- Le replay sportif reste sur DaVinci Resolve. Montage non linéaire, console de mixage complète et mélangeur de caméras sont hors du premier périmètre.

## Liens de décision

Le découpage en lots, les responsables pressentis et les portes de sortie sont dans la [roadmap](DEVELOPMENT_ROADMAP.md). Les décisions requérant l'accord du propriétaire sont réunies dans l'[état de développement](DEVELOPMENT_STATUS.md). Les essais sont reliés aux cas d'usage dans la [stratégie de tests](TEST_STRATEGY.md).
