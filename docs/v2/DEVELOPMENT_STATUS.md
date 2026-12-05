# GraphX 2.0 — dossier de décision et état de reprise

**5 décembre 2026 · M0 soumis à validation.** GraphX V1 sait déjà conduire huit couches, préparer une scène, mettre à jour un titre à l'antenne, produire un bitmap transparent et recevoir des ordres Companion. La décision structurante est de conserver ce chemin et de donner à la vidéo sonore une sortie, une horloge et une instance de lecture identifiables. L'enjeu au banc sera de montrer qu'un clip peut prendre puis rendre l'antenne au Preview courant sans voler le bus du réalisateur ni perturber Replay.

## Où en est la référence

| Domaine | État observé |
|---|---|
| Git | `main` propre et synchronisée avec la référence locale `origin/main` au démarrage ; `v0.4.2` = `9c8473d6b7527c7eb32b6de5cde130ea4cfaa428`. Branche documentaire `docs/graphx-v2-cadrage`. 157 fichiers suivis dans la référence, aucun AGENTS.md trouvé dans le dépôt ou le dossier GitHub parent. |
| Logiciel | 82 cas distincts (62 application et 20 Companion), tous réussis sur Node 24.22.3 puis sur Node 22.23.4 embarqué par Companion. 13 contrôles Electron natifs réussis. Une lecture du compteur de rendu à quatre couches indique 50 i/s à 1920 × 1080 après le temps de chauffe du test. [TAP Node 24](preuves/tests-v042.tap) · [TAP Node 22](preuves/tests-v042-node22.tap) · [Rapport Electron](preuves/rendu-v042.json) |
| Charge logicielle | Sur le M3 Pro 18 Gio, le passage instrumenté à quatre couches a relevé 25,8 % d’un cœur CPU et un maximum de 1 206,8 Mio en RSS cumulée sur 3,57 s comparables. Échantillon de rendu hors écran ; le banc matériel et la charge GPU restent à mesurer. [Échantillons](preuves/charge-v042.json) |
| Distribution | Helper C++ recompilé en répertoire temporaire, test des pixels réussi. Vérification codesign profonde/stricte de l'app 0.4.2 arm64 signée ad hoc. SHA-256 local du ZIP : `d28d5872b31c77d98ed2da41959a72379f79d79330b6e0b57d4c109842383d3b`. La QA a tourné depuis les sources avec Electron 45.1.0, l'app distribuée exclut le module QA. |
| Matériel | Le pilote 15.2 a énuméré le G2 intégré avec keying externe et cinq cadences, en YUVA 10 bits. L'essai du jour se limite à l'inventaire physique. Le bref essai transparent sur G2 du 12 novembre est une preuve historique différente. Sortie visible, absence de noir, dérive, latence, endurance et coexistence Replay attendent le banc. [Qualification](HARDWARE_VALIDATION.md) |
| Interface | Neuf captures d'un Studio web isolé. Le proxy natif et la mention de couche en direct décrivent la sortie GraphX ; en V1 le mélangeur ne remonte pas son bus Program. Échap peut déclencher le retrait global pendant une saisie hors dialogue. [Audit et pièces](GRAPHX_V1_AUDIT.md) |
| V2 | Exigences et architectures proposées. Aucun playout natif sonore V2, automate ATEM, stinger calibré ou migrateur V2 livré. Les anciens profils/projets et les sorties de régie n'ont fait l'objet d'aucune migration. |

## Documents à ouvrir selon la décision

| Question | Livrable |
|---|---|
| Que sait réellement faire V1, et quels problèmes sont reproductibles ? | [Audit de V1](GRAPHX_V1_AUDIT.md) |
| Quelles pratiques retenir des vingt produits et familles étudiés ? | [Benchmark](COMPETITIVE_BENCHMARK.md) |
| Quels besoins sont P0, P1 et P2 ? | [Exigences et critères](GRAPHX_V2_REQUIREMENTS.md) |
| Où vivent le projet, les instances de diffusion, les horloges et les propriétaires des sorties ? | [Architecture logicielle](GRAPHX_V2_ARCHITECTURE.md) |
| Que voit le réalisateur, et que déclenche un opérateur ? | [Spécification UI/UX](GRAPHX_V2_UI_UX_SPECIFICATION.md) · [Deux maquettes de régie](MAQUETTES_REGIE.html) |
| Comment câbler les quatre régies, choisir un mode et négocier les capacités ? | [Architecture matérielle](BLACKMAGIC_INTEGRATION.md) |
| Comment entrer sur le clip et revenir sur le Preview courant ? | [Stingers et automate ATEM](ATEM_AUTOMATION_SPECIFICATION.md) |
| Où va le son du clip, qui le cadence et que faire en perte de périphérique ? | [Architecture audio](AUDIO_ARCHITECTURE.md) |
| Quelles commandes et quels retours offrir aux surfaces ? | [API et Companion](API_SPECIFICATION.md) |
| Comment revenir à une prestation V1 sans en perdre les médias ni les touches ? | [Plan de migration](MIGRATION_PLAN.md) |
| Comment reproduire la référence et décider si un changement est sûr ? | [Stratégie de tests](TEST_STRATEGY.md) |
| Comment prouver la qualité à l'ATEM, sur la console et avec Replay ? | [Vingt scénarios et feuille de banc](HARDWARE_VALIDATION.md) |
| Quel travail ouvrir après accord ? | [Roadmap M0–M10](DEVELOPMENT_ROADMAP.md) · [Journal](CHANGELOG.md) |

