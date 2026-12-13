# Feed client for the Vignette native pane preview

This Keywork-app experiment consumes a local, compiled Windows x64 Vignette bundle.
The app resolves two synthetic feed states with its existing ordering, skins and palette.
It sends complete pictures to Vignette over a pipe. The second picture changes a working
item to delivered while another still needs the person.

The Rust host and mover are built in Vignette. This client requires no Rust toolchain,
sibling source, engine, account, model or running Stead instance. It does not change the
shipping SDK. Run the original protocol with Bun 1.3.14 and the opt-in presenter trial
with Node 24 from this folder.

## Try the pair

Extract the ZIP from Vignette's `probes/pane-host/bundle.ps1`. Obtain the manifest SHA-256
from the trusted build result separately. In PowerShell, with the extracted path in
`$folder` and the manifest digest in `$pin`, run

```powershell
bun run preview.ts $folder $pin
bun run preview.ts $folder $pin --check
```

The first command shows a fixed-size preview for roughly three seconds. It closes by itself.
The second command also sends an old generation and an invalid drawing, requires explicit
rejections and checks the next update and clean exit. Both write a local `report.txt`.
The mover's frame counts describe issued movements. They do not establish visible smoothness.

## Exercise the interactive presenter

Use a verified pair that supports protocol 2. Keep the same extracted folder and manifest pin.

```powershell
node preview.ts $folder $pin --protocol=2 --check
node preview.ts $folder $pin --protocol=2 --check --reduced-motion
```

The first pass checks the wire directly. The host must reject a stale frame and a hit
region over the reserved close button, then accept a valid successor. The second pass runs
Keywork-app's actual desktop presenter with the application's interactive frame builder.
A Node diagnostics channel observes the host pipe only for this launch, so the replay can
wait for each acknowledgement. It expects seven frames in order and a clean shutdown.
The reduced-motion command requires each pass to show the window in place with one
mover update and zero refresh waits.

1. Osk asks for a decision while Moss works.
2. Moss is selected.
3. Moss delivers a result and remains selected.
4. An older task is selected on the second page.
5. The result leaves the feed and Pip's notes are selected on the first page.
6. History shows Moss's filed result with Osk's request still counted.
7. The active feed returns with Pip's notes selected.

These are synthetic app states. The script sends no keyboard or pointer input, makes no
approval decisions and does not open a live result. Omit `--check` for a paced replay of
the seven frames. Row presses in that mode only log the revision and token. Both modes open
native windows and overwrite `report.txt`. Use an isolated desktop for unattended testing.
Host acknowledgements verify client pixels, not physical display output.

## Boundary

The client checks the manifest against the supplied digest and both executable hashes before
launch. A verification failure stops the demo. A future SDK should pin the release itself and
use its existing feed on unsupported platforms or a failed launch. Use a single active
presenter for each item. The demo has no live data or production fallback.

Keep feed rules, semantic identity, theme resolution and user actions in Keywork-app.
Keep general rendering, native window lifetime and coordinated movement in Vignette.
Stead can eventually adopt the SDK and matching binaries via its usual release pins.
