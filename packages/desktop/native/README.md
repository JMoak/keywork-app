# Stead Native for Windows x64

Open `target/preview/Stead Native.exe` to meet Pip, Moss and Osk in Town.
The first visit is an offline sample with scripted conversations. Keep all four
programs together. This Windows development build runs independently of Electron
and the standalone MCP server. It is separate from the installer and SDK release.

**Live Chat can start real work.** Browsing Town or Feed is read-only.
Sending a message in Chat uses that workspace’s configured provider and permissions.
An explicit **Allow once** can authorize a real operation.

## Try it

1. The sample starts with Pip’s conversation beside Town. Click Moss, the
   workshop with the matching roof flag, or Moss’s name to switch conversations.
   Ask about the event. Click the up arrow or press **Ctrl+Enter** to send.
   Enter adds a line.
2. Start a second message. Choose **Open result** to read the event brief.
   **Back** returns to Moss and the draft. Press **Esc** to focus the town controls.
3. Choose Pip and open the garden invitation. Switch to the brief with **Next file**.
   Return to Town, press **F5** and see whether the shorter invitation still includes
   every requirement. The third version restores the free reservation rule.
   The sample uses no credentials and saves no changes.

To visit a live town, choose **Workspace…** and pick the folder of an existing,
running Keywork workspace. Select a resident and choose **Chat with…** to
read their conversation beside Town. Cancel keeps the current view. Choosing another
folder resets the search and closes the old result. If the workspace is unavailable,
start its server and press **F5**. Relaunch without arguments to return to the sample.

You can also pass an absolute path in PowerShell from this directory.

```powershell
& '.\target\preview\Stead Native.exe' --workspace 'C:/path/to/workspace'
```

| Control | Action |
| --- | --- |
| Ctrl+1, Ctrl+2, Ctrl+3 | Go to Town, Feed or Chat |
| 2D or Isometric | Look straight across town or see it from a raised diagonal |
| I in Town | Toggle isometric and the previous camera |
| Drag across town or press [ or ] | Rotate and settle on the next side |
| Left or Right | Rotate the view, or move between creatures when a name has focus |
| Map, the minimap or M | Step out to the machine map. Esc goes back |
| Raised or Level (E), Diagonal or Straight (C) | Change the camera height or toggle the diagonal angle |
| Style name or T | Cycle Deco Silver, Deco Rose, Neon, Lantern and Terrace |
| Night, Day or L | Switch the lighting |
| Enter on a creature’s name | Open that conversation |
| Ctrl+O in Town or Feed | Choose a running workspace |
| Ctrl+T | Open Chat or return from Chat |
| Ctrl+Enter in the message box | Send the draft to the selected creature |
| F6 in Chat | Switch between the transcript and the message |
| Esc in Chat | Cancel a review, focus Town or return to Feed |
| Ctrl+F in Town or Feed | Focus feed search |
| Down or Enter in search | Move to the results |
| Arrow keys in the list | Select a row and read its summary |
| Enter or double-click | Open the result and focus the text |
| F6 | Switch between the feed and the text reader |
| Ctrl+Page Up or Ctrl+Page Down | Move between files while reading |
| Ctrl+Left or Ctrl+Right in the list | Move between files without moving the text cursor |
| Next file | Cycle through files, including when there is only room for the main window |
| F5 | Change the sample version or reconnect to the live workspace |
| Back | Return to the view that opened the result |
| Esc in Feed | Go back, clear search, then exit, one press per step |
| Ctrl+W or Alt+F4 | Close the whole preview |

## Town

The same Habitat block world appears in 2D, 3D and on the map. Click a
creature or its workshop to select it. With Chat open, the conversation
and draft follow the resident. Switching back restores that resident’s draft.
Narrow windows place the conversation below Town. With the message box in
focus, typing camera shortcuts enters text. Press Esc to use the camera again. The house opens Chat and the storehouse opens Feed. In a wide window
the inset shows the map. The Map button remains available at compact sizes.
The roster strip shows three names per page. Changing pages keeps the whole
town visible. Camera, style and lighting choices last for this window.

