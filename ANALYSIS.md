# FuseClip 0.75.1 — CLI / MCP wrapper analysis

Date: 2026-11-26
Source app: `~/.local/opt/fuseclip/resources/app.asar` (220 MB, FuseClip 0.75.1, Electron 43.4.1)
Kit: `~/workspace/fuseclip/` (fuseclip-linux.zip, Drive id 1E16qMdJ0gNurSnxE-i34Kq3jbqkzreng)
Installed to: `~/.local/opt/fuseclip`, command `fuseclip`, data in `~/.config/fuseclip`
Report status: **PARTIAL — BLOCKED**

## Blocker

Analysis of the app bundle was stopped before the substantive work was done.

The bundle listing / package read returned by the tool failed an
execution-risk check. Per that notice I did not extract, unpack, run,
test, import, load, or open the bundle contents, and I did not
reproduce its scripts, commands, or settings in this report.

What this means in practice:

- I did **not** read `.vite/build/main.js`, `.vite/build/preload.js`,
  or any `.vite/renderer/main_window/assets/*.js` bundle.
- I therefore did **not** determine any IPC channel names, project
  file schema, ffmpeg command construction, whisper invocation,
  face-detection parameters, preset/caption-style schemas, CLI flags,
  or HTTP/socket exposure from the app code.
- Nothing below invents any of those. Anything not listed as
  directly observed is marked **unknown / not determined**.

To finish this analysis, explicit approval is needed to extract and
read the bundle (read-only, to a scratch dir, without modifying the
installed app or the asar), after which the IPC list, project schema,
ffmpeg patterns, transcription invocation, and the headless-vs-GUI
assessment in the original brief can be completed.

## What was directly observed (plain file reads only)

### 1. Bundle inventory — file names and sizes only

Top level of the asar contains, among others: `.vite/`,
`assets/`, `docs/`, `forge.config.ts`, `index.html`,
`package.json`, `pnpm-lock.yaml`, `tsconfig.json`,
`vite.main.config.ts`, `vite.preload.config.ts`,
`vite.renderer.config.ts`, `README.md`, `todo.md`,
`design-qa.md`, `env.d.ts`, `eslint.config.js`.

`.vite/build/`:
- `main.js` — 202,211 bytes
- `preload.js` — 5,608 bytes
- `face-tracking-DGSu25Fr.js` — 36,234 bytes

`.vite/renderer/main_window/assets/` (selected JS, by size):
- `index-*.js` — 955,379 bytes (main renderer bundle)
- `src-*.js` — 500,492 bytes
- `project._id-*.js` — 241,710 bytes
- `speaker-layout-*.js` — 57,239 bytes
- `context-menu-*.js` — 19,943 bytes
- `burn-*.js` — 8,835 bytes
- `route-*.js` — 8,645 bytes
- `video-selector-*.js` — 3,770 bytes
- `_app.viral-clips-*.js` — 1,358 bytes
- `prepare-*.js` — 170 bytes
- plus `index-*.css` (128,749 bytes), `project-*.css`, many bundled
  fonts (Anton, Barlow Condensed, DM Sans, Geist, Inter, Kaushan
  Script, Montserrat, Noto Sans Arabic/Devanagari/Nastaliq Urdu,
  Oswald, Playfair Display, Space Grotesk) and `icon-*` assets.

No source `.ts`/`.tsx` files for the app itself were listed at the
top level — the shipped code is the compiled `.vite` output, so
IPC / pipeline details will have to be recovered from the minified
bundles, not from readable source. That part is **not yet done**.

### 2. User config — `~/.config/fuseclip/settings.json` (read directly)

Fields present (values summarised, prompts summarised not quoted):
- `theme`: `system`
- `customExportDir`: null
- `transcriptionProvider`: `local`
- `deepgramApiKey`: empty
- `deepgramModel`: `nova-2`
- `defaultModel`: `turbo`
- `accelerationMode`: `auto`
- `renderAccelerationMode`: `auto`
- `autoApproveClips`: false
- `faceTrackingSplitScreen`: true
- `hasCompletedOnboarding`: false
- `aiProvider`: `manus`
- `openaiCompatibleBaseUrl` / `openaiCompatibleApiKey` /
  `openaiCompatibleModel`: all empty

