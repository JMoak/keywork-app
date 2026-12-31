# Reviewing file changes in conversation undo and redo

The composer can put back a whole file. That includes edits made outside the
conversation, even an edit on a different line. Save a copy first if you need to
keep both versions.

## What the composer shows

- `/undo` checks the last prompt on the active branch against its session-scoped
  restore preview. The list names files that would go back, line counts, and a
  warning where another session also changed a file. An undo with nothing going
  back on disk stays immediate. If you are writing when the reply arrives, your
  draft stays in place. Press ↑ in an empty composer to recall the undone
  message from this pane’s history.
- `/redo` looks for a restore after the last message on the active branch. It
  names **every** path saved for redo. A file could already have matched the
  checkpoint at undo time and still be replaced on redo.
- A workspace checkpoint without a scoped list gets a separate warning. A
  missing or inconsistent preview stops the command. Escape or `n` leaves the
  files alone. A fresh `y` or Enter confirms. Holding Enter to run a command
  cannot also confirm it.

## Decision, 2026-12-31

Use the current entries and restore preview routes. On confirmation, read again
and require the same session, journal head and review data before calling the
existing undo or redo control. Switching sessions closes the file review and
expires its answer. The turn ledger, diff pane, server and terminal keep their own controls.

This review has limits. Redo lists the saved scope, without a live file diff.
Line counts cannot detect every rewrite and another process can still write
between review and restore. Enforcing an exact match would require the engine to
check file contents when it applies the change.

Exercise the composer and restored journal with
`bun run test packages/ui/src/panes/conversation/turn-ledger.test.tsx`.
