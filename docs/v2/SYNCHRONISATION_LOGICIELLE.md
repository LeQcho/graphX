# Synchronisation du lecteur vidéo

Le scénario 14 mesure le décalage entre un flash et un clic dans le lecteur GraphX. Le banc logiciel reçoit l’image Programme composée par Electron et le PCM du bus Programme juste avant son envoi au pilote. La mesure physique du signal de régie demande de raccorder les sorties vidéo et audio retenues au même enregistreur. [Feuille de banc, scénario 14](HARDWARE_VALIDATION.md)

## Deux lectures de trente minutes

Le 5 décembre 2026, sur macOS 27.2.1 arm64 et Electron 45.1.0, les deux lectures ont livré **122 flashs et 122 clics sur 122 attendus**. Les premiers repères sont placés à la seconde 1, les derniers à la seconde 1 799. L’horodatage source est contrôlé sur les deux fichiers encodés. Les deux passes utilisent le bus virtuel 48 kHz, la paire 1/2, le gain unitaire, les fondus à zéro et un délai à zéro après l’étalonnage.

| Source vers bus 48 kHz | Audio moins vidéo, moyenne | Minimum à maximum | Pente estimée (erreur standard) | Résolution empirique médiane / P95 |
|---|---:|---:|---:|---:|
| 48 kHz | +5,6 ms | −16,4 à +21,9 ms | +15,4 ms/h (8,5) | 22,6 / 55,6 ms |
| 44,1 kHz | +2,9 ms | −17,4 à +22,3 ms | −2,6 ms/h (10,0) | 24,4 / 56,4 ms |

Chaque lecture a produit 89 999 paquets PCM de 20 ms. Les étalonnages ont retrouvé respectivement 109,5 et 87,0 ms sur les 100 ms ajoutées. Sur ces fichiers, le plus grand écart absolu mesuré atteint 22,3 ms, soit 1,12 image de la mire à 50 images/s. La résolution empirique maximale d’un repère atteint 73,7 ms à 48 kHz et 56,9 ms après rééchantillonnage. La latence et la dérive au connecteur de sortie restent à estimer sur capture externe. [Trace de 30 min à 48 kHz](preuves/synchronisation-48k-v2.json) · [Trace de 30 min à 44,1 kHz](preuves/synchronisation-44k1-v2.json)

Les longs essais tournaient sur les sources de développement pendant la campagne d’endurance. Le premier avait chargé le lecteur avant l’ajout de la préparation suivante, du choix de paire et des fondus par clip. Le second a démarré pendant l’intégration de ces évolutions. Le contrôle ci-dessous identifie séparément les modules exacts de la candidate finale.

## Contrôle du paquet macOS final

Le moteur et les ressources web de `GraphX-2.0.0-rc.1.app` ont servi deux mires d’une minute sur macOS 27.2.1 arm64. L’instrument utilise le runtime de développement Electron 45.1.0, de même version que le framework du paquet. Les empreintes SHA-256 des huit fichiers chargés concordent avec celles des ressources du paquet et du commit `1cd9d70`. Le délai de la route et les deux fondus valaient zéro.

| Source vers bus 48 kHz | Repères observés | Audio moins vidéo, moyenne | Minimum à maximum | Résolution empirique médiane |
|---|---:|---:|---:|---:|
| 48 kHz | 13 sur 13 | −0,6 ms | −3,3 à +1,3 ms | 20,7 ms |
| 44,1 kHz | 13 sur 13 | +8,1 ms | +2,4 à +13,7 ms | 54,1 ms |

Les mesures d’une minute vérifient le raccord des modules livrés. Les lectures de trente minutes servent à estimer l’évolution temporelle du décalage. [Traces du paquet final et empreintes des modules](preuves/synchronisation-paquet-v2.json)

## Mire et points de mesure

