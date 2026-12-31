# keywork-app: Docs

keywork-app is the native desktop surface for [keywork](https://github.com/JMoak/keywork). It
is a client of `keywork serve`, never a port of the engine. Read in this order; later docs
assume the earlier ones.

| Doc | What it covers |
|---|---|
| [`architecture.md`](architecture.md) | The binding decisions AD1–AD12: third mounting surface, one server per workspace with the terminal and the app as peers, Electron with a thin main process, Solid with a pure projection, tiling by keywork's verbs, one theme system (a house theme for the window, per-arc and per-pane themes for work panes), the design language translated with serif prose, trust on the server, refusals |
| [`stack.md`](stack.md) | Every component with its exact pin and why it won, the alternatives considered, the repository layout |
| [`plan.md`](plan.md) | Milestones M0–M5 with sized tasks and acceptance criteria, the wave ledgers that landed them, the outline of waves 7–11, the server lane that lives in the keywork repo, and the assumptions to confirm before building |
| [`design/creatures-and-folding.md`](design/creatures-and-folding.md) | Unconventional creature direction, the first native atlas/courtyard implementation, the remaining user sprite-pack lifecycle and resolved variation, and a growing stead that can fold |
| [`design/conversation-models.md`](design/conversation-models.md) | Choosing a model for an open conversation, keeping a refused draft, checking tools and reviewing a discovered local server |
| [Refinement campaigns shared plan](../../keywork/docs/backlog/123-refinement-campaigns.md) | Canonical plan in the Keywork repository, `docs/backlog/123-refinement-campaigns.md` (local sibling-checkout link). The app owns CAM-11/CAM-12's shared client and workspace; Stead consumes it. Required live loop, cost, and achievement monitoring, artifact review, and steering; engine behavior remains in Keywork. Implementation is planned, and Relly is optional later. |
| [`first-light.md`](first-light.md) | Run the built desktop with a scripted engine, inspect a failed step and verify native Stead windows |
| [`release.md`](release.md) | Cutting a release: the tag ritual, what `release.yml` produces on three runners, the sidecar pin fetched by checksum, the signing secrets, and how the updater behaves unsigned |
| [`parity.md`](parity.md) | The capability gap between the TUI and the app as of 2026-10-25: wire drift the route check misses, what each client has that the other lacks, defects found, and the server-first order to close it |
| [`textures.md`](textures.md) | The M5.4 textures (grapheme corpus, paste flood, first-class light, empty states, latency): each ratchet, its number, where it lives and how to move it |
| [`research/field-scan-2026-10.md`](research/field-scan-2026-10.md) | What the best agent surfaces do that the app does not (October 2026), ten ideas ranked with their server asks and mockups, the patterns refused and why, and the three prototyped in the chrome gallery |

The keywork docs this plan derives from, in the keywork repo: `docs/vision.md` (D1–D10),
`docs/events.md` (the wire), `docs/headless.md` (exit classes), `docs/design-language.md`,
`docs/textures.md`, `docs/ux-principles.md`, and `docs/backlog/80-p2-reach.md` (the
external-surface posture and the native-shell revisit gate).
