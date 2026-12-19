# Popcorn

Six duels d'affiches pour deviner le film de ce soir.

1. **Ce soir, on veut…** un bon film (noté 7/10 ou plus, ou plus de 5/10 quand les critères sont trop étroits) ou un nanar (les ratés célèbres).
2. **Par où on commence ?** Un film qu'on a aimé (recherche par titre), un ou deux styles, ou « Surprends-nous ».
3. **Six duels.** Chaque duel oppose deux films de votre coin de cinéma qui n'ont pas la même ambiance, affichée sur chaque carte : « plutôt sombre · tendu ou drôle · décalé ? ». Un compteur montre combien de films sont encore en course, et l'« ADN » de la soirée se remplit des traits que vous choisissez.
4. **Le pronostic.** Le dernier film en course, jamais montré pendant la partie, avec un score de compatibilité, ce qui colle à votre soirée, le film de votre parcours dont il est le plus proche, où le voir en France et la bande-annonce. « Déjà vu » ou « Pas convaincus » passent au suivant.

**Suggestions directes**, sans duels : à partir d'un film, la liste des films les plus proches sur la carte des goûts, avec leur % de proximité ; à partir d'un genre (ou sans point de départ), les films les mieux notés. Les listes varient les ambiances : un film trop proche d'un film déjà retenu recule. Chaque film a sa fiche (résumé, traits en commun, où le voir, bande-annonce), et un bouton permet d'affiner en six duels.

Filtres : époque, durée, films français, « Avec des enfants ».

**Sélection de la semaine** : chaque lundi, un thème et huit films à découvrir (« Le cinéma coréen », « Huis clos », « Westerns crépusculaires »…), la même pour tout le monde. Les films sont bien notés mais peu vus, jamais proposés deux fois, avec au plus trois films d'avant 1970 (sauf thème d'époque) ; la semaine de Noël et celle d'Halloween ont leur thème. Deux ans de sélections sont préparés d'avance par `scripts/build_weekly.py` dans `public/data/weekly.json` ; au-delà, elles recommencent depuis le début. On peut revenir aux semaines passées, pas aller aux suivantes.

**Palmarès** : les films primés année par année depuis 1960 (année de la cérémonie), filtrables par prix :

- **Oscars** : meilleur film, meilleur film international, meilleur film d'animation ;
- **César** : meilleur film, meilleur premier film, meilleur film étranger, meilleur film d'animation ;
- **Fantastique** : grand prix du festival de Gérardmer, et de celui d'Avoriaz qu'il a remplacé (1973-1993).
- **Science-fiction** : Saturn Award du meilleur film de science-fiction ;
- **Thriller** et **western** : ces genres n'ont pas de grand prix de référence. Popcorn montre le film le mieux noté de l'année d'après sa carte des goûts, rangé avec les cérémonies de l'année suivante. Il faut qu'il soit classé dans le genre par MovieLens et par TMDB, assez vu, et bien noté (7,2 pour le thriller, 6,9 pour le western) : les années sans film assez bon restent vides.

