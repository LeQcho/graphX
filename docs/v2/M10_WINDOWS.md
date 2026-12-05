# GraphX 2.0.0-rc.1 pour Windows x64

Le kit Windows contient le lanceur WinForms, le runtime Windows de Node.js 22.23.4, la page Companion XL, le module GraphX 2.0.0 et le tournoi de démonstration. La fenêtre **GraphX 2 · Moteur Windows** démarre le serveur et ouvre le Studio dans le navigateur par défaut. **Fichiers du tournoi** donne accès aux exemples et aux fichiers Companion. Le moteur Windows sert les graphiques et la page OBS. Le GO du lecteur indépendant requiert le décodeur de l’application macOS.

Le kit ZIP fait 33 295 297 octets. Après transfert, vérifier son empreinte avec `Get-FileHash .\GraphX-2.0.0-rc.1-Windows-x64.zip -Algorithm SHA256` dans PowerShell, puis extraire le kit et ouvrir le lanceur.

| Fichier | SHA-256 |
| --- | --- |
| `GraphX-2.0.0-rc.1-Windows-x64.zip` | `f8a572d69743494bd3fc9aacc290f13c9265a6679a82752f0eddf82f4c1396da` |
| `GraphX-2.0.0-rc.1-Windows-x64.exe` | `206331f28ff8725543d848507fa61d57a3b9c7a973295de8ffe12ab48ed1f458` |

## Reprise d’un tournoi

Le lanceur réserve `%LOCALAPPDATA%\GraphX 2\Studio` à son profil. La V1 conserve son tournoi dans `%LOCALAPPDATA%\graphX\Studio`. Fermer la V1 après avoir exporté le projet `.graphx`, démarrer le moteur V2, puis choisir **Projet → Ouvrir un projet** dans le Studio. Un premier démarrage sur profil vierge charge les six éléments du tournoi de démonstration. Pour transférer l’ensemble des graphismes, des vidéos et du conducteur V2, utiliser l’archive de spectacle. [Procédure d’archive](ARCHIVE_SPECTACLE.md)

## Construction et vérification

Le compilateur Roslyn du SDK Microsoft .NET 8.0.428 pour macOS ARM64 a produit une application WinForms ciblant .NET Framework 4.8 x64. Le SDK et le paquet de références Microsoft `Microsoft.NETFramework.ReferenceAssemblies.net48` 1.0.3 ont été vérifiés par SHA-512. Le ZIP Windows x64 de Node 22.23.4 a été vérifié avec son SHA-256 officiel. [Manifeste Microsoft](https://builds.dotnet.microsoft.com/dotnet/release-metadata/8.0/releases.json) · [Catalogue NuGet](https://api.nuget.org/v3/catalog0/data/2022.08.19.22.04.09/microsoft.netframework.referenceassemblies.net48.1.0.3.json) · [Empreintes Node.js](https://nodejs.org/dist/v22.23.4/SHASUMS256.txt)

| Contrôle | Résultat observé |
| --- | --- |
| Exécutable Windows | En-tête PE32+ AMD64, sous-système Windows GUI, métadonnées CLR v4.0.30319, version d’assembly 2.0.0.0, référence à `System.Windows.Forms`, ressources d’icône et de version présentes. Candidate fournie sans signature Authenticode. |
| Ressource embarquée | L’inspecteur .NET a extrait le ZIP intégré à l’assembly et contrôlé son nom, calculé à partir du SHA-256. Chaque fichier extrait correspond à sa source. `node.exe` est lui-même un binaire PE32+ AMD64. Sa licence est incluse. |
| Reproductibilité | Deux compilations dans des dossiers distincts ont reproduit les 77 fichiers embarqués, l’EXE et le ZIP à l’octet près. |
| Démarrage du moteur extrait | `app/windows-host.cjs` a servi le Studio avec Node 22.23.4 sur macOS ARM64. Le tournoi démarre hors antenne. Une fermeture sur EOF puis une relance retrouvent le projet modifié et le conducteur désarmé. |
| Actions du tournoi | La connexion au module Companion a joué la scène Match, vérifié le retour, ajouté un but au tableau et retiré la scène. L’hôte a signalé `READY`, `LIVE`, puis `IDLE`. Un export `.graphx` du tournoi a été réimporté et relu après redémarrage. |
| Arrivée de l’opérateur | Chromium sous macOS a suivi les liens du Studio servi par le moteur Windows vers le lecteur, le conducteur et la régie. Le lecteur signale l’absence de décodeur et conserve le GO vidéo verrouillé. |

Le [rapport du paquet PE](preuves/paquet-windows-v2.json) contient le SHA-256 de l’exécutable, celui du ZIP de distribution, les empreintes des fichiers réellement extraits et la trace du contrôle. La [recette du poste opérateur](preuves/recette-poste-v2.json) détaille les liens et commandes vérifiés dans Electron.

### Reproduire sur macOS

Construire le module Companion avec `npm ci` puis `npm run package` dans `companion/companion-module-graphx-studio`. Fournir un SDK Microsoft extrait, les assemblies de référence dans le sous-dossier `build/.NETFramework/v4.8` du paquet NuGet et le ZIP officiel Windows de Node. Depuis la racine du dépôt, choisir un dossier de livraison neuf.

```sh
python3 scripts/cross-package-windows.py \
  --dotnet /chemin/dotnet-sdk/dotnet \
  --framework /chemin/references/build/.NETFramework/v4.8 \
  --node-zip /chemin/node-v22.23.4-win-x64.zip \
  --test-node /chemin/node-macos-22/bin/node \
  --output /chemin/livraison/GraphX-2.0.0-rc.1-Windows-x64
```

La commande assemble la liste de fichiers de `package-windows.ps1`, compile le lanceur, lit la ressource PE avec `System.Reflection.Metadata`, vérifie ses fichiers, exerce le moteur extrait, puis écrit le kit et ses empreintes. Le rapport JSON complet est fourni sur la sortie standard. [Construction croisée](../../scripts/cross-package-windows.py) · [Inspecteur .NET](../../scripts/windows/InspectPayload.cs)

### Qualification native en attente

Sur un poste Windows x64 avec .NET Framework 4.8, ouvrir la candidate hors antenne, vérifier les boutons **Ouvrir le Studio** et **Fichiers du tournoi**, le retour au premier plan sur second lancement et la confirmation de fermeture pendant le match. La capture par OBS, l’ouverture du navigateur par défaut et le rendu Windows doivent encore être observés sur ce poste. Le script historique `scripts/package-windows.ps1` permet aussi une construction locale sur Windows x64.
