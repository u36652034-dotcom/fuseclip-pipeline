# FuseClip — Real Presets, Project Schema, Burn Pipeline, Viral Discovery

Evidence extracted read-only from the extracted app bundle in
`~/workspace/fuseclip-analysis/` (no app launch, no modification):

- `renderer/main_window/assets/index-kWpB2oLK.js` (933 KB, minified) — preset
  array `Zi`, project store/migration, workflow hook, discovery `Qv`/`$v`,
  settings defaults, LLM-call wrappers `ev`/`tv`/`iv`.
- `renderer/main_window/assets/project._id-tBHBxM28.js` (237 KB) — project
  page, wizard steps, preset UI (`Ut` = `Zi` re-exported).
- `renderer/main_window/assets/burn-N-9yoZpS.js` (8.8 KB) — `startBurn`.
- `renderer/main_window/assets/speaker-layout-AFiJ05M-.js` (56 KB) — caption
  layout/drawing, face-tracking keyframe interpolation, split layouts.
- `renderer/main_window/assets/src-pKRDCUEz.js` (489 KB) — mediabunny
  (WebCodecs encode/decode, `canEncodeVideo`, quality-factor bitrates).
- `build/main.js` (202 KB) — main process: projects store, `viral-clips:detect`
  IPC, AI gateway (`cn`), Manus browser chat (`$t`/`Zt`), OpenAI-compatible
  client (`on`), checkpoint cache (`me`).

## (a) Caption presets — full list

The preset array is `Zi` in `index-kWpB2oLK.js` (starts at `Zi=[{id:\`golden-script\`…`).
It contains **18 presets**. Each entry is `{id, label, description, style}`.
Most styles spread a shared base and override fields:

- **`Ji`** — the default base spread into almost every preset: `fontFamily`
  `"Inter Variable", Inter, <Gi fallback>, sans-serif` (i.e. `Ki[0].value`),
  `fontWeight: 800`, `fontSize: 2.5`, `color: "#000000"`, `uppercase: false`,
  `lineHeight: 1.25`, `align: "center"`, `position: "bottom"`,
  `positionX: 50`, `positionY: 80`, `margin: 8`, `outline: 0`,
  `outlineColor: "#000000"`, `activeOutline: 0`,
  `activeOutlineColor: "#000000"`, `shadow: 0`, `shadowColor: "#000000"`,
  `background: "box"`, `backgroundColor: "#e11d48"`, `backgroundOpacity: 1`,
  `backgroundCornerRadius: 0.2`, `wordHighlight: "none"`,
  `highlightColor: "#000000"`, `highlightBackgroundColor: "#000000"`,
  `highlightCornerRadius: 0.25`, `inactiveOpacity: 1`, `wordSpacing: 0`,
  `italic: false`, `activeItalic: false`, `activeUppercase: false`,
  `underlineOffset: 0.08`, `underline: false`, `underlineColor: "#e11d48"`,
  `displayMode: "all"`, `stickerPalette: qi` (see below),
  `activeBadgeStroke: true`, `activeBadgeBorderWidth: 0.05`,
  `activeBadgeBorderColor: "#FFFFFF"`, `wordAnimation: "pop"`,
  `lineAnimation: undefined`, `highlightAnimation: "none"`, `stackLines: 3`,
  `maxLines: 1`, `wordsPerLine: 4`, `emphasisMode: "spoken"`,
  `emphasisWeight: undefined`, `emphasisFontFamily: undefined`,
  `emphasisScale: 1.35`, `emphasisColor: undefined`,
  `emphasisBackground: undefined`, `animationSpeed: 1`,
  `animationDistance: 1`, `animationBounce: 1`, `animationPopSize: 0.5`.
- **`Yi`** — the Mumbai base (`style: Yi`, i.e. `{...Ji, …}`):
  `fontFamily: "Anton"`, `fontWeight: 400`, `fontSize: 2.5`,
  `color: "linear-gradient(152deg, #f7ff32 0%, #f9ff63 30%, #fffec2 54%, #f9ff63 70%, #f7ff32 100%)"`,
  `uppercase: true`, `lineHeight: 0.78`, `background: "none"`, `shadow: 0.3`,
  `textGlow: 0.6`, `displayMode: "stacked"`, `stackVariant: "script"`,
  `scriptMotionVersion: 3`, `revealWords: true`, `pageTransition: "fade"`,
  `stackLines: 2`, `maxLines: 2`, `wordsPerLine: 4`,
  `emphasisFontFamily: "Kaushan Script"`, `emphasisWeight: 400`,
  `emphasisScale: 1.65`, `emphasisColor: "#FFFFFF"`,
  `gradientLevel: "word"`, `wordAnimation: "pop"`, `lineAnimation: "none"`,
  `animationPopSize: 0.72`, `wordEntranceBlur: 0.16`.
- **`Xi`** — the underline base (`{...Ji, …}`): `captionVariant: "underline"`,
  `color: "#FFFFFF"`, `wordHighlight: "underline"`,
  `highlightColor: "#FFFFFF"`, `highlightBackgroundColor: "#2563EB"`,
  `underlineOffset: 0.08`, `underlineMode: "active"`, `background: "none"`,
  `outline: 0`, `outlineColor: "#000000"`, `activeOutline: 0`,
  `activeOutlineColor: "#000000"`, `shadow: 0`, `wordAnimation: "none"`,
  `lineAnimation: "pop"`, `animationPopSize: 0.8`.
- **`qi`** (sticker palette, shared): `[{bg: "#E6067A", text: "#FFFFFF"},
  {bg: "#F3D400", text: "#000000"}, {bg: "#111111", text: "#FFFFFF"}]`.
- Font resolution: `Ki.find(e => e.label === "<Name>").value` appends the
  `Gi` fallback stack (Noto Sans Devanagari/Arabic, Kohinoor, PingFang,
  Hiragino, Yu Gothic, Microsoft YaHei, Malgun Gothic, Apple SD Gothic Neo,
  Noto Sans CJK, Segoe UI, Arial, Noto Sans) + `, sans-serif`. E.g.
  Montserrat resolves to `"Montserrat Variable", <Gi>, sans-serif`;
  Inter to `"Inter Variable", Inter, <Gi>, sans-serif`;
  Impact to `Impact, "Arial Black", <Gi>, sans-serif`;
  Georgia to `Georgia, serif, <Gi>, sans-serif`.
- `fontSize` is in the app's own relative units (default `2.5`); it is **not**
  pt/px — do not convert it to a CSS size without the layout code.
- There is a 19th pseudo-entry **not** in `Zi`: the style-matching resolver
  `$i` appends `{id: "block", style: Ji}` (raw default style, no label or
  description) as a fallback when matching an edited style back to a preset.
  It is not a user-visible preset.
- Distinct `captionVariant` values used across the presets: `aks`, `block`,
  `bold`, `filled-tube`, `headline`, `karachi`, `noor`, `numaya`, `orbit`,
  `pop-up`, `shamani`, `underline`. (`golden-script` uses
  `stackVariant: "script"` instead; `tilted-stickers`, `white-karaoke` and
  `single-word` set no `captionVariant`.)

