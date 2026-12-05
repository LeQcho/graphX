# Armement physique du mode Split

L’opérateur sélectionne le mode C, réserve le Key & Fill et une sortie vidéo propre sur deux groupes matériels distincts, puis connecte l’observateur ATEM. Sur un banc qualifié, **Armer le profil** vérifie les sorties, les DSK et la fiche de la régie. L’armement doit être renouvelé après un redémarrage, une perte de route, une observation périmée ou une reprise manuelle du Programme.

## Fiche locale de banc

Après les essais sur la chaîne cible, déposer la fiche JSON dans `qualification/atem.json` sous le dossier de données de GraphX 2. Déposer les captures référencées dans le même répertoire. Utiliser des fichiers ordinaires appartenant au compte du poste ou à son administrateur, avec écriture réservée au propriétaire. L’application relit les fichiers et leurs empreintes à l’armement. Elle recontrôle leur identité avant la commutation. Le poste crée son journal durable dans `atem-rehearsal`. Les sauvegardes de spectacle transportent le contenu du spectacle. La qualification et le journal restent attachés au poste.

| Champ JSON | Valeur relevée au banc |
|---|---|
| `schema`, `id`, `mode`, `graphxVersion` | Schéma 1, identifiant de la fiche, mode C et version exacte du logiciel |
| `driverVersion`, `switcherFirmware` | Pilote Desktop Video retourné par le SDK et firmware relevé sur le mélangeur par la régie. Vérifier de nouveau le firmware après une mise à jour. |
| `switcher`, `clipInput` | Patch du mélangeur et numéro de l’entrée de sortie propre. Le patch contient les champs indiqués dans la [procédure de répétition SDK](ATEM_REPETITION_SDK.md). |
| `graphics`, `clean` | Chaque objet contient les identifiants persistants réels `deviceId`, `groupId` et la cadence numérique `fps` de la sortie |
| `audio` | Objet `deviceId`, `delayMs`, `channelPair` correspondant à la route, la compensation et la paire mesurées. La paire 1 représente les canaux 1/2, la paire 2 les canaux 3/4. Les anciennes fiches utilisent 1. La capacité observée de la sortie doit couvrir la paire choisie. Une destination vide exige le silence du programme. Une destination embarquée se nomme `graphx:embedded`. |
| `approvedAt`, `approvedBy` | Date de validation ISO 8601, noms des deux validateurs dans `approvedBy.regie` et `approvedBy.son` |
| `captures[]` | Pour chaque enregistrement, nom local `file`, empreinte `sha256`, date ISO `recordedAt` et tableau `roles`. Les enregistrements réunis couvrent `program`, `key-fill`, `clean` et `audio`. |
| `budgets` | Entiers en millisecondes. `observationMaxMs` borne l’âge d’une observation ATEM, `presentationMaxMs` l’attente d’un acquittement Desktop Video, `cutMaxMs` la fenêtre d’émission, `marginMs` la marge de commutation mesurée et `holdMaxMs` la durée maximale de maintien. |
| `transitions.in`, `transitions.out` | Deux descriptions indépendantes. `kind: "direct"` valide un CUT à vue. `kind: "masked"` exige les champs décrits ci-dessous. |
| `autoReturn` (facultatif) | Pour valider le retour à la fin du clip, renseigner `enabled: true` et `capture` avec le nom d’un enregistrement de la fiche portant les rôles `program` et `auto-return`. Une fiche antérieure ou `enabled: false` conserve le retour manuel. |

Pour chaque sens masqué, renseigner l’empreinte `assetId` du master, les repères source `startMs`, `cutMs` et `endMs` (fin de fichier avec `null`), le `ptsMs` de la trame couvrant le CUT, son empreinte `frameHash` et les bornes opaques mesurées `opaqueFromMs` et `opaqueToMs`. Le moteur vérifie l’empreinte SHA-256 des pixels BGRA prémultipliés de la trame entièrement opaque. Mesurer la fenêtre sur le Programme enregistré, y compris les délais des deux routes. Le budget de maintien doit couvrir la commutation, sa confirmation et la marge. Consigner le montage, les versions et le résultat des essais dans la [feuille de banc](HARDWARE_VALIDATION.md).

## Départ, retour et incident