## Arbitrages soumis au propriétaire

| Décision | Proposition à approuver | Ce que le choix conditionne |
|---|---|---|
| D1 · première régie et câblage | Viser le mode C en 1080p50 SDR Rec.709, garder A disponible pour le titrage et B pour une seule paire. Préciser modèle de Mac, modèle d'UltraStudio, mélangeur, convertisseurs et disponibilité du banc ; en sport préciser quel poste occupe le Thunderbolt du G2. | Détermine le nombre d'entrées, l'accès à deux flux réellement distincts et les appareils à qualifier. Une entrée HDMI système dédiée est une option mesurable avant tout achat. |
| D2 · socle et plateformes | Maintenir Electron/Canvas2D, Node, chemin C++ Desktop Video, OBS et Companion. Prototyper le décodage AVFoundation sur Mac. Assurer sur Windows la continuité des usages V1 du tournoi. | Une parité des nouvelles sorties natives sous Windows est un chantier distinct ; chiffrer avant engagement si elle est indispensable. |
| D3 · autorité du réalisateur | Retour par défaut au Preview courant. Au premier lot, laisser le réalisateur armer le Preview ou lui proposer une action explicite au CUE. Interdire CUT sur DSK TIE/USK lié, état périmé, PGM déjà repris ou fenêtre opaque insuffisante. | Le pupitre garde la priorité. Désigner le M/E, le DSK GraphX, le DSK Replay protégé et la source de secours. Définir qui peut réarmer après une panne. |
| D4 · premier chemin son | Viser d'abord une destination 48 kHz stéréo, console externe via CoreAudio **ou** audio embarqué + désembeddeur ; choisir l'ordre de qualification selon la console de la régie. PFL isolé, double sortie différée. | Identifier interface, numéros de canaux et retour console → ATEM. Cette route fixe la mesure de dérive et le budget audio du banc. |
| D5 · corpus et formats | Retenir les encodages réellement utilisés en prestation, dont un master stinger ProRes 4444 et des clips typiques ; fournir les cadences, espaces couleur et formats audio attendus. Démarrer en HD SDR. | Conditionne les essais de décodage, d'alpha, de resynchronisation et de relocalisation. 29,97 et 59,94 sont qualifiés séparément de 50 Hz. |
| D6 · poste et sécurités | Choisir le poste compact ou la double surface proposée dans la spécification UX. Réserver Échap à la sortie du contexte d'édition et prévoir un retrait global explicite, accessible au clavier et sur une touche dédiée. | Valider le geste d'urgence en répétition avant de modifier le comportement V1. Indiquer modèle exact du Stream Dock XL et version de Companion. |
| D7 · budget de service | Avec le réalisateur et le son, fixer les tolérances de délai, de dérive, d'endurance et de reprise après les premières captures. Choisir les profils annoncés dans la première livraison et le mode de distribution macOS. | Toute configuration déclarée pour prestation doit disposer d'un rapport de signal enregistré et d'un retour V1 exercé. Aucun seuil de tenue matérielle n'a été déduit du test Electron. |
| D8 · affectation des graphismes pendant la vidéo | Préserver par défaut les couches actives, avec règle explicite par couche ou clip pour masquer ou retirer. Donner priorité aux changements manuels intervenus pendant la lecture. | Évite de réafficher un titre que l'opérateur a retiré et fixe ce qui doit rester visible avant, pendant et après les stingers. |

## Reprise dans une nouvelle session

1. Lire ce fichier, `git status --short --branch`, puis `git log -1 --oneline` sur la branche documentaire. Comparer les sources applicatives au tag `v0.4.2` avant tout nouveau lot. Les rapports du dossier `preuves/` sont une référence figée.
2. Enregistrer les réponses D1–D8, avec date, responsables et conditions. Si des informations manquent, limiter les engagements au profil explicitement accepté. Le premier lot de développement après accord est **M1 stabilisation**, en commençant par la saisie/Échap, le corpus migrable et le contrôle de sorties en lecture seule.
3. Rejouer les tests de référence dans un profil temporaire. Ajouter au journal les écarts nouveaux et les preuves, puis mettre à jour cette page à chaque checkpoint. Les validations ouvertes sont la répétition opérateur, la migration V2 future et toutes les mesures physiques énumérées dans la feuille de banc.
