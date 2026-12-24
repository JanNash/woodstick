# Manual listening tests

Current milestone: M11

From plan §8.2. Run them in Firefox (plan §0.12) with closed-back headphones, with OS spatial audio (AirPods head
tracking, Windows Sonic, Dolby Atmos for headphones) turned off, and with the master
volume at a fixed level (pause menu → Volume, 80 %). Each test is pass/fail. Note the
browser, the commit and the result.

Until real recordings arrive, the sounds are generated placeholders (`npm run gen-audio`,
plan §0.6): a strummed guitar, a band loop, chatter and fire crackle. Judge the
spatial behaviour, not how good the sounds are.

Start: `npm run dev`, click to enter. C opens a checklist of these tests for the current
milestone (dev builds or with the cheat code; L frees the mouse to tick without pausing; Go jumps to the test's time and place).
H (or F3) shows the debug HUD with the audio rows (distance, gain, LPF,
active/virtual). You start next to campfire 1 at Sat 19:00, with Sunny's guitar about
5 m away and the stage about 140 m away.

| # | Test | From | Pass when | Go |
|---|------|------|-----------|------|
| 1 | Foreground vs. background | M4 | At 5 m from the guitar it dominates, and the stage stays clearly audible underneath. | Sat 19:00 @ campfire_1 |
| 2 | Front/back | M4 | Facing the guitar, turn 180°. It moves smoothly around to the back and doesn't jump or collapse to the centre. | Sat 19:00 @ campfire_1 |
| 3 | Left/right sweep | M5 | Walk in a circle around the chatter group (campfire 2). The voices track direction continuously. | Sat 19:00 @ campfire_2 |
| 4 | Distance | M4 | Walk from the guitar (2 m) to 50 m away. It gets quieter, duller and more reverberant, and is gone or nearly inaudible by about 60 m. | Sat 19:00 @ campfire_1 |
| 5 | Stage presence | M4 | From the far edge of the map (south, z ≈ 250) the stage is still the main background sound, never silent, and sounds big and distant. Walk slowly between 50 m and 150 m from the stage: no flanging or whooshing. | Sat 19:30 @ 0,250 |
| 6 | Dialogue focus | M8 | During an act, step up to a talker at campfire 2 and press E. Within about half a second the stage drops (about 8 dB) and gets duller, the other chat drops a little; it doesn't sound unnatural. Leave: it all comes back smoothly over about a second. | Sat 21:10 @ campfire_2 |
| 7 | Day/night | M10 | Fast-forward through dusk (T). The sound of the field changes from a distant crowd and wind to crickets, with no dip, jump or click. | Sat 19:30 @ hillside |
| 8 | Act change | M6 | The crossfade between acts is clean, with no clicks. | Sat 20:25 @ stage_front |
| 9 | Mode switch | M10 | P, open Sound, and switch "Listening on" between Headphones and Stereo speakers a few times: at most a very short dip, no pops. Surround isn't offered on a stereo device. | Sat 21:10 @ campfire_1 |
| 10 | Browser matrix | — | Dropped: Firefox only (plan §0.12). |  |
| 11 | Pause duck | M4 | P: everything drops by about 12 dB within a fraction of a second; Resume brings it back without a click. | Sat 19:00 @ campfire_1 |
| 12 | Volume | M4 | The Volume slider changes loudness smoothly (no zipper noise while dragging), and the setting survives a reload. The Time slider's setting also survives a reload. |  |
| 13 | Attention focus | M4 | Next to the guitar, turn slowly towards it: the stage sinks back and gets duller over about a second; turn away and it returns. No pumping, and the fire crackle doesn't change. | Sat 19:00 @ campfire_1 |
| 14 | Band in time | M6 | At an act, stand near the stage on the left, then on the right: the drummer's sticks and the strums match what you hear from both sides. | Sat 21:10 @ -20,8 |

The "From" column is the milestone that makes the test possible. Tests from later
milestones are skipped until then. "Go" is where the checklist's Go button
puts you: a festival time and/or `@ place` (a prop or area id from map.yaml, or `x,z` in
metres), optionally `> place` to face. At a prop you stand 4 m south of it facing it;
elsewhere you face the stage. Go also sets the clock to the default speed (real time).

## Visual checks (M6)

| # | Check | From | Pass when | Go |
|---|-------|------|-----------|----|
| V1 | Acts | M6 | Press N through the evening: at least 3 acts, each with its name on the sign ("On stage" / "Up next"), its own music and its band on the deck. | Sat 20:25 @ stage_front |
| V2 | Band | M6 | The players hold the right instruments (guitars, bass, drum kit, keys, mic, horns, congas) and move on the beat. | Sat 21:10 @ stage_front |
| V3 | Walking | M6 | At 24× (Time slider in the pause menu), campers walk from the camps to the stage from 19:15 to 19:40 (the HUD's npcs lines show who is walking) without sliding their feet, and get round tents and the mix platform. | Sat 19:13 @ 0,110 > camp_west |
| V4 | Dancers | M6 | Dancers in front of the stage move on the beat. | Sat 21:10 @ stage_front |
| V5 | Bedtime | M6 | After 02:00 everyone walks to their tent and lies down beside it, at real time and at a fast slider speed (at fast speeds some appear rather than walk). | Sun 02:05 @ tent_02 |
| V6 | Chatter | M6 | The campfire-2 chat fades out when the talkers leave and Sunny's guitar stops when he goes to bed. | Sun 00:50 @ campfire_2 |

## Visual checks (M7)

Press **Y** first to turn off "always day" (dev); it's on by default.

| # | Check | From | Pass when | Go |
|---|-------|------|-----------|----|
| V7 | Moods | M7 | 07:00, 13:00, 19:30 and 23:00 each look clearly different: misty and pale in the morning, neutral at midday, warm at dusk, cool and starry at night. | Sun 07:00 @ hillside > main_stage |
| V8 | Stage beacon | M7 | At night the stage is the brightest thing you can see, from the hilltop and from the camps: bulbs glowing, four spot beams from the towers onto the band. | Sat 23:00 @ camp_west > main_stage |
| V9 | Stage lights follow the show | M7 | At an act boundary (N) the spots drop to dim during changeover and come back up for the next act; nothing pops. | Sat 22:55 @ stage_front > main_stage |
| V10 | Campfire | M7 | The fire has a flame, rising embers and a warm flickering glow on the ground and on the people sitting round it; it is not blown out white. | Sat 23:00 @ campfire_1 |
| V11 | Fog and mist | M7 | Looking towards the sunset the haze is golden; at dawn low mist lies over the field; distant hills fade into the fog. | Sat 20:05 @ hillside > main_stage |
| V12 | Shadows | M7 | At midday people, tents and towers cast shadows that don't shimmer when you walk. | Sun 13:00 @ stage_front |
| V13 | Frame rate | M7 | Still 60 fps (F3 HUD) on the reference laptop at 23:00 in front of the stage and at a campfire. | Sat 23:00 @ stage_front > main_stage |

## Interaction checks (M8)

| # | Check | From | Pass when | Go |
|---|-------|------|-----------|----|
| V14 | Talk prompt | M8 | Walk up to Sunny (or a talker at campfire 2): "E: Talk to …" appears only while you look at them from within about 3 m, and not at people who are asleep or have nothing to say. | Sat 21:10 @ campfire_1 |
| V15 | Conversation | M8 | Press E: you stop (W A S D do nothing), they stop what they're doing and turn to you, your view turns to their face, and the mouse pointer appears. | Sat 21:10 @ campfire_2 |
| V16 | Replies | M8 | Replies work with the 1–4 keys and with a click. Every conversation ends with a friendly reply of yours; after you pick it, the panel closes by itself a moment later and you look around with the mouse again. | Sat 21:10 @ campfire_1 |
| V17 | Leave and pause | M8 | E mid-conversation closes it and you look around with the mouse straight away. P during a conversation pauses; Resume brings the panel back with the mouse free. | Sat 21:10 @ campfire_2 |
| V18 | Second visit | M8 | Talk to the same person again: they remember you (a different, short line). | Sat 21:10 @ campfire_2 |
| V19 | Cheat code | M8 | On the live site (P, then type the code and press Enter): a wrong code says so; the right one turns the cheats on without a reload. G and F then work, `/` lists the cheat keys, and it is all still on after reloading the page. "Turn off and restart" in the pause menu locks them again. | |

## Quest checks (M9)

| # | Check | From | Pass when | Go |
|---|-------|------|-----------|----|
| V20 | Quest start | M9 | Talk to Sunny and offer to help: "Quest started: The Lost Harp" appears at the top right with what to do. If you say no first, you can still ask again on the next visit. | Sat 21:10 @ campfire_1 |
| V21 | Find it | M9 | After V20, look around the tents southwest of the campfire: a small glint gives the harmonica away in the dark, and it isn't annoying up close. | Sat 21:10 @ campfire_1 > camp_west |
| V22 | Pick it up | M9 | Within about 3 m, looking at it: "E: Pick up Harmonica". E picks it up, it's gone from the ground, and a message says to bring it back. | |
| V23 | Bring it back | M9 | Back at the campfire, hold out the harmonica to Sunny: the quest is done, and the next time you talk to Sunny you're thanked as a hero. | Sat 21:30 @ campfire_1 |
| V24 | Messages | M9 | The messages are readable, stay long enough, and don't cover anything you need. | |
| V25 | Switching windows while saying goodbye | M9 | Pick a last reply and switch to another window at once (Cmd+Tab), then come back. When the conversation has closed, "Mouse free" shows, and a click on the game looks around again. | Sat 21:10 @ campfire_1 |

## Saving checks (M9b)

| # | Check | From | Pass when | Go |
|---|-------|------|-----------|----|
| V26 | Continue | M9b | Start Sunny's quest, pick up the harmonica, walk somewhere else and reload the page. "Continue" brings you back to the same place, view and time, and you still carry the harmonica: Sunny takes it. | Sat 21:10 @ campfire_1 |
| V27 | Coming back later | M9b | Close the tab or quit Firefox while playing, then open the game again: "Continue" is offered with the right festival time. | |
| V28 | New game | M9b | Reload and choose "New game": it asks first. "Keep my game" goes back, "Start over" begins on Saturday at 19:00 by the campfire, and Sunny doesn't know you. | |
| V29 | Settings stay | M9b | After "Start over", the volume, Time slider and cheats are as you left them. | |

## Sound settings checks (M10)

| # | Check | From | Pass when | Go |
|---|-------|------|-----------|----|
| V30 | Direction test | M10 | P, Sound, "Test: front, right, back, left": with headphones each tone comes from the side the button names, also while paused. Changing "Listening on" during the test stops it; pressing it again uses the new mode. | Sat 21:10 @ campfire_1 |
| V31 | Volume per kind of sound | M10 | Stage at 0 % silences the stage and nothing else; the same goes for Campfire music, Voices and Surroundings (fire, crickets, wind). | Sat 21:10 @ campfire_2 |
| V32 | Sound settings stay | M10 | After a reload, "Listening on" and the four volumes are as you left them. | |
| V33 | Crickets nearby | M10 | At night, walking around here, single crickets sit at fixed places in the grass and get clearly louder as you come closer; further off only a very faint chirping is left. By day they're silent. | Sat 23:00 @ -18,160 > campfire_2 |

## Mods and credits checks (M11)

For V34 to V36, add `?mods=/mods/example-mod/` to the address (locally: http://localhost:5173/?mods=/mods/example-mod/)
and start a new game. For V37 and V38, use the normal address again.

| # | Check | From | Pass when | Go |
|---|-------|------|-----------|----|
| V34 | A new camper | M11 | With the example mod: Fern, all in yellow with a hat, strolls around the tents. You can talk to Fern, you get the last word, and the next time Fern remembers you. | Sat 21:10 @ camp_west |
| V35 | Another band | M11 | With the example mod: the sign says "The Midnight Moles". Their music has a different tempo from Molehill's in V37, without clicks. | Sat 21:10 @ stage_front > stage_sign |
| V36 | Gus stays in the camp | M11 | With the example mod: H lists gus among the nearest people here. | Sat 21:10 @ camp_west |
| V37 | Without the mod | M11 | At the normal address your own saved game is offered. Molehill are on stage, and there is no Fern in the camp. | Sat 21:10 @ stage_front > stage_sign |
| V38 | Credits | M11 | "Credits" at the bottom left of the start screen and of the pause menu opens the list, without entering the game. "Back" returns to the same screen, and the licence link opens in a new tab. | |

## Surround speakers (M10)

For someone with a 5.1 or 7.1 setup: open `/audio-test.html` in your usual browser, and in
Firefox if possible, follow the page and send back the text from "Copy results". Then in the game (P, Sound), switch from
Stereo speakers to Surround while music plays: the gap should be no longer than about 0.1 s. The order of the 7.1
channels isn't in the Web Audio spec, so that layout is a guess until someone has tested it.

| Date | Browser | Layout | Result |
|------|---------|--------|--------|
| | | | no results yet |
