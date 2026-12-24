# Modding Woodstick

Everything in the game is data: the map, people, conversations, quests, bands and sounds. The base game is itself a pack (`public/mods/base/`), loaded the same way as yours. You need no code, only text files and sounds.

The examples here come from [`public/mods/example-mod/`](../public/mods/example-mod/mod.yaml). It adds a camper called Fern, turns the 21:00 act into the Midnight Moles, and gives Gus a different evening. Start the game with `npm run dev` ([README](../README.md#running-it)) and open:

```
http://localhost:5173/?mods=/mods/example-mod/
```

## Your first pack

1. Copy `public/mods/example-mod/` to `public/mods/my-mod/`.
2. In its `mod.yaml`, change `id` to `my-mod` and pick a `name`.
3. Open the game with `?mods=/mods/my-mod/`. Reload the page after each change.
4. Check it from the repository's folder:

```bash
npm run validate -- public/mods/my-mod/
```

Problems name the file and the field, for example `my-mod/npcs/fern.yaml: look.tint: Required`. The game shows the same list instead of starting. In a dev build you can continue anyway, without the broken entries.

Editors with a YAML language server (such as VS Code with the YAML extension) complete and check fields as you type, thanks to the `# yaml-language-server:` line at the top of each file. `npm run dev` generates the schemas it points to.

## mod.yaml

```yaml
id: my-mod
name: More Folks
version: 0.1.0
game_version: ">=0.1 <0.2"
depends: [base]
files:
  npcs: [npcs/fern.yaml]
  dialogue: [dialogue/fern.ink]
  names: [names.yaml]
  audio: [audio/audio.yaml]
patches: []
```

- List every file; patterns like `npcs/*.yaml` don't work, and a file that isn't listed isn't loaded.
- `files` can have `config`, `map`, `npcs`, `dialogue`, `quests`, `items`, `lineup`, `names` and `audio`.
- `depends` names packs that must be loaded before yours.
- Ids use lowercase letters, digits, `_` and `-`.

## Loading packs

- **By URL:** `?mods=/mods/one/,/mods/two/` loads packs after the ones in `index.json`, from left to right. A pack can also be on another server, if that server allows cross-origin requests (CORS).
- **For good:** add the id to `packs` in `public/mods/index.json`, after `base`. The folder must have the same name as the id.

## Adding, replacing and patching

Every entry has an id with its type in front: `npc/gus`, `act/molehill`, `audio/fire_crackle`. The browser console lists what each pack overrides.

- **Add:** use a new id.
- **Replace:** use an existing id. The later pack wins, and the whole entry is replaced. Names are entries of their own, so this changes one act's name and no other:

  ```yaml
  # names.yaml
  acts:
    molehill: "The Midnight Moles"
  ```

- **Patch:** change single fields of an existing entry, in `mod.yaml`. Fields you leave out stay as they are, but **lists are replaced whole**, so repeat the items you want to keep:

  ```yaml
  patches:
    - target: act/molehill
      op: merge
      value: { audio: stage_midnight_moles, bpm: 118 }
  ```

- **Remove:** `{ target: npc/gus, op: remove }`. If something else still needs the entry, such as a quest's giver, validation tells you.

A dialogue file's id is its file name, so a `dialogue/sunny.ink` in your pack replaces Sunny's conversation.

## People

`npcs/fern.yaml`:

```yaml
id: fern
name: Fern
look: { height: 1.68, build: 0.3, hair: long, tint: "#f2d21b", prop: hat }
dialogue: fern.ink
schedule:
  - { from: "Sat 11:00", to: "Sun 10:00", activity: wander, area: camp_west }
```

- **Schedule:** entries run in order and can't overlap. Outside them, the person isn't there. The game starts on Saturday at 19:00.
- **Activities:** `wander`, `dance` and `watchStage` go well with an `area`; `sit`, `strum`, `talk`, `eat` and `sleep` with a `place` (a campfire or a tent). `strum` needs `prop: guitar`. Areas and places are in the base pack's `map.yaml`.
- **Seats:** everyone who ever sits at a place shares its circle of seats. Someone new at a campfire moves the others up a little.
- **Dialogue** is optional. Without it, the person can't be talked to.

## Conversations

Conversations are written in [Ink](https://github.com/inkle/ink/blob/master/Documentation/WritingWithInk.md), one file per person, and start at `=== start ===`:

```ink
=== start ===
{ flag("met_fern"): -> again }
Hey! I'm Fern. I wasn't here a minute ago, was I? # speaker: fern
* [You weren't. Where did you come from?]
    From a folder full of text files, man. # speaker: fern # flag: met_fern
    * * [Glad you made it out, Fern.] -> END

=== again ===
Good to see you. # speaker: fern
* [See you around, Fern.] -> END
```

Ink can **ask** about the game: `flag("x")`, `has_item("x")`, `quest_state("x")` (`not_started`, `active`, `done` or `failed`), `hour()`, `is_night()`, `current_act()` (its name, or empty) and `npc_name("x")`.

It can **change** the game only through tags:

| Tag | Effect |
|---|---|
| `# flag: met_fern` | Remember something |
| `# quest: start lost_harmonica` | Start a quest |
| `# give: harmonica` | Give the player an item (they carry at most one of each) |
| `# take: harmonica` | Take an item from the player |
| `# speaker: fern` | Say who is speaking |

- Write ids in tags out in full, not as Ink variables. During a conversation, the game accepts only the changes named in that person's own file.
- `INCLUDE` doesn't work.
- In the base game the player always gets the last, friendly word: end on a choice that leads straight to `-> END`.

## Quests and items

Look at the base pack's `quests/lost_harmonica.yaml` and `items.yaml`. An objective is done when its condition holds. Conditions are built from `flag`, `has_item`, `quest_state`, `act_playing`, `time_between`, `all`, `any` and `not`.

**Items lying around** are `spawns` in a quest:

- A spawn is there while its `while` condition holds.
- It can be picked up once and never comes back. To offer the item again, add a second spawn with its own id.
- Spawn ids must be unique across all quests of all packs.

## Bands

An act in `lineup.yaml` has its times, sound, tempo and players. Its display name is in `names.yaml`. Patching an act is usually easiest, because a `lineup.yaml` also has to name the `stage` and `changeover_audio`, and replaces those. Add the `sign` too, or the stage sign stops showing the acts.

If you publish your pack, invent band names, and don't use real recordings unless you have the rights.

## Sounds

Each sound has an entry in `audio/audio.yaml`, with paths relative to `audio/`:

```yaml
- id: owl
  category: ambienceSpot
  files: { opus: ambience/owl.ogg, aac: ambience/owl.m4a }
  source:
    title: "Owl at night"
    author: someone
    url: https://freesound.org/s/123456/
    license: CC-BY-4.0
    modified: "trimmed, mono"
```

- **Files:** give at least one of `opus`, `aac` and `wav`.
- **Category:** `stage`, `music` (campfires), `voices`, `ambienceSpot` (a sound at one place), `ambience` (the background all around) or `sfx`. It decides how far the sound carries.
- **Mono or stereo:** sounds with a place in the world must be mono. Bands on the stage are stereo, one channel per speaker tower, and so are `ambience` backgrounds.
- **Loops:** with a `bpm`, the loop must hold a whole number of beats. An act's or guitarist's `bpm` should match the sound's.
- **Licence:** `CC0-1.0`, `CC-BY-3.0`, `CC-BY-4.0`, `CC-BY-NC-3.0` or `CC-BY-NC-4.0`. The last two need `allow_nc: true` in `mod.yaml`. All CC-BY licences need a `url`.
- **Credits:** the game's Credits screen is made from these entries, so fill them in with care.
- `generated: true` is only for this repository's own placeholder sounds. Leave it out.

**Background through the day.** `audio.beds` in the config names one `ambience` sound each for `dawn`, `day`, `dusk` and `night`; they fade into each other with the light. To change only the night:

```yaml
patches:
  - target: config/main
    op: merge
    value: { audio: { beds: { night: my_night } } }
```

**Sounds on the map** are in a region's `sounds`, at a prop or a point. `phases` limits a sound to times of day:

```yaml
- { id: owl_1, audio: owl, phases: [dusk, night], at: { x: 20, z: 170 }, height: 6 }
```

`sounds` is a list, so a patch to `region/festival_hill` has to repeat the existing ones. The same goes for its `props` and `areas`.

## Saved games

- Each set of packs has its own saved game, and the order counts: `base, a, b` and `base, b, a` are different sets. Trying a mod never touches the normal game's save.
- Saves of other sets stay in the browser. Load the same packs in the same order to continue one.
- **Raise `version` in `mod.yaml` when your changes make old saves senseless.** Players then start a new game with that set. For small changes, leave it.
- Even without a new version, a save is refused if it no longer fits: a quest it started has other objectives, something it knows is gone, or a person was added or removed.

## What mods can't do

Mods are data only: no scripts, no new kinds of props or activities, and no 3D models yet. [ideas.md](ideas.md) has plans for some of this.
