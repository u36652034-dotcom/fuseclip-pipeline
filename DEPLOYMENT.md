# Deployment Guide — FuseClip Linux 0.75.1 + CLI / MCP / Web UI wrapper

Updated build: 2026-11-27. Package: `fuseclip-linux-0.75.1-cli-mcp-webui-20261127.zip`.
This is the FuseClip 0.75.1 Linux repack plus the wrapper that drives the real
FuseClip app (CLI, MCP server, and a step-by-step Web UI). The wrapper only
wraps and drives the app. Rendering, cutting, face tracking, caption styles
and the LLM connection are FuseClip's own features, not re-implemented here.

## What is in the package

- `install.sh`, `uninstall.sh`, `MANIFEST.sha256`, `README.md` — the FuseClip
  Linux kit itself (Electron 43.4.1, whisper.cpp CPU-only, ffmpeg 7.0.2 static,
  onnxruntime 1.22.0). `payload/` holds the app; `tools/` holds the bundle
  utilities; `launcher/` and `packaging/` hold the desktop entry.
- `fuseclip-mcp/` — the wrapper:
  - `fuseclip-cli.mjs` — `fuseclip-cli` command (probe, transcribe, trim,
    captions export, viral draft scoring, `app` commands).
  - `mcp-server.mjs` — `fuseclip-mcp` MCP server (21 tools).
  - `app-driver.mjs` — drives the real FuseClip app over CDP (port 9222):
    launch, open a video, set wizard fields, select a caption preset,
    configure the AI provider, start clipping, read render outputs.
  - `web/server.mjs` + `web/index.html` — the Web UI wizard
    (Select Video → Viral Clips → Edit → Render) on http://127.0.0.1:8901/.
  - `web/presets/*.gif` — animated previews of all 18 real caption presets,
    captured from the app's own style cards (240×80, looping, transparent).
  - `real-presets.json` + `REAL-PRESETS.md` — the app's 18 real caption
    presets (Mumbai, Numaya, Josh, Aks, Rawani, Headline, Rang, Noor, Lehar,
    Orbit, Bayan, Lakeer, Uchhaal, Ali Abdaal, Karachi, Lafz, Shamani, Saaf).
  - `README.md`, `ANALYSIS.md`, `REAL-PRESETS.md` — wrapper docs.
  - `test.sh` — 93 checks for the wrapper (run: `bash fuseclip-mcp/test.sh`).
  - `dev-*.mjs`, `dev-watch.sh` — small CDP helper scripts used during
    development (click by text, read page text, watch a render).
- `install-wrapper.sh` — links `fuseclip-cli` and `fuseclip-mcp` into
  `~/.local/bin` (run after `./install.sh`).
- `DEPLOYMENT.md` — this file.

## Requirements

- Linux x86_64, Node.js 18 or newer (Node 24 verified), ~1 GB free disk for
  the install, plus space for videos and outputs.
- No GPU needed. No X server needed: the app runs under `xvfb-run`
  (`sudo apt install xvfb` on Debian/Ubuntu if it is missing).
- Whisper models are NOT in this package. The first transcription downloads
  the model into `~/.cache/fuseclip-whisper/` (tiny is small; turbo is
  ~1.6 GB). Keep that cache between installs if you can.
- Your AI provider key is NOT in this package and is never shipped in it.
  See "AI provider" below.

## Install

```sh
unzip fuseclip-linux-0.75.1-cli-mcp-webui-20261127.zip
cd fuseclip-linux-0.75.1-cli-mcp-webui
./install.sh            # installs FuseClip to ~/.local/opt/fuseclip, adds the `fuseclip` command
./install-wrapper.sh    # links fuseclip-cli and fuseclip-mcp into ~/.local/bin
fuseclip-cli doctor     # checks ffmpeg, ffprobe, whisper, GUI, models, disk
```

`install.sh` is idempotent: re-running it over an existing install is safe.
The wrapper commands need `~/.local/bin` on your PATH
(`export PATH="$HOME/.local/bin:$PATH"`).

## Start the Web UI

```sh
node fuseclip-mcp/web/server.mjs
# → http://127.0.0.1:8901/
```

Keep it running in the background for a session:

```sh
nohup node fuseclip-mcp/web/server.mjs > fuseclip-mcp/logs/web-8901.log 2>&1 &
```

The wizard is the main flow: pick a video, find viral clips, pick a caption
style on the Edit step (each card shows its animated GIF preview), then Render.
The Render step hands the project to the real FuseClip app, which does the
rendering itself. Finished clips appear in the queue and play in the player.
`/live` shows what the backend is doing right now.

