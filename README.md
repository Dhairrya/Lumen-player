# Lumen

Synced lyrics, a spinning vinyl and cinematic dreamy visuals for **whatever is playing in the Spotify desktop app**.
No sign-in, no Spotify developer account, no user limit — Spotify itself plays the music, Lumen just watches and reacts.

## Use it
1. Install and open the **Spotify desktop app** and play a song.
2. Open Lumen. It picks the song up automatically. Prev / next / pause / seek in Lumen control Spotify.

- **macOS:** the first time, allow Lumen to control Spotify when asked (System Settings → Privacy & Security → Automation).
  The app is unsigned, so the first launch is right-click → Open.
- **Windows:** works through Windows' media session. Windows may show a SmartScreen notice for an unsigned app: More info → Run anyway.
- Lyrics come from [LRCLIB](https://lrclib.net). Songs without synced lyrics just play with the visuals.
- Keys: `1`–`5` change lyric style, `[` / `]` nudge lyric timing.

## Run from source
```
npm install
npm start
```

## Build installers
```
npm run dist        # builds for the OS you are on (.dmg on Mac, .exe on Windows)
```
Or push a tag (`git tag v1.0.0 && git push --tags`) and GitHub Actions builds both and attaches them to a Release.

`src/index.html` is generated from the website version: `python3 build-renderer.py ../index.html src/index.html`.
