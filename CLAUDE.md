# Woodstick

A first-person browser sandbox set at the Woodstock festival in 1969, with stick figures, atmospheric lighting and spatial audio. It's a hobby project.

**Read `docs/mvp-plan.md` first.** It is the source of truth for scope, architecture and milestones (M0–M12), and each milestone has acceptance criteria. Anything not in the plan is out of scope for the MVP. Ask before adding it, and record decisions in the plan's §0.

## Stack
TypeScript (strict), Vite, Three.js, native Web Audio, `postprocessing`, Zod, YAML, `inkjs`, Vitest. Don't add other libraries without asking.

## Architecture rules
- **`src/sim/` is pure.** No imports from `three`, Web Audio or the DOM (a lint rule enforces this). It must run headless in Node, because it becomes the multiplayer server later.
- The sim ticks at a fixed 30 Hz. Rendering and audio interpolate between sim snapshots and only read sim state; they never write it.
- All player input becomes `Command`s sent through a `CommandSink`. Only the sim changes state.
- Use the seeded RNG; never `Math.random()` in the sim.
- The festival clock accumulates `scale × dt`, and the scale can change at any time (0 up to fast-forward). Music and animation tempo use real time, not festival time.

## Content and mods
- **All content is data** under `public/mods/<pack>/`. The base game is the pack `base` ("mod zero"), loaded through the same pipeline as mods. Don't hard-code NPCs, dialogue, quests, lineup, map or audio in TypeScript.
- Each content type has a Zod schema in `src/content/schemas/`. Error messages must name the file and the field path. `npm run validate` must pass.
- **Ink dialogue only reads game state**, through `EXTERNAL` functions. It changes state only through tags (`# quest: start x`, `# give: item`, `# flag: f`).
- Conditions use the structured grammar in `sim/conditions.ts`, not string expressions.
- Band names are affectionate parodies and live only in `names.yaml`. Real place names (Bethel, White Lake) are fine.
- Every audio file needs a licence and attribution entry in its pack's `audio/audio.yaml`.

## Audio
- Distance gain and air absorption are our own pure functions in `audio/distance.ts`. The `PannerNode` handles direction only (`rolloffFactor: 0`).
- Smooth parameter changes with `setTargetAtTime`. Never set `.value` per frame.
- Positional sources must be mono, and assets are loudness-normalised per category.

## Rendering
- Keep the number of lights constant, because Three.js recompiles shaders when it changes. Toggle intensity instead of adding or removing lights.
- Draw stick figures with `InstancedMesh`. Don't create a mesh per figure.

## History
Aim for historical accuracy. Check festival facts against sources before building location-specific content, and record them in `docs/history.md`. Mark details that come only from films or memoirs as unverified.

## Testing
Unit-test the sim, clock, quests, conditions, content validation and audio maths with Vitest. Listening and visual checks are manual (`docs/AUDIO-TESTS.md`): say which ones the owner needs to run.