The reader uses the original Habitat projection, artwork, lighting and map
layout. It sends the Rust shell indexed textures and projected faces for the
requested view. Rust draws them in depth order and uses the same opaque pixels
to identify what was clicked. The sky is framed against the window so that
changing the camera leaves the horizon still. Night and Day use the matching
Keywork palette for the window and conversation.

Residents use Habitat's idle poses and the same walking and turning routines
as the original town. Picking an idle resident gives it a moment to look up.
Windows animation preferences apply at startup.
A minimized window or a hidden town stops requesting animation frames.

The offline sample has three workshops, illustrative delivery history and
three example peers. The garden landmarks, workshop decorations and resident
temperaments in this example belong to the sample. Live towns use the roster of existing conversations,
the current visible feed and each resident’s skin and seed. Opening the full
map asks the verified workspace for its machine census and shows up to 32 peers.
If the census is unavailable, the home town remains visible. F5 refreshes the
workspace. The preview does not yet restore historical lots, long-term growth
or saved camera preferences. Use the installed app to create a workspace or
a creature.

## Live Chat and permission review

Pick an existing creature in **Chat with**. The preview shows up to 100
conversations and a recent transcript of user and assistant text. Replies stream
in the same window. Enter adds a line to the draft. Drafts stay in memory per
conversation until sent or discarded. The limit is 8,000 UTF-16 units. If a send
is unconfirmed, check the transcript before sending again. The app never retries
a message or answer automatically. F5 reattaches after a disconnect.

Choose **Review request** to inspect a pending action. Read the arguments and
the before and after contents for a file change. **Cancel** leaves it pending.
**Deny** and **Allow once** require the review to be in front and the keyboard to
be quiet. A burst of early keystrokes extends the pause. There is no standing
grant option. Requests outside the supported set or too large to show completely
need the full app. The supported set covers read and shell requests, plus write
and edit requests with a preview.

The reader checks the creature's current conversation and re-reads the pending
request before submitting a decision. Keywork accepts answers by call ID. It
cannot atomically compare the displayed request at submission time. Treat a
change or an uncertain response as a reason to check the current request.

## Build and check

Use Bun 1.3.14, the Windows x64 MSVC Rust toolchain (tested with 1.100.0) and a
Windows SDK. Install the repository's locked dependencies. At the repository root,
`bun run fetch:mover` and `bun run fetch:host` stage the native pair. In this directory run

```powershell
cargo test --locked --offline
cargo clippy --locked --offline --all-targets -- -D warnings
cargo fmt --check
bun test .
bun run ../../../node_modules/typescript/bin/tsc -p tsconfig.json
bun run build.ts
$check = Start-Process -FilePath './target/preview/Stead Native.exe' -ArgumentList '--check','--sample' -WindowStyle Hidden -Wait -PassThru
if ($check.ExitCode) { throw 'Native sample check failed' }
```

The optional argument to `build.ts` selects a directory of released, platform-suffixed
Vignette executables. Both modes check the existing SDK digests. The build
checks the staged programs together before swapping the preview directory. If the
swap fails it tries to restore the previous build. Close any running preview before
rebuilding and keep personal files outside this generated directory.

The hidden check uses real Windows controls and the packaged reader. It verifies
that Habitat produced a selectable resident or workshop, moves between residents in Town, verifies the selected result, searches and opens the
invitation and brief. It tests Back, selection and a second revision. It returns
to Pip, sends a scripted message, starts a new draft and checks the way back to Town.
For a detached window, leave room beside the main window,
open the invitation and change files twice. Back should dismiss the preview and
preserve the selected row. Repeat with the main window maximized.

### Compare the town with Electron

