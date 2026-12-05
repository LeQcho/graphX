# Modèles graphiques du Studio

Dans **Modèles graphiques**, rechercher un nom ou filtrer par catégorie. Sélectionner **Tableau de match** pour préparer en une opération un logo, un score, un chronomètre et un titre. Saisir les libellés, les valeurs et le thème, puis choisir **Ajouter au conducteur**. Le nouveau cue de scène et ses graphismes possèdent leurs propres identifiants.

Armer la scène et envoyer GO depuis le Studio. Pendant la diffusion, sélectionner le membre à corriger et employer la mise à jour en direct du Studio. Le chronomètre et les autres éléments de la scène conservent leurs instances. Le retrait de la scène libère ses couches ensemble.

Pour préparer une bibliothèque locale, sélectionner un graphique ou une scène et ouvrir **Enregistrer la sélection comme modèle**. Le pack conserve le thème et les ressources des membres. Les prises de sources vidéo en direct exigent le routage du poste et restent attachées au projet. **Exporter le modèle** produit un fichier `.gxtemplate` que l’on peut importer sur un autre poste. Chaque ajout au conducteur crée une copie indépendante.

Le Studio accepte également des séries de 1 à 250 cues au format CSV ou sous forme de tableau JSON. Les noms `titre`, `nom` et `title` identifient le texte principal. Les champs `type`, `subtitle`, `scoreHome`, `scoreAway`, `timerSeconds`, `stopwatchSeconds`, `layer`, `group` et `skip` servent aux séries typées. Le Studio vérifie toutes les lignes avant l’ajout au conducteur.

Les essais vérifient la copie des ressources, le transport des thèmes et les identifiants de scène. Le test Electron ajoute le modèle depuis l’interface et vérifie les pixels de chaque région après correction du titre. [Tests du catalogue](../../tests/graphic-templates.test.cjs) · [Test de rendu](../../tests/studio-templates.cjs)
