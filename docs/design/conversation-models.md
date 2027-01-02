# Choosing a model in an open conversation

Decision of 2026-12-31, under [AD2](../architecture.md#ad2-one-server-per-workspace-any-number-of-clients).

The keeper needs to know which conversation will change and what will happen to the
words they already wrote. Switching models can send subsequent turns to a different
provider. The next send can include prior messages and tool results. The dialog
explains that boundary and leaves the decision to send with the keeper.

## Recovering a draft

When the server declines a prompt before starting a turn, the composer gets the words
back. If the keeper has already started another draft, it stays in place. Once the
composer is empty, ↑ recalls earlier prompts from that pane’s history. A turn that
started and failed stays in the transcript. Its retry action and `/retry` remain
explicit ways to send it again. Holding Enter never sends a returned draft.

The composer follows the conversation when a pane changes hands. An empty
destination opens blank. A late refusal can restore the earlier conversation’s
draft only if it is still empty. Switching conversations also cancels the fallback
that starts a new session for a missing one. If creation already began, an empty
session can remain on the server. It receives no prompt. A server refresh that
removes the old session still allows the replacement to open. Words typed while
a first or replacement session opens move with the composer.

**Model settings** sits above the composer after a refusal or failed turn and when
the creature can only chat. Shift+Tab reaches it from the composer. The `/model`
picker also offers **model settings**. Escape returns to the conversation.

| Action | Effect |
|---|---|
| **Check tools** | Requests a short test for the selected endpoint and model through `POST /models/probe`. The request contains neither a provider key nor the draft. A listing alone says nothing about whether the model replied. |
| **Set up this server** | Opens the existing form for a discovered loopback address. The keeper can edit the suggested OpenAI-compatible `/v1` address and must name and save the connection. |
| **Save connection** | Asks Keywork to verify and save a provider. The model stays selected only if the saved address matches and the fresh result lists the model as a conversation choice. |
| **Reload connections** | Requests a fresh inventory. A failed refresh disables selection until a current inventory is available. |
| **Use for this conversation** | Sets the model for the named session from its next turn. This leaves the creature’s model policy and the starting model alone. |

## A change during work in the native window

Decision recorded 2026-12-31. The engine may take queued words before the reader gets
a chance to change the model. While a change is waiting or the engine is confirming it,
keep the draft and pictures in the window. Both send actions report that nothing went out.
After confirmation the keeper can send again. If the change fails, refresh the open job
and show the refusal there. Other jobs keep their own settings.

A busy answer can arrive after the job list has already reported the end of that turn.
In that case the reader asks for the model once more. Only the choice is retried. Home
with **No project** reuses a conversation, so a busy job on another model also leaves
the draft in place. This behavior uses the existing control and draft acknowledgements.
Switches in progress are local to this window.

## What the client follows

The session’s model and the creature’s primary conversation can differ. Stead uses
`GET /creatures/{slug}` and `creature.talking` only for the matching conversation
ID. It reads the profile again after a reconnect so the server resumes sending
changes. An event received during a read takes precedence over the older response.

The quick picker and first meeting use saved connection names, omit unavailable
models and respect the server’s `modalities` exclusions for text. A model missing
tool support can still talk. Project setup checks the fresh `inherits.strong` after a
tool test, including for servers identified only by their OpenAI-compatible list.
Keywork owns discovery, capability checks and final model resolution.

The first meeting retains its separate promise to introduce the new creature once a
model is connected. Saving a connection for an existing session gives no access to
the starting-model control. To change the creature’s own policy, use its profile.

## Verifying a change

The Windows reader in `packages/desktop/native` uses the shared model list and
`whyNoModelAnswers` to decide which choices it can offer. Its TypeScript project
sits outside the desktop build. `bun run check` includes `check:native` to verify
those imports without building or launching the Windows application.

Exercise the Stead ground, connection form, onboarding model choices and profile
reconnect tests under `packages/ui/src`. For a local smoke check, stop the test
provider, send a draft, then choose another model. Verify the draft is still editable
and only the original prompt attempt reached the server. Send deliberately and check
the reply in the same conversation. Repeat with a long model name in a short window.

## Keeping the native picker and draft together

Decision recorded 2027-01-02. Give the window a stable number for each offered choice
during a turn. A refresh may reorder the rows while an earlier press is on its way.
Accept the number only if that choice is still visible, selectable and available.
The native client already returns the number on the row. This needs no protocol change.

Ctrl+K distinguishes the model in the conversation from a choice waiting to take over.
For another program the list warns that recent conversation may follow. For another
engine provider the warning includes tool results. The engine owns the history and the
decision to resume. The hints apply to an existing conversation. A new project job
starts without that job history.

The first automatic choice can wait for the inventory. A saved choice that disappears
stays unavailable until the keeper chooses again or it returns. Check the destination
on send and after preparing pictures or opening the project. A change of choice in the
window leaves the draft in place, including an open job’s draft. Starting a folder or
applying a setting may already have succeeded when the check stops a message.

These checks cover changes the reader observes before it dispatches the prompt. They
cannot make a setting change in a second client atomic with this send. That would need
an engine-side condition on the prompt. No draft is sent again automatically.
