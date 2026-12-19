# Manual listening tests

From plan §8.2. Run them in Firefox (plan §0.12) with closed-back headphones, with OS spatial audio (AirPods head
tracking, Windows Sonic, Dolby Atmos for headphones) turned off, and with the master
volume at a fixed level (pause menu → Volume, 80 %). Each test is pass/fail. Note the
browser, the commit and the result.

Until real recordings arrive, the sounds are generated placeholders (`npm run gen-audio`,
plan §0.6): a strummed guitar, a band loop, chatter and fire crackle. Judge the
spatial behaviour, not how good the sounds are.

Start: `npm run dev`, click to enter, F3 shows the audio rows (distance, gain, LPF,
active/virtual). You start next to campfire 1 at Sat 19:00, with Sunny's guitar about
5 m away and the stage about 140 m away.

| # | Test | From | Pass when |
|---|------|------|-----------|
| 1 | Foreground vs. background | M4 | At 5 m from the guitar it dominates, and the stage stays clearly audible underneath. |
| 2 | Front/back | M4 | Facing the guitar, turn 180°. It moves smoothly around to the back and doesn't jump or collapse to the centre. |
| 3 | Left/right sweep | M5 | Walk in a circle around the chatter group (campfire 2). The voices track direction continuously. |
| 4 | Distance | M4 | Walk from the guitar (2 m) to 50 m away. It gets quieter, duller and more reverberant, and is gone or nearly inaudible by about 60 m. |
| 5 | Stage presence | M4 | From the far edge of the map (south, z ≈ 250) the stage is still the main background sound, never silent, and sounds big and distant. Walk slowly between 50 m and 150 m from the stage: no flanging or whooshing. |
| 6 | Dialogue focus | M8 | Open a dialogue near the stage path. The background ducks noticeably but not unnaturally, and comes back smoothly. |
| 7 | Day/night | M10 | Fast-forward through dusk. Crickets fade in with no dip or jump in overall loudness. |
| 8 | Act change | M6 | The crossfade between acts is clean, with no clicks. |
| 9 | Mode switch | M10 | Headphones → speakers → (surround, if available) while sound is playing. No pops longer than 100 ms. On surround hardware, a source walking around is heard from each speaker in turn, and the test tone circle is correct. |
| 10 | Browser matrix | — | Dropped: Firefox only (plan §0.12). |
| 11 | Pause duck | M4 | Esc: everything drops by about 12 dB within a fraction of a second; Resume brings it back without a click. |
| 12 | Volume | M4 | The Volume slider changes loudness smoothly (no zipper noise while dragging), and the setting survives a reload. The Time slider's setting also survives a reload. |
| 13 | Attention focus | M4 | Next to the guitar, turn slowly towards it: the stage sinks back and gets duller over about a second; turn away and it returns. No pumping, and the fire crackle doesn't change. |

The "From" column is the milestone that makes the test possible. Tests from later
milestones are skipped until then.