## AI provider (required for viral discovery)

Viral discovery needs an AI provider configured in the app. Two options:

1. **OpenAI-compatible (recommended):** in the app, Settings → AI Provider →
   OpenAI-compatible. Example with Sensenova:
   - Base URL: `https://token.sensenova.ai/v1`
   - Model: `sensenova-6.8-flash-lite`
   - API key: your own key (paste it in the app's Settings form; it is stored
     in the app's own settings, not in this package).
   - Or from the CLI: `fuseclip-cli app provider --base-url <url> --model <id>`
     (the key is read from `~/workspace/clipfinish/.clipfinish.key` when that
     file exists; otherwise enter it in the app).
2. **Manus:** sign in to Manus in the app. Needs a working Manus login.

"Start clipping" stays disabled until a provider is configured.

## Expose the Web UI publicly (optional)

The Web UI only listens on localhost. To show it to someone else, forward
port 8901 with a tunnel. Example with tunnl.gg:

```sh
ssh -n -T -R 80:localhost:8901 proxy.tunnl.gg host=127.0.0.1:8901 output=json
```

That prints a public `https://<name>.tunnl.gg` URL. Limits: 24 h max lifetime,
2 h idle timeout, 5 GB/day. The host key fingerprint to trust is
`SHA256:5uQ6VobmUpY4wyMmm5jnAwFtt3aX06WYDDM4ER+2WUw` (ed25519) — verify it
with `ssh-keygen -lf` before adding it to `~/.ssh/known_hosts`.

Note: a VM or machine restart kills the web server, the tunnel and the app.
Restart them with the commands above. Your files under `~/workspace` and
`~/.config/fuseclip` survive restarts; running processes do not.

## How rendering works

1. The wizard prepares the project (video, settings, approved clips, preset).
2. Step 4 hands it to the real app via `app-driver.mjs` (CDP on port 9222).
3. The app transcribes (its own whisper), finds clips (its own LLM call),
   renders with face tracking and canvas captions, and saves finished clips
   under `~/Videos/FuseClip/<project>/`.
4. The wizard polls the app's project file and shows finished clips as they
   appear. The app's outputs are 1080×1920 9:16 h264.

For smooth in-browser preview, the wizard serves a `-faststart` copy of a
video when one sits next to the original (moov atom at the front). The
originals are never modified.

## What changed in this build (vs the 2026-11-26 ZIP)

- The wrapper now drives the real app (CDP) instead of a local ffmpeg/ASS
  render pipeline. The invented caption presets and local render chain are
  deleted; rendering and caption styles are the app's own.
- `app-driver.mjs` added: launch, open, set fields, select preset, configure
  provider, start clipping, watch outputs.
- All 18 real caption presets, with animated GIF previews in the Styles list.
- Finished clips are playable in the wizard player (it streams the app's
  output folder, `~/Videos/FuseClip/<project>/`).
- Step 1 re-selecting the same video no longer wipes the project's clips.
- The video player waits for metadata before seeking, so clips no longer show
  a black frame on seek.
- The queue now shows "Rendering in the app…" while a clip renders instead
  of "Queued".

## Troubleshooting

- `fuseclip --version` fails with "Missing X server": normal on a headless
  machine. Run the GUI under `xvfb-run -a fuseclip --remote-debugging-port=9222`.
- "Start clipping" disabled: no AI provider configured (see above).
- "No project open in the app": the app was closed or the machine restarted.
  Relaunch it (`fuseclip-cli app launch`) and reopen the video
  (`fuseclip-cli app open <video>`); the app reuses its saved project.
- Web UI shows a demo/test video instead of yours: the wizard opens the most
  recently updated project. Pick your video again in Step 1, or delete the
  stale project file under `fuseclip-mcp/state/projects/`.
- Player black on seek: the source file has its index (moov) at the end.
  The wizard serves a `-faststart` copy automatically when one exists; make
  one with the bundled ffmpeg:
  `ffmpeg -i input.mp4 -c copy -movflags +faststart input-faststart.mp4`.
- `/tmp` is small on some machines (tmpfs). If a render complains about disk
  space, run it with `TMPDIR=$HOME/<project>/_tmp`.
- Tests: `bash fuseclip-mcp/test.sh` (93 checks, all should pass).

## Uninstall

```sh
./uninstall.sh            # removes the FuseClip app
rm ~/.local/bin/fuseclip-cli ~/.local/bin/fuseclip-mcp
```

Your videos, projects (`~/.config/fuseclip/projects/`) and rendered clips
(`~/Videos/FuseClip/`) are left untouched.
