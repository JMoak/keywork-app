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
| Enter in the message box | Send. Shift+Enter adds a line. While an agent program works the job, your words go into the work now. While a question or a request waits, your words answer it, and Enter with an empty box does nothing |
| Alt+Enter in the message box | While an agent program works the job, send your words to wait until it is done with what it is at. At any other time in a job it sends as Enter does |
| Up in the empty message box | Take back the latest of your messages that wait: it is in the box again |
| @ in the message box | Name a file of the job's folder: a list over the box finds it as you type. Up and Down move in it, Enter or Tab takes the row, Esc shuts it and leaves your words. With no row to take, Enter sends |
| Ctrl+. | Stop the work |
| Ctrl+K, Ctrl+E, Ctrl+Shift+A | Choose the agent and model, the effort, or when it asks |
| Ctrl+P, Ctrl+R at home | Choose the project or the creature |
| Ctrl+O | Open another folder. It is also the last row of the project picker |
| Ctrl+D, Ctrl+L | Open or close Changes or the Log |
| Ctrl+Shift+D | Open the chosen changed file in your editor, at its first changed line. With Changes shut it opens them first |
| Ctrl+Shift+O | Open the list behind the open job's project: its folder in Explorer, or in an editor. Up, Down and Enter take a row, Esc closes it |
| Ctrl+U | Show each limit of a plan |
| Alt with the letter on a request’s choice | Answer the request with it, wherever the keyboard is |
| Alt+S | Show the whole request |
| Alt+1 to Alt+9 | Take that answer to a question, wherever the keyboard is |
| The letter or the digit alone | The same, while the card has the keyboard. In a field it is a letter you type |
| Up, Down, Left, Right on a request | Move to the answer before or after. Enter or Space gives it |
| Esc on a card | Give the keyboard back to the message box |
| Ctrl+Enter | Send what you picked where a question takes several |
| F6 | Go round the message box, the card where one stands, and the conversation |
| J, K in the conversation | Move a ring to the next or the previous thing that can be pressed: a step, a block of code, a link. A link the ring lands on says where it leads |
| Enter in the conversation | Press the ringed one: open the step in the Log, copy the block, take back a message that waits, or open the link: a web address in your browser, a file of the job in your editor at its line |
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
and it reads, runs a check, writes its answer and carries its delivery to the hall. Write again
while it does and both ways to send are there: words sent to wait stand as waiting and can be
taken back, and words sent into the work are said at once. Its reply names a file with its
line, a page on the web and a file plainly (`src/invitation.tsx`, which is in the sample's
folder and so is a press; `event.opens` and `localhost:3000` beside it are none), its Changes
have **Open**, and the list behind its project's name has the folder and Cursor: each press
says what it opened, and the sample's window starts nothing. An `@` in the message box lists the project's made-up files: a few folders, one the
project ignores and names that begin with a dot. Moss's job on Sundays opens with a message
that waits.
`--sample --request` has Moss come with questions and Pip ask before it runs a command.
`--sample --busy` has 16 creatures and 36 jobs in six projects. One job at work holds two
messages that wait, the second with a picture. Another at work is one the engine works itself,
on this computer's small model: it has no clock, and words sent while it works wait. The busy
day has two editors, so the list behind a project's name marks the one that opens files.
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

A job you start in a project is handed over by the home, which gives the project ten seconds to
take it. An agent program that runs your own start-up steps can need longer, and the home then
refuses for the moment. The reader asks again by itself with the same request, a second apart,
for up to about forty seconds, while the window shows the job starting; the same request starts
one job however often it is asked. If the project still has not taken it, the line by the box
says “This project took too long to start the job. Your words are still in the box: send them
again, and it starts only once.”, which is true: your words stay in the box until they are a
job's, and the same words sent again are the same request. A refusal the engine means (a
project that is not trusted, a mode a program does not have) is told at once in its words.

**Choose a folder…** in the project picker, or Ctrl+O, sets a folder up at once. Choosing it is the
consent: the reader opens it, trusts it and binds the creature to it. Without a project a job goes to
the creature’s own conversation at home.

