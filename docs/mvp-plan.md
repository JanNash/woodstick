# Woodstick: MVP Implementation Plan

Status: draft for review · Scope: a tiny, playable vertical slice · Stack: TypeScript, Vite, Three.js, native Web Audio

The MVP should prove one thing: **standing on a hillside at dusk, with a distant band and a nearby campfire guitar, it feels like being there.** Spatial audio and atmosphere carry that feeling, so they get the most attention. Everything else stays as small as possible.

---

## 0. Owner decisions (2026-12-19)

1. **Hobby project, for now.** CC-BY-NC freesound files are allowed (`allow_nc: true` in the base pack), but the validator still tags them, so a later commercial build can list and replace them with one command. Parody names stay in data files, so they're easy to change.
2. **Dialogue format: Ink** (§5).
3. **Time scale is variable at runtime, from 0 (paused) through 1× (real time) up to fast-forward.** Trip sequences may change it later. In multiplayer the server sets it. The clock design for this is in M3 and §9.
4. **Start Saturday 19:00 (config).** A later feature may let the player walk to the festival grounds (Yasgur's farm, Town of Bethel, NY) from the nearby hamlet of White Lake. Real place names are fine, so they live in map data, not in `names.yaml`. The MVP map format must not block a larger world made of several areas (M2, §9).
5. **No surround hardware locally; a friend has some.** Surround stays experimental. M10 adds a standalone audio test page and copyable diagnostics, so the friend can run the test without a dev setup.

---

## 1. Stack and project structure

### Stack

| Concern | Choice | Why |
|---|---|---|
| Language/build | TypeScript (strict), Vite | Decided. Fast HMR, static output. |
| Rendering | Three.js (WebGLRenderer) | Decided. Mature, broad browser support. WebGPU isn't needed. |
| Post-processing | `postprocessing` (pmndrs) | Merges effects into few passes. Its bloom, tone mapping and vignette are cheaper than three's `EffectComposer` + `UnrealBloomPass`. Clear payoff. |
| Audio | Native Web Audio API | See §3. No Resonance/Omnitone. |
| Content validation | Zod 4 | Schemas give TS types (`z.infer`) and JSON Schema (`z.toJSONSchema`) for editor autocompletion in YAML. |
| Content format | YAML (`yaml` package) + Ink (`inkjs`, full build incl. compiler) | Human-editable. Ink compiles in the browser, so mods can ship raw `.ink` files. |
| UI | Plain DOM + CSS | Five screens don't need a framework. |
| Tests | Vitest (unit), Playwright (one smoke test) | |
| Not used | ECS library, physics engine, state library | The world is tiny. A typed entity store, 2D circle collision and a heightmap are enough. |

### Folder layout

```
woodstick/
  index.html
  vite.config.ts  tsconfig.json  package.json
  public/
    mods/
      index.json                 # ordered list of enabled packs; base is always first
      base/                      # "mod zero": the whole base game is a content pack
        mod.yaml                 # manifest
        config.yaml              # clock start, time scale, sim rate
        map.yaml                 # terrain params, props, tents, campfires, stage, item spawns
        npcs/*.yaml              # one file per NPC (or a list per file)
        dialogue/*.ink           # one conversation file per NPC
        quests/*.yaml
        lineup.yaml              # acts, parody names, set times, audio ids
        names.yaml               # parody name table (single place to rename)
        audio/
          audio.yaml             # audio manifest incl. licence + attribution
          stage/  guitar/  chatter/  ambience/  sfx/  ir/
      example-mod/               # proves override + addition (M11)
  src/
    main.ts
    app/        boot.ts, startScreen.ts, settingsMenu.ts, debugOverlay.ts, errorOverlay.ts
    core/       loop.ts (fixed timestep), rng.ts (seeded), events.ts, math.ts, config.ts
    sim/        # NO imports from three, Web Audio or DOM. Runs headless in Node.
      world.ts          entity store, components, snapshot()
      commands.ts       Command types, CommandSink interface (LocalSink now, NetSink later)
      clock.ts          festival clock
      systems/          movement.ts, collision.ts, npcSchedule.ts, npcBehaviour.ts,
                        interaction.ts, quests.ts, inventory.ts, stage.ts
      conditions.ts     shared condition evaluator (quests, spawns, schedules, dialogue)
    content/
      schemas/*.ts      Zod schemas, one per content type
      loader.ts         fetch packs, parse, validate, merge (override rules)
      inkCompiler.ts
    dialogue/   inkRunner.ts (externals, tag→command mapping), dialogueUi.ts
    render/     renderer.ts, terrain.ts, props.ts, sky.ts, lighting.ts, fog.ts, postfx.ts,
                stage.ts, campfire.ts, stars.ts,
                figures/ skeleton.ts, poses.ts, ik.ts, figureRenderer.ts (instanced), lod.ts
    audio/      engine.ts, assets.ts, buses.ts, source.ts (per-source chain),
                spatializers/ hrtf.ts, stereo.ts, vbap.ts,
                distance.ts (pure math), ambience.ts, reverb.ts, focus.ts (ducking)
    input/      keyboardMouse.ts → produces Commands
    net/        README.md only (interfaces live in sim/commands.ts)
  tools/        validate-content.ts, encode-audio.ts, gen-json-schemas.ts, credits.ts
  tests/        unit tests mirroring src/
  docs/         mvp-plan.md, MODDING.md (M11), AUDIO-TESTS.md (manual protocol)
```

### Architectural rules (multiplayer-readiness)

1. **`sim/` is pure.** It holds all authoritative state: entities, transforms, NPC state, quest state, inventory, flags and the clock. It has no rendering, audio or DOM imports, and a lint rule (`no-restricted-imports`) enforces this.
2. **Fixed timestep.** The sim ticks at 30 Hz with an accumulator. Render and audio run per animation frame and interpolate between the last two sim snapshots.
3. **Input is commands.** `{type:'move', dir, sprint, yaw, pitch}`, `{type:'interact', target}`, `{type:'dialogueChoice', idx}` and so on go to `CommandSink.push()`. The sim is the only thing that mutates state. Mouse look updates the camera immediately for responsiveness, and its yaw/pitch ride along in the next move command.
4. **Presentation reads, never writes.** Renderer and audio subscribe to `sim.view` (read-only) and to sim events (`actStarted`, `questUpdated`, `itemPicked`…).
5. **Determinism where cheap.** Seeded RNG per entity, and NPC schedules computed from the clock and data. Later, the server then only needs to sync the clock and deviations, not every NPC step.

---

## 2. Milestones (build order)

Each milestone fits one focused session and ends in something you can run. Acceptance criteria (AC) are checks you can perform.

### M0: Scaffold, loop, start screen
- Vite + TS strict, ESLint (with the `sim/` import ban), Vitest, folder skeleton.
- `core/loop.ts`: fixed 30 Hz sim, variable render, interpolation alpha, spiral-of-death clamp.
- Start screen: "Click to enter". The click creates/resumes the `AudioContext` and requests pointer lock. Esc releases the lock and shows a pause menu, and clicking resumes.
- **AC:** `npm run dev` shows the start screen. After a click, `audioContext.state === 'running'` and pointer lock is active. Unit test: 1 s of simulated frames at 20/60/144 fps produces exactly 30 ticks (±1).

### M1: Content pipeline and mod loader ("mod zero")
- Zod schemas for `mod.yaml`, `config.yaml`, `map.yaml`, NPC, quest, lineup, names and audio manifest. Generate JSON Schemas into `public/mods/_schemas/` and add `# yaml-language-server: $schema=…` headers.
- Loader: read `mods/index.json`, fetch each pack's manifest and files, validate, merge (§5.5). Compile Ink with `inkjs` and collect compiler errors.
- Error overlay: lists every problem as `pack/file: path.to.field: message` (Ink errors with line numbers) instead of crashing.
- `tools/validate-content.ts`, run via `npm run validate`, uses the same code in Node.
- **AC:** A typo such as `postion:` in `npcs/sunny.yaml` shows `base/npcs/sunny.yaml: position: Required` in the browser and in `npm run validate` (exit code 1). A broken Ink choice shows the file and line. Unit tests cover the merge/override rules.

### M2: Walkable world
- **World-ready map format:** `map.yaml` describes a *region* (`id`, origin in world metres, bounds, terrain tiles, props). The MVP has one region, `festival_hill`. The planned walk-in from White Lake adds more regions plus a road between them, and tile streaming. Coordinates are metres in one world frame. The real distances are a few km, which float32 handles without visible jitter, but add origin rebasing if precision artefacts appear.
- Heightmap terrain from `map.yaml` (a plane with displaced vertices: a slope facing the stage plus low noise, and vertex colours for grass and mud). Stage block, speaker towers, tents and campfire stones are simple primitives placed from `map.yaml`.
- First-person controller in `sim/systems/movement.ts`: WASD, Shift to sprint, ground height from heightmap sampling, 2D circle-vs-circle/AABB collision against props, map bounds. No jumping.
- **AC:** You can walk the area and can't pass through tents, the stage or fires. Walk speed is about 1.4 m/s and sprint about 3.5 m/s, checked with the debug HUD. Moving 10 s at walking speed in the unit test covers 14 m ± 0.1. Placing an extra tent in `map.yaml` shows it after a reload, with no code changes.

### M3: Festival clock and day/night
- `sim/clock.ts`: festival time **accumulates** `scale × dt` each tick, so the scale can change at any moment (0 = paused, 1 = real time, up to 3600× for debugging) without a jump. Every scale change emits a `clockAnchor {festivalTime, simTime, scale}` event, which is also the unit the server will broadcast later (§9). The clock exposes `setScale(value, rampSeconds)` so trip sequences can ease time faster or slower instead of snapping. Default scale is 24× (in config), and the settings menu has a slider including "real time".
- Everything time-based reads festival time from the clock: sun, schedules, lineup. Audio loop positions and animation phases use real (audio/sim) time, so music and dancing keep their tempo regardless of the clock scale.
- The clock exposes day, hour, sun/moon elevation and azimuth (simple analytic model for 41.7°N in mid-August; no need for astronomical precision), and a `phase` (`dawn|day|dusk|night`) with blend weights.
- Sky gradient shader, sun and moon discs, directional light colour/intensity, hemisphere light and fog colour, all driven by a **palette keyframe table** in `config.yaml` that is keyed by sun elevation.
- Debug keys: `T` +1 h, `[`/`]` halve/double the time scale, `P` pauses the clock.
- **AC:** Holding `]` runs through a full day in under 60 s with no visible pops in sky, fog or light colour. At 1× the sun visibly moves only over minutes, as in reality. Unit tests: Saturday 12:00 → sun elevation > 50°, 22:00 → below the horizon, phase weights always sum to 1, and changing the scale mid-run never makes festival time jump or run backwards.

### M4: Audio engine core
- `AudioEngine` with a master bus and category buses (`stage`, `music`, `voices`, `ambience`, `sfx`, `reverb`). Asset loader with codec selection (§6). Positional sources declared in content and attached to entities. The listener follows the camera every frame.
- Distance gain and air absorption computed in `audio/distance.ts` (pure functions, unit-tested); the panner handles direction only (§3.2).
- HRTF spatializer. Debug overlay (F3): each source's category, distance, distance gain in dB, LPF cutoff, active/virtualized. Master volume slider in settings.
- **AC (listening, headphones):** Standing 5 m from the campfire guitar, it's clearly louder than the stage about 150 m away, which stays audible. Turning 180° moves the guitar from front to back, and it doesn't collapse to the centre. Walking from 5 m to 40 m makes the guitar duller and quieter, not just quieter. Unit tests: gain is monotonically decreasing, the cutoff is monotonic, and the category curves match a table of reference values.

### M5: Stick-figure rig and the campfire scenes
- Skeleton, procedural poses and the instanced renderer (§4.1). Poses: `idle`, `sit`, `strum`, `talk`.
- Guitarist at campfire 1 (positional guitar loop) and a circle of 3 sitting talkers at campfire 2 (positional chatter loop), all defined in NPC YAML.
- **AC:** The guitarist's strumming arm moves in time with a `bpm` field in its NPC YAML. Talkers gesture with different, desynchronised timing. 200 debug-spawned figures still render at 60 fps (§7 perf targets).

### M6: Schedules, wanderers, dancers, band and lineup
- `npcSchedule.ts`: each NPC has schedule entries `{from, to, activity, place}` that select a behaviour (`wander`, `dance`, `sit`, `sleep`, `watchStage`, `eat`). Movement uses steering towards waypoints with simple avoidance (no navmesh).
- Walk and dance poses, and the `sleep` (lying) pose.
- Stage system: `lineup.yaml` → the current act is a pure function of the clock. On an act change, band figures swap (count and instruments from data), the stage audio crossfades to the act's loop (3 s), and a hand-painted sign texture next to the stage redraws the act's name (canvas texture). Changeover gaps get crowd ambience and a "tuning" loop.
- **AC:** With `T` you can see 3 different acts with different names and audio over the evening. Wanderers walk to the stage area in the evening and lie down at their tents after 02:00. Unit test: `currentAct(clock)` for boundary times. Adding an act in `lineup.yaml` adds it with no code changes.

### M7: Atmosphere pass
- Fog with a sun-direction tint, height fog, stars and the moon, campfire lights and flicker, ember particles, stage light cones, bloom, tone mapping and a colour LUT per phase (§4.2).
- **AC:** Side-by-side screenshots at 07:00, 13:00, 19:30 and 23:00 read as distinct moods. The stage is the brightest thing at night from anywhere on the map. Still 60 fps on the reference laptop (§7).

### M8: Interaction and dialogue
- Look-at targeting: a ray from the camera centre against NPC bounding capsules, max 3 m, with a prompt "E: Talk to Sunny". Interactables use the same mechanism.
- Ink runner and dialogue UI (lines, choices with 1–4 keys or the mouse). The player stops moving and the NPC turns to face the player. Pointer lock is released for choice clicks and re-acquired on close.
- Conversation focus ducking (§3.6).
- **AC:** Adding `npcs/rainbow.yaml` + `dialogue/rainbow.ink` creates a talkable NPC with no code changes. While in dialogue, the stage audibly drops (about −8 dB and duller) within about 0.5 s and recovers after closing.

### M9: Quests and items
- `quests.ts` + `inventory.ts`, condition evaluator, dialogue tags → commands, item spawns with conditions, and a quest journal toast ("Quest started: The Lost Harp").
- The "lost harmonica" quest is authored entirely in content (§5.3).
- **AC:** The full quest is playable start to finish: talk → harmonica appears near the tents → E picks it up → return → different thanks dialogue afterwards. Unit tests: the quest state machine, condition evaluation and the tag parser.

### M10: Audio polish and settings
- Reverb send scaled by distance, day/night ambience crossfade, propagation delay for far sources, optional occlusion, voice virtualization, and an output mode switch (HRTF / stereo speakers / multichannel when available) (§3).
- **AC:** Listening protocol `docs/AUDIO-TESTS.md` passes (§8.2). Switching output modes at runtime causes no glitches longer than 100 ms. The multichannel option is only offered when `maxChannelCount ≥ 6`.
- **Remote surround test kit (for a friend's 5.1/7.1 setup):** `audio-test.html` is a standalone Vite page, also deployable as a static file. It shows browser, `maxChannelCount`, sample rate and the chosen channel layout, then plays a labelled voice or click per speaker ("front left", "centre", …) and a source circling the listener. A "Copy diagnostics" button produces a text block to send back. The tester only notes which speaker each label came out of.
- **AC (once the friend has run it):** every label comes from the correct speaker in Chrome; Firefox and Safari results are recorded in `docs/AUDIO-TESTS.md`, whatever they are.

### M11: Modding proof and credits
- `public/mods/example-mod/`: adds one NPC and dialogue, overrides one lineup act's name and audio, and patches one existing NPC's schedule. `?mods=` URL parameter for extra pack URLs. `docs/MODDING.md`.
- Credits screen generated from the audio manifests of all loaded packs.
- **AC:** Enabling the example mod in `index.json` changes exactly those things. Disabling it restores the base game. Every CC-BY file shows up in credits with author, title, link and licence.

### M12: Performance and cross-browser pass
- Profile on the reference laptop in Chrome, Firefox and Safari. Fix the worst offender in each, and verify audio codecs and the Firefox listener fallback.
- **AC:** §7 targets met. The Playwright smoke test (boot → click → no console errors after 10 s, validation clean) passes in Chromium, Firefox and WebKit.

---

## 3. Spatial audio design

### 3.1 What Web Audio can and can't do

- **`PannerNode` with `panningModel: 'HRTF'`** is supported in Chrome, Firefox and Safari and gives a convincing binaural image on headphones. Each browser uses its own built-in HRTF set, so it isn't personalised and it's mediocre for elevation, which is fine here because nearly everything is around ear height. Its **output is always stereo.**
- **There is no native multichannel panner.** `PannerNode` can't render to 5.1. Real surround means doing amplitude panning yourself: per source, compute speaker gains (VBAP) and feed a `ChannelMergerNode` into a destination configured for N channels.
- **`destination.maxChannelCount`** reports what the output device allows. It's only above 2 if the OS device is configured for surround (macOS Audio MIDI Setup or Windows speaker settings, typically via HDMI to an AV receiver). You must set `destination.channelCount = N` and `channelInterpretation = 'discrete'` yourself. In practice Chromium honours this. Firefox and especially Safari are less predictable, and **unverified on our side**, so this mode ships as "experimental" until tested on real hardware. Channel order for 6 channels is L, R, C, LFE, SL, SR, per the spec's 5.1 layout.
- **Listener API differences:** `AudioListener.positionX/forwardX/upX` AudioParams are missing in Firefox (last checked). Feature-detect and fall back to `setPosition()`/`setOrientation()`, and wrap both behind one `setListener(pos, fwd, up)`.
- **Autoplay:** the `AudioContext` must be resumed in a user gesture, which the start screen handles. Safari may also suspend the context when the tab is backgrounded, so resume on `visibilitychange`.
- **OS-level "spatial audio"** (AirPods head tracking, Windows Sonic, Dolby Atmos for headphones) may re-spatialize our already-binaural output. Recommend turning it off in the settings menu help text. Browsers can't read head tracking.
- **Bluetooth headphones** add 100–250 ms latency. That's irrelevant for ambience, but worth knowing for testing.

**Library verdict:** Resonance Audio's Web SDK has been effectively unmaintained for years. It renders through first-order ambisonics, which localises less precisely than per-source HRTF, and it adds a dependency for room modelling we only need in a crude form. Omnitone is an ambisonic decoder, useful only if we render to ambisonics. **Native Web Audio wins for the MVP.** Revisit only if we need more than about 50 simultaneous spatial voices, where an ambisonic bus with a single binaural decode scales better.

### 3.2 Graph topology

Distance attenuation and air absorption are computed by us, not by the panner. The panner gets `distanceModel: 'linear'`, `rolloffFactor: 0`, so it only spatializes direction. Benefits: identical loudness in all three output modes, curves are unit-testable pure functions, and parameters can be tuned per category in data.

Per positional source:

```
AudioBufferSourceNode (loop)   or   MediaElementAudioSourceNode (long stage tracks)
  → GainNode        "trim"     (per-asset loudness correction from manifest)
  → GainNode        "distance" (our curve, set via setTargetAtTime every frame)
  → BiquadFilter    "air"      (lowpass, cutoff from distance)
  → BiquadFilter    "occlusion" (lowpass, optional; bypassed at 20 kHz when unused)
  → [DelayNode     "propagation"]  only for category stage (distance / 343 m/s)
  ├→ Spatializer (HRTF PannerNode | equal-power PannerNode | VBAP gain fan-out)
  │     → category bus GainNode → focus/duck GainNode → master → limiter → destination
  └→ GainNode "reverbSend" (increases with distance) → reverb bus (ConvolverNode) → master
```

Non-positional ambience beds are stereo buffers → bed gain (crossfade) → ambience bus → master.

The master chain is master gain → `DynamicsCompressorNode` as a soft limiter (threshold −6 dB, ratio 8) → destination. That protects against stacked loops clipping.

Parameters are smoothed with `setTargetAtTime(value, now, 0.05)` per frame. Never use `.value =` per frame, which causes zipper noise.

### 3.3 Distance and air absorption per category

Distance gain uses an inverse model with a floor: `g(d) = ref / (ref + rolloff · max(d − ref, 0))`, clamped to ≥ `minGain`. Beyond `maxDistance` the source is virtualized (§3.7). Air absorption uses `cutoff(d) = clamp(20000 / (1 + d / airScale), minCutoff, 20000)`.

| Category | ref (m) | rolloff | maxDist (m) | minGain | airScale (m) | minCutoff | Reverb send at 0 m → max | Notes |
|---|---|---|---|---|---|---|---|---|
| `stage` (PA) | 20 | 0.8 | 600 | −30 dB | 120 | 1.5 kHz | 0.15 → 0.5 | Huge, never fully disappears. Two sources (L/R towers). Propagation delay on. |
| `music` (guitar, campfire) | 2.0 | 1.0 | 60 | — | 35 | 1 kHz | 0.05 → 0.4 | Clearly foreground up close. |
| `voices` (chatter, NPC barks) | 1.0 | 1.4 | 25 | — | 25 | 1.2 kHz | 0.05 → 0.3 | Falls off faster than music, so conversations stay private. |
| `ambienceSpot` (crickets clump, fire crackle) | 1.0 | 1.2 | 20 | — | 20 | 2 kHz | 0.1 | Small local emitters. |
| `sfx` (pickup, footsteps) | 1.0 | 1.0 | 15 | — | — | — | 0 | Mostly non-positional. |

All values live in `config.yaml` (`audio.categories`), and each source can override them. The **per-asset loudness normalisation** (§6.2) is what makes these numbers meaningful. Without it, curve tuning becomes asset tuning.

Sanity check, using the loudness targets in §6.2: at the reference spot (5 m from the guitar, 150 m from the stage), the guitar gets −8 dB distance gain on a −20 LUFS asset (≈ −28) and the stage gets −16 dB on a −16 LUFS asset (≈ −32). The guitar is about 4 dB louder and much brighter, because the stage is low-passed to about 9 kHz and carries more reverb. At 300 m the stage is ≈ −38. Ambience beds are mixed with `bed_gain` (default −12 dB) so they never mask it. These are starting values; tune them by ear in M4 with the debug overlay, which shows them live.

### 3.4 Reverb

- One global `ConvolverNode` on the reverb bus. Open-air reverb is mostly a sparse hillside reflection plus a short diffuse tail, so use a **procedurally generated IR** (filtered noise with exponential decay of about 1.2 s, a few early taps at 40–90 ms). No asset licensing, and it's tunable in config. A swappable IR file in `audio/ir/` can be added later.
- The send level increases with distance (table above). The growing wet/dry ratio is the strongest cue for "far away" after loudness, and it makes the stage feel big.
- Night can use a slightly longer, wetter IR (cooler, quieter air sells "night"): crossfade two convolvers by phase. This is optional and belongs in M10.

### 3.5 Output modes

| Mode | Spatializer | Destination | When |
|---|---|---|---|
| Headphones (default) | `PannerNode` HRTF per source | 2 ch | Always available |
| Speakers (stereo) | `PannerNode` equal-power | 2 ch | Always available |
| Surround 5.1 / 7.1 (experimental) | Custom VBAP: per source N `GainNode`s → `ChannelMergerNode(N)` | `channelCount = 6|8`, `discrete` | Only if `maxChannelCount ≥ 6` |

- VBAP: compute the source azimuth relative to listener yaw, find the adjacent speaker pair (ITU layouts: 5.1 at 0°, ±30°, ±110°; 7.1 at 0°, ±30°, ±90°, ±150°), use equal-power pairwise gains, and ignore elevation. LFE gets an optional low-passed send from the `stage` bus only. It's pure math in `spatializers/vbap.ts` and is unit-tested.
- Switching modes rebuilds only the spatializer segment of each source chain. Ramp to 0 over 50 ms, reconnect, ramp up.
- Settings menu: output mode, master volume, per-bus volumes (stage/music/voices/ambience), "test tone" buttons that cycle a click around the listener (front, right, back, left) for quick verification.

### 3.6 Conversation focus

When a dialogue opens, `focus.ts` ramps (τ = 0.15 s):
- `stage` bus to −8 dB plus a lowpass at 3.5 kHz on a dedicated duck filter.
- `music` and `voices` buses to −6 dB, except the source attached to the dialogue partner, which is exempt.
- `ambience` to −3 dB.

Everything restores on close (τ = 0.4 s). The amounts live in config.

### 3.7 Voice management and looping

- At most **24 active spatial voices** (HRTF cost in Chrome scales per node). Sources beyond `maxDistance`, or below −60 dB total, are **virtualized**: stopped and disconnected.
- Loops are **clock-anchored**: playback offset = `(globalAudioTime − loopEpoch) mod loopLength`. A re-activated source resumes where it "would be", and in multiplayer all clients hear the same guitar bar.
- Stage tracks longer than about 30 s use `MediaElementAudioSourceNode` (streamed). A decoded 3-minute stereo track is about 70 MB of float32. Short loops use decoded `AudioBuffer`s with `loopStart`/`loopEnd` from the manifest.

### 3.8 Day/night ambience

- Four stereo beds: `dawn` (birds), `day` (distant crowd, wind in grass), `dusk` (crowd plus early crickets), `night` (crickets, sparse distant chatter, occasional far laughter). The clock's phase weights drive the gains with an equal-power crossfade (`sqrt(w)`), so there's no loudness dip.
- Plus a few positional `ambienceSpot` cricket emitters in the grass at the map edges at night, so the night has a spatial texture too.
- Rain later: another bed plus a weather weight (§9).

### 3.9 Occlusion (optional, M10)

Every 100 ms per active source, raycast listener→source against coarse occluder boxes in `map.yaml` (tents, stage back wall, speaker towers). If hit, ramp the occlusion lowpass to 1.5 kHz and −4 dB. Never per frame. Skip it if time is short; reverb and air do more for immersion.

---

## 4. Rendering and atmosphere

### 4.1 Stick figures

**Rig:** 15 joints: pelvis, spine, neck, head, shoulders, elbows, hands, hips, knees and feet. Proportions come from data (`height`, `build` 0..1) so silhouettes vary: tall and lanky, short and round-headed, long hair (an extra hair "cap" shape), hats, a guitar prop.

**Geometry:**
- Limbs are **capsules** (tapered by scaling), in one shared `CapsuleGeometry` used by a single `InstancedMesh` for all limb segments of all figures. Heads are a second `InstancedMesh` (low-poly sphere). Props such as guitars, hats and hair use a few more instanced meshes.
- This gives about 4–6 draw calls for the whole population regardless of count. Each frame, poses are computed in JS (forward kinematics) and the instance matrices written. 200 figures × 14 segments is about 2,800 matrices, which costs well under 1 ms.
- Material: `MeshLambertMaterial` in near-black warm grey with a per-instance colour tint for clothing hints (instanceColor), plus a fresnel **rim term** via `onBeforeCompile` that picks up the sun or fire colour. This gives the strong backlit silhouettes at golden hour and by the fire, which is the core of the look.
- Figures cast shadows from the sun only. Long stick shadows at sunset are a cheap, strong effect.

**Procedural poses** (`poses.ts`): each pose is a function `(t, params, seed) → joint rotations`. Blending is a per-joint slerp with 0.3 s crossfades.

| Pose | Method |
|---|---|
| idle | Breathing (spine pitch sine 0.25 Hz), weight shifts, occasional head turns (noise) |
| walk | Phase-driven by distance travelled (no foot sliding): leg swing sine, knee bend on the half-phase, counter arm swing, pelvis bob ×2 frequency |
| sit | Cross-legged fixed base, torso sway, hands on knees or holding a cup |
| strum | sit + guitar prop. Fretting hand fixed via 2-bone IK to the guitar neck, strumming wrist on a down/up pattern synced to `bpm` from the NPC data, head nod on beats |
| talk | sit/idle + gesture bursts: picks random targets for the hand (2-bone IK) every 0.8–2 s with ease in/out, head turns towards the current "listener" in the group |
| dance | Layered sines on hips, shoulders and arms with per-NPC style params (`sway`, `arms_up`, `twirl`) and seeded phase, roughly synced to the act's `bpm` from `lineup.yaml` |
| sleep | Lying along the tent axis, slow breathing |
| play (band) | Instrument-specific: guitar (strum), drums (arms alternate on beat), mic singer (sway, one arm gesture) |

Feet are placed with 2-bone IK on the heightmap so figures don't float on the slope. That matters for walkers only and is cheap.

**LOD:**
- 0–30 m: full pose update every frame.
- 30–80 m: pose update at 15 Hz (staggered across figures), no IK.
- More than 80 m (future crowds of hundreds to thousands): a separate `InstancedMesh` of pre-baked "crowd figure" geometry animated in the vertex shader (sway and arm raise via `gl_InstanceID` noise). The MVP doesn't need it, but the renderer interface should allow it (`figureRenderer` takes LOD buckets).

### 4.2 Lighting, sky, fog (RDR2 feel on a budget)

Light carries the atmosphere, not detail. Each of the following is cheap:

1. **Palette keyframes.** One table in `config.yaml`, keyed by sun elevation (−18°, −6°, 0°, 6°, 20°, 60°). For each key: sky zenith and horizon colours, sun colour and intensity, ambient (hemisphere) sky/ground colours, fog colour and density, exposure and LUT weight. Everything interpolates from it, which makes the art direction tweakable without code.
2. **Sky:** a custom gradient shader on a large inverted sphere with zenith→horizon colours, a warm **glow around the sun azimuth** (a power function of the angle to the sun), a sun disc, a moon disc with simple phase shading, and **stars** (a `Points` cloud fading in below −6° with twinkle in the shader). This is cheaper and more controllable than the Preetham `Sky` example.
3. **Aerial perspective fog:** replace three's fog chunk (`onBeforeCompile`, or a shared `ShaderChunk` override) with exponential distance fog **plus a height falloff** (fog pooling in the low ground at dawn), and **fog colour tinted towards the sun colour when looking towards the sun**. This sun-tinted haze is most of the RDR2 golden-hour feel.
4. **Fake volumetrics:** a few large, soft, camera-facing **fog cards** (noise textured, additive or alpha) placed low over the field at dawn and dusk, and additive **light cones** (open cone geometry with a noise texture scrolling slowly and a fresnel edge fade) from the stage lights at night. No ray marching.
5. **Campfires:** one real `PointLight` each, with flicker from layered noise on intensity and position jitter, ember particles (a small `Points` system), and a **baked glow decal** on the ground under the fire so the warm pool stays even when the light is culled.
6. **Light count is fixed.** Three.js recompiles shaders when the number of lights changes, so never add or remove lights at runtime. Keep the count constant (sun/moon directional, hemisphere, 2 campfires, 2–3 stage spots) and only change intensity. Far fires beyond the light budget become emissive sprites and decals only.
7. **Stage as a beacon:** emissive stage panels and bulbs, 2–3 `SpotLight`s on the band, the light cones, and bloom. From the far side of the map at night it should be the brightest, warmest thing.
8. **Shadows:** one directional shadow map (2048², tight frustum following the player, about 60 m) from sun or moon. Point/spot lights cast no shadows.
9. **Post (pmndrs `postprocessing`, one merged effect pass):** bloom (luminance-thresholded, so only fires, stage and sun bloom), tone mapping (AgX or ACES), vignette, film grain at low strength (a nostalgic, Super-8 hint), and a **3D LUT crossfaded by phase** (warm dusk, cool blue night). Optional SMAA.
10. **Terrain colouring:** vertex colours and a tiling noise detail texture. Mud patches are darker, slightly glossy areas, which reflect the stage and fires at night. That's a cheap "wet" read.

---

## 5. Dialogue, quests and mods

### 5.1 Format comparison

| Criterion | **Ink** (inkle) | Yarn Spinner | Custom YAML/JSON |
|---|---|---|---|
| Writing by hand for non-programmers | Excellent: prose-first, minimal syntax | Excellent: screenplay-like | OK for short trees. Deep branching gets noisy (ids, nesting) |
| Conditions/variables | Strong: variables, conditionals, external functions, tags | Strong: variables, conditions, commands | Whatever we build; a condition DSL to maintain |
| JS runtime | `inkjs`: official port, maintained, **includes the compiler** (runtime compile in browser) | JS runtimes are community-maintained and lag Yarn 2+ features | Trivial |
| Validation and errors | Compiler errors with file and line | Depends on runtime | Zod with field paths; we write semantic checks |
| Tooling | Inky editor (preview and play), VS Code extension | Yarn Spinner VS Code extension and preview | Editor schema autocompletion |
| Mod friendliness | Drop in a `.ink` file and it compiles at load | Similar, weaker JS story | Drop in a YAML file |

**Recommendation: Ink for dialogue; YAML + Zod for everything structural (NPCs, quests, lineup, map, audio).** Ink is the best writer experience with mature JS support and real compile errors. YAML fits data that isn't prose. Quests stay YAML because they are state machines that the sim, and later a server, evaluates without running Ink.

**Integration contract (keeps Ink multiplayer-safe):**
- **Reads** use Ink `EXTERNAL` functions bound as lookahead-safe, pure queries into sim state: `quest_state(id)`, `has_item(id)`, `flag(id)`, `hour()`, `is_night()`, `current_act()`, `npc_name(id)`.
- **Writes** use **tags only**: `# quest: start lost_harmonica`, `# give: harmonica`, `# take: harmonica`, `# flag: sunny_friend`, `# emote: laugh`, `# speaker: sunny`. The runner turns each tag into a `Command` for the sim. Ink never mutates game state directly. That avoids Ink's lookahead executing side effects twice, and later lets a server validate every change.
- The loader prepends the shared `EXTERNAL` declarations, so writers never type them. Each NPC's file has a `=== start ===` knot as the entry point.
- Unknown tags or unknown ids (an item that doesn't exist) are **validation errors at load**: the loader scans compiled tags and string literals passed to externals.

### 5.2 Example: NPC + dialogue

`public/mods/base/npcs/sunny.yaml`
```yaml
# yaml-language-server: $schema=../../_schemas/npc.json
id: sunny
name: Sunny
look: { height: 1.65, build: 0.3, hair: long, tint: "#c9a36b", prop: none }
dialogue: sunny.ink          # relative to dialogue/
home: tent_07                # id from map.yaml
schedule:
  - { from: "Sat 10:00", to: "Sat 18:00", activity: wander, area: field_north }
  - { from: "Sat 18:00", to: "Sun 02:00", activity: sit,    place: campfire_1 }
  - { from: "Sun 02:00", to: "Sun 10:00", activity: sleep,  place: tent_07 }
barks: [chatter_female_a]    # audio ids, optional ambient voice
```

`public/mods/base/dialogue/sunny.ink`
```ink
=== start ===
{
- quest_state("lost_harmonica") == "done": -> thanks_again
- quest_state("lost_harmonica") == "active" && has_item("harmonica"): -> return_it
- quest_state("lost_harmonica") == "active": -> still_looking
}
Hey, friend. You've got kind eyes. Can I ask you something? # speaker: sunny
* [Sure, what's up?] -> problem
* [Maybe later.]
    Peace, man. Catch the next set if you can. # speaker: sunny
    -> END

= problem
I lost my harp. My harmonica. Somewhere by the tents, I think, back when it was still light.
{ is_night(): Hard to find anything out there now. }
* [I'll keep an eye out.]
    You're beautiful, you know that? # speaker: sunny # quest: start lost_harmonica
    -> END
* [Can't help, sorry.]
    That's cool. It'll find its way home. # speaker: sunny
    -> END

=== still_looking ===
Any luck? It's a little Hohner thing, all scratched up. Over by the tents, I think. # speaker: sunny
-> END

=== return_it ===
* [Hold out the harmonica.]
    No way! You found it! # speaker: sunny # take: harmonica # flag: harmonica_returned
    I'm gonna play this for {current_act()}... well, along with them anyway. # speaker: sunny
    -> END

=== thanks_again ===
Hey, it's my hero. Pull up a log. # speaker: sunny
-> END
```

### 5.3 Example: quest

`public/mods/base/quests/lost_harmonica.yaml`
```yaml
# yaml-language-server: $schema=../../_schemas/quest.json
id: lost_harmonica
title: The Lost Harp
summary: Sunny lost her harmonica somewhere near the tents.
giver: sunny
objectives:
  - id: find
    text: Find Sunny's harmonica near the tents.
    complete_when: { has_item: harmonica }
  - id: return
    text: Bring the harmonica back to Sunny.
    complete_when: { flag: harmonica_returned }
on_complete:
  - { set_flag: sunny_friend }
spawns:
  - id: harmonica_pickup
    item: harmonica
    at: { x: -12.5, z: 34.0 }
    while: { all: [ { quest_state: { lost_harmonica: active } }, { not: { has_item: harmonica } }, { not: { flag: harmonica_returned } } ] }
```

`items.yaml` (same pack): `- { id: harmonica, name: Harmonica, model: small_box, color: "#b0b0b0" }`

**Conditions** are a small structured grammar, not string expressions, so Zod can validate them and give precise errors: `all`, `any`, `not`, `flag`, `has_item`, `quest_state`, `time_between: ["Sat 18:00", "Sun 02:00"]`, `act_playing`. One evaluator in `sim/conditions.ts` serves quests, spawns, schedules and the dialogue externals.

**Quest lifecycle:** `not_started → active → done` (plus `failed`, unused for now). Objectives complete in order, and the quest completes when all of them do. The state lives in the sim (per player later).

### 5.4 Load and validation flow

1. Fetch `mods/index.json` plus any `?mods=` URLs, in that order.
2. For each pack, fetch `mod.yaml` (id, version, `game_version` range, `depends`, file globs listed explicitly because static hosting has no directory listing).
3. Parse every file and validate it with its Zod schema. Errors are collected, not thrown.
4. Merge into a content registry using the override rules (§5.5).
5. Cross-reference checks: NPC → dialogue file exists, place/tent ids exist, audio ids exist, quest givers exist, items referenced in tags exist, lineup times don't overlap, licences are allowed.
6. Compile all Ink (prepend externals), then scan tags and external calls.
7. If there are errors, show the error overlay grouped by pack and file, and offer "continue anyway" (skips broken entries) in dev builds. Otherwise start the sim.

The same steps run headless in `npm run validate`, which is the CI gate and is what modders run.

### 5.5 Mod manifest and override rules

`public/mods/example-mod/mod.yaml`
```yaml
id: example-mod
name: More Folks
version: 0.1.0
game_version: ">=0.1 <0.2"
depends: [base]
files:
  npcs: [npcs/*.yaml]          # resolved against a generated files list, see note
  dialogue: [dialogue/*.ink]
  lineup: [lineup.yaml]
  audio: [audio/audio.yaml]
patches:
  - target: npc/sunny
    op: merge                  # deep-merge object, arrays replaced
    value: { schedule: [ { from: "Sat 18:00", to: "Sun 04:00", activity: dance, area: stage_front } ] }
```
Note: static hosts can't glob, so `npm run pack-mod` (a tools script) expands globs into an explicit `files` list. In dev, Vite middleware can expand them live.

**Rules:**
- Every content item has a global id, namespaced by type (`npc/sunny`, `quest/lost_harmonica`, `act/handrix`, `audio/guitar_campfire_1`).
- **Later pack wins.** Defining an existing id replaces it whole. `patches` with `op: merge` deep-merges, and `op: remove` deletes. Every override is logged in the debug console ("example-mod overrides npc/sunny").
- Dialogue files are referenced by NPCs, so overriding a conversation means shipping a new `.ink` and pointing the NPC at it (or using the same filename, which replaces it).
- Asset paths resolve relative to the pack that declared them.
- **Scripting mods: not in the MVP.** Note the hook points only: `onTick(view)`, `onCommand(cmd)`, `onDialogueTag(tag)`, `onQuestEvent(e)`. If added later, run them in a **Web Worker** (or QuickJS-wasm) with a message-passing API that can only emit validated `Command`s. Never `eval` in the main thread, because a mod would then have full access to the page.

### 5.6 Parody names and legal notes

`names.yaml` maps role ids to display names. Lineup, signs and dialogue use `{act_name}` lookups, so renaming is a one-file change.

```yaml
acts:
  handrix:   "Jimmy Handrix & the Gypsy Bun Band"
  jopler:    "Janis Jopler"
  whom:      "The Whom"
  airplane:  "Jefferson Aeroplane"
  arrival:   "Creedence Clearwater Arrival"
  crocker:   "Joe Crocker & the Grease Band"
  santanna:  "Santanna"
  havens:    "Richie Haven't"
  bread:     "The Grateful Bread"
  shy:       "Shy & the Family Stoned"
```

These are placeholders. Final names are yours to choose.

**Legal considerations (not legal advice; get a lawyer before any commercial release):**
- **"Woodstock"** is a registered trademark (Woodstock Ventures), as is the dove-and-guitar logo. "Woodstick" is a pun, but a confusingly similar title for a festival-themed product is a real risk. Don't use the logo, the name "Woodstock" in marketing, or the real location name prominently.
- **Band names are trademarks, and performers have publicity/personality rights** (strong in some US states and in the EU). Names that are very close and evoke a specific person are riskier than obviously comedic ones. Keep likenesses out (stick figures help), along with signature outfits as identifiers, real song titles, lyrics and melodies.
- **No real recordings or recognisable compositions,** not even "in the style of" covers of identifiable songs.
- **Freesound licences:** CC0 is fine. CC-BY requires attribution (handled by the manifest and credits screen). CC-BY-NC forbids commercial use. This is a hobby project, so the base pack sets `allow_nc: true`, and `npm run validate -- --commercial` lists every NC file that would need replacing. "Sampling+" is legacy; avoid it.
- **Adult themes** (drugs, romance later): add an age gate and content notice before those features ship. They're not in the MVP.

---

## 6. Assets

### 6.1 Folder convention and manifest

`public/mods/base/audio/<category>/<id>.<ext>`, with both `<id>.ogg` (Opus) and `<id>.m4a` (AAC) produced by the encode tool.

`audio/audio.yaml`:
```yaml
- id: guitar_campfire_1
  category: music
  files: { opus: music/guitar_campfire_1.ogg, aac: music/guitar_campfire_1.m4a }
  loop: { start: 0.0, end: 24.0 }      # seconds; omit = whole file
  bpm: 92                              # drives strum animation
  trim_db: 0                           # fine-tune after loudness normalisation
  source:
    freesound_id: 123456
    title: "Acoustic folk strumming loop"
    author: "someuser"
    url: https://freesound.org/s/123456/
    license: CC-BY-4.0                  # CC0-1.0 | CC-BY-3.0 | CC-BY-4.0 | CC-BY-NC-* (allowed: hobby build)
    modified: "trimmed, mono, loudness-normalised"
```

### 6.2 Encoding pipeline

`tools/encode-audio.ts` (needs `ffmpeg` installed locally) takes owner-supplied originals from `assets-src/audio/` (gitignored or LFS) and:
1. Trims and makes positional sources **mono** (anything spatialized must be mono; stereo beds stay stereo) at 48 kHz.
2. **Loudness-normalises per category** with EBU R128 `loudnorm`: stage −16 LUFS, music −20, voices −22, ambience beds −26, sfx −20. This keeps the distance curves meaningful.
3. Encodes Opus in Ogg (96 kbps mono / 128 kbps stereo) and AAC in `.m4a` (same bitrates).
4. Writes or updates the manifest entry, keeping the source and licence fields.

At runtime, choose the codec with `canPlayType('audio/ogg; codecs="opus"')`, falling back to AAC. Safari's Ogg/Opus support has historically been missing or partial, so always ship the AAC version. If `decodeAudioData` fails on the first choice, retry with the other one.

`tools/credits.ts` generates `CREDITS.md` and the in-game credits screen data from all manifests.

### 6.3 Stand-in assets needed (freesound search terms)

| Id | Category | What | Search terms |
|---|---|---|---|
| `stage_act_1..4` | stage | 4 distinct rock/folk loops, 30–120 s, ideally live-sounding | `rock jam loop live`, `psychedelic guitar loop`, `blues rock band loop`, `folk rock live recording`, `drum and bass guitar jam` |
| `stage_tuning` | stage | Changeover: tuning, mic check, crowd | `guitar tuning amp`, `mic check one two`, `band soundcheck` |
| `crowd_cheer` | stage | One-shot cheer at act start/end | `crowd cheer outdoor`, `festival applause` |
| `guitar_campfire_1` | music | Acoustic strumming loop, 15–30 s | `acoustic guitar strumming loop`, `folk guitar chords`, `campfire guitar` |
| `chatter_group_1..2` | voices | Small group talking and laughing (unintelligible works best) | `people talking outdoor small group`, `walla conversation`, `murmur laughter` |
| `bark_*` | voices | Short "hey man", laughs, sighs | `male laugh`, `female laugh`, `hey`, `sigh` |
| `amb_day` | ambience | Distant crowd, wind, field | `distant crowd outdoor`, `festival ambience distant`, `wind grass field` |
| `amb_dusk` | ambience | Quieter crowd, early crickets | `evening field ambience`, `crickets dusk` |
| `amb_night` | ambience | Crickets, distant voices | `crickets night field`, `night ambience countryside`, `katydids` |
| `amb_dawn` | ambience | Birds, light wind | `dawn chorus birds field`, `morning birds countryside` |
| `fire_crackle` | ambienceSpot | Campfire loop | `campfire crackle loop`, `bonfire` |
| `crickets_spot` | ambienceSpot | Close cricket loop | `cricket close up loop` |
| `footstep_grass_*` | sfx | 4–6 variations | `footstep grass`, `footsteps mud` |
| `pickup` | sfx | Small item pickup | `pick up small object`, `rustle grab` |
| `ui_click` | sfx | Dialogue choice | `soft click ui` |

Optional: `harmonica_riff` (a reward moment where Sunny plays at the fire): `harmonica blues riff`.

Visual assets: none required. Everything is procedural or primitive. Fonts: one hand-lettered free font (OFL licence) for signs and UI, for example from Google Fonts. Record its licence in `CREDITS.md`.

---

## 7. Performance targets and budgets

Reference machine: a mid-range laptop (for example 2020+ Intel Iris Xe / Apple M1 class), 1080p, Chrome, Firefox and Safari current.

| Budget | Target |
|---|---|
| Frame | 60 fps (16.6 ms), with ≤ 12 ms CPU+GPU in typical views |
| Draw calls | < 150 |
| Triangles | < 300k |
| Real-time lights | Constant count, ≤ 6 non-directional |
| Shadow maps | 1 (2048²) |
| Sim tick | < 1 ms at 30 Hz (MVP has under 50 entities) |
| Figure pose update | < 2 ms for 200 figures |
| Active spatial voices | ≤ 24 |
| Pixel ratio | `min(devicePixelRatio, 1.5)`, with a dynamic-resolution fallback if fps < 50 for 2 s |
| Initial load | < 15 MB (audio dominates; stream stage tracks) |

---

## 8. Testing approach

### 8.1 Automated (Vitest, run headless in Node)

- **Loop:** tick counts at various frame rates and accumulator clamping.
- **Clock:** time scale, festival day boundaries, sun elevation sanity, phase weights summing to 1, `currentAct()` at boundaries.
- **Sim:** movement distances, collision (can't enter obstacles, slides along them), schedule selection by time, deterministic NPC wandering with a fixed seed (snapshot test).
- **Quests/conditions:** every operator, the quest state machine, tag parsing → commands, spawn visibility.
- **Content:** every schema against good and bad fixtures (checking the **error messages** too), merge/override rules, cross-reference checks, all base content passing `validate`, Ink compile of all files.
- **Audio math (pure functions):** distance curves per category against reference tables, monotonicity, the cutoff curve, VBAP gains (equal power: Σg² = 1; a source at 0° → centre only; at 15° → between C and R), equal-power ambience crossfade, loop offset computation.
- **Smoke (Playwright, M12):** boot, click, no console errors for 10 s in Chromium, Firefox and WebKit.

### 8.2 Manual listening tests (`docs/AUDIO-TESTS.md`)

Run with closed-back headphones, OS spatial audio off, and master at a fixed level. Each test is pass/fail:

1. **Foreground vs. background:** at 5 m from the guitarist the guitar dominates, and the stage stays clearly audible underneath.
2. **Front/back:** facing the guitarist, turn 180°. The guitar moves smoothly around to the back and doesn't jump.
3. **Left/right sweep:** walk in a circle around the chatter group. The voices track direction continuously.
4. **Distance:** walk from the guitarist (2 m) to 50 m away. The sound gets quieter, duller and more reverberant, and is gone or near-inaudible by about 60 m.
5. **Stage presence:** from the far edge of the map the stage is still the dominant background element, never silent, and it sounds big and distant.
6. **Dialogue focus:** open a dialogue next to the stage path. Background ducks noticeably but not unnaturally, and restores smoothly.
7. **Day/night:** fast-forward through dusk. Crickets fade in with no dip or jump in overall loudness.
8. **Act change:** the crossfade between acts is clean with no clicks.
9. **Mode switch:** headphones → speakers → (surround, if available) while sound is playing. No pops longer than 100 ms. On surround hardware: a source walking around is audible from each speaker in turn, and the test tone circle is correct.
10. **Browser matrix:** tests 1, 2 and 6 in Chrome, Firefox and Safari.

Also add a manual **visual checklist** for M7 (golden hour, night beacon, fog depth, silhouettes) with reference screenshots committed to `docs/screens/`.

---

## 9. Multiplayer extension path (sketch, not built)

**Server:** a Node process running the **same `src/sim/` code** headless (that's why it has no browser imports). It is authoritative at 20–30 Hz.
- **Transport:** start with **plain WebSockets** (`ws`) and a hand-rolled snapshot/delta protocol; it's the least magic and reuses our sim types. **Colyseus** is a reasonable alternative if we want rooms and matchmaking out of the box, but its `@type` schema classes would duplicate our sim state model. Decide when we get there.
- **Clients** send the same `Command`s they already produce (`NetSink` instead of `LocalSink`). They run **client-side prediction** for their own movement and reconcile against server state, and **interpolate** other players and NPCs about 100 ms behind.
- **Clock:** the server owns the clock and broadcasts a `clockAnchor {festivalTime, serverTime, scale}` whenever the scale changes, plus on join. Clients estimate the server time offset (NTP-style ping pairs) and derive the festival time locally from the latest anchor, so the clock needs no per-tick sync. Only the server may change the scale; the client's `setScale` becomes a request.
- **Trip time dilation in multiplayer:** one player's trip can't slow the shared world clock. It becomes a *local perception* layer instead: animation playback rate, audio `playbackRate` and filters, and a perceived clock offset for the HUD, all on that client only. The single-player version should use the same layer, with the real clock change as an extra that only applies when nobody else is connected. Stage act and NPC schedules follow deterministically.
- **NPCs:** schedule-driven behaviour is deterministic from seed and clock. The server only sends NPC deltas when something interrupts the schedule (an NPC in conversation, quest-driven state).
- **Quests and dialogue:** quest state per player on the server. Ink runs on the client for responsiveness, and every tag-produced command is validated by the server (preconditions such as "has harmonica"). That's why writes are tags, not Ink-side mutations. Shared world items (the harmonica) need server-owned spawn and pickup.
- **Other players as audio:** a remote player is just another entity with positional sources:
  - **Voice chat:** WebRTC (mesh for a few players, an SFU like LiveKit for more) → `MediaStreamAudioSourceNode` → the standard source chain with category `voices` (and the same distance, air, reverb and focus logic).
  - **Instruments:** a player playing guitar broadcasts `{instrument, loopId, startTime}`. Clients play the loop locally as a positional source, clock-anchored so everyone hears the same bar.
- **Saves** use the same snapshot format as network state (`world.snapshot()` → JSON), so saving is cheap to add once the sim is serializable.

### Where other out-of-scope features plug in

| Feature | Plug-in point |
|---|---|
| Saves | `world.snapshot()/restore()` + localStorage/IndexedDB. Quests and flags are already plain data. |
| Romance (non-explicit) | Relationship values as flags/variables in sim, Ink externals `affinity(npc)`, quest YAML gating. No new systems. |
| Drug-trip sequences | A `status_effect` component in sim with a timeline → render post-effect stack (hue shift, warp, trails), an audio FX bus (flanger, delay, pitch), and time dilation via the local perception layer (§9). Gated behind an age/content notice. |
| Walk in from White Lake | More regions in `map.yaml` (town, road, festival), terrain tile streaming, region-specific ambience beds, distance-based stage audibility (the stage category already reaches 600 m; a distant "festival rumble" bed covers the km range). Real place names live in the region data. A second, smaller stage is just another `stage` entry with its own lineup file, so it costs no new systems (check the history first, see §10). |
| Weather / rain | `WeatherState` in sim (seeded, or a server-owned timeline) → rain particles, wet ground shading, a mud spread factor, a rain ambience bed, palette modifiers. |
| Mobile controls | The input layer emits the same `Command`s from touch joysticks. |
| Scripting mods | Worker-sandboxed hooks (§5.5). |
| Accounts | Server-side, with multiplayer. |
| Real music | The audio manifest already abstracts sources. Licensed tracks are just new entries. |

---

## 10. Risks and unknowns

| Risk | Impact | Mitigation |
|---|---|---|
| Multichannel output is browser/OS dependent and we have no local hardware | Surround mode may not work in Firefox or Safari | Feature-detect, ship as experimental, run the remote test kit on the friend's setup in M10, keep HRTF as the main path |
| HRTF CPU cost with many sources (Chrome) | Audio glitches on weaker laptops | Voice cap (24), virtualization, stereo panner for distant low-gain sources |
| Freesound stand-ins vary wildly in quality and loudness | Distance balance off, immersion breaks | Loudness normalisation per category, `trim_db`, the listening protocol |
| Stage loop repetition gets noticed quickly | Less immersion | Longer tracks (streamed), several loops per act shuffled, crowd one-shots layered on top |
| Safari quirks (codec support, `AudioContext` suspension, WebGL perf) | Broken audio or low fps | AAC fallback, resume on `visibilitychange`, test Safari in every milestone from M4 on, not just M12 |
| Stick figures look cheap instead of charming | Core look fails | Spend real time on silhouette (proportions, hair, props, rim light) and pose quality in M5/M7, and get early screenshot feedback from you |
| Pointer lock UX (Esc, dialogue choice clicks) | Frustration | Keyboard choice selection (1–4) so lock isn't needed in dialogues, a clear pause screen |
| Parody names / "Woodstock" trademark | Legal exposure on release | Names data-driven, legal review before release (§5.6) |
| Ink runtime compile cost/size (full `inkjs` is larger) | Slower load | Compile once at load and cache by content hash in IndexedDB. Precompile base content in the build if needed. |
| Historical details we recall but haven't checked (e.g. a small stage for local acts) | Wrong period details annoy Woodstock fans | Check sources before building location-specific content; record them in a `docs/history.md` |
| Scope creep (crowds, weather, more acts) | MVP never ships | This document is the scope. Anything new goes into a "later" list unless you decide otherwise. |
| Multiplayer assumptions wrong in practice | Refactor later | Keep the `sim/` boundary strict (lint rule), and write the headless sim test in M1 so it runs in Node from day one |

---

## 11. Summary of decisions

- Native Web Audio. Our own distance, air and reverb math. Panner for direction only. HRTF by default, VBAP for experimental surround.
- Ink for dialogue with read-only externals and tag-based writes. YAML + Zod for all other content. One condition grammar.
- The base game is the first content pack. Later packs replace or deep-patch by namespaced id.
- The sim is pure, fixed-timestep and command-driven, and runs in Node. It becomes the multiplayer server later.
- Instanced capsule stick figures with procedural FK, IK and pose blending. Atmosphere comes from a palette keyframe table, sun-tinted height fog, fake volumetric cards and cones, bloom and per-phase LUTs.
