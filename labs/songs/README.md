# Fill-in-the-word songs

Three traditional public-domain nursery songs: Twinkle, Twinkle, Little Star;
Row, Row, Row Your Boat; and Old MacDonald Had a Farm.
The melody is synthesized with Web Audio. Lyrics are cheerful spoken lines timed
to the melody, generated with edge-tts (en-US-AvaMultilingualNeural).

- Regenerate audio: `python3 labs/songs/generate_audio.py`
- Run the current listener and song regression checks with `node --test shared/labs-listener.test.cjs` from the repository root.
- The older browser script assumes four basic Twinkle blanks and accepts a constant pitch test sound. Those expectations are obsolete.

Basic mode has two turns per song. The listening budget of 7.9 seconds
includes microphone permission and hints. The next sung segment supplies
the missing lyric when time runs out. The parent can approve or skip by
touch, Space or Right Arrow. A denied or ignored request leaves the rest
of that song in parent-assisted mode.