The pickers offer what the engine says each signed-in program offers: its models, their efforts and
its modes, in its own words. What you pick for the next job is kept for each project and program in
`%APPDATA%/stead/native-window.json`. In an open job a pick acts at once, except that a model chosen
while a turn runs is taken when the turn is over. While that choice waits for the engine,
Enter and Alt+Enter leave your words and pictures in the box. Check the model when the job
finishes and press Enter again. If the engine declines the change, the window tells you why.

Open **Ctrl+K** in a conversation. **Active** is the model working on it. When you have
chosen a different one, **next** marks the one you are waiting for. Read the note under
a different program before switching. A new program conversation may receive recent
words and tool outcomes. An engine provider may also receive earlier messages and tool
results. These hints describe what can cross. The engine decides whether it can resume.

If a model becomes unavailable, its name stays in place. Choose again with Ctrl+K.
A change of destination while pictures are being read also leaves the draft in the
box. Check the project, creature and model, then send when you are ready.

At Home, **No project** uses the creature's existing conversation. When that conversation is
busy on a different model, your draft stays at Home. Send again after the current turn ends.
A model choice never sends the draft on its own.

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
way. A file or a folder named in backticks, `src/times.ts`, `README.md` or with its line
`src/booking/form.tsx:42`, is underlined in the work's face once the reader has found it in
the job's own folder. Words in backticks that name nothing there, `event.opens`, `v1.2.3` or
`localhost:3000`, stay words of code, however like a file they are written. A link a creature
made on purpose, `[the form](src/booking/form.tsx)`, is a link whether or not its file is
there; a press on it says if it is gone. A tip says where a link leads as soon as the
pointer is on it or the ring lands on it, and a press opens it outside the window (see below).
A link that wraps is ringed, and pressed, on every line it stands on.

Your own messages stand in a quiet box that hugs the words, as you wrote them.

Work that ended before it was done says so in plain words where it ended: “Stopped before it
was done.”, “Stopped before it was done: Stead's engine went away.”, “It could not finish
this.”, or the reason the engine recorded for a failure. A stop or error can arrive before the
engine saves the outcome. On `session.state` the reader checks the prompt that was running
when the stop or error arrived. Its entry ID still identifies it when a queued message has
already started a new turn. A listener error while work continues leaves the running line in
place.

When opening a conversation or recovering a stream gap, the reader checks again on
`session.state` if the last prompt has no saved outcome. A saved turn stays closed when
its events arrive late. The engine can count a reply's first words in the event stream
before it stores them in history. The reader keeps those words through a label change
or a fork and still follows a change of branch.

A message the engine accepted keeps its pictures beside the words even if the model refuses it.
The reader never resends it on its own. If a model finishes a question with only thinking
or blank text, the conversation says “The model finished without a text reply.” No reply
alert sounds. A step the model took without saying anything still stands as a step.

A press on a step opens the Log at that step with its output under it; a folded line such as
“Read 6 files” opens at its first step. In a narrow window that is the Log's own tab. The
pointer is a hand over whatever can be pressed. A step that failed says so after its words
(“2 failed”, “failed, exit 1”), beside its mark.

A selection that runs over a table copies each row once, a tab between its cells. Copy on a
block of code and that are the only times the window writes to the clipboard, and it does so
only while it is the window in front.

## Out of the window

Three things leave the window, each by a press and by a key, and the line by the message box
says what happened: “Opened src/a.ts at line 3 in Cursor.”, “Opened garden-site in Explorer.”,
“Opened example.org in your browser.”, or why nothing was opened.

* **A file, in your editor, at its line.** A file a creature names in its reply is a link: a
  press on it, or Enter with the ring on it, opens it at the line it named, or as it stands
  where it named none. In Changes, **Open** at the end of the panel's head, or
  **Ctrl+Shift+D**, opens the chosen file at its first changed line.