```json
[
  {
    "id": "golden-script",
    "label": "Mumbai",
    "description": "Yellow gradient headline with a flowing white script line",
    "base": "Yi (Mumbai base, spreads Ji)",
    "style": {
      "fontFamily": "Anton",
      "fontWeight": 400,
      "fontSize": 2.5,
      "color": "linear-gradient(152deg, #f7ff32 0%, #f9ff63 30%, #fffec2 54%, #f9ff63 70%, #f7ff32 100%)",
      "uppercase": true,
      "lineHeight": 0.78,
      "background": "none",
      "shadow": 0.3,
      "textGlow": 0.6,
      "displayMode": "stacked",
      "stackVariant": "script",
      "scriptMotionVersion": 3,
      "revealWords": true,
      "pageTransition": "fade",
      "stackLines": 2,
      "maxLines": 2,
      "wordsPerLine": 4,
      "emphasisFontFamily": "Kaushan Script",
      "emphasisWeight": 400,
      "emphasisScale": 1.65,
      "emphasisColor": "#FFFFFF",
      "gradientLevel": "word",
      "wordAnimation": "pop",
      "lineAnimation": "none",
      "animationPopSize": 0.72,
      "wordEntranceBlur": 0.16
    }
  },
  {
    "id": "numaya",
    "label": "Numaya",
    "description": "Bold lime emphasis framed by compact white supporting lines",
    "base": "Ji",
    "style": {
      "captionVariant": "numaya",
      "numayaMotionVersion": 2,
      "displayMode": "stacked",
      "stackLines": 3,
      "maxLines": 3,
      "fontWeight": 700,
      "color": "#FFFFFF",
      "background": "none",
      "wordHighlight": "none",
      "emphasisMode": "keywords",
      "emphasisLayout": "center",
      "emphasisTreatment": "emphasize",
      "emphasisWeight": 900,
      "emphasisScale": 2.05,
      "emphasisColor": "#A0D83E",
      "textGlow": 0.6,
      "shadow": 0.2,
      "shadowColor": "#000000",
      "lineHeight": 1.25,
      "lineAnimation": "none",
      "wordAnimation": "pop",
      "animationPopSize": 0.72,
      "wordEntranceBlur": 0.1,
      "pageTransition": "fade",
      "revealWords": true
    }
  },
  {
    "id": "block",
    "label": "Josh",
    "description": "Bold white captions with a pink block following each spoken word",
    "base": "Ji",
    "style": {
      "captionVariant": "block",
      "fontFamily": "Inter",
      "fontWeight": 800,
      "color": "#FFFFFF",
      "highlightColor": "#FFFFFF",
      "highlightBackgroundColor": "#FF1493",
      "wordHighlight": "box",
      "highlightCornerRadius": 0,
      "background": "none",
      "lineHeight": 1.15,
      "uppercase": false,
      "activeUppercase": false,
      "revealWords": false,
      "lineAnimation": "none",
      "wordAnimation": "none"
    }
  },
  {
    "id": "aks",
    "label": "Aks",
    "description": "Oversized words that reveal inverted video colors inside the letters",
    "base": "Ji",
    "style": {
      "captionVariant": "aks",
      "displayMode": "single",
      "wordsPerLine": 1,
      "maxLines": 1,
      "fontFamily": "Montserrat",
      "fontWeight": 900,
      "fontSize": 7,
      "uppercase": true,
      "activeUppercase": true,
      "color": "#FFFFFF",
      "highlightColor": "#FFFFFF",
      "background": "none",
      "wordHighlight": "none",
      "position": "middle",
      "positionX": 50,
      "positionY": 50,
      "margin": 2,
      "lineAnimation": "none",
      "wordAnimation": "pop",
      "animationPopSize": 0.8,
      "animationSpeed": 1.3
    }
  },
  {
    "id": "underline-continuous",
    "label": "Rawani",
    "description": "A glowing teal underline extends beneath words as speech continues",
    "base": "Xi (underline base, spreads Ji)",
    "style": {
      "underlineMode": "spoken",
      "highlightBackgroundColor": "#2DD4BF",
      "highlightGlow": 1
    }
  },
  {
    "id": "headline",
    "label": "Headline",
    "description": "A large outlined center word framed by compact uppercase lines",
    "base": "Ji",
    "style": {
      "captionVariant": "headline",
      "headlineMotionVersion": 1,
      "displayMode": "all",
      "fontFamily": "Montserrat",
      "fontWeight": 900,
      "uppercase": true,
      "color": "#FFFFFF",
      "highlightColor": "#FFFFFF",
      "background": "none",
      "wordHighlight": "color",
      "highlightSpokenWords": true,
      "emphasisMode": "spoken",
      "revealWords": true,
      "wordAnimation": "pop",
      "animationPopSize": 0.72,
      "lineAnimation": "none",
      "pageTransition": "none",
      "outline": 0.075,
      "outlineColor": "#181818",
      "shadow": 0.08,
      "shadowColor": "#000000"
    }
  },
  {
    "id": "tilted-stickers",
    "label": "Rang",
    "description": "Colorful badges with staggered entrances and a playful spoken-word bounce",
    "base": "Ji",
    "style": {
      "fontFamily": "Impact",
      "fontWeight": 900,
      "fontSize": 2.5,
      "color": "#ffffff",
      "uppercase": true,
      "activeUppercase": true,
      "wordHighlight": "stickers",
      "highlightColor": "#ffffff",
      "highlightBackgroundColor": "#e6067a",
      "background": "stickers",
      "outline": 0,
      "outlineColor": "#000000",
      "activeOutline": 0,
      "activeOutlineColor": "#000000",
      "shadow": 0,
      "wordSpacing": 0.45,
      "stickerPalette": [
        {"bg": "#E6067A", "text": "#FFFFFF"},
        {"bg": "#F3D400", "text": "#000000"},
        {"bg": "#111111", "text": "#FFFFFF"}
      ],
      "activeBadgeStroke": false,
      "activeBadgeBorderWidth": 0,
      "activeBadgeBorderColor": "#FFFFFF",
      "wordAnimation": "none",
      "lineAnimation": "none",
      "stickerMotion": "spring"
    }
  },
  {
    "id": "noor",
    "label": "Noor",
    "description": "Clean white text with a soft luminous shadow",
    "base": "Ji",
    "style": {
      "captionVariant": "noor",
      "fontFamily": "Inter",
      "fontWeight": 700,
      "fontSize": 4.5,
      "color": "#FFFFFF",
      "highlightColor": "#FFFFFF",
      "uppercase": false,
      "wordHighlight": "none",
      "background": "none",
      "lineHeight": 1.15,
      "shadow": 1,
      "shadowColor": "#FFFFFF",
      "wordAnimation": "none",
      "lineAnimation": "fade"
    }
  },
  {
    "id": "filled-tube",
    "label": "Lehar",
    "description": "A glowing violet background fills with speech and stays behind spoken words",
    "base": "Ji",
    "style": {
      "captionVariant": "filled-tube",
      "color": "#FFFFFF",
      "highlightColor": "#FFFFFF",
      "highlightBackgroundColor": "#7C3AED",
      "highlightGlow": 0.9,
      "wordHighlight": "pill",
      "background": "none",
      "lineHeight": 1.3,
      "revealWords": false,
      "lineAnimation": "none",
      "wordAnimation": "none"
    }
  },
  {
    "id": "orbit",
    "label": "Orbit",
    "description": "A bold center word surrounded by script words that appear in yellow as spoken",
    "base": "Ji",
    "style": {
      "captionVariant": "orbit",
      "orbitMotionVersion": 1,
      "displayMode": "all",
      "fontFamily": "Montserrat",
      "emphasisFontFamily": "Kaushan Script",
      "fontWeight": 800,
      "color": "#FFFFFF",
      "highlightColor": "#FFE136",
      "background": "none",
      "wordHighlight": "color",
      "emphasisMode": "spoken",
      "revealWords": true,
      "wordAnimation": "pop",
      "animationPopSize": 0.72,
      "lineAnimation": "none",
      "pageTransition": "none",
      "outline": 0.025,
      "outlineColor": "#555555",
      "shadow": 0.12,
      "shadowColor": "#000000"
    }
  },
  {
    "id": "bayan",
    "label": "Bayan",
    "description": "A bold red word rises below two light supporting phrases",
    "base": "Ji",
    "style": {
      "captionVariant": "numaya",
      "numayaMotionVersion": 2,
      "displayMode": "stacked",
      "stackLines": 3,
      "maxLines": 3,
      "fontFamily": "Georgia",
      "emphasisFontFamily": "Anton",
      "fontSize": 3.4,
      "fontWeight": 700,
      "italic": true,
      "color": "#FFFFFF",
      "background": "none",
      "wordHighlight": "none",
      "emphasisMode": "keywords",
      "emphasisLayout": "top-pair",
      "emphasisTreatment": "emphasize",
      "emphasisWeight": 900,
      "emphasisScale": 2.6,
      "emphasisColor": "#F01828",
      "textGlow": 0.25,
      "shadow": 0.18,
      "shadowColor": "#000000",
      "lineHeight": 1.12,
      "lineAnimation": "none",
      "wordAnimation": "pop",
      "animationPopSize": 0.7,
      "wordEntranceBlur": 0.08,
      "pageTransition": "fade",
      "revealWords": true
    }
  },
  {
    "id": "underline",
    "label": "Lakeer",
    "description": "White text with a crisp blue active word underline",
    "base": "Xi (underline base, spreads Ji)",
    "style": {
      "captionVariant": "underline",
      "color": "#FFFFFF",
      "wordHighlight": "underline",
      "highlightColor": "#FFFFFF",
      "highlightBackgroundColor": "#2563EB",
      "underlineOffset": 0.08,
      "underlineMode": "active",
      "background": "none",
      "outline": 0,
      "shadow": 0,
      "wordAnimation": "none",
      "lineAnimation": "pop",
      "animationPopSize": 0.8
    }
  },
  {
    "id": "pop-up",
    "label": "Uchhaal",
    "description": "Bold outlined captions that bounce with each raised green spoken word",
    "base": "Ji",
    "style": {
      "captionVariant": "pop-up",
      "fontSize": 3.2,
      "fontFamily": "Montserrat",
      "fontWeight": 900,
      "uppercase": true,
      "activeUppercase": true,
      "color": "#FFFFFF",
      "highlightColor": "#0BDD28",
      "background": "none",
      "wordHighlight": "color",
      "wordSpacing": 0.15,
      "outline": 0.065,
      "activeOutline": 0.065,
      "outlineColor": "#000000",
      "activeOutlineColor": "#000000",
      "shadow": 0.6,
      "shadowColor": "#000000",
      "lineAnimation": "none",
      "wordAnimation": "pop",
      "animationPopSize": 0.92,
      "revealWords": false
    }
  },
  {
    "id": "white-karaoke",
    "label": "Ali Abdaal",
    "description": "Rounded white captions with gray words that turn black as spoken",
    "base": "Ji",
    "style": {
      "fontFamily": "Montserrat",
      "fontWeight": 700,
      "color": "#bfbfbf",
      "lineHeight": 1.15,
      "backgroundColor": "#ffffff",
      "backgroundCornerRadius": 0.3,
      "backgroundPaddingX": 0.35,
      "backgroundPaddingY": 0.09,
      "backgroundShared": true,
      "wordHighlight": "color",
      "highlightColor": "#000000",
      "highlightSpokenWords": true,
      "wordAnimation": "none",
      "lineAnimation": "none"
    }
  },
  {
    "id": "karachi",
    "label": "Karachi",
    "description": "White and red glowing lines that grow smoothly through each phrase",
    "base": "Ji",
    "style": {
      "captionVariant": "karachi",
      "karachiMotionVersion": 1,
      "fontFamily": "Montserrat",
      "fontWeight": 600,
      "color": "#FFFFFF",
      "uppercase": true,
      "displayMode": "stacked",
      "stackLines": 2,
      "maxLines": 2,
      "emphasisFontFamily": "Playfair Display",
      "emphasisWeight": 900,
      "emphasisScale": 1.65,
      "emphasisColor": "#F01828",
      "lineHeight": 1.05,
      "background": "none",
      "shadow": 0.25,
      "textGlow": 0.4,
      "wordHighlight": "none",
      "revealWords": true,
      "wordAnimation": "pop",
      "animationPopSize": 0.72,
      "wordEntranceBlur": 0.16,
      "pageTransition": "fade",
      "lineAnimation": "none",
      "ambientMotion": "grow"
    }
  },
  {
    "id": "single-word",
    "label": "Lafz",
    "description": "One bold white outlined word at a time, popping in as it is spoken",
    "base": "Ji",
    "style": {
      "displayMode": "single",
      "wordsPerLine": 1,
      "maxLines": 1,
      "fontFamily": "Montserrat",
      "fontSize": 3.8,
      "fontWeight": 800,
      "uppercase": true,
      "activeUppercase": true,
      "color": "#FFFFFF",
      "highlightColor": "#FFFFFF",
      "background": "none",
      "wordHighlight": "none",
      "outline": 0.055,
      "outlineColor": "#242424",
      "shadow": 0.3,
      "shadowColor": "#000000",
      "lineAnimation": "none",
      "wordAnimation": "pop",
      "animationPopSize": 0.65,
      "animationSpeed": 1.2
    }
  },
  {
    "id": "shamani-cattions",
    "label": "Shamani",
    "description": "Glowing yellow phrases with a gentle floating wave and a pop-and-fade entrance",
    "base": "Ji",
    "style": {
      "captionVariant": "shamani",
      "fontFamily": "Barlow Condensed",
      "fontWeight": 800,
      "color": "linear-gradient(180deg, #fffec0 0%, #fff36a 65%, #e7eb54 100%)",
      "uppercase": true,
      "lineHeight": 1.05,
      "background": "none",
      "shadow": 0.25,
      "textGlow": 0.42,
      "wordHighlight": "none",
      "revealWords": false,
      "displayMode": "all",
      "maxLines": 1,
      "lineAnimation": "pop",
      "wordAnimation": "none",
      "animationPopSize": 0.78,
      "ambientMotion": "float"
    }
  },
  {
    "id": "bold",
    "label": "Saaf",
    "description": "Clean bold white captions, with each spoken word sliding up into place",
    "base": "Ji",
    "style": {
      "captionVariant": "bold",
      "fontWeight": 700,
      "color": "#FFFFFF",
      "highlightColor": "#FFFFFF",
      "background": "none",
      "wordHighlight": "none",
      "revealWords": true,
      "wordAnimation": "slide-up",
      "lineAnimation": "none",
      "animationDistance": 0.8,
      "animationBounce": 0,
      "pageTransition": "none"
    }
  }
]
```

