# Coupe franche ATEM sur banc isolé

La fenêtre de régie peut observer le mélangeur via le SDK en lecture seule. La commande de coupe franche de répétition utilise un exécutable distinct sur macOS. Le mode Split utilise aussi ce helper après qualification réelle et armement manuel de la régie. La mise en service d’un CUT masqué nécessite une capture synchronisée de l’opacité réellement présentée, de la commutation et de la sortie clip. [Armement du mode Split](QUALIFICATION_ATEM.md)

## Préparer le profil

Compiler les helpers avec `sh scripts/build-atem.sh` sur un Mac équipé du SDK ATEM Switchers. `node scripts/check-atem-cut.cjs` exerce le prédicat de garde dans le binaire avec des observations synthétiques. Le test utilise exclusivement `--check-guards`. [Résultats des 25 configurations](preuves/atem-cut-conditions-v2.json)

Sur une chaîne dédiée à la répétition, relever le modèle, l’identifiant matériel, l’adresse IPv4 effective et le M/E. Le profil de répétition identifie deux DSK distincts par numéro (à partir de 1) et par sources Fill/Key. Relever sur le DSK GraphX la prémultiplication, l’inversion et les niveaux de clip/gain retournés par le SDK. Le DSK GraphX doit être ON AIR, sans masque. Le DSK Replay peut être ON AIR. Un TIE ou une transition engagée sur un DSK du mélangeur bloque la commande.

Champs du fichier JSON de patch :

```text
address, uniqueId, model, me
graphxDSK { number, fill, key, preMultiplied, clip, gain, inverse }
replayDSK { number, fill, key }
```

Le réalisateur choisit le Programme et le Preview, puis prépare une intention JSON contenant `transactionId` unique, `expectedProgram`, `expectedPreview` et `expiresAtMs`, échéance Unix en millisecondes située dans les cinq prochaines secondes. Une source noire (ID zéro) est exclue de cet essai. Utiliser le même dossier de journal persistant pour les essais successifs sur le poste. L’invocation suivante est réservée au banc prêt pour une commutation réelle.

```sh
node scripts/atem-rehearsal-cut.cjs --bench-cut PATCH.json DOSSIER_PERSISTANT INTENTION.json
```

Le helper vérifie l’identité effective, les sources et réglages DSK, l’état FTB, la prévisualisation de transition, la sélection BKGD seule et les deux bus depuis le SDK. Une réservation unique sur disque précède la vérification finale. Une commande acceptée appelle une seule fois `PerformCut`. La réponse `confirmed` exige l’inversion attendue des deux bus et la conservation de l’état DSK. Il subsiste un intervalle entre la lecture des gardes et l’action physique, pendant lequel le réalisateur peut reprendre la main. Le retour des bus décrit leur état dans le SDK. La qualification de l’image diffusée exige la capture au mélangeur. [Référence SDK, contrôle du M/E](https://documents.blackmagicdesign.com/DeveloperManuals/ATEMSDKManual.pdf#page=109)

Le dossier `atem-rehearsal` garde un reçu durable par intention. Une réponse ambiguë, une panne après réservation ou un arrêt du helper laisse l’interdiction `pending.json` en place. Au pupitre, vérifier le Program, le Preview et les DSK et, hors antenne, archiver le dossier de l’incident. Ne lever l’interdiction qu’après cette réconciliation. Pour réarmer, conserver les reçus de transaction et déplacer le seul `pending.json` dans le dossier d’incident après arrêt de tous les processus de banc. Un redémarrage ou une relance de l’intention initiale ne réémet pas la coupe. [Tests du journal et des reprises](../../tests/atem-cut.test.cjs)
