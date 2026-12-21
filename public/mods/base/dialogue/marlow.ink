// Marlow, one of the talkers at campfire 2. Facts used: history.md §4 (Hog Farm kitchen) and §5 (Friday's rain, the mud).
=== start ===
{ flag("met_marlow"): -> again }
Pull up some ground, friend. It's only a little damp. # speaker: marlow
* [Only a little?]
    Ha. Friday it came down hard, and the whole field's been soup ever since. # speaker: marlow
    -> food
* [Thanks, I'm just passing.]
    Peace. Mind the mud on the way down. # speaker: marlow # flag: met_marlow
    * * [Peace, Marlow.] -> END

= food
You eaten anything today? # speaker: marlow
* [Not really.]
    Go down the hill to the Hog Farm. They're handing out food for free, no questions. # speaker: marlow # flag: met_marlow
    * * [Thanks, man. That's kind.] -> END
* [I brought my own.]
    Smart. Half these people came with a blanket and a smile. # speaker: marlow # flag: met_marlow
    * * [A smile goes a long way.] -> END

=== again ===
{ current_act() != "": You hear that? {current_act()}. We can hear it fine from up here. | Quiet up there right now. They're setting up for the next one. } # speaker: marlow
* [Good spot you've got here.] -> END
