<img src="public/logo.svg" alt="Woodstick logo" width="96" align="right">

# Woodstick

A first-person browser sandbox set at the Woodstock festival in August 1969. Wander the hill among stick figures, hear the bands drift across the field and chat by the campfire.

A music-loving-opera-singer-by-degree-software-plumber-by-trade's hobby project, completely vibe-coded with Opus 5.5.

## What's there so far

- The festival hill near Bethel, laid out from historical sources ([docs/history.md](docs/history.md))
- A festival clock with dusk, night and dawn, fog, stars, campfires and stage lights
- Spatial audio: sound travels at its real speed, fades with distance and air, and reverberates over the field
- Sound settings for headphones, stereo speakers and (experimental) surround; `/audio-test.html` checks a 5.1 or 7.1 setup
- Stick-figure festivalgoers with daily routines, and bands that play Saturday night's lineup (as affectionate parodies)
- Conversations with campers, written in [Ink](https://www.inklestudios.com/ink/)
- A first small quest: help Sunny find a lost harmonica
- Your game saves itself in the browser, so you can continue where you left off (each set of mods has its own save)

Firefox is the only browser it is tested in. Headphones recommended.

## Running it

Needs Node 26 or newer (`.nvmrc`).

```bash
npm ci
npm run dev
```

Open the address Vite prints, click to enter, and press `/` for all keys.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with debug keys |
| `npm run build` | Production build in `dist/` |
| `npm test` | Unit tests (Vitest) |
| `npm run validate` | Check all content against its schemas |
| `npm run check` | Types, lint, tests and validation |

## Cheats

Flying, fast walking, clock keys and the other development features are always on with `npm run dev`. In the live game, a cheat code typed in the pause menu (P) unlocks them. Press `/` for the keys.

## Deploying

The game is a static site. The `Dockerfile` builds it and serves it with nginx, and [Kamal](https://kamal-deploy.org) deploys it to https://woodstick.jannash.de (`config/deploy.yml`). Pushing to `main` runs the checks and then deploys (`.github/workflows/deploy.yml`). Other branches and pull requests run the checks and test the Docker image (`ci.yml`). It needs the repository secrets `SSH_PRIVATE_KEY` (the CI key shared with the_mainframe's action, not a personal deploy key) and `SSH_KNOWN_HOSTS`. After a successful deploy it moves the `currently-deployed` tag, so `git log currently-deployed` shows what is live.

You can also deploy by hand, which doesn't move the tag. Run `bundle install` once to get Kamal, and commit first, because Kamal builds from the last commit:

```bash
bundle exec kamal deploy
```

## How it came together

Each milestone has a tag, `tour/01-empty-world` to `tour/13-mods-and-credits`, with a note on what to try:

```bash
git tag -l 'tour/*' -n9
```

## Modding

All content is data in `public/mods/<pack>/`: map, NPCs, schedules, dialogue, lineup and audio. The base game is just the pack `base`, loaded the same way as any mod.

Load extra packs by adding `?mods=` to the URL. Several packs load at once when you separate them with commas:

```
http://localhost:5173/?mods=/mods/example-mod/,/mods/my-music/
```

Packs load in order: `base` first (and anything else in `public/mods/index.json`), then the `?mods=` packs from left to right. When two packs define an entry with the same id, the later one wins, so put the pack that should have the last word at the end. A pack can also change single fields of another pack's entry with `patches` in its `mod.yaml`. `npm run validate` checks the packs in `index.json` and the example mod; `npm run validate -- public/mods/my-mod/` checks yours.

[docs/MODDING.md](docs/MODDING.md) explains how to make a pack, using `public/mods/example-mod/`.

## Docs

- [MVP plan](docs/mvp-plan.md): scope, architecture and milestones
- [Modding](docs/MODDING.md): how to make your own pack
- [History](docs/history.md): festival facts and their sources
- [Manual checks](docs/AUDIO-TESTS.md): listening and visual tests
- [Ideas](docs/ideas.md): what might come after the MVP

## Licence

Code: [MIT](LICENSE). Base content pack: [CC BY 4.0](public/mods/base/LICENSE). Audio files list their own licences in `audio/audio.yaml`.
