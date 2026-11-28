# FuseClip CLI + MCP + Web UI wrapper

Driver for **FuseClip 0.75.1** (Electron 43.4.1, installed at
`~/.local/opt/fuseclip`, command `fuseclip`). The wrapper is a
**pure driver of the real app** — it does not reimplement the app's
render, caption styles, face tracking, or viral discovery:

- **Backend = the FuseClip app itself.** WebCodecs canvas render,
  face tracking, the 18 canvas caption presets, and LLM viral
  discovery (Manus or an OpenAI-compatible endpoint) all run inside
  the app. The wrapper drives it over CDP
  (`app-driver.mjs`, `--remote-debugging-port=9222`) and by
  reading/writing the app's own project files in
  `~/.config/fuseclip/projects/`.
- **Wrapper = UI + MCP/CLI + driver.** The 4-step wizard, the CLI,
  and the MCP server are the control surface; they hand prepared
  projects to the app and poll the app's own render status.
- Local ffmpeg/whisper work the wrapper still does itself, using the
  engines FuseClip ships: probe, trim, edit, export sizes,
  transcription (bundled whisper-cli is the app's own transcription
  engine), caption **file** export (SRT/VTT/JSON/TXT), music,
  watermark, fixed-region face blur. These are pre/post-processing
  around the app, not a replacement for it.

What the wrapper no longer does: no ASS caption burn-in (render in
the app via the driver), no local render pipeline, no local viral
discovery — `viral-clips` returns clearly-labelled **draft**
candidates only (deterministic keyword scoring, NOT the app's
discovery). Viral discovery needs a configured AI provider; without
one the app itself reports "AI Provider Required" and the driver
returns `{ok:false, reason:'AI_PROVIDER_REQUIRED'}` — never faked.

Node.js stdlib only — no npm dependencies, nothing to install.

## Install

```bash
chmod +x ~/workspace/fuseclip-mcp/fuseclip-cli.mjs ~/workspace/fuseclip-mcp/mcp-server.mjs
ln -sf ~/workspace/fuseclip-mcp/fuseclip-cli.mjs ~/.local/bin/fuseclip-cli
ln -sf ~/workspace/fuseclip-mcp/mcp-server.mjs ~/.local/bin/fuseclip-mcp
```

Whisper models are downloaded on demand into `~/.cache/fuseclip-whisper/`
from `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/`:
`ggml-tiny.bin`, `ggml-tiny.en.bin`, `ggml-base.bin`, `ggml-base.en.bin`,
`ggml-small.bin`, `ggml-small.en.bin`, `ggml-large-v3-turbo.bin` (default: turbo).

Outputs default to `~/workspace/fuseclip-mcp/outputs/`.
Wrapper projects live in `~/workspace/fuseclip-mcp/projects/`.

## OPERATIONS — note for Anum (primary driver)

Osman gives plain-language commands; drive FuseClip through this wrapper
with one CLI call per operation. Rules that keep it error-free:

1. **Use `--json` on every call.** Output is a stable envelope:
   `{ok, job_id, job_log, elapsed_ms, input, output, verification,
   commands:[{cmd, args, elapsed_ms}], ...}`. Human text is only a
   summary — never parse it. On failure the envelope is
   `{ok:false, job_id, error:{code, message, fix}}`.
2. **Exit codes:** 0 success, 2 validation/usage error (bad path, bad
   value, start &gt; end, crop outside frame, output already exists),
   1 runtime failure (ffmpeg/whisper/model download). Never a stack
   trace — if you ever see one, that is a wrapper bug; report it.
3. **If anything fails, run `fuseclip-cli doctor` first.** It checks
   ffmpeg, ffprobe, whisper-cli, the GUI binary, models, disk and
   writable dirs, PASS/FAIL per check, with a fix per failure.
4. **Multi-step jobs: use `plan` / `run`, not a chain of ad-hoc calls.**
   Write a JSON plan file, validate it (`fuseclip-cli plan plan.json`),
   then run it (`fuseclip-cli run plan.json --report report.json`).
   Steps run in order, pass outputs with `"$prev.output"`, and stop on
   the first failure. The job report has per-step status/output/error.
5. **Outputs are unique by default** (timestamp + random suffix) and
   are never overwritten unless `--force` is passed with an explicit
   `--output`. Every output is ffprobe-verified (video) or
   size/format-checked (text) before success is reported.
6. **Preview before heavy work:** add `--dry-run` to any command to
   validate everything and print the exact ffmpeg/whisper commands
   that WOULD run, without running them.
7. **Job logs live at `~/workspace/fuseclip-mcp/state/jobs/<job-id>.json`.**
   Every CLI, MCP and Web call writes one. Quote the `job_id` and the
   error `code` + `fix` when reporting a failure to Osman.
