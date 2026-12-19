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
