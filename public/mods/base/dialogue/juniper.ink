// Juniper, a talker at campfire 2. Facts used: history.md §1 (the stage's revolving turntable).
=== start ===
{ flag("met_juniper"): -> again }
Hi! Did you come from down by the stage? # speaker: juniper
* [I did.]
    Is it true the stage turns around? Somebody said they set up the next band on the back half. # speaker: juniper
    * * [That's what I heard too.]
        Wild. Like a record on a turntable. # speaker: juniper # flag: met_juniper
        * * * [Ha, I like that. See you, Juniper.] -> END
    * * [No idea.]
        I'll go look for myself later. # speaker: juniper # flag: met_juniper
        * * * [Tell me what you find.] -> END
* [No, I've been up here.]
    It's nicer up here anyway. You can see everybody. # speaker: juniper # flag: met_juniper
    * * [It really is. Nice talking to you.] -> END

=== again ===
{ is_night(): All those little fires on the hill. It's like the sky came down. | It's going to be a long night, I can feel it. } # speaker: juniper
* [Beautifully put.] -> END