* **The job's folder.** Where the open job is stands after its title, the project and its
  branch, with a small mark: a press on it, or **Ctrl+Shift+O**, opens a short list. “Open
  folder” shows it in Explorer; “Open in Cursor” opens it in the editor. A narrow window shows
  no head; the key opens the list there at the conversation's top.
* **A web link, in your browser.** A press on an `http` or `https` link opens it.

The editor is found, not asked for: Cursor, VS Code, VS Code Insiders, Windsurf and Zed, each
in its usual place under your own programs (`%LOCALAPPDATA%\Programs`) and under everyone's
(`%ProgramFiles%`), and wherever Windows' record of installed programs says it is. With more
than one, the list names each, and the one you last opened a folder in from the window is the
one a file opens in; that is kept with the window's other picks in `native-window.json`, and
the list marks it “opens files”. With none, a file is shown selected in its folder, and the
list has “Open folder” alone.

What may leave is settled in the reader, which knows the job's own folder (the project's, or
the copy of it the job works in). A path is taken from that folder, its links and junctions
are followed, and what is really there must be a plain file, or a folder, inside that folder
on one of this machine's own disks. Otherwise nothing starts, and the line says why: “That
file is no longer there.”, “That path is outside this project. Nothing was opened.” A network
place, a device, a `file:` address and every other address but `http` and `https` is refused
as written, before anything is looked at. A web link is one only when a URL parser says its
scheme is `http:` or `https:`, it has a host and no name or password; what is handed over is
the parser's own writing of it. A creature's own conversation at home has no project folder,
and opens no file.

Which names in backticks are files is the reader's to say, since it knows the folder; the
window never guesses by the look of the words, with a line after them or without. The reader takes the words in backticks of the open
job's replies, outside blocks of code, keeps those that may be a name (no space at their ends,
no address, a slash in them or a dot and a few letters at their end; at most three hundred,
the newest reply's first), and settles each by the rules above, away from anything that is
drawn. It tells the window the ones that are there (`names`), and the conversation is drawn
again. A name is looked for once, a moment after it is said. All are looked for again when a
reply or the work has ended and when the job's changes are others than before, and never by
the clock: a file a creature writes later becomes a press by itself. A press settles the name again at that
moment, so one that has gone since says “That file is no longer there.” A job with no folder
of its own has nothing looked for.

The window starts what the reader settled, because it is the one in front when you press, and
only in three ways (`src/win32/out.rs`):