1. Sélectionner la playlist manuelle, le maintien en fin de clip et un clip sans boucle. Placer l’entrée du clip en Preview et préparer son point IN. Au départ, l’application attend le retour de présentation de la première image sur la sortie propre. Le son reste fermé pendant ce préarmement.
2. Déclencher manuellement l’entrée. Pour une transition masquée, l’application attend l’acquittement de la trame opaque sur la carte graphique. Le helper relit les bus et les deux DSK avant d’émettre au plus un CUT. La révélation attend le résultat du helper, l’observation distincte d’un changement du Programme et la marge étalonnée.
3. Sélectionner la destination de retour en Preview. Déclencher manuellement la sortie ou utiliser le retour de fin validé. L’application vérifie et utilise le Preview courant. Un changement du Programme depuis le pupitre désarme l’automatisation, y compris lorsque le SDK signale un aller-retour entre deux observations.
4. En cas d’issue incertaine, vérifier le Programme au pupitre. La régie conserve une image vidéo valide et maintient le stinger jusqu’à la limite mesurée. Reprendre la main sur le mélangeur, puis réconcilier le journal suivant la [procédure de répétition](ATEM_REPETITION_SDK.md). La désactivation explicite des sorties reste accessible.

## Retour à la fin du clip

Dans le profil de mode C, **Destination du retour ATEM** propose **Preview courant** (valeur par défaut), **Programme avant le clip** ou **Source prédéfinie**. Le second choix mémorise le Programme observé à l’entrée de ce clip. Le troisième lie le retour à l’identifiant d’une entrée, avec son nom fourni par le mélangeur. Saisir son numéro hors ligne ou la sélectionner dans la liste des entrées observées. Les réglages de destination sont locaux au poste. Un ancien profil ou une archive de spectacle restaurée démarre sur **Preview courant**.

Pour les deux destinations imposées, sélectionner la source attendue en Preview au pupitre. La régie affiche son identité et le motif du verrou. Si une autre source reste sélectionnée à la fin automatique, la dernière image est maintenue. Corriger le Preview puis demander un nouveau GO de sortie. Changer de Preview pendant le stinger avant émission du CUT annule aussi le retour imposé. Après émission, le helper vérifie le résultat du même CUT et applique la procédure de résultat incertain le cas échéant. Les trois politiques utilisent le même contrôle du Preview par le SDK.

Si le réalisateur place le clip sur Programme au pupitre en mode C, le tally protège aussi cette prise manuelle. À OUT, le lecteur garde la dernière image et coupe le son, y compris si le clip prévoit un retrait, une boucle ou un enchaînement. STOP et PANIC gardent l’image. Une perte de l’observateur conserve ce verrou. Reprendre le direct sur le même mélangeur et le même M/E pour libérer le lecteur, ou utiliser **Désactiver les sorties** pour demander leur arrêt immédiat. La préparation muette du suivant reste disponible.

Sur le banc, filmer le Programme depuis le départ manuel jusqu’à la dernière image et au retour. Sélectionner une nouvelle caméra en Preview pendant le clip. Vérifier la dernière image tenue, la couverture d’OUT, la destination du CUT et l’absence de second échange. Ajouter cette capture à la fiche avant les validations régie et son. Vérifier aussi la reprise au pupitre, la pause, la déconnexion ATEM avant la fin et la perte d’une garde DSK pendant le stinger de sortie.

Sur le poste, cocher le retour automatique dans le profil avant la réservation des sorties. Armer la fiche validée pour ce geste et déclencher l’entrée manuellement. La régie lie le retour à cette instance du clip et à sa session. Seule sa fin de lecture déclenche le retour, avec les mêmes vérifications de sortie, de couverture, de M/E et de Preview qu’un retour manuel. La régie consomme l’autorisation pour un seul essai. Une pause décidée par l’opérateur conserve la possibilité d’un retour manuel.

Lorsque le réalisateur reprend le Programme, que l’observateur se déconnecte ou qu’une garde tombe, la régie abandonne le retour en attente. Un reconnect, une réouverture de l’application ou la présence d’un clip déjà terminé ne relancent aucune commutation. Sur perte du décodeur avec exposition possible, la sortie propre garde sa dernière image et coupe le son. Vérifier le Programme et reprendre le direct au pupitre avant de libérer normalement cette sortie.

Les tests automatisés emploient des fixtures synthétiques. Le poste de développement a permis une observation du mélangeur en lecture seule. La qualification du mode Split physique attend la seconde sortie et les captures synchronisées de la chaîne cible. [Scénarios automatisés](../../tests/atem-qualified.test.cjs)