8. **Edge cases, already handled — do not work around them:**
   - Missing audio track: transcribe fails fast with
     `VALIDATION_NO_AUDIO` and a clear fix (it is not a crash).
   - No speech: transcribe/captions return 0 segments as a *success*
     with a note, not an error.
   - Missing whisper model: auto-downloaded once; if offline, the
     error gives the exact `curl` download command.
   - Filenames with spaces and relative paths are safe (argv, not shell).
   - Long videos: timeouts scale with input duration.
9. **MCP and Web UI call the same core functions as the CLI** — same
   validation, same envelope, same job ids. There is no duplicate logic
   to drift. MCP tools: same names as CLI commands, plus
   `fuseclip_doctor`, `fuseclip_plan`, `fuseclip_run_plan`,
   `fuseclip_app` (21 total).

Example — Osman says "trim this to 2–12s, caption it, export 9:16":

```bash
fuseclip-cli doctor --json
fuseclip-cli run plan.json --json   # plan: trim → captions (file) → export
# then render with captions burned in, in the app:
fuseclip-cli app open video.mp4
fuseclip-cli app preset golden-script
fuseclip-cli app start-clipping    # needs a configured AI provider
```

with `plan.json`:

```json
{
  "name": "trim-caption-export",
  "steps": [
    {"id": "trim", "op": "trim", "args": {"input": "/path/to/video.mp4", "start": 2, "end": 12}},
    {"id": "cap", "op": "captions", "args": {"input": "$prev.output", "format": "srt"}},
    {"id": "exp", "op": "export", "args": {"input": "$prev.output", "preset": "9:16"}}
  ]
}
```

## The app driver (`app-driver.mjs`)

Drives the real FuseClip app over CDP (port 9222, under `xvfb-run`
when there is no display). Node stdlib only.

```bash
node app-driver.mjs status        # running? wizard step? Start clipping enabled?
node app-driver.mjs launch        # reuse running app, or launch it
node app-driver.mjs open video.mp4
node app-driver.mjs state         # wizard step, model/language, clips, preset, provider gate
node app-driver.mjs set model tiny | language english | clips 5 | clipLength 30 | aspect 9:16 | framing face-tracking | quality 1080p
node app-driver.mjs preset numaya # one of the real 18 (see real-presets.json)
node app-driver.mjs presets
node app-driver.mjs provider --base-url https://api.example.com/v1 --model gpt-4o  # only with user-supplied values
node app-driver.mjs start-clipping # {ok:false, reason:'AI_PROVIDER_REQUIRED'} until a provider is configured
node app-driver.mjs wait-outputs
node app-driver.mjs screenshot out.png
node app-driver.mjs stop
```

CLI equivalent: `fuseclip-cli app status|launch|open|state|stop|set|preset|provider|start-clipping|screenshot`.
MCP equivalent: `fuseclip_app` (actions status, launch, open, state,
stop, set, preset, provider, start-clipping, screenshot).

Proven by live tests (2026-11-26): opening a video via CDP
`DOM.setFileInputFiles` creates the app's project file and opens the
4-step wizard; combobox values are set via JS dispatch on the visible
option with a native-input-setter fallback; "Start clipping" stays
disabled with no AI provider configured. The Edit-step preset UI is
not reachable while discovery is gated, so `selectPreset` falls back
to writing `selectedPresetId` into the app's project file and reports
`method: 'project-file-fallback'` — honest, not faked.

**Provider gate (hard, from the app itself):** "AI Provider Required
— Configure the selected AI provider in Settings to find viral
clips." Viral discovery cannot run headless here without the user
supplying an OpenAI-compatible endpoint (base URL + model ID +
optional key) or signing into Manus. Never attempt a Manus login;
never invent credentials.

**App settings as of 2026-11-26:** `hasCompletedOnboarding: true`
(set during driver testing), `aiProvider: openai-compatible` with
NO base URL / key / model configured, `transcriptionProvider: local`,
`defaultModel: turbo`.

## AI provider — Sensenova (configured 2026-11-26, live run)

Configured via the driver (CDP input setters into the app's Settings →
AI Provider form; the key was read from the key file at the moment of
use and is never printed, logged or stored anywhere else):

- Provider type: OpenAI-compatible
- Base URL: `https://token.sensenova.ai/v1`
- Model: `sensenova-6.8-flash-lite`
- API key: configured (value not recorded here, by design)

Verified live 2026-11-26/27 on the Mansplain episode
("Why Good Men Are DONE With Modern Dating", 52 min, project
`proj_1795753527346` in the app, "002"): the provider was accepted,
"Start clipping" became enabled, the app transcribed the full episode
locally with Tiny (1,681 cues, ~22 min), then ran its own viral
discovery through Sensenova (3 parts: find moments → review
hooks/context/payoffs). Result: 5 clips found, approved in the app,
titles + word emphasis generated by the LLM, caption preset
`golden-script` (Mumbai) selected on the Edit step via a real UI
click. Stopped before Render — no render started, nothing posted or
submitted. See "Mansplain run" in ANALYSIS.md for the clip list and
the run's incidents (VM restart mid-discovery, one retrying AI call).

