# Classic Solitaire (Klondike)
**Developed by CA Randal Rodrigues**

## Play
- Windows: double-click `Solitaire.exe`. The game opens in its own Edge/Chrome window.
- Any computer with Python 3.8+: `python solitaire.py`

Statistics are stored by the browser on your computer. The program stops a few seconds after the window is closed.

## Develop (Node 20+)
    npm install
    npm run dev        # live development server
    npm run build      # type-check and build dist/index.html
    npm run package    # build release/solitaire.py
    npm test           # engine, scoring, hint and statistics tests
Browser tests (need `pip install playwright` and `playwright install chromium`, run after `npm test` and `npm run package`):
    python tests/e2e.py
    python tests/launcher_test.py
    python tests/sound_test.py

Build the .exe on Windows:
    pip install pyinstaller pillow
    python make_assets.py
    cd release
    pyinstaller --onefile --windowed --name Solitaire --icon solitaire.ico --version-file version_info.txt solitaire.py

## Layout
    src/engine/   cards, rng, rules (move validation), scoring, search, hints, solver, modes
    src/state/    session (undo/redo, timer), stats and rewards, storage
    src/ui/       board, card art, dialogs
    src/fx/       sound, celebration
`src/engine` and `src/state` do not depend on React.

## Android / Google Play (not yet built or tested)
    npm install @capacitor/core @capacitor/cli @capacitor/android
    npm run build
    npx cap add android
    npx cap sync
    npx cap open android     # build a signed App Bundle in Android Studio
You will also need app icons, a privacy policy and a Google Play developer account.
Check the appId in capacitor.config.json before the first upload; it cannot be changed later.
