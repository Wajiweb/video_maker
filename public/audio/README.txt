Optional CC0 Audio Pack Folder (public/audio/)
================================================

By default, Zed-King Studio synthesizes all background music and sound effects
100% offline in the browser via Web Audio (src/audio/sfxSynth.ts).

You can override any track or sound effect globally in two ways:
1. Upload custom .mp3 / .wav / .m4a files directly in the app's "Sound Pack" modal
   (stored locally in browser IndexedDB `zedking_audio_pack_v1`).
2. Drop royalty-free (CC0) MP3 files directly into this folder using these exact filenames:

Background Music (looped & automatically ducked under speech):
- bgm-suspense.mp3
- bgm-upbeat.mp3
- bgm-calm.mp3

Sound Effects:
- sfx-deep_boom.mp3
- sfx-whoosh.mp3
- sfx-pop.mp3
- sfx-ding.mp3
- sfx-tick.mp3

Missing files fall back silently to built-in Web Audio synthesis with zero errors.