## CLI

```bash
fuseclip-cli doctor
fuseclip-cli status
fuseclip-cli probe video.mp4
fuseclip-cli open video.mp4                    # launches GUI (xvfb-run if no DISPLAY)
fuseclip-cli transcribe video.mp4 --model tiny --format srt
fuseclip-cli captions video.mp4 --format vtt
fuseclip-cli captions transcript.json --format srt
fuseclip-cli trim video.mp4 --start 2 --end 12
fuseclip-cli edit video.mp4 --resize 1080x1920 --rotate 90 --fps 30
fuseclip-cli export video.mp4 --preset 9:16
fuseclip-cli viral-clips video.mp4 --count 5 --target 30   # DRAFT candidates only
fuseclip-cli viral-clips transcript.json --count 5
fuseclip-cli music video.mp4 --music song.mp3 --volume 0.3
fuseclip-cli watermark video.mp4 --image logo.png --position bottom-right --opacity 0.7
fuseclip-cli face-blur video.mp4 --region 400:300:200:200
fuseclip-cli plan plan.json                   # validate a multi-step plan
fuseclip-cli run plan.json --report report.json
fuseclip-cli projects create "My clip" --input video.mp4
fuseclip-cli projects list
fuseclip-cli projects show <id>
fuseclip-cli projects delete <id>
fuseclip-cli projects app-list                # real app projects in ~/.config/fuseclip/projects/
fuseclip-cli projects app-show <id>
fuseclip-cli presets list                     # the real 18 app presets
fuseclip-cli export-presets list              # local ffmpeg export sizes (9:16, 1:1, 16:9, 4:5)
fuseclip-cli fonts list
fuseclip-cli settings show                     # keys/tokens redacted
fuseclip-cli models list
fuseclip-cli models download tiny
fuseclip-cli app status|launch|open|state|stop|set|preset|provider|start-clipping|screenshot
```

Add `--json` to any command for the machine-readable envelope, `--force`
to overwrite an explicit `--output`, `--dry-run` to validate and print
the exact commands without running them. Exit codes: 0 success,
2 validation/usage error, 1 runtime failure. Every command writes a job
log to `~/workspace/fuseclip-mcp/state/jobs/<job-id>.json`.

## MCP server (stdio, JSON-RPC 2.0, protocol 2024-11-05)

```bash
fuseclip-mcp
# or: node ~/workspace/fuseclip-mcp/mcp-server.mjs
```

Tools (snake_case, mirroring the CLI):

| Tool | Purpose |
|---|---|
| `fuseclip_status` | Install / binary status |
| `fuseclip_doctor` | Doctor checks, PASS/FAIL per check |
| `fuseclip_plan` | Validate a plan file |
| `fuseclip_run_plan` | Run a plan file, job report |
| `fuseclip_probe` | Media info |
| `fuseclip_open` | Launch the FuseClip GUI |
| `fuseclip_transcribe` | Transcribe (whisper model, language, format) |
| `fuseclip_captions` | Export captions to SRT/VTT/JSON/TXT (burn-in is app-only) |
| `fuseclip_trim` | Trim by start/end or duration |
| `fuseclip_edit` | Crop / resize / rotate / flip / fps / crf |
| `fuseclip_export` | Export to 9:16, 1:1, 16:9, 4:5 |
| `fuseclip_viral_clips` | Draft viral-clip candidates (deterministic scoring, NOT app discovery) |
| `fuseclip_music` | Mix background music |
| `fuseclip_watermark` | Overlay a watermark image |
| `fuseclip_face_blur` | Blur a fixed region (auto is app-only) |
| `fuseclip_projects` | create / list / show / delete wrapper projects; app-list / app-show for real app projects |
| `fuseclip_presets` | The real 18 app caption presets |
| `fuseclip_app` | Drive the real app: status, launch, open, state, stop, set, preset, provider, start-clipping, screenshot |
| `fuseclip_fonts` | List fonts |
| `fuseclip_settings` | FuseClip settings, keys redacted |
| `fuseclip_models` | List / download whisper models |

Example handshake:

```json
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"test","version":"1"}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"fuseclip_probe","arguments":{"input":"video.mp4"}}}
```

## Web UI

```bash
node ~/workspace/fuseclip-mcp/web/server.mjs
# then open http://127.0.0.1:8901/
# custom port: FUSECLIP_MCP_PORT=8902 node web/server.mjs
```

One form per operation (probe, trim, edit/export, transcribe, captions,
viral-clips, music, watermark, face-blur, projects, status), JSON output,
and a list of outputs in `outputs/` with download links. No external
CDN assets.

