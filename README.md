# Flowers I Couldn’t Bring You

A private, silent, single-recipient website. A valid private invitation opens an eight-digit keypad. The code is checked automatically on the final digit. The Node server protects both the artwork and the letter.

## Run the rehearsal

Use Node.js 24 or later. Run these commands in the project directory. The source archive includes a ready-to-run `dist/`. For a checkout without `dist/`, run `npm ci` and `npm run build` first.

```sh
DEV_CODE=01234567 node server/owner.mjs create
npm start
```

On a clean installation this uses the fictional lighthouse letter. Open the whole invitation URL printed by the CLI and enter the sample code. Without a valid link or an existing invitation session, the page displays only “Access unavailable.” The development URL is usable on the machine running the server. Keep it private.

**If a private letter is already configured**, use the hidden prompt in [Owner operations](OPERATIONS.md#owner-operations) instead of a sample code. For a separate sample rehearsal, explicitly set both `LETTER_PATH=fixtures/development.txt` and `DATABASE_PATH=.private/rehearsal.sqlite` for the owner command and the server. The two processes must use the same configuration.

Read [OPERATIONS.md](OPERATIONS.md) before deploying. It covers the exact text file, persistent database, HTTPS reverse proxy, code entry, lockout and owner-only reset, revoke and replace commands. Never serve this folder, Vite or the build directory directly. Keep real letters and credentials out of the repository.

## Controls

- Choose Continue after the opening field appears. The bouquet takes about 41 seconds to assemble. The inspection scene waits for another Continue.
- Drag to orbit, use the wheel or a pinch to zoom, tap a bloom to move its petals, or choose Reset view. The closest zoom is 24×.
- The arrow keys rotate. Plus and minus zoom. Home or 0 resets. Enter or Space on the focused canvas activates a flower. The bracket keys cycle through the blooms.
- Skip animation opens the complete letter once authorized. Reduced motion opens it directly. The end link returns to the finished bouquet if WebGL is available and the session remains valid.
- If rendering fails, use the protected `/fallback` route in the signed-in browser. A device that cannot execute the login JavaScript needs another browser.

## Implementation

The original text stays intact in one native text node. A grapheme index records UTF-16 offsets. A seeded shuffle assigns one canonical instance per visible grapheme and signed offsets mark decorative copies. Shader instance data is generated locally after authentication. There is no remote font, analytics or audio request.

| Source | Responsibility |
| --- | --- |
| `server/` | SQLite migration, invitation and session management, restricted HTTP routes and owner CLI |
| `src/gate.ts` | Fragment exchange, keypad entry and transition |
| `src/lilies.ts`, `src/wrap.ts` | Parametric botanical surfaces, folded sheets and ribbon |
| `src/surface.ts`, `src/batch.ts` | Arc-length sampling, three deformation poses, light visibility and GPU data tables |
| `src/shaders.ts`, `src/celebration.ts` | Per-glyph motion, local tangent orientation, filtered atlas, title sampling and six firework trajectories |
| `src/art.ts`, `src/orbit.ts` | Timeline, frame-time adaptation, view controls and surface picking |
| `src/type.ts` | Original offsets, glyph atlases and reading-plane positions measured with DOM Range |

A hardware instance contains 256 individually addressed quads. A single instanced draw renders the visible type. At higher zoom a second pass writes depth only, so lettering from distant surfaces recedes. The invisible sheets used for picking never supply colour. The camera uses optical zoom with a surface pivot. The projection avoids driving the camera through the bouquet. Portrait framing prioritizes showing the full width without cropping. Very tall screens leave more black space above and below.

## Development and verification

```sh
npm ci
npm run build
npm test
npm run test:browser
node tests/speed.mjs
```

Use `npm run dev` to rebuild and run the protected server. Restart after changes. Browser tests use Chromium at `CHROMIUM_PATH`, the system Chromium at `/usr/bin/chromium`, or Playwright's browser. Install the latter with `npx playwright install chromium` if needed. The tests create isolated invitations and do not use the running server.

By default browser tests save fictional captures under ignored `results/`. To compare a private UTF-8 file, supply `TEST_LETTER_PATH` to the test commands. This disables saving screenshots. The tests compare the complete native text and server fallback against the input. The test clock samples selected GPU frames to inspect the timeline. Use the separate speed script for real-time measurements. Review [VERIFICATION.md](VERIFICATION.md) for measured results and limitations.

The runtime uses Node built-ins. Three.js and the two local fonts are bundled at build time. See [third-party notices](THIRD_PARTY_NOTICES.txt).
