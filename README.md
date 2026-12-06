# graphX

**GraphX — Live Graphics & Media Playout.** La candidate macOS 2.0 réunit le Studio graphique, un lecteur vidéo indépendant, le conducteur mixte et le module Companion. Le GO du lecteur exige une première image décodée et retenue au point IN.

[Guide utilisateur complet](docs/v2/GUIDE_UTILISATEUR.md) · [Essayer la candidate 2.0 sur Mac](docs/v2/VERSION_2.md) · [Résultats de la recette 2.0](docs/v2/RECETTE_2.md) · [Reprendre en V1](docs/v2/M1_STABILISATION.md) · [Préversion publique historique 0.4.2](https://github.com/LeQcho/graphX/releases/tag/v0.4.2)

![Conducteur graphX avec les commandes de titrage et l’aperçu du programme](docs/studio-rundown-v02.png)

## En régie

- **Préparer le conducteur** avec huit couches, des scènes multicouches, des groupes, des notes, des favoris et des imports CSV. Un export `.graphx` emporte le conducteur et ses médias.
- **Jouer les habillages** avec **GO** ou **Espace**. **O** retire l’élément sélectionné. Hors champ et hors dialogue, **Échap** retire toutes les couches. Dans la préversion téléchargée 0.4.2, Échap peut aussi les retirer pendant la saisie. Les modèles intégrés couvrent notamment les noms, logos, scores et comptes à rebours.
- **Choisir la sortie** entre une source Navigateur transparente pour OBS et le moteur natif Blackmagic Key + Fill. Le SDK Desktop Video gère les modes exposés par l’UltraStudio ou l’ATEM Mini Extreme ISO G2 en Thunderbolt.
- **Piloter depuis Companion** avec des actions, retours d’état, variables et presets. La [build d’essai Régie](docs/REGIE.md) ajoute l’import de médias pendant une prestation, trois pages de 15 touches et des commandes vidéo WebM.

## Lancer le tournoi sous Windows

Extraire le ZIP Windows, puis ouvrir **GraphX-2.0.0-rc.3-Windows-x64.exe**. Sur un profil vierge, le Studio charge le tournoi de démonstration dans le navigateur. La fenêtre **GraphX 2 · Moteur Windows** donne accès aux fichiers Companion et reste ouverte pendant la conduite. Le moteur du tournoi sert le Studio et la page OBS sur le port **4317**. Le lecteur vidéo indépendant est livré dans le kit Mac. [Installation et portée Windows](docs/v2/M10_WINDOWS.md) · [Conduite du tournoi](docs/TOURNOI-BABY-FOOT.md)

Pour reconstruire l’exécutable sur Windows x64, prépare le module Companion selon le [guide de régie](docs/REGIE.md), puis lance `scripts/package-windows.ps1 -NodeExe <chemin-vers-node.exe>` avec une distribution Windows x64 de Node.js 22 ou ultérieur et son fichier `LICENSE`. Le script utilise le compilateur .NET Framework de Windows et écrit l’exécutable dans `release`.

## Essayer sur Mac

Le kit local de la candidate contient `GraphX-2.0.0-rc.3.app`, le module Companion et des témoins pour répéter le CUE, le GO et le retour. Le lanceur ouvre le Studio et indique le port effectif. [Mode d’emploi de la 2.0](docs/v2/VERSION_2.md)

1. Jouer un modèle du conducteur, puis importer le [titrage PNG](examples/Titrage-transparent-1080.png) ou la [mire alpha](examples/Mire-alpha-1080.png).
2. Pour OBS, ajouter une source Navigateur transparente en suivant le [guide de premier essai](docs/PREMIER-ESSAI.md).
3. Pour Key + Fill, installer Blackmagic Desktop Video, puis choisir le périphérique, la cadence et le type d’alpha dans **Sortie vidéo**. Le [guide ATEM](docs/ATEM-THUNDERBOLT.md) détaille les sources à sélectionner côté mélangeur.

**État du projet** · Le rendu des pixels et de l’alpha a été testé. La qualification visuelle de l’incrustation dans l’ATEM et les essais de la sortie physique UltraStudio restent à réaliser. Voir le [rapport de validation](docs/VALIDATION.md).

## Essayer dans le navigateur

Avec **Node.js 22 ou ultérieur**, depuis la racine du dépôt :

```sh
npm run preview
```

Ouvrir l’adresse affichée par le serveur. L’aperçu web permet d’explorer le conducteur, les modèles et l’import. La sortie Blackmagic se teste avec l’application Mac.

## Architecture et développement

Le Studio web pilote le moteur de composition et le lecteur Electron hors écran. Les helpers utilisent Desktop Video, ATEM Switchers et AVFoundation. Le profil de la candidate se trouve dans `~/Library/Application Support/GraphX 2/`. GraphX V1 conserve son profil historique. La construction Mac nécessite les outils Apple, le SDK Switchers et le runtime Electron décrit dans le dossier architecture.

```sh
npm test
npm run build:engine
npm run build:atem
npm run build:avframes
(cd companion/companion-module-graphx-studio && npm ci && npm run package)
npm run release:macos
```

Le kit Apple Silicon et son fichier SHA-256 sont créés dans `release/`. Le numéro de candidate identifie le kit. Une nouvelle compilation locale seule peut être créée avec `npm run package`. [Architecture](docs/ARCHITECTURE.md) · [Avis de licences tierces](THIRD-PARTY-NOTICES.md)

## Source vidéo en direct

Dans le conducteur, **Ajouter → Source vidéo en direct** crée une couche vidéo. Dans l’inspecteur, **Entrée caméra** permet de choisir une caméra, une carte de capture ou un périphérique vidéo virtuel. **Fenêtre ou écran** ouvre le sélecteur de partage du navigateur. Vérifie l’image en aperçu, puis utilise **GO** et **OUT**. Garde l’onglet de capture du Studio ouvert dans Chrome ou Edge. La page OBS et le moteur se raccordent au même flux. Cette entrée transporte l’image seule. À la réouverture du projet, reconnecte la source dans son inspecteur.

**Sortie Programme de Resolve.** Pour recevoir le master Replay, il faut d’abord une sortie reconnue dans **Preferences → Video and Audio I/O → Monitor Device**. L’entrée graphX ci-dessus ne crée pas de périphérique dans Resolve. Un chemin possible sur Windows utilise **virtualSDI-FlowCaster** comme sortie de monitoring, son émission NDI, puis **NDI Webcam Input** comme entrée caméra de graphX. Le trajet complet avec Resolve Replay reste à valider en régie. [Sortie de monitoring FlowCaster](https://www.drastic.tv/support-59/supporttipstechnical/272-using-the-drastic-flowcaster-plugin-in-resolve) · [NDI Webcam Input](https://ndi.video/tools/webcam-input/)

<details>
<summary>Essai vidéo avec transparence</summary>

Dans la build d’essai vidéo, **Importer une vidéo** ajoute un habillage WebM au conducteur. Utilise un **WebM VP9 avec alpha**, en 1920 × 1080 maximum, jusqu’à 250 Mio et 30 minutes. La lecture est muette. Sur le PC de régie, utilise Chrome ou Edge pour l’aperçu.

La prévisualisation montre la première image. Après **GO**, le panneau sous **Programme** affiche la progression et le temps restant, avec **Pause / Reprendre**, **Repartir** et **OUT**. La vidéo se retire à la fin par défaut. L’option **Boucler jusqu’au OUT** se règle dans l’inspecteur. Un export `.graphx` inclut le fichier vidéo.

Pour convertir un master qui possède déjà un canal alpha avec FFmpeg :

```sh
ffmpeg -i habillage.mov -c:v libvpx-vp9 -pix_fmt yuva420p -crf 24 -b:v 0 -an habillage.webm
```

Vérifie la transparence en prévisualisation avant le GO. [WebM avec alpha dans Chromium](https://developer.chrome.com/blog/alpha-transparency-in-chrome-video)

</details>

## Documentation

- [GraphX 2.0 · état de développement et audit de la V1](docs/v2/DEVELOPMENT_STATUS.md)
- [Tournoi de baby-foot · projet prêt à ouvrir, score, chrono et touches Companion](docs/TOURNOI-BABY-FOOT.md)
- [Guide de premier essai](docs/PREMIER-ESSAI.md)
- [Scènes, modèles, CSV et sauvegardes](docs/LOTS-1-2.md)
- [Companion](docs/COMPANION.md) et [workflow Régie](docs/REGIE.md)
- [Sortie Thunderbolt ATEM](docs/ATEM-THUNDERBOLT.md)
