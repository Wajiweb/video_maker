Optional CC0 Audio Pack Folder (public/audio/)
================================================

By default, OpenGen synthesizes all background music, ambience and sound effects
100% offline in the browser via Web Audio (src/audio/bgmSynth.ts,
src/audio/ambienceSynth.ts, src/audio/sfxSynth.ts).

You can override any track or sound effect globally in two ways:
1. Upload custom .mp3 / .wav / .m4a files directly in the app's "Sound Pack" modal
   (stored locally in browser IndexedDB `zedking_audio_pack_v1`).
2. Drop royalty-free (CC0) MP3 files directly into this folder using these exact filenames:

Background Music (looped & automatically ducked under speech):
- bgm-suspense.mp3
- bgm-upbeat.mp3
- bgm-calm.mp3

The other moods (lofi, cinematic, comic, documentary) have no pack slot on purpose: the
Sound Pack stays at exactly 8 slots (3 BGM + 5 SFX), and those four are always synthesized
from their own bar/beat patterns. Scene ambience (rain, city, forest, market, ...) likewise
has no pack slot and is always procedural.

Sound Effects:
- sfx-deep_boom.mp3
- sfx-whoosh.mp3
- sfx-pop.mp3
- sfx-ding.mp3
- sfx-tick.mp3

Missing files fall back silently to built-in Web Audio synthesis with zero errors.
