# Woodstick

A first-person browser sandbox set at the Woodstock festival in August 1969. Wander the hill among stick figures, hear the bands drift across the field and chat by the campfire.

A music-loving-opera-singer-by-degree-software-plumber-by-trade's hobby project, completely vibe-coded with Opus 5.5.

## What's there so far

- The festival hill near Bethel, laid out from historical sources ([docs/history.md](docs/history.md))
- A festival clock with dusk, night and dawn, fog, stars, campfires and stage lights
- Spatial audio: sound travels at its real speed, fades with distance and air, and reverberates over the field
- Stick-figure festivalgoers with daily routines, and bands that play Saturday night's lineup (as affectionate parodies)
- Conversations with campers, written in [Ink](https://www.inklestudios.com/ink/)

Firefox is the only browser it is tested in. Headphones recommended.

## Running it

Needs Node 23.6 or newer.

```bash
npm install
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

## How it came together

Each milestone has a tag, `tour/01-empty-world` to `tour/09-talking`, with a note on what to try:

```bash
git tag -l 'tour/*' -n9
```

## Modding

All content is data in `public/mods/<pack>/`: map, NPCs, schedules, dialogue, lineup and audio. The base game is just the pack `base`, loaded the same way as any mod. Extra packs load with `?mods=/mods/<pack>/`, and their entries override the base pack's by id.

## Docs

- [MVP plan](docs/mvp-plan.md): scope, architecture and milestones
- [History](docs/history.md): festival facts and their sources
- [Manual checks](docs/AUDIO-TESTS.md): listening and visual tests
- [Ideas](docs/ideas.md): what might come after the MVP

## Licence

Code: [MIT](LICENSE). Base content pack: [CC BY 4.0](public/mods/base/LICENSE). Audio files list their own licences in `audio/audio.yaml`.
