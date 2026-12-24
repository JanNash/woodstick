// Fern, the example mod's camper. General talk only; no historical facts.
=== start ===
{ flag("met_fern"): -> again }
Hey! I'm Fern. I wasn't here a minute ago, was I? # speaker: fern
* [You weren't. Where did you come from?]
    From a folder full of text files, man. It's cosy in there. # speaker: fern # flag: met_fern
    * * [Glad you made it out, Fern.] -> END
* [Are you heading down to the stage?]
    { is_night(): In the dark? | Later, maybe. } I like it up here. You hear the music and still find your shoes. # speaker: fern # flag: met_fern
    * * [Smart. Keep an eye on those shoes.] -> END

=== again ===
{ current_act() != "": That's {current_act()} down there. Good, huh? | Quiet right now. Listen to that fire. } # speaker: fern
* [Lovely. See you around, Fern.] -> END