* an editor's own program, started directly with its arguments, each its own: `--goto
  <path>:<line>` for Cursor, VS Code and Windsurf, `<path>:<line>` for Zed. Nothing is started
  as an editor whose file name is not one of those five programs', whatever the reader names;
* Explorer, with a folder to show, or `/select,` and a file to show selected in its folder;
* a web address, handed to Windows as it is.

No file is ever given its own “open”, so a changed file that is a script is never run. No
shell, command interpreter or script stands between the window and the program. All three go
through one seam, `Seam::start`. In a sample and in the build's check that seam starts nothing
and only notes what it would have started, for as long as that window runs; the sample's
projects are folders among the temporary files and its editors are made up. None of this
reaches the engine.

## Writing while a creature works

While an agent program (Claude Code, Codex) works the open job there are two ways to send, and
the message box's row shows both once you have written something. **Enter**, or the arrow, sends
your words into the work now, as Enter does in those programs' own windows: the program is
handed them and takes them up at its next pause, with nothing it was doing cut short. The clock
beside the arrow, or **Alt+Enter**, keeps them until the job is done with what it is at; then
they are said and answered in their turn. The clock stands there only while such a job works
and the box holds something to send.

A job the engine works itself, on a model with no agent program behind it, has one way while it
works: your words wait, with the waiting line and Take back as below, and there is no clock.
Sending into that work would cut the step it is at, which Enter never does. The reader tells
the window which kind the open job is, and holds the line itself: words the window asked to
send into such a job's work are sent to wait. Each of the two has a tip that says which it is. The
line by the message box says where your message went: “Your message goes into Pip's work now.”
or “Your message waits until Pip is done with this.” A job at rest takes your words the one way
there is, and says nothing. While a job waits for your answer to a request or a question,
nothing goes into its work: what you send then waits, as the note there says.

What waits stays in sight. Each message the engine holds stands under the running line at the
conversation's foot, in grey in its own box, with “waits until this is done” beside your name
and its pictures under its words. **Take back** beside that takes it back, by a press, or by
Enter once J or K has put the ring on it. **Up** in the empty message box takes back the latest
one. The latest goes back into the message box when the box is empty, with the pictures the
reader still has of it; an earlier one, or any while the box holds something, is taken back
and gone, and the line by the box says which happened. Words on their way into the work say
“goes into the work now” and cannot be taken back.

An engine at contract 1.49 or later says what waits whenever a conversation is read, so a
message that was already waiting when the window started shows at once. An earlier engine tells
it only as it changes: for that one the reader remembers it for each job while it runs, so a job
you leave and open again shows what waits there, and a message already waiting when the window
started shows once the engine next says so. Only your own messages show: what a creature's
thread or an agent program put behind the work is not yours to take back.

When you send words into a program's work, the engine waits for a quiet moment to hand them
over. A step already under way finishes above your words. The program keeps going. From
contract 1.49 the engine tells the reader when a turn ended only to make way for your words,
so the conversation draws no stop line there. Earlier engines report it like a real stop.

If the engine skips a step before it starts, the conversation and Log say what the creature
wanted to do and mark it “skipped”. For example, a command you stopped before it ran reads
“Wanted to run bun test” with “skipped” beside it, even when you open the job again.

Which way Enter goes is one constant, `ENTER_WHILE_IT_WORKS` in `src/win32/chat.rs`. With the
other value Enter keeps your words until the work is done and the press beside the arrow sends
them into it; their marks, tips and keys follow.

## Naming a file with @

In the message box of a job in a project, `@` at the very start of your words, or right after
white space or one of `( " ' [ { < = : ,`, opens a short list just over the box: at most eight
rows, each a file's own name with its folder dimmer beside it, a folder with a slash after its
name. What you type after the `@` up to the caret is what it looks for (letters, digits and
`_ . / \ ~ -`), and the list follows as you type. At home it is the same for the project chosen
for the new job; with no project, and in a creature's own conversation at home, `@` is a plain
character.

It scores exactly as the engine's own terminal does (`score` and `mentionScore` in `at.ts`), so
that the same letters find the same file first in both. Both sides are compared in small
letters.

* A name is scored against what you typed: the same letters, 1000; a name that begins with
  them, 500 and the count of them, less a hundredth of the name's length; otherwise every
  letter must follow in its order, and counts 10 right after the one before it, 1 anywhere
  else, and 5 more at the name's own start or right after a hyphen, less a hundredth of the
  name's length.
* Nothing typed: the fewer parts a path has, and then the shorter it is, the better.
* Typed with a slash (a backslash is one): the whole path is scored.
* Typed without one: the file's own name is scored too and counts 100 more than it scores; the
  greater of that and the whole path's score counts, and a path whose name does not answer has
  its whole path's score alone.
* Listed are only paths made of letters, digits and `_ . / ~ -`: one with a space or anything
  else could not be written after the `@`. A path with a part that begins with a dot is listed
  only when what you typed begins with a dot or has `/.` in it.
* The order is by score downward, then the shorter path, then by their letters. A folder is
  scored without the slash after it.

**Up** and **Down** move in the list, **Enter** or **Tab** takes the row, and so does a press
on it. **Esc** shuts it and leaves your words as typed, and it stays shut while you go on with
the same words. A space, the caret moved out of the words after the `@`, and sending shut it
too. While it is open Enter takes a row and sends nothing; with nothing to take the list says
“No file matches.” and Enter sends as it always does. What goes into your words is `@` and the
path with forward slashes, then a space (`@src/times.ts `), in place of the `@` words you
typed. A folder goes in with its slash and no space, and the list stays, on what is in that
folder. The window attaches nothing and reads nothing of the file: the program reads it.

The plus beside the arrow has the pointer's way. Where `@` names a file it opens a short list
of its own, “Add pictures” and “Name a file”, each with its key beside it; “Name a file” puts
an `@` at the caret, with a space before it where one is needed, and opens the list. Elsewhere
the plus adds pictures, as it always did.

The list comes from the engine's own listing of the project (`GET /tree` on the project's
server), a folder at a time. It is a read, through the same read-only client as the feed, and
it keeps to what the creature's tools may see; the window's own reader walks no disk and starts
no `git`. It is gathered when you first type an `@` in a place, breadth first, never into a
folder the project ignores, and into folders that begin with a dot only once you ask with a
dot. What the project ignores is left out. A folder whose path you type is read by itself,
ignored or not, so more of the path always finds more. The folder a project's history is kept
in (`.git`) and the engine's own (`.keywork`) are never listed and never gone into, wherever
they lie and whatever you type. The gathering stops at 400 folders,
20,000 entries or four seconds; the list shows what there is while it gathers, and says in its
last line when there is more: “More files than are listed here. Type more of the path.” The
listing is kept for a job until its list of changes is another or you leave it, and at home
until you choose another project; it is never read again on a timer. A job that works in a
copy of its project is listed from where it works if the project's server lists that folder,
and from the project if not.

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
gone, and send again after. In the quiet one it also finds a job, opens it, sends a message,
sends another to wait while the reply comes, sees it stand as waiting, takes it back into the
message box, starts the next, shows the changes beside the conversation, opens the chosen
changed file, a page on the web, a file that the reply names with its line and one it names
plainly, and the job's folder from the list behind its project's name, each as far as the
seam, which must have noted the editor's own program with `--goto` and the file's line, the
web address alone, the editor with the plain file alone, and Explorer with the folder, and
must have started nothing. The file with its line and the plain name must have become
presses by the reader's word, and the words in backticks beside them that name no file
(`event.opens`, `localhost:3000`) must not have. It then types an `@` after the draft in the
box and sees the list of the job's files over it, the shallowest first and nothing the project
ignores; types letters and sees them narrow it to the files with them in their names; takes
the first by Enter and sees its path in the words and nothing sent; and shuts the list by Esc
on other words, which must stay as typed, with the job still open and the list shut while the
same words go on. Then it opens a job that holds a waiting message, sees that each
draft stays with its job, goes home with Esc and refreshes.