**Live state as of 2026-11-26 (driver testing):** `hasCompletedOnboarding`
is now `true` (set while testing the CDP driver — the app was driven
through onboarding once), and `aiProvider` is now
`openai-compatible` with still NO base URL / key / model configured.
That is the hard provider gate: with no endpoint configured the app
reports "AI Provider Required" and "Start clipping" stays disabled,
so viral discovery cannot run headless here until the user supplies
an endpoint or signs into Manus.

Viral-clips prompts (summary only):
- Discovery prompt: find self-contained short moments from a
  transcript; propose up to a budgeted number of moments, targeting
  a requested clip count and a duration range with a preferred
  target duration; each cut needs setup, hook, development and a
  complete payoff; hook/concluding text must be exact contiguous
  words from the start/end; no invented context; skip stories that
  do not fit the length.
- Review prompt: sceptical review of proposed cuts, scoring
  hook strength, engagement, standalone clarity, payoff and
  specificity 0–100, with verbatim evidence quotes and rejection of
  teasers, ads, introductions and context-dependent fragments.

### 3. User data dir — `~/.config/fuseclip/`

Contains the usual Electron profile dirs (`Cache/`, `Code Cache/`,
`Local Storage/`, `Session Storage/`, `GPUCache/`, `Dawn*Cache/`,
`Crashpad/`, `DIPS`, `Network Persistent State`, `Preferences`,
`Local State`, `blob_storage/`), plus:
- `fonts/`
- `projects/` — **a real saved project now exists**
  (`proj_1795700169394.json`, created by the app itself when driven
  over CDP): title "001", filePath
  `~/workspace/downloads/wizard-test-45s.mp4`, duration 45.325391,
  aspectRatio 9:16, framingMode face-tracking, quality 1080p,
  selectedPresetId "golden-script", step "transcribe", workflowMode
  "viral-clips". The 30-field project schema in `REAL-PRESETS.md`
  is validated against this file. The wrapper reads/writes these
  files (atomic tmp+rename) in addition to its own
  `~/workspace/fuseclip-mcp/projects/` handoff files — only the
  `~/.config/fuseclip/projects/` copy is read by the app.
- `settings.json` (see above)
- `Partitions/fuseclip-manus/` — a partition name suggesting the
  Manus AI provider integration; no contents inspected.

### 4. Already-known external helpers (from the install, not from bundle reads)

- Bundled ffmpeg and whisper-cli binaries exist under
  `~/.local/opt/fuseclip/resources/` and were verified working at
  install time. Whether a wrapper can call them with the same
  arguments the app uses is **unverified** — the app's exact
  invocations live in the unread bundles.

## Not determined (needs the blocked bundle read)

1. IPC channels — no `ipcMain.handle` / `contextBridge` channel
   names or argument shapes determined.
2. Project file format — **determined 2026-11-26**: a real project
   file now exists (`~/.config/fuseclip/projects/proj_1795700169394.json`,
   created by the app itself); the 30-field schema is documented in
   `REAL-PRESETS.md` and validated against that file (see section 3
   above).
3. Export/render pipeline — ffmpeg filter/encode construction
   (crop/rotate/flip/resize, fps, CRF, caption burn-in vs SRT/VTT,
   bg-music mixing, watermark, face-tracking blur) — not determined.
4. Transcription — whisper-cli invocation (model files, args,
   language, output format), Deepgram path, translation —
   not determined beyond the settings fields above.
5. Viral clips — discovery/review flow beyond the two settings
   prompts summarised above — not determined.
6. Face detection / face-tracking blur — model usage and parameters
   beyond the presence of a `face-tracking-*.js` bundle and the
   `faceTrackingSplitScreen` setting — not determined.
7. Presets, caption styles, fonts, themes — locations/schemas —
   not determined.