Notes on the JSON above: fields shown per preset are **only that preset's own
overrides** (plus its `base`); the effective style is base + overrides. The
`fontFamily` values are the `Ki` label lookups (e.g. `"Montserrat"`), not the
fully resolved CSS stack — the resolved stack is
`"<label value>", <Gi fallback list>, sans-serif` as described above.
`style` objects in the bundle also inherit every `Ji` field not overridden
(position bottom/50/80, margin 8, `displayMode`, `stackLines`, etc.) — those
are omitted per-preset above and documented under `Ji`. Where the bundle
stores `undefined` (`lineAnimation`, `emphasisWeight`, `emphasisFontFamily`,
`emphasisColor`, `emphasisBackground` in `Ji`), the key is absent from the
JSON. The id `shamani-cattions` is spelled exactly that way in the bundle
(double-t, sic). The app's default / first preset is `golden-script`
(Mumbai): new projects start with `selectedPresetId: "golden-script"` and
`style: Yi`.

## (b) Project file schema

### Location and filename (main process, `build/main.js`, `src/lib/services/projects/store.ts`)

- Directory: `app.getPath("userData") + "/projects"` — on Linux
  `~/.config/fuseclip/projects/`. (The task brief's path matches; the code
  never hard-codes `~/.config/fuseclip`.)