One test starts a program, and runs only when it is asked for by name: it takes the line the
reader gave (`STEAD_OUT_LINE`) through the real seam to a stand-in for the editor, a program
of your own that writes its arguments to a file (`STEAD_OUT_WROTE`).

```powershell
cargo test --locked --offline -- --ignored the_stand_in_editor
```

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
  capability exposes his words, sent to wait behind the work at hand or to go into it, taking
  back words that wait, answers to requests, stopping the work, the model, effort and mode of a
  conversation, and setting up a creature, a folder and a job, over the same verified
  connection. It neither sets waiting words aside for new ones nor puts them in another order. A grant beyond once passes only when it is a choice the asking program offered itself.
  The UI never chooses a URL or a server call ID. What leaves the window for an editor,
  Explorer or the browser is settled in the reader and started by the window, and is no act
  of that capability: the engine hears of none of it.
* There is one such connection to the home and one to each project in use. The home says who works on
  what (`/jobs`), and what each creature is doing is heard on the stream of the server it works on.
* The reader reconciles the feed when the event stream opens or reports a gap.
  In between, it applies individual changes using the shared feed logic. The open job keeps
  its place in the list while you read it. Disconnect closes the conversation.
  F5 checks a fresh ticket. What an `@` may name is read from the project's own server, a
  folder at a time (`/tree`), and from nowhere else. Browsing never submits an answer, marks
  items seen or opens an arbitrary local file: a file opens only by his press, only where it
  lies inside the open job's own folder, and only in an editor.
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
