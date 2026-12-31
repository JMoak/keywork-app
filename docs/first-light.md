# Check Keywork and Stead on a fresh desktop

First light runs the built Electron app, the Keywork CLI from a source checkout
and a scripted provider. It needs a working display. Install both repositories’
dependencies first. Run the following from the app repository.

```sh
bun run --cwd packages/desktop build
bun run smoke:first-light --keep
```

The default engine checkout is `../keywork`. Set `KEYWORK_REPO` to an absolute
path to use another checkout. Rebuild the desktop after UI or host changes.
Run the full set after changing startup, keyboard handling or window placement.
To narrow a failure, pass one or more of these flags.

| Scenario | What should happen |
| --- | --- |
| `--first-light` | A new keeper finds the keys, hatches a creature and approves a write. The file appears and the pending question clears. |
| `--trail` | Follow a diff into its file and test, fold the trail, then reopen both items. |
| `--stead` | Opening an unconfigured folder produces a no-model refusal. A read-only chore finishes and a write chore waits for help. |
| `--creature` | A note opens without stealing focus. Dismissing it reaches the next model request. The second note is listed, then withdrawn. |

## What counts as a pass

Each scenario uses a new home. The CLI receives an empty executable search path
so installed assistants cannot silently provide a model. The no-model step checks
both the CLI’s exit and the visible recovery action. The driver checks keyboard
delivery with Shift before starting a sequence. It waits for the grant shortcut
to become available before answering an approval once.

Stead can put chores or notes in a separate window. The driver follows the visible
window and matches each note by setting ID and content. It closes the native
window or dismisses an inline note from the rail, then checks the engine’s own
view of the yard as well as the screen.

The command prints a report path for each scenario. A failure keeps the scratch
folder with `report.json` and a screenshot. Use `--keep` to retain successful runs
too. Trail and Stead images also appear under `artifacts/e2e/`.

This checks the app’s Stead profile. Test the packaged Stead entry and live
provider behavior separately. No model downloads or credentials are needed here.

## Native Home and the first conversation

On 2026-12-31 the reader began checking the roster when its event stream
opens or reports a gap. Setup can save the first creature before the window
starts hearing about changes. Home reads the names again, keeps a single read
in flight, and checks once more if the list changed during that read. A
matching list leaves the town on its current revision.

Run `bun test ./welcome.test.ts ./town.test.ts` in
`packages/desktop/native`. One case holds the stream until the creature is
saved, misses a rename during a gap, then sends a first message without a
manual reload. Another changes the list while the old answer is still on
the way. These checks run in the existing CI job using an in-memory home.

For a packaged Windows build, create a new creature with a clean profile.
Its name should appear in Home without F5. Send a first message, reconnect
and confirm that the same conversation is still selected.
