# Stead Native for Windows x64

Open `target/preview/Stead Native.exe` for your creatures’ home and every job they have, whichever
project it is in. `--sample` opens an offline sample with Pip, Moss and Osk, their jobs and
scripted work. Keep the programs together. This Windows development build runs
independently of Electron and the standalone MCP server. It is separate from the installer
and SDK release.

**A live conversation can start real work.** Looking at the town, the jobs, the changes and
the log is read-only. Sending a message starts the agent program, or the model, that stands under
the message box, and a choice on a request card answers a real request.

## The window

The town runs across the top, up to the window’s own edge. Its first 32 pixels are the title
bar: the house mark, how much of each plan is used where the reader knows it, and the window’s
three buttons. Behind those the town shows only its sky. At home the town has half the window.
With a job open it is a strip 100 pixels high, the title bar included, and the rest of the
window is the work’s. In a window tall enough it is the strip its creatures need one size larger
(132 pixels at twice the density, from a window about 940 high), and never more than 14 in the
hundred of the window. Under the town stand

* **the jobs**, at the left: what needs you first, then each project by its newest activity;
* **the conversation**, with what the creature did on plain lines where it happened, and the
  message box with its pickers;
* **the side panel**, at the right when you open it: the files a job changed with their lines,
  and a log of every step with its output.

The house mark, or **Esc** when nothing else takes it, goes home. There one field asks what
needs doing, over what needs you, what is being worked on and what was delivered today.

Drag the line under the town to give it more or less of the window, and the panel’s edge to
make the panel wider. A double click returns either to its usual size: for the town over an open
job, the strip. The window remembers both, the town’s height once for home and once for an open
job. The strip is never lower than it is by itself.

Below 1180 logical pixels wide, an open side panel folds the jobs to their marks. Below 900,
one pane shows at a time under **Jobs**, **Talk** and **Changes**. From 2000 on, the side panel
stands open by itself while the job has changes, unless you shut it, and the conversation stands
in the middle of what is left.

Press a plan in the title bar, or its stall in the market, to see each limit of it and when it
starts again. A limit that counts one model by itself names the model.

When the engine goes away the window keeps the town, the jobs, the conversation and your draft as
they are, holds sending and says that the engine is starting again. The reader looks for it by
itself. Only a failure with a reason needs **F5**.

A signpost under the street names the project of the creatures above it and counts its jobs.
A press on one shows that project’s jobs.

| Control | Action |
| --- | --- |
| Ctrl+1, Ctrl+2, Ctrl+3 | Move focus to the town, the jobs or the message box |
| Ctrl+N | Start a new job |
| Ctrl+F | Find a job by title, creature or project |
| Ctrl+H | Go home |
| Ctrl+T | Switch focus between the jobs and the message box |
| Up, Down, Enter in the jobs | Choose a job and open it |
| Enter in the message box | Send. Shift+Enter adds a line. While a question or a request waits, your words answer it, and Enter with an empty box does nothing |
| Ctrl+. | Stop the work |
| Ctrl+K, Ctrl+E, Ctrl+Shift+A | Choose the agent and model, the effort, or when it asks |
| Ctrl+P, Ctrl+R at home | Choose the project or the creature |
| Ctrl+O | Open another folder. It is also the last row of the project picker |
| Ctrl+D, Ctrl+L | Open or close Changes or the Log |
| Ctrl+U | Show each limit of a plan |
| Alt with the letter on a request’s choice | Answer the request with it, wherever the keyboard is |
| Alt+S | Show the whole request |
| Alt+1 to Alt+9 | Take that answer to a question, wherever the keyboard is |
| The letter or the digit alone | The same, while the card has the keyboard. In a field it is a letter you type |
| Up, Down, Left, Right on a request | Move to the answer before or after. Enter or Space gives it |
| Esc on a card | Give the keyboard back to the message box |
| Ctrl+Enter | Send what you picked where a question takes several |
| F6 | Go round the message box, the card where one stands, and the conversation |
| J, K in the conversation | Move a ring to the next or the previous thing that can be pressed: a step, a block of code, a link |
| Enter in the conversation | Press the ringed one: open the step in the Log, copy the block, or say where the link leads |
| C in the conversation | Copy the ringed block of code, or the first one in view |
| Home, End in the conversation | Go to its start, or to its foot |
| Ctrl+V in the message box | Paste: copied files are attached or give their paths, text is text, and a bitmap with no text beside it is attached |
| Ctrl+Shift+I | Add pictures with Windows' own file picker |
| Left, Right on the attached pictures | Move from one to the next. Delete, Backspace, Enter or Space takes it away |
| Left, Right with a picture open large | Go between the message's pictures. Esc, or any other key, closes it |
| F5 | Read everything again, or reconnect |
| Alt+Up, Alt+Down, Alt+Home | Make the town higher or lower, or its usual height |
| Alt+Left, Alt+Right, Alt+End | Make the side panel wider or narrower, or its usual width |
| Alt+1 to Alt+6 | Show the jobs of that signpost’s project, while no question stands |
| Ctrl+W or Alt+F4 | Close the window |

