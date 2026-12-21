// Otis, a talker at campfire 2. Keeps to general talk; no specific facts.
=== start ===
{ flag("met_otis"): -> again }
{ hour() < 5: Can't sleep either, huh? | Evening. } # speaker: otis
* [How long have you been here?]
    Since Thursday. Drove up from the city with four guys in a VW. The car's still out on the road somewhere. # speaker: otis # flag: met_otis
    * * [Hope you find it again. Take care, Otis.] -> END
* [Just saying hi.]
    Hi back. # speaker: otis # flag: met_otis
    * * [Good to meet you.] -> END

=== again ===
Still here. Still listening. # speaker: otis
* [Me too. Enjoy the music.] -> END
