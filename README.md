# Popcorn

Six duels d'affiches pour deviner le film de ce soir. Les duels ne servent pas à choisir entre deux films : ce sont des questions. Le film révélé à la fin n'est jamais apparu pendant la partie.

1. **Ce soir, on veut…** un bon film (noté 7/10 ou plus sur TMDB, ou plus de 5/10 quand les critères sont trop étroits) ou un nanar (les ratés célèbres).
2. **Par où on commence ?** Un film qu'on a aimé (recherche par titre), un ou deux styles, ou « Surprends-nous ».
3. **Six duels-questions.** Deux films connus et très différents, servant de repères : « plutôt l'ambiance de celui-ci ou de celui-là ? ». Pas besoin de les avoir vus. Chaque réponse affine un profil sur six envies (rire, frisson, action, émotion, réflexion, évasion), plus l'époque, le français et l'animation. Le duel suivant est choisi pour départager au mieux les films encore en course.
4. **Le pronostic.** Le film qui colle le mieux, avec l'explication, où le voir en France et la bande-annonce. « Déjà vu » ou « Pas convaincus » passent au pronostic suivant.

Se joue ensemble, ou à deux avec des votes secrets : le pronostic cherche alors le meilleur compromis. Filtres de durée et « Avec des enfants ».

## Clé TMDB

Films, affiches et plateformes viennent de [TMDB](https://www.themoviedb.org). La clé est lue au build depuis la variable d'environnement `VITE_TMDB_KEY` :

- **En local** : copier `.env.example` en `.env.local` et y coller la clé.
- **En production** : secret `TMDB_KEY` du dépôt (Settings, Secrets and variables, Actions), injecté par le workflow de déploiement.

Sans clé au build, la page demande une clé à chaque appareil et la garde dans le navigateur.

Une clé fournie au build se retrouve dans le JavaScript publié : n'importe quel visiteur peut la lire. Pour une clé TMDB en lecture seule, c'est l'usage courant, mais à savoir.

## Développement

```sh
npm install
npm run dev
```

Déploiement : chaque push sur `main` construit le site et le publie sur GitHub Pages (Settings, Pages, Source : GitHub Actions).

Ce produit utilise l'API TMDB sans être approuvé ni certifié par TMDB.