These work while the town has the keyboard.

| Control | Action |
| --- | --- |
| V | Cycle through Straight, Corner, Raised and Isometric |
| I | Toggle isometric and the previous camera |
| E or C | Change the camera height or toggle the diagonal angle |
| Drag across the town, or [ and ] | Turn it and settle on the next side |
| T | Cycle Deco Silver, Deco Rose, Neon, Lantern and Terrace |
| L | Cycle through Night, Day, Clock and With the app |
| M | Step out to the machine map. Esc goes back |
| Down or J, Up or K | Read the next or previous place. Enter uses its click action |

## The first minute

What Stead has to ask before there is work stands on a card where the message box will be, at the
measure of a request card, under a town that takes about two thirds of the window until there is a
job. The seam goes back to its own place when the last card is gone, and your height for it is
never changed by a card. `Y` and `N`, Tab, Enter and the pointer answer. As on a request, nothing
counts in the first moment after a card came. A card that only tells has no buttons. The act a
card is there for (Hatch, Update, Go on) is drawn heavier than its way out (Not now): the same
button lit, with a brighter edge and words. A program’s request never is: its answers all weigh
the same.

**Who should work with you?** has four creatures on the street before an open door. A press on one,
or Left and Right, picks it: it steps forward and the name on the card stands over its head.
**Enter** hatches it. It walks to its door, its windows light, and the others go.

## The samples

`--sample` opens the quiet day by itself. Pip is at work on an invitation. Send it a message
and it reads, runs a check, writes its answer and carries its delivery to the hall.
`--sample --request` has Moss come with questions and Pip ask before it runs a command.
`--sample --busy` has 16 creatures and 36 jobs in six projects.
`--sample --empty` is a new person’s first window: one creature and no jobs.
`--sample --away` loses its engine after six seconds and finds it again.
`--sample --first` with `engine`, `consent`, `creature`, `project` or `program` shows that card of
the first minute; `hatch` and `update` answer their own card, for films and the hidden check.
None of them uses credentials, runs a command or saves a file.

## The home and its projects

Opened without arguments, the preview opens the creatures’ home at `~/.keywork/home` and lists every
job from there. A job in a project lives on that project’s own server, so opening it, answering in
it and following it go to that server. The reader opens a project’s server when a job there is at
work or open, or when you start one, and lets go of it a minute after nothing needs it. A project
that does not answer keeps its rows as last read and says so when you open one of its jobs.

With `keywork.exe` beside `stead-reader.exe` the reader goes through the shared engine, as the
installed app does. The first time it asks for background work on a card in the window, and it
updates an older engine after you agree. Without one it starts the engine `KEYWORK_BIN` names. It
never takes a `keywork` from PATH or from a nearby checkout. If the home cannot open, the window
gives the reason and the fix, and **F5** tries again. A server the preview started stops when the
window closes. A server that was already running keeps running.

Pass an absolute path to have that folder chosen for the next job. It becomes a project with its
first job, not before.

```powershell
& '.\target\preview\Stead Native.exe' --workspace 'C:/path/to/folder'
```

**Choose a folder…** in the project picker, or Ctrl+O, sets a folder up at once. Choosing it is the
consent: the reader opens it, trusts it and binds the creature to it. Without a project a job goes to
the creature’s own conversation at home.

The pickers offer what the engine says each signed-in program offers: its models, their efforts and
its modes, in its own words. What you pick for the next job is kept for each project and program in
`%APPDATA%/stead/native-window.json`. In an open job a pick acts at once, except that a model chosen
while a turn runs is taken when the turn is over.

The gauges in the title bar show the plans the programs last reported. The window never asks for a
reading. A program without one has no gauge.

## The town

The camera and map show the same Habitat town. Click a
creature to open its newest job. With the message box in
focus, typing camera shortcuts enters text.
Up to three names follow their creatures at a time. Changing pages
keeps the whole town visible. Camera, style and lighting choices last for this window.
Straight opens with a level eye, square to the town. Corner turns it diagonally,
Raised lifts the eye, and Isometric combines both. Clock uses daylight from
05:00 until 18:00 local time. With the app follows the Windows app colour setting.

