# Ideas for later

Not in the MVP scope (docs/mvp-plan.md). Collect ideas here; move one into the plan when it's picked up.

## Explorable hand-held map (needs an inventory)

- A paper map of the festival grounds, in the spirit of an explore-to-reveal map: known
  locations (stage, towers, campgrounds, pond, roads; from docs/history.md) are printed on
  it from the start, the space in between is blank and fills in as the player explores it.
- The player picks the map from an **inventory** (new: there's no inventory UI yet) and
  holds it in their hands in first person, so they can look at it while walking or running.
- **No "you are here" marker.** The player works out their position themselves, but can
  measure distances on the map (e.g. a scale bar, or a ruler/measuring tool).
- **Pencil-drawn style** for the whole map: the pre-printed locations and the explored
  areas both look hand-drawn in pencil.
- **Drawing (decided: hybrid).** The known landmarks are pre-drawn pencil artwork; the
  areas the player explores are sketched procedurally (wobbly pencil strokes and shading
  drawn into a canvas texture as cells are revealed), so mod content can still appear.
- Open question: how "explored" is tracked (sim state, grid of visited cells, saved with
  the game).

## Bring your own music for the main stage

- Players can pick audio files they already own (e.g. their own copy of the official
  festival recordings) and map them to the lineup's time slots. The game plays them
  through the normal stage chain (PA towers, distance, air absorption, reverb,
  propagation delay, dialogue ducking). The game itself distributes nothing.
- Multiplayer sync works as for the built-in stage audio: track and offset follow the
  festival clock, but every player needs the same files.
- **Why not Spotify:** the Web Playback SDK needs Premium per player and plays a
  DRM-protected stream that can't be routed through Web Audio, so no spatial audio (only
  a volume knob). Spotify's developer terms (to re-check) forbid syncing recordings with
  visual media and altering/overlaying them. Real recordings in the game would also need
  master and publishing licences, and would undo the parody-names rule (CLAUDE.md).
- Not legal advice; check the current terms before building anything like this.

## Other festivals and community scenery

Owner question (during M6): can other locations or festivals be added, ideally by the
community, with drop-in scenery and an editor? Suggested order:

1. **Content hot reload (dev).** Watch `public/mods`, reload the content in the running
   game and keep the player's position and the festival time. Today a YAML change needs a
   page refresh. About half a day.
2. **`model` prop kind.** A glTF file in the pack, with scale and a collision shape (Three.js
   loads glTF out of the box). Needs licence entries like audio, and instancing for repeats.
   Today the `kind` list is fixed and each kind is drawn in code (`render/.../props.ts`).
3. **Standalone festival packs.** A pack declares itself a world rather than a layer on top of
   `base`, picked from a menu. Festival dates (now Woodstock's) and the latitude and longitude
   for the sun and sky become per-pack settings.
4. **In-game editor (dev mode).** Select, drag, rotate and resize props and their collision
   shapes, with forms driven by the Zod schemas. It saves YAML through a small dev-server
   endpoint, or downloads it for community authors.