- Filename: `Ma(id)` = id with every char outside `[a-zA-Z0-9_-]` replaced by
  `_` (empty result becomes `"project"`), plus `.json`. E.g. id
  `proj_1790000000000` → `proj_1790000000000.json`.
- Read (`projects:read-all` → `Na()`): creates the dir if missing, deletes
  leftover `*.tmp` files, parses every `*.json` in the dir, **skips unreadable
  files with a console warning** (does not fail the whole read), returns the
  parsed objects as an array (no validation — any JSON object is returned).
- Write (`projects:write` → `Pa(id, project)`): JSON-serialises the whole
  project object with `JSON.stringify(t)` (no pretty-printing), writes to
  `<file>.<pid>.<Date.now()>.<random8>.tmp`, then atomically renames over the
  target file; writes for the same id are serialised through a per-id promise
  queue (`Z` map). Renderer side the write is debounced 250 ms and flushed on
  `beforeunload` (`Sa`/`xa`).
- Delete (`projects:delete` → `Fa(id)`): deletes the `<sanitized id>.json`
  file (force); the renderer also deletes the project's export folder via
  `files:delete-project-folder` and a per-project `localStorage` preset key
  `fuseclip:working_preset_styles:<id>`.
- Migration: on first disk read, if the disk list is empty and localStorage
  key `fuseclip:projects_migrated_to_disk` is not `"true"`, projects stored in
  localStorage under `fuseclip:projects` are written to disk once, then the
  localStorage key is removed and the migrated flag set. Legacy
  `captions-only` workflowMode and `translate` tasks are normalised on load
  (`ba()`): `workflowMode` becomes `"viral-clips"`, `request.task` becomes
  `"transcribe"`, `viralClips`/`savedClipPaths` are cleared, `savedPath` and
  `selectedClipId` become `null`, `step` becomes `"transcribe"`.
- Settings live separately: `userData/settings.json` (AI provider, prompts,
  transcription provider, etc.) and `userData/presets.json` (custom presets).
  AI checkpoints live in `userData/ai-checkpoints/`.

### Top-level fields (renderer persist `ja()` / `be()` in `index-kWpB2oLK.js`)

The object written is the persist literal below, plus `...e` (any extra fields
already on the in-memory project are preserved verbatim). Field order is the
bundle's order. All fields are optional on read — loading (`Se`) uses `||`
defaults for almost everything, so a file missing fields still opens (with
defaults), it is not schema-validated.

| Field | Type / values | Notes |
|---|---|---|
| `id` | string | New: `"proj_" + Date.now()` (ms). Used for the filename. |
| `title` | string | New: next numeric title — `ka()` = max existing all-digit title + 1, zero-padded to 3, e.g. `"001"`. Renaming updates export-folder paths via `files:rename-project-folder`. |
| `filePath` | string \| null | Absolute source-video path (`File.path` / `cb(e)`). `null` until a file is picked. |
| `videoName` | string | Original file name (`File.name`). |
| `videoUrl` | string \| null | Blob/file URL for the `<video>` element (`Zs(filePath)` or `URL.createObjectURL(file)`). Inferred, unverified: exact `Zs` conversion not traced. |
| `thumbnail` | string \| null | JPEG data URL, 320 px wide, quality 0.75 (`Pa` canvas snapshot at 10% into the video). Added asynchronously after open. |
| `duration` | number (seconds) | `0` at creation; filled from `loadedmetadata`. |
| `aspectRatio` | `"9:16"` \| `"16:9"` \| `"1:1"` \| `"4:5"` \| `"3:4"` \| `"original"` | Default `"9:16"`. |
| `framingMode` | `"face-tracking"` \| `"center-crop"` \| `"fit"` \| `"general"` | Default `"face-tracking"` ( `"center-crop"` when aspect is `original`/`16:9`). `general` = blurred-background mode. |
| `quality` | `"auto"` \| `"720p"` \| `"1080p"` \| `"4k"` | Default `"1080p"`. |
| `clipLength` | `"15s"` \| `"25s"` \| `"30s"` \| `"40s"` \| `"60s"` \| `"90s"` \| `"<N>s"` | Default `"30s"`. Drives discovery min/target/max (see §(d)). |
| `clipsCount` | `"auto"` \| numeric string | Default `"auto"`. |
| `trimRange` | `{start: number, end: number}` (seconds) | Default `{start: 0, end: 0}` (= no trim). |
| `cues` | cue[] | Full-video transcript cues (see below). `[]` at creation. |
| `viralClips` | viral-clip[] | Detected/manual clips. `[]` at creation. |
| `savedClipPaths` | `{[clipId: string]: string}` | Output file path per rendered clip. `{}` at creation. |
| `savedPath` | string \| null | Last single-clip export path. `null` at creation. |
| `selectedClipId` | string \| null | Currently selected clip id. `null` at creation. |
| `selectedPresetId` | string | Default `"golden-script"` (`Zi[0].id`). |
| `branding` | object | Extras: `{music?, musicVolume: 0.15, overlay: {enabled: false, color: "#000000", opacity: 0.3}, watermark?, watermarkOpacity: 0.7, watermarkSize: 0.2, watermarkPosition: "top-right", watermarkPaddingX: 0.03, watermarkPaddingY: 0.03}`. Defaults from `rb`/`ob()`. |
| `style` | object | Full caption style object (one of the §(a) presets, merged with its base). Default `Yi` (Mumbai). |
| `request` | object | Transcription request: `{size: "base", language: "", task: "transcribe", granularity: "sentences", scriptMode: "native"}` (default `rc`). `size` is the Whisper model (`tiny`/`base`/`turbo`); `language` empty = auto/choose-first; `task` may be `"translate"` (normalised on load). |
| `transcriptionMeta` | object \| null | Mirrors `preparedTranscript.sourceMeta` once transcribed (see below). `null` at creation. |
| `preparedTranscript` | object \| null | Transcript + caption-preparation state (see below). `null` at creation. |
| `pendingClipReview` | object \| null | Clip-review queue: `{clips, originalClips, sourceCues, selectedClipId, verifiedClipIds: [], duration}`. Created by `ba()` on load when a project has prepared raw cues, unreviewed clips (no `hashtags`), `step === "transcribe"`, no saved output. `null` otherwise/at creation. |
| `step` | `"select"` \| `"transcribe"` \| `"styles"` \| `"branding"` \| `"clip"` \| `"results"` | Wizard step. Default `"transcribe"`. Stepper UI ids are `select` → `transcribe` → `edit` (target `styles` or `branding`) → `results`; the stored `step` values observed are `select`, `transcribe`, `styles`, `branding`, `clip`, `results`. |
| `workflowMode` | `"viral-clips"` \| `"captions-only"` \| `"cutout-only"` | Default `"viral-clips"`. (`captions-only` is normalised to `viral-clips` on load.) |
| `includeCaptions` | boolean | Whether captions are burned (default observed `true` in the workflow hook; not set in the creation literal — inferred, unverified default). |
| `createdAt` | number (ms epoch) | `Date.now()` at creation; preserved on re-save. |
| `updatedAt` | number (ms epoch) | `Date.now()` on every persist. Projects sort by `updatedAt` desc. |