Le test génère un MP4 AVC de 64 × 36 pixels à 50 images/s et une piste AAC mono. À la première seconde, toutes les 30 secondes ensuite, puis une seconde avant la fin, le centre passe au blanc pour cinq images et un son de 1 kHz démarre pour 40 ms. Les transitions tombent sur un numéro entier d’image et d’échantillon. FFmpeg redécode le fichier produit et mesure l’instant du premier blanc et du premier échantillon dépassant 5 % de la pleine échelle. Le test vérifie chaque repère, puis soustrait cet écart source à la mesure du lecteur.

Le lecteur passe par les commandes CUE et TAKE, la sortie vidéo 1920 × 1080 et le mélangeur stéréo à 48 kHz. Un collecteur reçoit le PCM embarqué dans le processus principal d’Electron. La recette travaille dans une fenêtre hors écran et un contexte audio silencieux. Elle termine la route embarquée sur un collecteur en mémoire.

L’horloge monotone du processus principal date la première peinture dont le pixel central est blanc, puis l’arrivée du paquet PCM contenant l’attaque du clic. Un paquet représente 960 échantillons par canal, soit 20 ms. La position du premier échantillon dans le paquet permet de remonter depuis sa fin jusqu’à l’attaque. Une différence positive indique que le clic arrive après le flash à ces deux points d’observation.

## Résolution et dérive

Le rapport conserve pour chaque repère l’intervalle depuis la peinture précédente, l’écart des paquets voisins à la cadence de 20 ms, un aller-retour IPC contemporain, le temps de lecture du pixel, un quantum Web Audio de 128 échantillons et le pas du PCM. Leur somme décrit la résolution empirique de l’observation sur cet hôte. Cette estimation est indicative. La calibration de la chaîne physique nécessite une capture synchrone et une mesure des retards fixes depuis les pilotes.

Avant chaque lecture intégrale, six lectures courtes alternent un retard logiciel de 0 et 100 ms. La différence des médianes vérifie le sens et l’échelle de l’instrument. La tolérance de cet étalonnage vaut 1,5 fois la résolution médiane des six mesures, avec un plancher de 25 ms. Elle doit rester inférieure à l’écart injecté. La pente de la régression du décalage sur le temps du média s’exprime en ms/h. L’erreur standard de cette pente décrit la dispersion dans la série mesurée. Les fichiers contiennent aussi les intervalles interpeintures et interpaquets sur toute la lecture, les quantiles de la boucle d’événements et les deux horodatages par repère. Chaque flash et chaque clic doivent être observés exactement une fois. Le nombre de paquets inclut le démarrage et le retrait du bus. Le décompte de pertes PCM à l’intérieur des longues plages de silence demande un compteur de séquence à la sortie mesurée.

## Reproduire sur macOS

Depuis la racine du dépôt, disposer du runtime de développement dans `build/electron/` et de FFmpeg avec les encodeurs AVC et AAC. La variable `GRAPHX_FFMPEG` accepte le chemin d’un binaire existant. Chaque commande dure environ trente minutes, auxquelles s’ajoutent la synthèse, le contrôle du master et l’étalonnage.

```sh
GRAPHX_SYNC_HZ=48000 GRAPHX_SYNC_REPORT=/tmp/graphx-sync-48k.json \
  build/electron/Electron.app/Contents/MacOS/Electron tests/playout-sync-electron.cjs
GRAPHX_SYNC_HZ=44100 GRAPHX_SYNC_REPORT=/tmp/graphx-sync-44k1.json \
  build/electron/Electron.app/Contents/MacOS/Electron tests/playout-sync-electron.cjs
```

Pour charger les ressources d’une distribution macOS, régler `GRAPHX_SYNC_APPDIR` sur son dossier `Contents/Resources/app`. Le rapport relève les empreintes des modules chargés. Le contrôle court accepte `GRAPHX_SYNC_SECONDS=12 GRAPHX_SYNC_PERIOD=3`. La recette crée un profil temporaire distinct et le retire à la fin. Elle signale un échec si un flash ou un clic manque, si un repère correspond à une autre date ou si le délai injecté sort de la tolérance d’étalonnage. L’acceptation d’une latence physique relève du profil et des seuils convenus en régie. [Script de la recette](../../tests/playout-sync-electron.cjs)