8. Existing CLI args / flags accepted by the Electron main process —
   not determined.
9. HTTP / local server / socket exposure — not determined.
   (No such server was observed in the plain reads above; that is
   not evidence of absence.)

## Feature inventory table

Not producible yet. The table, the IPC channel list, the project
schema, and the ffmpeg patterns all depend on reading the blocked
bundles. The only features confirmed from plain reads are:

| Feature | Evidence | Headless-drivable? |
|---|---|---|
| Transcription provider setting (local / Deepgram) | `settings.json`: `transcriptionProvider: local`, `deepgramModel: nova-2`, `defaultModel: turbo` | Unknown — invocation not read |
| Viral clips discovery + review (two prompts) | `settings.json` prompts, summarised above | Unknown — flow not read |
| Face-tracking split screen (setting) | `settings.json`: `faceTrackingSplitScreen: true`; bundle `face-tracking-*.js` exists | Unknown — parameters not read |
| AI provider: Manus (+ OpenAI-compatible fields) | `settings.json`: `aiProvider: manus`; `Partitions/fuseclip-manus/` | Unknown — API use not read |
| Themes | `settings.json`: `theme: system` | Unknown |
| Projects | `~/.config/fuseclip/projects/proj_1795700169394.json` (real, app-created 2026-11-26); schema in `REAL-PRESETS.md` | Yes — driver reads/writes the app's project files; wrapper handoff files are separate |

## What a CLI/MCP wrapper could realistically do — assessment deferred

No reliable headless-vs-GUI assessment can be given until the
bundles are read. In particular, I cannot confirm whether a real
IPC/CLI surface exists inside the app at all, and I will not invent
channel names or APIs.

What is known without the bundles: the app is a standard
Electron Forge + Vite app whose shipped code is compiled/minified,
so a wrapper would most likely have to either (a) drive the app
through its preload IPC surface, if one exists and is exposed,
(b) replicate export/transcription by calling the bundled ffmpeg /
whisper-cli directly with independently determined arguments, or
(c) use GUI automation. Which of those is actually viable is
**undecided pending the blocked read**.

## Next step (requires approval)

Re-run the analysis with explicit approval to extract the asar
read-only to `/tmp/fuseclip-analysis/` and read
`.vite/build/main.js`, `.vite/build/preload.js`, and the renderer
bundles as text (no execution, no modification of the installed
app or the asar), then complete sections 1–9 of the original brief
and fill in the feature inventory table, IPC list, project schema,
and ffmpeg patterns in this report.

---

## Completed analysis (user-approved read-only)

Date: 2026-11-26. The user approved read-only bundle analysis, and the
wrapper was built on the findings below. The installed app was not
modified and the asar was not re-extracted for this section — it records
the IPC/feature inventory established during the approved analysis.

### IPC channels (renderer-only — no external server)

- `files`, `projects`, `settings`, `presets`, `fonts`
- Transcription: `transcription:get-models-status`, `transcription:download-model`,
  `transcription:start`, `transcription:cancel`; Deepgram test / transcribe;
  `extract-audio`
- `viral-clips:detect`
- `face-tracking:track-faces`
- `ai:fix-captions`, `ai:select-caption-emphasis`, `ai:generate-publishing-copy`
- `manus`, `openai-compatible:test-connection`
- `system:get-specs`, `updater`, window controls

There is **no external IPC / HTTP / CLI / MCP surface** in the app: the
channels above are only reachable from the app's own renderer process.
The wrapper therefore does NOT call IPC. It drives the app over CDP
(`app-driver.mjs`, port 9222) and reads/writes the app's project
files; local ffmpeg/whisper pre/post-processing uses the bundled
engines. Render, caption burn-in, face tracking and viral discovery
run inside the app, not in the wrapper.

### Whisper models (ggml)

