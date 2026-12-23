=== start ===
{
- quest_state("lost_harmonica") == "done": -> thanks_again
- quest_state("lost_harmonica") == "active" && has_item("harmonica"): -> return_it
- quest_state("lost_harmonica") == "active": -> still_looking
- flag("met_sunny"): -> again
}
Hey, friend. You've got kind eyes. Can I ask you something? # speaker: sunny
* [Sure, what's up?] -> problem
* [Maybe later.]
    Peace, man. Catch the next set if you can. # speaker: sunny # flag: met_sunny
    * * [Peace, Sunny.] -> END

= problem
I lost my harp. My harmonica. Somewhere by the tents, I think, back when it was still light.
{ is_night(): Hard to find anything out there now. }
* [I'll keep an eye out.]
    You're beautiful, you know that? # speaker: sunny # quest: start lost_harmonica # flag: met_sunny
    * * [So are you, Sunny.] -> END
* [Can't help, sorry.]
    That's cool. It'll find its way home. # speaker: sunny # flag: met_sunny
    * * [I hope so. Keep playing.] -> END

=== still_looking ===
Any luck? It's a little Hohner thing, all scratched up. Over by the tents, I think. # speaker: sunny
* [I'll keep looking.] -> END

=== return_it ===
Hey, kind eyes. Any luck? # speaker: sunny
* [Hold out the harmonica.]
    No way! You found it! # speaker: sunny # take: harmonica # flag: harmonica_returned
    { current_act() != "": I'm gonna play this for {current_act()}... well, along with them anyway. | I'm gonna play it till the sun comes up. } # speaker: sunny
    * * [Play one for me.] -> END

=== thanks_again ===
Hey, it's my hero. Pull up a log. # speaker: sunny
* [Good to see you, Sunny.] -> END

=== again ===
Hey, kind eyes. You came back. # speaker: sunny
* [What did you want to ask me?] -> start.problem
* [Couldn't stay away, Sunny.] -> END