The reader uses the original Habitat projection, artwork, lighting and map
layout. It sends the Rust shell indexed textures and projected faces for the
requested view. Rust draws them in depth order and uses the same opaque pixels
to identify what was clicked. The town is drawn in whole steps of its pixels, so while the
seam moves it keeps one scale and changes it once. A town too large for its pane is drawn at the
next smaller whole scale, down to two screen pixels for one of its own. When it does not fit at
that either, the view goes to the open job’s creature and the ends run out of the window. Night and Day use the matching
Keywork palette for the window and conversation.

With a job open the strip is a cut of home’s own picture at a street, not a smaller town: the
pavement the open job’s creature stands on lies at the strip’s foot, the creature stands whole on
it, and roofs and sky are cut by the top. Its creatures are as large as at home in the same
window, but never so large that the tallest of them would reach under the title bar or lose the
sign over its head when it asks: at twice the density that is two screen pixels for one of a
creature’s own, and three in the taller strip of a window about 940 high or more. Then the strip
is cut from a shorter picture, which the reader draws at the smaller scale. The open job’s
creature stands on a line in its own coat at the pavement’s foot, the same line that marks its
job in the list. Opening another job takes the strip to that creature’s street over 420 ms. Going
home, the seam uncovers the rest of the same picture, and going into a job covers it again; that
way takes 420 ms too. The signs under the street fold away while the strip is cut, and come back
when you make the town tall enough to show the picture’s foot. A strip made taller shows more of
the picture over the street, then what lies under it, and from home’s height on the picture
grows with it. Seen from above (Raised, Isometric) or as the map, the town has no street to be
cut at, and a strip shows all of it, fitted.

Nothing of the town brighter than its sky stands behind the window’s name, a gauge or a button.
Under those parts of the title bar the picture gives way to the sky of its own rows, wholly
behind them and thinning out beside and just below them; the middle of the title bar, which
holds nothing, keeps the picture. So a narrow window shows the open job’s gauge wherever it has
room.

Names use the coat colour adjusted for contrast against the window.
Residents use Habitat's idle poses and the same walking and turning routines
as the original town. Picking an idle resident gives it a moment to look up.
The town follows changes to Windows animation and high contrast settings.
Windows text size applies to controls and reading text. The window remembers
its normal position and size per display, the two heights of the town and the width of the
panel under the current user's `Software/Stead/Native/Window` registry key. A height kept for an
open job from before its town became a strip is not taken over; home's height and the panel's
width are. The hidden check ignores this setting.
A minimized window or a hidden town stops the animation timer. With motion off,
only Clock schedules a light change, at 05:00 or 18:00 local time.

The garden landmarks, workshop decorations and resident
temperaments in the sample belong to it. Live towns use the roster of existing conversations,
the current visible feed and each resident’s skin and seed. Opening the full
map asks the home for its machine census and shows up to 32 peers.
If the census is unavailable, the home town remains visible. The preview does not yet restore
historical lots, long-term growth or saved camera preferences. When the home has no creature, a
card offers four and hatches the one you name; a second one still needs the installed app.

## Reading the conversation

What a creature writes is drawn, not shown as it was typed. A table stands in columns with its
head set apart and a rule between its rows; a table wider than the column wraps its cells, a
path after a separator, and is never scrolled sideways. A minus sign in a table is a minus
sign, and the space beside it gives up what the sign takes more than a letter, so the columns
stay in line. Lists keep three levels. A heading of
the first two levels is the conversation's face, large and heavy; one below is the work's face,
heavy. Code inside bold or slanted words has both looks. A block of code names its language and
has **Copy** at its top right; a line too long for the column wraps and goes on two letters in
from its own first letter. A link to a web address is underlined in the colour of work under
way; a press on it shows where it leads in a tip and opens nothing yet. A file with a line,
such as `src/booking/form.tsx:42`, is underlined in the work's face.

Your own messages stand in a quiet box that hugs the words, as you wrote them. A message sent
while the creature works stays at the conversation's foot in grey, with “waits for this turn to
end” beside your name, until the conversation has it.

A press on a step opens the Log at that step with its output under it; a folded line such as
“Read 6 files” opens at its first step. In a narrow window that is the Log's own tab. The
pointer is a hand over whatever can be pressed. A step that failed says so after its words
(“2 failed”, “failed, exit 1”), beside its mark.

A selection that runs over a table copies each row once, a tab between its cells. Copy on a
block of code and that are the only times the window writes to the clipboard, and it does so
only while it is the window in front.

## Pictures