The 4-step wizard (Select Video → Viral Clips → Edit → Render) is the
main flow: Step 2 shows the app's provider status — with no provider
configured it shows the app's own "AI Provider Required" message and
offers labelled draft candidates instead; Step 3 shows the real 18
presets; Step 4 hands the prepared project to the app driver (launch,
open, apply settings + preset + approved clips, trigger the app's
Render) and polls the app's own render status, showing finished clips
from the app's output location. `/live` shows the currently running
ffmpeg/whisper/app-driver commands.

## Opening the FuseClip GUI in a browser

There is **no VNC / noVNC server installed here**, so the GUI cannot be
streamed into a browser directly. What works:

- `fuseclip-cli app open video.mp4` — drives the app over CDP under
  `xvfb-run` (the window is not visible here, but the app runs and
  its state is readable via `app state`).
- Run FuseClip on your own PC and open the same files there.

## App-only (not available in the wrapper)

- Caption burn-in with the 18 real presets, the WebCodecs canvas
  render, and face tracking — all run inside the app, driven via
  `fuseclip-cli app ...` / `fuseclip_app` / the wizard's Step 4.
- Viral-clip discovery (LLM, via Manus or OpenAI-compatible) — needs
  a configured AI provider; without one the driver reports
  `AI_PROVIDER_REQUIRED`. The wrapper's `viral-clips` is a labelled
  draft only.
- AI caption fix, caption emphasis selection, publishing-copy generation
- Manus / Deepgram transcription unless keys are already set in FuseClip
  settings (the wrapper uses local whisper by default)
- Interactive timeline editing and in-app project editing

## Verified IPC list (renderer-only, from the user-approved read-only analysis)

The app exposes these IPC channels to its own renderer only — there is
no external server, so the wrapper does **not** call them. Instead it
drives the app over CDP (`app-driver.mjs`) and reads/writes the app's
project files; render, caption burn-in, face tracking and viral
discovery run inside the app.

- `files`, `projects`, `settings`, `presets`, `fonts`
- `transcription`: get-models-status, download-model, start, cancel;
  Deepgram test / transcribe; extract-audio
- `viral-clips:detect`
- `face-tracking:track-faces`
- `ai:fix-captions`, `ai:select-caption-emphasis`, `ai:generate-publishing-copy`
- `manus`, `openai-compatible:test-connection`
- `system:get-specs`, `updater`, window controls

## Tests

```bash
bash ~/workspace/fuseclip-mcp/test.sh
```

Generates a 6 s test video, runs every CLI command, an MCP smoke test,
and the Web UI, and verifies outputs with ffprobe. Prints PASS/FAIL
per step. A whisper model download failure is reported as SKIPPED
(network) rather than failing the suite; local ffmpeg/CLI/MCP/Web
bugs fail it.

Also covered: `doctor` (13 checks, all PASS), `--dry-run` (prints commands,
creates no file), validation failures (missing file, bad crop,
start &gt; end, unknown model/command/preset, burn-in refusal
`VALIDATION_UNSUPPORTED`) returning exit 2 with a structured JSON
error code, a multi-step `plan`/`run` (good plan: trim → export, 2
steps ok with chaining; bad plan: fails at the named step, exit 2,
report names it), overwrite protection (second write refused, `--force`
succeeds), output-verification failures (corrupt video and malformed
SRT are both rejected), filenames with spaces, relative paths, job
logs, MCP doctor / run-plan / validation errors, and Web UI doctor /
plan / structured validation errors. Current suite: 93 steps,
93 PASS, 0 FAIL, 0 SKIP (2026-11-26).

## The real 18 presets (`real-presets.json`)

Extracted from the app's bundle (`REAL-PRESETS.md` documents the
source). `fuseclip-cli presets list` / `fuseclip_presets` return
exactly these, in bundle order, with the note "Rendered by FuseClip
itself — the wrapper only selects it":

`golden-script, numaya, block, aks, underline-continuous, headline,
tilted-stickers, noor, filled-tube, orbit, bayan, underline, pop-up,
white-karaoke, karachi, single-word, shamani-cattions, bold`
(note: `shamani-cattions` is spelled with a double-t in the bundle).

## Known limitation — MCP burst race (open)

Sending many requests in one burst while a long `fuseclip_run_plan`
is in flight was observed to lose one response (the trim-validation
call's line arrived truncated/unparseable once; missing in 2 of 2
full-burst runs). Sequential delivery — how real MCP clients behave
— passes reliably, and the test suite now uses a sequential client.
The mechanism is not yet root-caused; the server's request loop was
not changed by the rework, and the pre-rework suite passed the same
burst (its 3-step plan with burn-in took longer, changing the
timing). Do not claim the burst pattern works until this is fixed.