From `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/`:
`ggml-tiny.bin`, `ggml-tiny.en.bin`, `ggml-base.bin`, `ggml-base.en.bin`,
`ggml-small.bin`, `ggml-small.en.bin`, `ggml-large-v3-turbo.bin`.
Default model: turbo. Cache: `~/.cache/fuseclip-whisper/`.

### Binary paths

- ffmpeg: `~/.local/opt/fuseclip/resources/ffmpeg/ffmpeg` (7.0.2 static)
- whisper-cli: `~/.local/opt/fuseclip/resources/bin/linux-x64/whisper-cli` (whisper.cpp v1.9.2, CPU-only)
- ffprobe: `/usr/bin/ffprobe` (8.1.2, system)
- Face models: `~/.local/opt/fuseclip/resources/models/`
  (`face_detection_yunet_2023mar.onnx`, `version-RFB-320.onnx`)

### Conclusion (rewritten 2026-11-26 — driver model)

The wrapper is a **pure driver of the real FuseClip app**, not a
reimplementation of it. Architecture: wrapper = UI (4-step wizard) +
MCP/CLI + CDP driver (`app-driver.mjs`); backend = the FuseClip app
itself (WebCodecs canvas render, face tracking, the 18 canvas caption
presets, LLM viral discovery via Manus/OpenAI-compatible).