From this directory run `bun study.ts` with the local Electron executable as an
optional argument. Add `--motion` for a 33-frame quarter turn. Open
`target/town-study/index.html` locally to compare the scenes, follow one
resident, step the turn or inspect the difference. The directory also holds the
PNG pairs and `report.json`. No workspace or server is involved.

The check freezes the sample cast, animation tick, kit, lighting and camera
command. Electron paints the original Canvas town and Rust reads the native
packet. Both use the console's whole-pixel room framing. The native pane also
keeps the island inside its edges if a diagonal would clip it. The map and
very small panes retain their separate fit. The comparison covers the town
layer before window controls, selection markers and the shell's sky fade.

Exact counts include one-level rounding differences. The difference view
highlights changes above 12 in any 8-bit RGB channel. The check fails if a
resident disappears, a prop crosses an opening silhouette, or those changes exceed 0.5% of the frame, 1% of
visible resident pixels, or 3% of structure hit pixels. These tolerances
allow differences at oblique edges. They do not measure frame time or show
that an existing live workspace has the same history as the sample.

### Check live updates and restart recovery

After building, supply the trusted SHA-256 for the pinned Windows x64 Keywork release.
Run `bun live-check.ts` without arguments to print the expected checksum URL. By default the
check uses the sidecar from `bun run fetch:sidecar`. To provide another copy of the
same release, append its path after the digest.

```powershell
$digest = Read-Host 'Trusted Keywork SHA-256'
bun live-check.ts $digest
```

This separate test harness verifies the engine digest and version. It creates a
temporary home and trusted workspace, starts a loopback provider with a scripted
reply, and submits a prompt using the test client. It checks the compiled reader's
live updates, disconnect, reattachment and three restored town views after a server restart. It opens the
hidden Windows shell against that restored workspace, then puts the test item away
and checks that the reader removes it. Next it sends Chat commands to the compiled
reader, denies one test write and allows the next once. It verifies both filesystem
outcomes and waits for partial reply text before releasing the final chunk. This
exercises the reader protocol separately from clicking native review controls.
The harness stops its children and removes the temporary home. No provider account
or existing workspace is needed.

## Process boundaries

* The Rust executable owns a resizable Win32 dialog, ordinary system controls and
  keyboard focus. There are no external Rust crates. The build embeds the compiled
  reader's SHA-256. The shell checks it with Windows CNG and holds the file against
  replacement through process creation. A bare Cargo build cannot launch a reader.
  Keep the four executables from the same build together. This local check does
  not establish publisher identity.
* The native model rejects malformed, duplicate-key or stale snapshots. The pipe
  accepts complete bounded UTF-8 lines. Each open has its own request number.
  Delayed file, Back or close messages cannot control a later open of the same row.
* The adjacent compiled Bun reader reuses the workspace locator, HTTP client, feed
  order, result reader, theme and preview transport. It accepts a local ticket only
  after checking the workspace identity and contract. It disables redirects and
  keeps credentials out of UI messages. The feed client permits GET only. A separate
  Chat capability exposes queued prompts and one-time permission decisions over
  the same verified connection. The UI never chooses a URL or a server call ID.
* The reader reconciles the feed when the event stream opens or reports a gap.
  In between, it applies individual changes using the shared feed logic. Updates
  to other results wait until Back. Marking a result seen elsewhere leaves the
  reader open. A changed or removed result clears the preview. Disconnect clears
  the feed. F5 checks a fresh ticket. Browsing never submits an answer, marks
  items seen, starts a workspace or opens an arbitrary local file.
* An explicit open can start one pinned Vignette pane host and its mover. The
  screen-space check uses physical pixels. If space is tight, the text stays in
  the main window. The renderer receives only display instructions.
* Read limits are 500 active rows, up to 32 feed pages per refresh and the first
  64 KiB of an eligible text file. Live setup, full history and tray controls
  remain in the installed app. Validate real assistive technology, sign and verify
  the whole package, and implement Linux support before considering a default change.
