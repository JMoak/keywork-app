# Stead Native for Windows x64

Open `target/preview/Stead Native.exe` to meet Pip, Moss and Osk in Town.
The first visit is an offline sample with scripted conversations. Keep all four
programs together. This Windows development build runs independently of Electron
and the standalone MCP server. It is separate from the installer and SDK release.

**Live Chat can start real work.** Browsing Town or Feed is read-only.
Sending a message in Chat uses that workspace’s configured provider and permissions.
An explicit **Allow once** can authorize a real operation.

## Try it

1. The sample opens straight on with Pip’s conversation and the latest updates
   beside the town. Point at the town or press **Ctrl+1** to show the camera
   one row of controls and a name above each creature. Choose Moss in town, in the feed or in the portrait picker.
2. Ask about the event. Click the arrow that appears beside the draft or press
   **Ctrl+Enter** to send. Enter adds a line. Start a second message, choose
   **Open result**, then choose **Back** to return to Moss and the unsent draft.
3. Choose Pip and open the garden invitation. Switch to the brief with **Next file**.
   Use the arrows beside **revision 1 of 3** to try a shorter revision. The third revision restores
   the free reservation rule. The sample uses no credentials and saves no changes.

Choose **Feed** for search and details. Below 760 logical pixels wide, the town
sits above the conversation. **Feed** or **Ctrl+2** opens the list below the town.
Use **Details** to read the selected summary and **List** to return to the rows.
**Back** returns to the selected creature’s conversation.

To visit a live town, choose **Workspace** and pick the folder of a running
Keywork workspace. The first resident’s existing conversation opens for reading.
Sending still requires an explicit action. Cancel keeps the current view.
Choosing another folder resets the search and closes the old result. If the
workspace is unavailable, start its server and press **F5**. Relaunch without
arguments to return to the sample.

You can also pass an absolute path in PowerShell from this directory.

```powershell
& '.\target\preview\Stead Native.exe' --workspace 'C:/path/to/workspace'
```

| Control | Action |
| --- | --- |
| Ctrl+1, Ctrl+2, Ctrl+3 | Move focus to the camera controls, feed list or message field |
| View name or V | Cycle through Straight, Corner, Raised and Isometric |
| I in Town | Toggle isometric and the previous camera |
| Drag across town or press [ or ] | Rotate and settle on the next side |
| Left or Right | Rotate the view, or move between creatures when a name has focus |
| Down or J, Up or K in Town | Read the next or previous place. Enter uses its click action, if it has one |
| Map or M | Step out to the machine map. Esc goes back |
| E or C in Town | Change the camera height or toggle the diagonal angle |
| Style name or T | Cycle Deco Silver, Deco Rose, Neon, Lantern and Terrace |
| Light name or L | Cycle through Night, Day, Clock and With the app |
| Enter on a creature’s name | Open that conversation |
| Ctrl+O | Choose a running workspace |
| Ctrl+T | Switch focus between the conversation and feed |
| Ctrl+Enter in the message box | Send the draft to the selected creature |
| F6 in Chat | Switch between the transcript and the message |
| Esc in Chat | Cancel a review or move from the message box to the town |
| Ctrl+F | Focus feed search |
| Down or Enter in search | Move to the results |
| Arrow keys in the list | Select an update and its creature |
| Enter or double-click | Open the result and focus the text |
| F6 | Switch between the list and the summary or open file |
| Ctrl+Page Up or Ctrl+Page Down | Move between files while reading |
| Ctrl+Left or Ctrl+Right in the list | Move between files without moving the text cursor |
| Arrows beside the file counter | Read another file in this result |
| Arrows beside the revision | Change the sample revision while reading |
| F5 | Change the sample version or reconnect to the live workspace |
| Back | Return to the view that opened the result |
| Esc in Feed | Go back, clear search or return to the conversation, one step at a time |
| Ctrl+W or Alt+F4 | Close the whole preview |

## Town