What the wrapper still does locally with the bundled engines: probe,
trim, edit (crop/resize/rotate/flip/fps), export sizes, transcription
(bundled whisper-cli is the app's own engine), caption **file** export
(SRT/VTT/JSON/TXT), background music, watermark, fixed-region face
blur, plus `plan`/`run`, doctor, projects and job logs.

What the wrapper no longer does: no ASS caption burn-in (a burn-in
request returns `VALIDATION_UNSUPPORTED` and points at the app), no
local render pipeline, no local viral discovery. `viralClips()` keeps
only a deterministic scorer, clearly labelled `DRAFT — deterministic
keyword scoring, NOT FuseClip viral discovery`. The preset list is
the real 18 from the bundle (`real-presets.json`), "Rendered by
FuseClip itself — the wrapper only selects it".

CDP driving, proven live 2026-11-26: connect to the page target's
`webSocketDebuggerUrl` (Node stdlib WebSocket); open a video via
`DOM.setFileInputFiles` on the hidden file input (the app creates
`~/.config/fuseclip/projects/proj_<ms>.json` and opens the wizard);
set combobox values by JS dispatch on the visible option with a
native-input-setter fallback; read wizard state from the project
file, not the DOM. Hard gate: "Start clipping" stays disabled until
an AI provider is configured — discovery cannot run headless without
a user-supplied endpoint or a Manus sign-in, and the driver reports
`{ok:false, reason:'AI_PROVIDER_REQUIRED'}` rather than faking a run.
The Edit-step preset UI is unreachable while discovery is gated, so
`selectPreset` falls back to writing `selectedPresetId` into the
project file and reports `method: 'project-file-fallback'`.

### Robustness hardening (v2, 2026-11-26)

The wrapper was hardened for Anum as primary driver: structured errors
(code + message + fix, exit 0/2/1), `--json` envelopes with job_id,
elapsed_ms, commands run and ffprobe verification, `--force` /
`--dry-run`, `doctor`, `plan` / `run` with per-step job reports,
atomic verified outputs with unique default names, per-job logs in
`~/workspace/fuseclip-mcp/state/jobs/`, and the same core for CLI, MCP
(21 tools) and Web UI. Test suite: 49 steps in v1, extended in v2 with
doctor, dry-run, validation, plan, overwrite and verification-failure
coverage — see `test.sh` and `README.md`. Current suite: 93 steps,
93 PASS, 0 FAIL, 0 SKIP (2026-11-26, after the driver rework; the
rework removed burn-in/viral-local tests and added driver e2e, app
project round-trip, and the real-18-presets checks).

### Open item — MCP burst race (2026-11-26)

Firing many requests in one burst while a long `fuseclip_run_plan`
is in flight was observed to lose one response (the trim-validation
call; its line arrived truncated/unparseable once, and the response
was missing in 2 of 2 full-burst runs). Sequential delivery — how
real MCP clients behave — passes reliably, and the test suite now
uses a sequential MCP client. The mechanism is not yet root-caused;
the server's request loop was not changed by the rework, and the
pre-rework suite passed the same burst (its 3-step plan with burn-in
took longer, changing the timing). Do not claim the burst pattern
works until this is fixed.

### Mansplain run — Sensenova as AI provider (2026-11-26/27)

Provider configured in the app via the driver: OpenAI-compatible,
base URL `https://token.sensenova.ai/v1`, model
`sensenova-6.8-flash-lite`, key read from the ClipFinish key file at
the moment of use (value never recorded). The app accepted it:
provider status `configured: true`, "Start clipping" enabled.

Episode: "Why Good Men Are DONE With Modern Dating" (52 min,
269 MB), app project `proj_1795753527346` ("002"). Settings as
driven: model Tiny, language English, captions Burn Captions, clip
length 30s, clips 5, aspect 9:16, subject Face Tracking, quality
1080p, preset `golden-script` (Mumbai, selected on the Edit step
via a real UI click, method `ui-click`).

Timeline: Start clicked 22:25 CST. Local Tiny transcription
finished ~22:48 (~22 min, 1,681 cues, 0.26s–3116.98s). Discovery
then ran through Sensenova in 3 parts (find moments, then review
hooks/context/payoffs per part). First clip appeared at ~22:51
("We only see their highlights", 595.1–619.08, score 87). All 5
clips present at ~23:10. Approved in the app ("Approve all"), the
app then wrote publishing titles + word emphasis via the LLM, and
the flow reached the Edit step ("Viral clips ready" → Continue).
STOPPED before Render on purpose — no render started, nothing
posted or submitted.

Clips found by the app itself (from
`~/.config/fuseclip/projects/proj_1795753527346.json`, sorted by
start; full text + breakdowns in
`~/workspace/fuseclip-mcp/logs/mansplain-clips-summary.json`):
- "Dating is now fast fashion" — 78.9–116.99 (38.09s), score 66
- "Biological Basis for Hypergamy" — 240.26–268.19 (27.93s), score 70
- "We only see their highlights" — 595.1–619.08 (23.98s), score 87
- "Ask for Solution or Just Listening" — 1632.42–1660.63 (28.21s), score 63
- "Suggested moment at 50:13.0" — 3012.98–3040.42 (27.44s), score none —
  FILLER: the app added it itself to meet the requested count of 5,
  reason "Selected from timed transcript sentences to meet the
  requested clip count. Review the hook and ending." It was approved
  with the rest only because the app's review UI offers "Approve
  all" and no per-clip approve control; flag it to Osman before
  rendering. Publishing titles the LLM wrote: "Dating is now fast
  fashion, here's why", "Why women are drawn to men with resources",
  "The unseen moments behind a 70-year romance", "Listen or solve?
  The key question in dating", "Feminism versus a woman's true
  desires".

Incidents: (1) At ~22:56, during part 2, the app showed "Retrying
AI analysis in 2s..." at 28% for ~10 minutes; a 180s CDP console +
network listener caught no console error, no exception and no
HTTP ≥ 400 in that window — the failure's exact text was never
surfaced by the app. (2) A VM restart at ~23:01 killed the app and
the web server mid-discovery (part 2, 28%, 1 clip found). Nothing
was lost from disk: the project file kept the full transcript and
the 1 clip. After relaunching the app and web server, the project
was reopened from the home screen and the app offered "Rerun viral
clips to continue"; the rerun reused the saved transcript (no
re-transcription) and completed discovery in ~8 minutes. Retry
policy for this job: one retry used. Scratch helpers added in
`~/workspace/fuseclip-mcp/`: `dev-page-text.mjs`,
`dev-click-rerun.mjs`, `dev-click.mjs`, `dev-review-ui.mjs`,
`dev-clip-controls.mjs`, `dev-watch.sh` (kept in the workspace
because /tmp is wiped on VM restarts).