A message takes up to eight pictures, each at most 5 MB: PNG, JPEG, GIF or WebP, told by its
first bytes. Paste one (Ctrl+V, or Paste in the message box's menu), drop files on the window, or
press the plus beside Send, which opens Windows' own file picker for several files at once.
Copied files always go to the window. Otherwise text wins a paste: a spreadsheet or a page puts
a picture of what was copied beside its words, and it is the words that are pasted; only a
bitmap with no text beside it becomes a picture. A copied bitmap is saved as a PNG; picture
files are copied as they are; any other file puts its path into your words, in quotes where it
has a space. A picture
over 5 MB is written again as a JPEG and then scaled down by steps until it fits, and the note
says it was made smaller. The ninth is refused with "A message takes 8 pictures at most." and
the first eight stay. Attached pictures stand in the message box over your words, each with a
cross that takes it away, and are kept with that box's draft as your words are. A message of
pictures alone can be sent. A no to a request cannot carry pictures: they stay in the box.

Your messages show their pictures under their words, 96 points high in their own shape; one
whose file is not there yet is a quiet tile with its size. A press on one, or Enter with the
ring on it, opens it large over the conversation: the whole picture, with nothing of the room
over it, and it stays open when the window takes another size. A picture copies as nothing: a
selection over one copies an empty line.

## Requests and questions

A request of the open job stands on the message box: who asks, what it asks, the command or the
file, and the choices the program that asks offers, in its own order and words. One press
answers. Stead shows what the program asks and adds no question, warning or limit of its own.

What is asked always shows, first, in a box over the answers, in its own lines and wrapped, never
cut and never ended with a mark of ours. The box shows up to six rows. When there is more, its
last row is a press that says how much: **Show all 23 lines**, or **Show the whole request** where
the request is whole in the box and its sheet has more (a file’s old and new text). That press,
the box itself, **Alt+S**, or **S** while the card has the keyboard, shows the whole request where
the conversation stood, with the same choices under it; **Esc** goes back. In a low window the
conversation gives way to the card first, then the box goes down to three rows, then the message
box gives way, and last the town’s strip, down to the title bar. No answer ever drops out or
scrolls out of sight.

Answers stand side by side while there are three or fewer and they fit. Otherwise each has a row,
and a long one wraps to as many lines as it needs. Only a path that would take an answer past
three lines is shortened, in its middle, and the row’s tip says it whole. What a program says an
answer means stands behind it or under it.

The cap on each answer shows the key that works at this moment: `Alt Y` while the keyboard is in
the message box or anywhere else, `y` while the card has it. The keyboard stays in the message
box when a job is opened; Tab or F6 takes it to the card, where the arrows move a ring from one
answer to the next, Enter or Space gives the ringed one and Esc goes back to the message box. A
key held down answers once. Enter in the message box never presses an answer.

The message box is the one place for your own words. While a request waits that has a no, it
says “Say no, and tell Wren what to do instead”, and Enter or Send with words says no with them:
Claude Code is told them as the reason it was denied, Codex is told them as your next message
after it declines, and the engine’s own helpers get them as what came of the call. While a
question waits that takes an answer of your own, it says “Answer Moss in your own words”, and
Enter or Send answers the question with them. A request with no way to say no, and a question
that takes no words, leave the box as it is, and your words go to the job as a message. With an
empty box, Enter does nothing while something waits. A question that takes several answers has
**Answer** under its choices, and Ctrl+Enter does the same.

Words that stood in the message box before a request or a question came were written as a
message, and stay one: Enter sends them to the job, where they wait their turn, the request
stays, and the note over the box says “Your message goes to Wren once the request is answered.”
Once the box has been empty, what you write next is your answer again. A press on No, or Alt
with its letter, takes the words in the box along either way.

The step over a waiting request reads “Wants to run …”, not “Running …”: it has not begun. One
you said no to reads “Wanted to run …”.

A request of another job waits under **Needs you** and at the hall in the town. It does not open
over the job you are reading. A choice counts only while the window is in front, and not in the
first moment after the card came or the window came forward, so nothing you press for something
else is an answer. When the program says why it asks, that stands under the request. For a request
of its own the engine offers **Allow once** and **Deny**. Requests of the helpers a job sent off
stand in that job, also when its own reply is over. A request withdrawn elsewhere goes by itself.
Characters that hide or reorder others are named, such as `<U+202E>`, and a request longer than
the window takes says, where it is shown whole, that it goes on.

The reader checks the creature's current conversation and re-reads the pending
request before submitting a decision. Keywork accepts answers by call ID. It
cannot atomically compare the displayed request at submission time. Treat a
change or an uncertain response as a reason to check the current request.
The app never retries a message or an answer automatically. If a send is unconfirmed, check the
conversation before sending again. The limit of a message is 8,000 UTF-16 units.

## Type and controls

The shell embeds the Latin variable WOFF2 files from the UI workspace. At startup
DirectWrite unpacks them and GDI registers them for this process only. The controls
and the custom drawing share JetBrains Mono for labels and Source Serif 4 for
prose. Windows Rich Edit keeps speaker names, selection, copying and scrolling in
one accessible transcript, with headings, emphasis, lists and code. The changed lines and the
log are lists the window draws itself.
The preview needs Windows with IDWriteFactory5 support.

The lists, buttons and fields are native controls. Their
accessible names and row text include information represented by icons on screen.
Tab follows the visible controls. Keyboard focus draws corner brackets. High
contrast uses Windows colours. The window draws its own title bar and keeps what Windows does
with one: drag, double click, the system menu on a right click or Alt+Space, resizing by the
edges and the snap layouts over Maximize.

While the line under the town moves, or a card or a picker’s list opens, one control draws all
that moves in a single pass, so no frame shows a part of it without the rest.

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

The hidden check uses real Windows controls and the packaged reader, and the build runs it on
every sample. Each must open at home under a drawn town with its jobs in the list, or with its card
of the first minute. `--away` must keep its rows, its conversation and a draft while the engine is
gone, and send again after. In the quiet one it also finds a job, opens it, sends a message and starts the next while the reply
comes, shows the changes beside the conversation, sees that each draft stays with its job, goes
home with Esc and refreshes.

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

### Go the way of one job without a window

```powershell
bun live-check.ts --fake-home --answer y /work/shed Claude 'Opus 5.6' Plan 'Open an hour longer'
```

This opens the home, chooses the folder, the program, the model and the mode, sends the words and
prints every line the window would be sent until the work is over. `-` leaves a picker as it stands.
`--answer y` or `n` presses that key at each request. Without it, type the window’s acts yourself.

`--fake-home` is a home in memory (`fake-home.ts`), the one the tests use. For a real engine run it
in the environment of a made-up home, with `KEYWORK_BIN` naming the engine, and name that home with
`--home`. It refuses when the two differ, so that it cannot open your own by accident. Real programs
then do real work in the folder.

## Process boundaries

* The Rust executable owns a resizable Win32 window, native controls and
  keyboard focus. There are no external Rust crates. The build embeds the compiled
  reader's SHA-256. The shell checks it with Windows CNG and holds the file against
  replacement through process creation. A bare Cargo build cannot launch a reader.
  Keep the four executables from the same build together. This local check does
  not establish publisher identity.
* The native model rejects malformed, duplicate-key or stale snapshots. The pipe
  accepts complete bounded UTF-8 lines. Each open job has its own turn.
  An act that arrives late, for a job left since, reaches nothing. The reader decides every
  word, order and key the window shows.
* The adjacent compiled Bun reader reuses the workspace locator, HTTP client, feed
  order, theme, patches and model list. It accepts a local ticket only
  after checking the workspace identity and contract. It disables redirects and
  keeps credentials out of UI messages. The feed client permits GET only. A separate
  capability exposes queued prompts, answers to requests, stopping the work, the model, effort and
  mode of a conversation, and setting up a creature, a folder and a job, over the same verified
  connection. A grant beyond once passes only when it is a choice the asking program offered itself.
  The UI never chooses a URL or a server call ID.
* There is one such connection to the home and one to each project in use. The home says who works on
  what (`/jobs`), and what each creature is doing is heard on the stream of the server it works on.
* The reader reconciles the feed when the event stream opens or reports a gap.
  In between, it applies individual changes using the shared feed logic. The open job keeps
  its place in the list while you read it. Disconnect closes the conversation.
  F5 checks a fresh ticket. Browsing never submits an answer, marks
  items seen or opens an arbitrary local file.
* Opening the home or a project uses the same workspace host, consent and engine update as the
  Electron shell. The reader attaches to a compatible running server for the folder, asks the shared
  engine for one, or without a shipped engine starts `keywork serve` on loopback. It stops only the
  engine it started, when its input closes. The ticket and the engine's output stay in the reader.
* The pinned Vignette pane host and mover are still packaged and verified with the pair. The
  window does not start them.
* Read limits are 500 jobs, up to 32 feed pages per refresh and 6,000 changed lines of a
  file. Live setup, full history and tray controls
  remain in the installed app. Validate real assistive technology, sign and verify
  the whole package, and implement Linux support before considering a default change.
