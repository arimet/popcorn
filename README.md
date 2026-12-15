# Popcorn

Six duels d'affiches, de film en film, pour deviner le film de ce soir.

1. **Ce soir, on veut…** un bon film (noté 7/10 ou plus sur TMDB, ou plus de 5/10 quand les critères sont trop étroits) ou un nanar (les ratés célèbres).
2. **Par où on commence ?** Un film qu'on a aimé (recherche par titre), un ou deux styles, ou « Surprends-nous ».
3. **Six duels qui s'enchaînent.** Après chaque choix, les deux films suivants sont recommandés par TMDB à partir du film choisi, dans deux directions différentes (genres, époque). « Ni l'un ni l'autre » propose autre chose dans la même lignée.
4. **Le pronostic.** Le film le plus recommandé à partir de tout le parcours, en écartant ce qui ressemble aux films perdants, et jamais montré pendant la partie. À recommandation égale, un film moins vu passe devant un énorme succès (et l'inverse pour les nanars). L'écran final montre le parcours, les films qui mènent au pronostic, où le voir en France et la bande-annonce. « Déjà vu » ou « Pas convaincus » passent au pronostic suivant.

Filtres de durée et « Avec des enfants ».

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