Pour chaque prix, le lauréat est suivi des films nommés (jusqu'à dix), du mieux au moins bien noté sur TMDB ; pour le thriller et le western, des dix films les mieux notés suivants. Gérardmer et Avoriaz n'ont que leur lauréat : Wikipédia ne liste pas les films en compétition. Le palmarès s'affiche par décennie. Chaque film a sa fiche (prix et nominations, résumé, où le voir) et un bouton « Des films dans le même esprit ». Les lauréats des prix sont lus dans les pages de palmarès de Wikipédia en français (`scripts/build_awards.py`), puis reliés à leur fiche TMDB grâce à Wikidata, ou par une recherche titre et année (toujours le cas des nommés : Wikimedia limite fortement le nombre de requêtes). Les nommés introuvables sur TMDB sont omis.

## L'algorithme

Les recommandations « films similaires » de TMDB se sont révélées trop approximatives. Popcorn s'appuie donc sur la recherche en recommandation :

- **Une carte des goûts** (filtrage collaboratif) : une décomposition en valeurs singulières (type PureSVD) des 32 millions de notes de [MovieLens 32M](https://grouplens.org/datasets/movielens/) place environ 6 000 films dans un espace à 24 dimensions. Deux films proches plaisent aux mêmes spectateurs. Le premier axe, qui mesure surtout l'adhésion générale, est retiré : la qualité est gérée à part, par la note.
- **Des duels plutôt que des notes** : l'élicitation par choix dans l'espace latent (Loepp, Hussein et Ziegler, [CHI 2014](https://interactivesystems.info/publications/choice-based-preference-elicitation-for-collaborative-filtering-recommender-systems)) demande moins d'effort que noter des films et satisfait davantage (Graus et Willemsen, RecSys 2015). Chaque choix déplace votre position sur la carte (mise à jour de type Bradley-Terry). Chaque duel est choisi pour couper en deux les films encore en course, à la manière du questionnaire par paires de Sepliarskaia et al. (RecSys 2018).
- **Des étiquettes lisibles** : le [Tag Genome](https://files.grouplens.org/datasets/tag-genome/) de MovieLens donne, pour chaque film, la pertinence de 103 traits (sombre, drôle, tendu…). Ils décrivent ce qui oppose les deux films d'un duel et expliquent le pronostic. Les films récents absents du Tag Genome héritent des traits de leurs voisins sur la carte.
- **Films récents et français** : MovieLens s'arrête en 2023 et compte peu de films français. Environ 2 300 films (sortis depuis 2023, ou français de toutes époques) sont ajoutés d'après leur fiche TMDB, par une méthode de démarrage à froid (Gantner et al., « Learning Attribute-to-Feature Mappings for Cold-Start Recommendations », ICDM 2010). Un modèle appris sur les films déjà placés prédit leur position et leurs traits à partir de leurs mots-clés, genres, réalisation, scénario, distribution, studios, pays, langue et époque. Chaque film est ensuite placé au milieu des vrais films dont il est le plus proche. Testée sur des films déjà placés, la position prédite est assez proche de la vraie (cosinus moyen 0,62, contre environ 0,05 au hasard), mais moins sûre qu'une position apprise de vraies notes. Leur note est déduite de la note TMDB, ramenée vers la moyenne quand il y a peu de votes. Les films recommandés par TMDB, testés aussi, dégradaient la prédiction.
- **Pas les films que tout le monde a vus** : les duels montrent des films connus, pour qu'on puisse les juger, mais le pronostic pénalise les énormes succès. Il donne aussi un léger avantage aux films récents.
- **Réglages** : époque (peu importe, depuis 2010, depuis 2020) et « Que des films français ».

Les données sont construites hors ligne dans `public/data/films.json` : `scripts/build_data.py` (MovieLens 32M et 25M), `scripts/tmdb_meta.py` (langue originale et durée), puis `scripts/tmdb_fetch.py` et `scripts/extend_catalog.py` (films récents et français, d'après TMDB). Ce fichier ne contient que des données dérivées (positions sur la carte, notes moyennes, traits résumés), pas les notes individuelles. 

MovieLens est réservé à un usage non commercial. Citation : F. Maxwell Harper et Joseph A. Konstan, « The MovieLens Datasets: History and Context », *ACM Transactions on Interactive Intelligent Systems* 5(4), 2015.

## Clé TMDB

Titres français, résumés, affiches et plateformes viennent de [TMDB](https://www.themoviedb.org). La clé est lue au build depuis la variable d'environnement `VITE_TMDB_KEY` :

- **En local** : copier `.env.example` en `.env.local` et y coller la clé.
- **En production** : secret `TMDB_KEY` du dépôt (Settings, Secrets and variables, Actions), injecté par le workflow de déploiement.

Sans clé au build, la page demande une clé à chaque appareil et la garde dans le navigateur.

Une clé fournie au build se retrouve dans le JavaScript publié : n'importe quel visiteur peut la lire. Pour une clé TMDB en lecture seule, c'est l'usage courant, mais à savoir.

## Développement

```sh
npm install
npm run dev
```

Reconstruire les données (après avoir téléchargé MovieLens 32M et 25M) :

```sh
python3 scripts/build_data.py ml-32m ml-25m public/data/films.json
VITE_TMDB_KEY=… python3 scripts/tmdb_meta.py public/data/films.json tmdb_cache.json
VITE_TMDB_KEY=… python3 scripts/tmdb_fetch.py public/data/films.json tmdb_full.jsonl
python3 scripts/extend_catalog.py public/data/films.json tmdb_full.jsonl   # --eval pour mesurer la précision
VITE_TMDB_KEY=… python3 scripts/build_weekly.py --dry   # nombre de films possibles par thème, puis sans --dry pour écrire weekly.json
VITE_TMDB_KEY=… python3 scripts/build_awards.py --cache=awards_cache   # palmarès, à relancer après chaque cérémonie
```

Déploiement : chaque push sur `main` construit le site et le publie sur GitHub Pages (Settings, Pages, Source : GitHub Actions).

Ce produit utilise l'API TMDB sans être approuvé ni certifié par TMDB.
