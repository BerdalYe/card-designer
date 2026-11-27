# Card Designer

A small Windows program for editing trading cards built on `template.psd`: click any text on the card (or use the
form on the left) to edit it, add/colour the energy dots, drop in a picture, then **Export PNG**.
The card layout itself is fixed - it is your PSD's frame, holo background, ability badge and shadows.

**Download:** get `CardDesigner-1.0.1.msi` from the [Releases](../../releases) page and double-click it. Per-user install, no administrator prompt. Windows may say "Windows protected your PC" because the installer isn't code-signed: click **More info** then **Run anyway**.

| What | Where |
| --- | --- |
| Program | `%LocalAppData%\Programs\Card Designer` (+ Start Menu and Desktop shortcut) |
| Saved projects (`*.cardproj`) | `C:\Users\<you>\Card Designer\Projects` |
| Exported PNGs (952 x 1332 px) | `C:\Users\<you>\Card Designer\Exports` |

Uninstalling removes the program but never your cards (the folders are only removed if they are empty).
The folders live in your user folder rather than Documents because Windows "Controlled folder access" blocks new
programs from writing to Documents.

## Using it
* Click text on the card -> a box opens right there. Enter / click away to finish. The left form edits the same things.
* Click a dot on the card to pick its colour in the form; **+** adds a dot (max 10).
* Picture: drag it on the card to move it, scroll over it to zoom, or drop an image file on the window.
* **Layers** lists the PSD's colour layers: Text & dots, Bars (title bar, HP bubble, footer bar), Frame + border,
  Rainbow holo overlay and Background colour (Layer 2). Each has an eye to hide it; Bars, Frame + border and Background
  have a colour picker plus a hex code field (`#1e6bff`, `1e6bff` or `#16f`; empty = back to the original / following
  the background; bars and frame follow the background until you give them their own colour), the holo has
  an opacity slider. **Reset** goes back to the PSD's colours.
* The holo's **Effects** button opens its settings: blend mode (Overlay = the PSD, Soft light, Hard light, Screen,
  Multiply, Color dodge, Linear light), hue, colourfulness, brightness, contrast, and the pattern - the PSD's original
  rainbow or a **New rainbow** with its own angle, stripe size, roughness and **Shuffle colours**. Double-click a slider
  to reset it.
* **Ability** switch hides the whole ability block for cards that don't have one.
* `Ctrl+S` save, `Ctrl+E` export, `Ctrl+N` new, `Ctrl+O` projects, `Ctrl+Z` / `Ctrl+Y` undo / redo.
* Fonts: the card text uses Mulish. If Azo Sans (the PSD's font) is installed, it is used automatically.

## Folders
```
app/          the program (Electron). renderer/card.js draws the card; renderer/app.js is the editor
  renderer/assets/   base.png (frame with all editable content removed), energy.png, ability.png, sample-art.jpg
installer/    Package.wxs (WiX 5), build.ps1, license.rtf, installer artwork
tools/        build_assets.py (PSD -> assets), make_icon.py, package.js
template.psd  the original Photoshop template (not included in this repository)
dist/         build output: the .msi and the packaged program folder
```

## Rebuilding
```
cd app && npm install                      # once
powershell -File installer\build.ps1       # packages the app and builds dist\CardDesigner-<version>.msi
node app\node_modules\electron\cli.js app   # or: cd app && npm start   - run it without installing
```
Needs Node.js and the .NET SDK (the script downloads WiX 5 into `installer\.tools` the first time).
Change the version in `app/package.json` **and** `installer/Package.wxs` before building a new release.

The Layers panel rebuilds the card from the PSD's layers in the app: Layer 2 (cloud texture) under the noise-gradient
fill in Overlay 70 %, then the bar and frame shapes. `tools/build_layers.py` extracts what it needs into
`app/renderer/assets/layers/` (Layer 2, shape masks from the PSD's vector shapes, and the holo layer without bars/frame):
`python tools/build_layers.py template.psd app/renderer/assets`. With nothing changed the card is the original artwork.

To regenerate the card artwork from the PSD: `python tools/build_assets.py template.psd app/renderer/assets`
(needs `psd-tools numpy opencv-python-headless pillow scipy aggdraw`). It removes the PSD's text/dots/badge by undoing
their drop shadows and refilling along the diagonal holo streaks.

`npm run selftest` (in `app`) saves, exports and reloads a project headlessly; set `CARD_DESIGNER_HOME` to a scratch
folder to keep it out of your real folders.
