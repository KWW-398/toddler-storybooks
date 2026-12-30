# Fill-in-the-word songs

Three traditional public-domain nursery songs: Twinkle, Twinkle, Little Star;
Row, Row, Row Your Boat; and Old MacDonald Had a Farm.
The melody is synthesized with Web Audio. Lyrics are cheerful spoken lines timed
to the melody, generated with edge-tts (en-US-AvaMultilingualNeural).

- Regenerate audio: `python3 labs/songs/generate_audio.py`
- Browser test: `python3 labs/songs/songs.headless_check.py`
- Test a deployed page: `SONGS_URL=https://toddler-storybooks.vercel.app/labs/songs/ python3 labs/songs/songs.headless_check.py`