The camera and map show the same Habitat town. Click a
creature or its workshop to select it. The conversation and draft follow
the resident. Switching back restores that resident’s draft.
Narrow windows place the conversation below Town. With the message box in
focus, typing camera shortcuts enters text. Press Esc to use the camera again.
The house opens the conversation and the storehouse opens the feed. Map opens
the full map. Up to three names follow their creatures at a time. Changing pages
keeps the whole town visible. Camera, style and lighting choices last for this window.
Straight opens with a level eye, square to the town. Corner turns it diagonally,
Raised lifts the eye, and Isometric combines both. Clock uses daylight from
05:00 until 18:00 local time. With the app follows the Windows app colour setting.

The reader uses the original Habitat projection, artwork, lighting and map
layout. It sends the Rust shell indexed textures and projected faces for the
requested view. Rust draws them in depth order and uses the same opaque pixels
to identify what was clicked. The sky is framed against the window so that
changing the camera leaves the horizon still. Night and Day use the matching
Keywork palette for the window and conversation.

Portraits use the same skin, coat and kit palette as residents in town. Names
use the coat colour adjusted for contrast against the window.

Residents use Habitat's idle poses and the same walking and turning routines
as the original town. Picking an idle resident gives it a moment to look up.
The town follows changes to Windows animation and high contrast settings.
Windows text size applies to controls and reading text. The window remembers
its normal position and size per display under the current user's
`Software/Stead/Native/Window` registry key. The hidden check ignores this setting.
A minimized window or a hidden town stops the animation timer. With motion off,
only Clock schedules a light change, at 05:00 or 18:00 local time.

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

Pick an existing creature in the portrait list, named **Chat with** for screen readers. The preview shows up to 100
conversations and a recent transcript of user and assistant text. Replies stream
in the same window. Enter adds a line to the draft. Drafts stay in memory per
conversation until sent or discarded. The limit is 8,000 UTF-16 units. If a send
is unconfirmed, check the transcript before sending again. The app never retries
a message or answer automatically. F5 reattaches after a disconnect.

A pending question appears above the conversation at any window width. If it belongs to
another creature, choose the question or a chip to visit that conversation first.
For the current request, **Y** and **N** open review with the corresponding intent.
Choose **Show request** for a neutral review. All reviews start on Cancel and require a separate decision.
Once the review is ready, Tab from Cancel goes to the action you chose. A neutral review puts Deny first.
Run `--sample --busy` for an offline day with 16 creatures, 145 updates and a long
practice command. Reviewing or answering it runs nothing. F5 resets the day.

Use `--sample --request` to try this with Moss while talking to Pip. No file is opened.

Read the arguments and the before and after contents for a file change.
**Cancel** leaves it pending.
**Deny** and **Allow once** require the review to be in front and the keyboard to
be quiet. A burst of early keystrokes extends the pause. There is no standing
grant option. Requests outside the supported set or too large to show completely
need the full app. The supported set covers read and shell requests, plus write
and edit requests with a preview.

The reader checks the creature's current conversation and re-reads the pending
request before submitting a decision. Keywork accepts answers by call ID. It
cannot atomically compare the displayed request at submission time. Treat a
change or an uncertain response as a reason to check the current request.

## Type and controls

The shell embeds the Latin variable WOFF2 files from the UI workspace. At startup
DirectWrite unpacks them and GDI registers them for this process only. The controls
and the custom drawing share JetBrains Mono for labels and Source Serif 4 for
prose. Windows Rich Edit keeps speaker names, selection, copying and scrolling in
one accessible transcript. Creature messages and Markdown results support headings,
emphasis, lists and code. Read-only text is selectable. The reader shows the file,
delivery time when available and a close mark for Back. File counts alone do
not identify which lines changed, so the reader leaves those lines unmarked.

The packaged reader uses the existing feed and conversation connection for
timestamps and the latest turn’s tool summaries. Up to twelve steps appear with
their reported outcomes and available durations. The preview needs Windows with
IDWriteFactory5 support.

The feed, portrait picker, buttons and fields remain native controls. Their
accessible names and row text include information represented by icons on screen.
Tab follows the visible controls. Keyboard focus draws corner brackets. High
contrast uses Windows colours. Windows owns the title bar and system dialogs.
On supported Windows 11 systems, the caption and border follow the sky colour.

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
that the camera controls start hidden and Habitat produced a selectable resident
or workshop. It moves between residents, checks the selected result, searches
and opens the invitation and brief. It tests Back, selection and a second revision. It returns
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

* The Rust executable owns a resizable Win32 window, native controls and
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