Runtime-only state that is **not** in the persisted literal (so it does not
survive reload): `completedClipIds`, `clipRevisions`, `clipReview` (the live
review UI state), `pipelineStatus` (`{currentStep, stepProgress, detail,
error}`, default `{currentStep: "idle", stepProgress: null, detail: null,
error: null}`), `progress` (transcription progress
`{stage, progress, detail, partial, backend, error}`), `faceKeyframes` on a
clip is re-derived at burn time (see §(c)) — note `yv()` clears
`faceKeyframes` whenever a clip range changes.

### Cue / word shape

- Word: `{word: string, start: number, end: number, probability?: number,
  speaker?: number|string}`. (`probability` only when the transcriber
  supplied it; `speaker` only when diarisation supplied it.)
- Cue: `{id: string, start: number, end: number, text: string,
  speaker?: …, words?: word[], manualBreakAfter?: boolean,
  screenBreakAfter?: boolean, screenGroupBreakAfter?: boolean}`.
  Cue factory `_c(start, end, text, words, speaker)` generates `id` via
  `gc()` (id generator — exact algorithm not traced, inferred, unverified).
  `bc()` normalises loaded cues: if fewer than 30% of cues are multi-word, it
  explodes cues into per-word cues. Break flags are stripped by `cc()` on
  save in some paths. `speaker` is a per-word/per-cue value; its exact type
  (number vs string) was not pinned down — inferred, unverified.

### Viral clip entry shape

Produced by `yv(clip, {start, end}, cues, duration, minSeconds)` (clip
normaliser) and by discovery (§(d)):

| Field | Notes |
|---|---|
| `id` | Discovery: `"chunk_<chunk>_clip_<n>"` (refill pass: `"refill_chunk_…"`); manual: `"manual_" + crypto.randomUUID()`; transcript-suggestion fallback: `"transcript_suggestion_<wordIndex>"`. Final list is re-id'd `clip_1…clip_N` in the renderer fallback path (`$v`/`Qv` return path). |
| `title` | AI title (4–8 words per discovery schema) or `"Manual clip N"`. Cleared (`undefined`) when a clip's range is edited by hand. |
| `start`, `end` | Seconds, sentence-aligned (see §(d)). |
| `duration` | `end - start` (recomputed by `yv`). |
| `text` | Joined words of the clip. |
| `words` | word[] clipped to `[start, end]`. |
| `cues` | cue[] overlapping `[start, end]`, re-clipped to the range. |
| `summaryKeyphrases` | string[] — 2–4 keywords/tags from the discovery schema. Cleared on manual range edit. |
| `reason` | string — discovery/review reason text. Cleared on manual range edit. |
| `score` | number 0–100 — weighted review score (see §(d)). Cleared on manual range edit. |
| `breakdown` | `{hookStrength, engagement, standaloneClarity, punchline, specificity}` — each 0–100. (`punchline` holds the review's `payoff`.) Cleared on manual range edit. |
| `hashtags` | string[] — 3–6 tags, added later by the publishing-copy step (`Ay()` normalises to `#tag`); a clip without `hashtags` counts as unreviewed for `pendingClipReview`. Cleared on manual range edit. |
| `suggested` | boolean — `true` for second-tier / transcript-suggestion clips that passed the looser gate (`Yv`) or were timestamp-aligned only. Absent/false for strict-pass clips. |
| `faceKeyframes` | face-keyframe[] (see §(c)) — attached at burn time; cleared by `yv()` on any range change. |
| `captionsEdited` | boolean (inferred, unverified) — set when clip captions are hand-edited; cleared by `yv()`. |
| `captionProcessingKey` | string (inferred, unverified) — caption-preparation cache key; cleared by `yv()`. |
| `pendingClipPreparationRerun` | boolean — `true` on manual clips and after a range edit, until caption preparation re-runs. |

### `preparedTranscript` / `transcriptionMeta` shape

- `preparedTranscript.sourceMeta` (= `transcriptionMeta` on the project):
  `{language, requestedLanguage, model, task: "transcribe",
  scriptMode: "native", provider: "local"|"deepgram",
  deepgramModel: "nova-2", videoName, filePath, fileSize, fileLastModified}`.
- `preparedTranscript` also carries: `rawCues` (cue[]),
  `captionCues` (cue[] — initially = `rawCues`),
  `correctedCues` (cue[] — after AI caption correction; `undefined` until then),
  `captionGlossary` (string, max 4000 chars),
  `captionTracks` (inferred, unverified — present as a field, cleared to
  `undefined` on re-prepare), `outputKey`, `captionPreparation`,
  `correctionKey`, and `viralClipsConfigKey`:
  `JSON.stringify([request.language, clipLength, clipsCount])` — a cache key
  tying the prepared transcript to the detection settings; it is set to
  `null` after a detection run so the transcript is not re-matched. Whether
  a saved transcript belongs to the current video/settings is checked by
  `Tl()`/`ol()` against `sourceMeta` (language, model, provider, file path,
  size, last-modified).

### Minimal valid example project JSON

This mirrors the creation literal `Ce()` (new project, Mumbai preset) plus
one cue and one manual clip so the shapes are concrete. Fields marked
"inferred, unverified" were not directly observed in a stored file — no
real saved project file was available in the bundle; the example is assembled
from the creation + persist literals, so treat it as "should open" rather
than "proven to open".

```json
{
  "id": "proj_1790000000000",
  "title": "001",
  "filePath": "/home/user/Videos/interview.mp4",
  "videoName": "interview.mp4",
  "videoUrl": "file:///home/user/Videos/interview.mp4",
  "thumbnail": null,
  "duration": 0,
  "aspectRatio": "9:16",
  "framingMode": "face-tracking",
  "quality": "1080p",
  "clipLength": "30s",
  "clipsCount": "auto",
  "trimRange": {"start": 0, "end": 0},
  "cues": [
    {
      "id": "cue-1",
      "start": 0,
      "end": 2.5,
      "text": "Hello and welcome back",
      "words": [
        {"word": "Hello", "start": 0, "end": 0.5},
        {"word": "and", "start": 0.5, "end": 0.8},
        {"word": "welcome", "start": 0.8, "end": 1.6},
        {"word": "back", "start": 1.6, "end": 2.5}
      ]
    }
  ],
  "viralClips": [
    {
      "id": "manual_00000000-0000-0000-0000-000000000000",
      "title": "Manual clip 1",
      "start": 0,
      "end": 30,
      "duration": 30,
      "text": "Hello and welcome back",
      "words": [
        {"word": "Hello", "start": 0, "end": 0.5},
        {"word": "and", "start": 0.5, "end": 0.8},
        {"word": "welcome", "start": 0.8, "end": 1.6},
        {"word": "back", "start": 1.6, "end": 2.5}
      ],
      "cues": [
        {
          "id": "cue-1",
          "start": 0,
          "end": 2.5,
          "text": "Hello and welcome back",
          "words": [
            {"word": "Hello", "start": 0, "end": 0.5},
            {"word": "and", "start": 0.5, "end": 0.8},
            {"word": "welcome", "start": 0.8, "end": 1.6},
            {"word": "back", "start": 1.6, "end": 2.5}
          ]
        }
      ],
      "pendingClipPreparationRerun": true
    }
  ],
  "savedClipPaths": {},
  "savedPath": null,
  "selectedClipId": null,
  "selectedPresetId": "golden-script",
  "branding": {
    "musicVolume": 0.15,
    "overlay": {"enabled": false, "color": "#000000", "opacity": 0.3},
    "watermarkOpacity": 0.7,
    "watermarkSize": 0.2,
    "watermarkPosition": "top-right",
    "watermarkPaddingX": 0.03,
    "watermarkPaddingY": 0.03
  },
  "style": {
    "fontFamily": "Anton",
    "fontWeight": 400,
    "fontSize": 2.5,
    "color": "linear-gradient(152deg, #f7ff32 0%, #f9ff63 30%, #fffec2 54%, #f9ff63 70%, #f7ff32 100%)",
    "uppercase": true,
    "lineHeight": 0.78,
    "background": "none",
    "shadow": 0.3,
    "textGlow": 0.6,
    "displayMode": "stacked",
    "stackVariant": "script",
    "scriptMotionVersion": 3,
    "revealWords": true,
    "pageTransition": "fade",
    "stackLines": 2,
    "maxLines": 2,
    "wordsPerLine": 4,
    "emphasisFontFamily": "Kaushan Script",
    "emphasisWeight": 400,
    "emphasisScale": 1.65,
    "emphasisColor": "#FFFFFF",
    "gradientLevel": "word",
    "wordAnimation": "pop",
    "lineAnimation": "none",
    "animationPopSize": 0.72,
    "wordEntranceBlur": 0.16
  },
  "request": {
    "size": "base",
    "language": "",
    "task": "transcribe",
    "granularity": "sentences",
    "scriptMode": "native"
  },
  "transcriptionMeta": null,
  "preparedTranscript": null,
  "pendingClipReview": null,
  "step": "transcribe",
  "workflowMode": "viral-clips",
  "includeCaptions": true,
  "createdAt": 1790000000000,
  "updatedAt": 1790000000000
}
```

Notes on the example: `style` above is the Mumbai preset's own overrides
(`Yi`); the app merges it over the `Ji` defaults at runtime, so the stored
style in a real project is the full merged object — the example's shorter
form is "inferred, unverified" as a stored form (the creation literal stores
`style: Yi`, i.e. exactly these overrides, which is why it is shown this
way). `videoUrl` format is "inferred, unverified" (`Zs()` not traced).
`thumbnail: null`, `duration: 0`, empty `cues`/`viralClips` are exactly what a
fresh project contains. The filename for this example would be
`proj_1790000000000.json` in `~/.config/fuseclip/projects/`. The only
strictly required fields for the loader are effectively `id` (for lookup)
and whatever the UI tolerates — loading uses `||` defaults for
`aspectRatio`, `framingMode`, `quality`, `clipLength`, `clipsCount`,
`trimRange`, `cues`, `duration`, `title`, `thumbnail`, `filePath`, so a
much smaller file (e.g. only `id`, `title`, `filePath`, `duration`,
`aspectRatio`, `step`, `workflowMode`, `createdAt`, `updatedAt`) would also
load; that minimal-minimal form was not tested against the running app and
is "inferred, unverified".

## (c) Burn / render pipeline — `startBurn` (`burn-N-9yoZpS.js`)

1. Inputs: `startBurn({file, cues, style, aspectRatio="original",
   framingMode="face-tracking", faceKeyframes, quality="auto",
   accelerationMode=<settings.renderAccelerationMode>, trimRange, outputPath,
   branding, onUpdate, onCuesPrepared})` → returns `{result: Promise<string|null
   (output file path)>, cancel}`; `cancel()` aborts and deletes the partial
   output via `window.files.closeWrite(handle, true)`.
2. If the style uses emphasis (`kr(style)`) and cues exist, captions are
   pre-processed by `prepareCaptionEmphasis` (lazy `prepare-D7CLJhTn.js`;
   no-op unless emphasis is enabled), then fonts are preloaded
   (`ri(style, fullText)`).
3. Decode via mediabunny (`src-pKRDCUEz.js`): `new Input({formats:
   ALL_FORMATS, source: new BlobSource(file)}).getPrimaryVideoTrack()`;
   errors if there is no video track or the codec cannot be decoded here.
   Output size from aspect ratio (`9:16`, `16:9`, `1:1`, `4:5`, `3:4`,
   `original`) and quality — longest side `auto` = max(source w,h),
   `720p` = 1280, `1080p` = 1920, `4k` = 3840, even-rounded — drawn on an
   `OffscreenCanvas` 2D context (`alpha: false, desynchronized: true`).
4. Per-frame `process` callback: fills black, then draws the frame —
   `fit`/`original` letterboxes; `face-tracking` uses the `FaceTracker`
   keyframes (`speaker-layout`) with smoothstep interpolation between
   keyframes (`focusX/focusY/confidence/zoomFactor/layoutStrategy/splitTop/
   splitBottom/subjects`); `general` draws a 1/8-size blurred copy as
   background, dims it 35%, then draws the sharp frame with a shadow;
   `9:16` + `split` draws two half-height crops (top/bottom speakers),
   `three`/`four` draws a 2×2 / 1+2 grid via `Xe`/`Je`/`Ye`, each cell
   cover-cropped around its face while avoiding overlap with other faces.
5. Branding overlay per frame (`ie`): optional colour overlay, then the
   watermark image (loaded via `window.files.readFile`, `window.files`
   path) scaled by `watermarkSize`, positioned by `watermarkPosition`
   (`top/bottom` + `left/right`) and padding, at `watermarkOpacity`.
   Music is **not** mixed on the canvas — it is passed to the main process
   (`window.files.openWrite(path, isVp9, {music, musicVolume, width,
   height})`) when `branding.music` is set.
6. Captions per frame: `ne(cues, time)` picks the active cue, `b()` lays out
   words into lines/groups per the style (`displayMode`, `wordsPerLine`,
   `maxLines`, `stackLines`, `charactersPerLine`, `stackVariant`), and
   `te(ctx, …)` draws them with the style's animations — word `pop`
   (scale + blur entrance), `slide-up`, `fade`/`none`; line `pop`/`fade`/
   `none`; `pageTransition` `fade`/`none`; variant renderers for
   `numaya`/`headline`/`orbit`/`karachi`/`shamani`/`aks`/`block`/`filled-tube`/
   `pop-up`/`noor`/`bold`/`underline`, plus `stickerMotion: "spring"`
   (Rang), `ambientMotion: "grow"` (Karachi) / `"float"` (Shamani);
   highlight modes `box` (Josh), `color`, `pill` (Lehar), `stickers` (Rang),
   `underline` (Lakeer/Rawani), with outline, shadow, glow and gradient
   fills (linear-gradient colours resolved per word/line).
7. Encode: mediabunny `Conversion.init({input, output, trim, video: {codec,
   bitrate, hardwareAcceleration, allowRotationMetadata: false,
   processedWidth/Height, process}})` writing through a chunked
   `WritableStream` to `window.files`. `oe()` first probes
   `canEncodeVideo("avc", …)` for `prefer-hardware` / `prefer-software` /
   `no-preference` per the acceleration mode and tries each working AVC mode
   in order; if all AVC attempts fail it falls back to **VP9**
   (`prefer-software` for CPU mode), and throws if that is unavailable too
   (with a specific error when mode is `gpu`). Bitrate is a mediabunny
   quality factor, not a fixed number: `720p` = factor 1, `auto`/`1080p` =
   factor 2, `4k` = factor 4, on a base of ~3 Mbps at 1920×1080 scaled by
   `(pixels/2073600)^0.95` (AVC ×1, VP9 ×0.6) — so 1080p AVC ≈ 6 Mbps.
8. Output: MP4 container via mediabunny (`.mp4` target; VP9 fallback still
   written through the same `openWrite` path). Progress callbacks
   (`preparing` → `rendering` 0–0.9/1.0 → `finishing`) via `onUpdate`; trim
   is applied by the conversion (`trim: {start, end}`), with a timestamp
   fix-up for trims starting > 0. **Audio: not verified** — `burn-N-9yoZpS.js`
   contains no audio configuration at all, so whether the source audio (or
   the branding music) survives is determined by mediabunny `Conversion`
   defaults and the main-process `openWrite` implementation, neither of which
   was traced in this extraction; do not assume audio is preserved.
9. Face tracking itself is not in the burn file: before burning, the workflow
   calls `window.api.faceTracking.trackFaces({filePath, timeRange,
   enableSplitScreen: aspect==="9:16" && settings.faceTrackingSplitScreen,
   speech: [{start, end, speaker}]})` and stores the result as
   `clip.faceKeyframes`; the burn only consumes those keyframes.

## (d) Viral discovery — how it works

### Entry point and the two copies of the logic

- Renderer: `startRun` sets `pipelineStatus.currentStep = "detect"` and calls
  `$v({cues, duration, clipLength, clipsCount, prompts: {discovery:
  settings.viralClipsDiscoveryPrompt, review: settings.viralClipsReviewPrompt},
  signal, onProgress, onCandidate})`.
- `$v` **always prefers the main process**: if `window.api.viralClips.detect`
  exists it calls it and streams progress/candidates back over
  `viral-clips:progress`; otherwise it throws `"The secure AI backend is
  unavailable. Restart FuseClip and try again."` — the in-renderer fallback
  `Qv` after that throw is unreachable in a browser window.
- Main process (`build/main.js`, `src/main/ipc/ai.ts`): `viral-clips:detect`
  wraps the call in `me()` (checkpoint cache, see below) and runs `ia()`,
  which is a near-identical copy of the renderer's `Qv` — same chunking,
  schemas, scoring and gates. `viral-clips:cancel` aborts it.

### Input

- The transcript cues (`cues`: `{id, start, end, text, words[], speaker?}`),
  video `duration`, `clipLength` (default `"30s"`), `clipsCount` (default
  `"auto"`), and the two prompts from settings. Detection refuses to run
  without a transcript (`"Transcribe the video before finding viral clips."`).
- Length map `zv`/`Hi`: `15s` → 12/15/20, `25s` → 20/25/30, `30s` →
  24/30/38, `40s` → 32/40/48, `60s` → 48/60/70, `90s` → 72/90/105
  (min/target/max seconds); `"<N>s"` (N ≥ 15) → 0.8N/N/1.2N; anything else
  → 24/30/38. `clipsCount: "auto"` (`Bv`/`Ui`) =
  `min(max(1, floor(duration / max(12, target))), max(1, ceil(duration/900)))`.
- Chunking (`Rv`/`Vi`): cues are split into chunks of at most ~12,000
  estimated tokens (`Fv`/`Ri` = 12000; token estimate ≈ `max(len/3.8,
  words×1.35)`), with a 60 s overlap (previous chunk's tail is re-included).
  Chunks are processed sequentially, then a second "refill" pass runs if the
  target count was not reached, with previously proposed ranges passed as
  `excludedRanges` so the model finds different moments.

### LLM calls — discovery, then review

- Each chunk gets a **discovery** call: system prompt = settings
  `viralClipsDiscoveryPrompt` (default `Ra`, template variables
  `{{searchBudget}}`, `{{targetCount}}`, `{{minDuration}}`,
  `{{maxDuration}}`, `{{targetDuration}}`, `{{excludedRangesInstruction}}`)
  with the transcript segment as the user message, demanding a strict JSON
  object validated by Zod schema `Zv`: `{clips: [{title (4–8 words),
  start, end (seconds, matching the hook/concluding sentences), hookText
  (exact first 3–8 words), concludingText (exact last 3–8 words),
  summaryKeyphrases (2–4), reason}]}`.
- Each proposed clip is aligned to the transcript by `Nv`: the hook and
  concluding text must be found verbatim near the proposed timestamps
  (within 10 s), then the range is snapped to sentence start/end
  (`isSentenceStart`/`isSentenceEnd`) and must land inside
  `[min−0.1, max+0.1]` s. Proposals outside their chunk or that cannot be
  aligned are counted (`outsideChunk`, `unaligned`) and dropped; a proposal
  that aligns only by raw timestamps (hook text not matched) is kept but
  flagged `suggested: true`.
- Surviving candidates are batched (≤ 8 per batch, ≤ ~8,000 tokens) for a
  **review** call: system prompt = settings `viralClipsReviewPrompt`
  (default `za`), user message = JSON `[{id, duration, text}]`, validated
  by Zod schema `Wv`: `{reviews: [{id, hookStrength, engagement,
  standaloneClarity, payoff, specificity (each 0–100), hookEvidence,
  payoffEvidence (verbatim 3–12 words from the opening/closing),
  problems: subset of [missing_context, unfinished_payoff, weak_hook,
  filler_or_promotion, misleading_cut, repetitive], reason}]}`.
- Scoring (`Kv`): `round(hook×0.20 + engagement×0.20 + clarity×0.25 +
  payoff×0.25 + specificity×0.10)`. Strict gate (`Jv`): reject if any
  `problems`, if hook/payoff evidence is not verbatim in the clip's first
  8 / last 10 s of words, or if `score < 75`, `hook < 60`, `engagement < 60`,
  `clarity < 70`, `payoff < 70`, `specificity < 50`. Loose gate (`Yv`):
  accept as `suggested` if `problems` are only `weak_hook`, `score ≥ 60`,
  `clarity ≥ 60`, `payoff ≥ 60`. Accepted clips get `score`, `reason` and
  `breakdown: {hookStrength, engagement, standaloneClarity, punchline:
  payoff, specificity}`.
- Dedup (`Hv`/`Vv`): non-suggested clips first, then by score; a clip is
  dropped if it overlaps > 35% of the union (or > 50% of the shorter clip)
  with a kept clip, or shares ≥ 80% of its 4-word shingles. If the target
  count is still unmet, transcript-sentence suggestions (`Xv`) fill the gap:
  sentence-start → sentence-end windows nearest the target length, chosen
  to be spread out in time and non-overlapping — these are `suggested` with
  reason `"Selected from timed transcript sentences to meet the requested
  clip count. Review the hook and ending."` If nothing passes, detection
  throws a summary error (no moments / outside chunk / unaligned / no valid
  review / none met quality checks, with the two most common problem names).
- Publishing copy (separate step, `ai:generate-publishing-copy`): Zod schema
  `jy` = `{clips: [{id, title (1–100 chars), hashtags (3–6 strings)}]}`;
  hashtags are normalised by `Ay()` to `#tag` form and attached to the clip.
  The same provider path is used for caption correction
  (`ai:fix-captions`) and emphasis selection
  (`ai:select-caption-emphasis`).

### Provider path — Manus vs OpenAI-compatible

- Settings defaults (`Ya` in the renderer; stored in `userData/settings.json`
  in the main process): `aiProvider: "manus"`,
  `openaiCompatibleBaseUrl: ""`, `openaiCompatibleApiKey: ""`,
  `openaiCompatibleModel: ""`. The settings UI copy says: *"Connect Manus or
  configure an OpenAI-compatible API for clip detection, caption
  intelligence, and publishing copy."*
- Main-process gateway (`src/lib/services/ai/gateway.ts`, `cn`): if
  `settings.aiProvider === "openai-compatible"`, calls go to `on()` with
  `{baseUrl, apiKey, model}`; otherwise they go to `$t()` (Manus). The
  gateway is installed at startup via `Rt(async e => cn(e, settings))`.
- OpenAI-compatible (`src/lib/services/ai/openai-compatible.ts`): direct
  `fetch` POST to `<baseUrl>/chat/completions` with
  `{model, messages: [{role: "system", content}, ...messages], stream: false,
  reasoning_effort: "none"}`; on HTTP 404/405/501 it falls back to
  `<baseUrl>/responses` with `{model, instructions, input, reasoning:
  {effort: "none"}}`. Base URL must be HTTP(S) with no credentials, query or
  hash; base URL and model ID are required, otherwise it throws. A
  `validate` helper does a 20 s timeout probe of the same endpoint.
- Manus (`src/lib/services/ai/manus-chat.ts`, `$t`/`Zt`): there is **no
  Manus API call**. It opens a hidden Electron `BrowserWindow` pointed at
  `https://manus.im/app`, injects the system prompts + user messages + a
  "return exactly one JSON object matching this JSON Schema, output JSON
  only" instruction as a chat message via `executeJavaScript`, waits up to
  5 minutes for a response, and scrapes the reply text. It needs a live
  Manus session: the session token is read from the Manus page's
  `localStorage` (`userToken`/`token`/`access_token`) or from the app's
  encrypted store (`manus-session-token.bin` in userData, via
  `safeStorage`), and sign-in happens in a `manus.im/invitation/…` webview
  (`manus-sign-in-window.ts`). Calls are serialised through a promise chain
  (`Yt`) with up to 3 retries; "session expired / Connect your Manus
  account" and credit-exhaustion errors are non-retryable. The Manus path
  also reads the account profile via
  `https://api.manus.im/user.v1.UserService/UserInfo`.
- Structured-response handling (`provider.ts`, `Ht`/`Ut`): the raw reply is
  stripped of Markdown fences/BOM, parsed as JSON (with a tolerant
  brace-matching fallback), and validated against the Zod schema
  (`safeParse`); on parse/schema failure it retries up to 3 times, appending
  "return one complete, compact JSON object only … output JSON only" (then a
  shorter final-retry instruction). All LLM calls are wrapped in the
  retry helper `_t`/`iv` (max 3 retries, exponential backoff 1.5 s → 10 s).
- Checkpoint cache (`src/lib/services/ai/checkpoint.ts`, `me`): detection
  (and fix-captions / emphasis / publishing-copy) results are cached under
  `userData/ai-checkpoints/<sha256(JSON({operation, payload, settings})).json`;
  a repeat of the same request returns the cached result without calling
  the provider, and the cache file is deleted after a successful fresh run.
  (The hash includes the settings object, so changing provider/prompts
  invalidates it.)

### What proves it cannot run headless without the app's AI provider configured

1. The renderer has **no direct LLM client**: its structured-completion
   function `tv`/`ev` calls `J_`, which is declared `var J_ = null` and is
   never assigned anywhere in the extracted bundle (3 occurrences total, all
   in the declaration) — it would throw `"The AI backend is unavailable.
   Restart FuseClip and try again."` The same applies to the checkpoint
   wrapper `Y_` (also always `null`). There is no API key, endpoint URL, or
   model id for discovery anywhere in the renderer.
2. The only working route is the Electron main process behind
   `window.api.viralClips.detect` (IPC `viral-clips:detect`), which is not
   part of the extracted bundle's preload — the preload script that defines
   `window.api` / `window.projects` / `window.files` was **not** in the
   analysed files, so the bridge itself is inferred from renderer usage +
   main-process IPC registrations, not verified end-to-end.
3. That main-process route needs one of two configured providers: a
   **logged-in Manus session** (hidden-browser automation of manus.im, token
   in the encrypted store, 5-minute timeout, serialised calls) or
   **OpenAI-compatible settings** (`aiProvider: "openai-compatible"` plus a
   base URL, API key and model in `settings.json`). With the defaults
   (`aiProvider: "manus"`, empty OpenAI fields) and no Manus sign-in,
   detection fails with a session/connection error.
4. Discovery is also gated on transcription: it consumes transcript cues, so
   the Whisper (local, `tiny`/`base`/`turbo`) or Deepgram transcription step
   must have run first — but transcription alone does not enable discovery.
