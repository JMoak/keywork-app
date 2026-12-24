# Cutting a keywork-app release

> The release rail (M5.2, M5.3): conventional commits on main, native installers for Windows
> and Linux, an npm SDK, and the 60-second install clock.

## What ships

One installer per platform, each built on its own runner by `release.yml`, with the pinned
keywork sidecar inside it under `resources/sidecar/`.

| asset | built on | contents |
|---|---|---|
| `keywork-app-<version>-win-x64.exe` | `windows-latest` | NSIS installer |
| `keywork-app-<version>-linux-x64.AppImage` | `ubuntu-latest` | AppImage |
| `keywork-app-<version>-linux-amd64.deb` | `ubuntu-latest` | deb |

Every asset has a `<asset>.sha256` beside it and the release carries a combined `SHA256SUMS`.
electron-builder also emits `latest.yml` and `latest-linux.yml` with the `.blockmap` files;
those are what electron-updater reads, so they ship with the release too.

The macOS installer (`keywork-app-<version>-mac-arm64.dmg`, with `latest-mac.yml`) is not built
for now. A release waits for every build in the `build` matrix of `release.yml`, and GitHub does
not always have a macOS machine to give: v0.25.0 was tagged and never published because its macOS
job was never started. The app has one keeper, on Windows, and the dmg was unsigned. To build it
again, add `- { runner: macos-latest, target: macos }` to that matrix; its signing steps are
still in the workflow. Releases up to v0.24.0 carry a dmg.

## The sidecar pin

The app bundles the keywork binary whose version equals `protocolVersion` in
`packages/protocol/src/routes.ts`. `bun run fetch:sidecar` downloads that version's asset
from the keywork GitHub release (`keywork-windows-x64.exe`, `keywork-darwin-arm64`,
`keywork-linux-x64`, ...) together with its published `.sha256`, verifies the digest, and
writes it to `packages/desktop/sidecar/` where electron-builder's `extraResources` picks it
up. Nothing is written on a mismatch. `--all` fans every platform out into
`sidecar/<platform>-<arch>/` for a multi-platform package. Bumping the sidecar is bumping
`protocolVersion`. At launch the app compares only `contractVersion` against `/doc`, so an engine of
another release that speaks the same contract is accepted.

For a coordinated release, run `bun run deps:engine --tag v0.19.1` with the exact
published engine tag. This local command verifies the immutable source, protocol fixtures,
per-platform checksums and host binary identity. It only changes `protocolVersion` and
refuses contract drift, a moved tag or a downgrade. Repeating it on the current version
rechecks the same release. It leaves commits and publication to the caller.
The scheduled engine-update workflow still follows the newest compatible release.

## Vignette releases

The desktop SDK and installers share one exact [Vignette](https://github.com/JMoak/vignette-mcp)
pin in `scripts/vignette.json`. After a release is public, run
`bun run deps:vignette 0.6.0` with the desired stable version. The command verifies the
published binaries against their individual checksum files and the release's `SHA256SUMS`
before replacing the pin. Review the version and digests together. A missing asset or checksum
mismatch leaves the old pin intact. Repeating the update checks that the release still has
the same bytes. No Vignette checkout or Rust toolchain is required.

* `bun run fetch:mover` fetches the window mover on Windows x64.
* `bun run fetch:host` fetches the native pane host from Vignette 0.6.0 onward on Windows x64.
  Run it after the mover. Both must come from the same release. Older pins, including 0.5.1,
  omit the host entirely.
* `bun run fetch:helper` fetches the input helper where available, on Windows x64, Linux x64,
  Linux arm64 and macOS arm64.

The programs sit in `packages/desktop/sidecar/` before packaging. The installer copies that
folder into `resources/sidecar/`. Both local packaging and CI check the pinned pair,
`kw-pane-host.exe` and `kw-panes-mover.exe`, and reject a leftover host on other targets or
older pins. The SDK records the common release in `mover`, `helper` and, when supported by
that release, `host`. Consumers use this metadata to fetch the programs for their platform.

`KEYWORK_PANES_MOVER` and `KEYWORK_INPUT_HELPER` can name another program by absolute path.
Use `off` to disable it. JavaScript handles movement without a mover. Screen sharing becomes
view-only without an input helper.

### Native feed, results and town

When the small stead appears on Windows x64 with a compatible host and mover,
the native feed opens beside it automatically. The paired host speaks protocol 3.
It paints the feed and town and opens a separate result window on demand.
The console, keyboard input and permission decisions stay with the desktop app.
Missing space, an unavailable pair or a failed launch leaves the regular panel usable.

A packaged app uses the bundled pair and ignores `KEYWORK_PREVIEW_FEED`. A
development launcher supplies the verified absolute `KEYWORK_PANE_HOST` path
with its matching mover beside it. Leave `KEYWORK_PREVIEW_FEED` unset for the
shipping behavior. The older development modes remain available for comparisons.
Use `KEYWORK_PANE_HOST=off` to run without the native panes.

Use **F6** in the small panel, **J** and **K** to move, **Ctrl+F** to filter,
**Enter** to inspect and **Esc** to return. **Town** or **Alt+T** switches to
the isometric view. Closing the feed with **×** dismisses it for that run.
**Show native feed** in the small panel menu reopens it. Hiding the panel also
closes its result window. Always verify that a result can close independently,
that a delayed press cannot act on another row and that inspecting a request
never answers it.

See the [native replay](../experiments/vignette-renderer/README.md) for a local
protocol check. It does not establish focus or first-frame behavior on the installed app.

## Automatic releases

Every merge or direct commit to `main` runs the shared Linux CI checks once.
PRs use that same test suite. Explicit release tags skip the repeated full test suite;
every release still type-checks and builds its installers on Windows and Linux.
The release planner examines commits since the highest reserved, reachable stable release tag:
`fix` and `perf` select a patch, `feat` selects a minor, and conventional breaking
changes select a major. Maintenance-only histories do not publish. Reverted unreleased
changes cancel out; an ordinary revert does not independently request a release. Squash
merges need a conventional title because that title becomes the retained commit.

The first release uses an explicit stable tag at or above `v0.2.2`. Main waits until a
baseline tag exists; it never interprets the repository's entire old feature history as a
new version. Release tags reserve versions even when a later publication step fails.

When a release is due, the workflow assigns its version to the desktop manifest in each
build workspace. Electron, updater metadata, and the SDK all consume that version; the SDK
packer also verifies the expected release tag. The repository does not receive version-bump
commits, and the engine/protocol pin is independent of the desktop release version.

The reserve job creates or verifies the immutable release tag at the pushed commit. The checks
of `ci.yml` run in the same workflow and report. They do not hold a release: while the product
has one keeper and changes daily, a red check is fixed in the next push, and the release run then
shows red beside a release that is out. To make them hold a release again, add `verify` to the
`needs` of `reserve` in `release.yml`. A Linux SDK job builds and packs the desktop library without downloading a sidecar or
packaging an installer. The npm publication job consumes that archive immediately. In parallel,
the Windows and Linux builds fetch and verify the sidecar, build and package the app, and checksum
their installers. The native publish job verifies every checksum, writes `SHA256SUMS`, runs the
install clock, and publishes the completed GitHub release with the SDK archive retained for
existing consumers. Native publication does not depend on npm publication.
The reserve and native publish jobs have repository write access; the npm job has OIDC access.

The stages share `release.yml` and its global release concurrency lock. An SDK can publish before
its own installers finish, but the next workflow run still waits for the preceding run to end.

Read the install clock in the publish job log. The clock is a report: above 60 seconds it warns
and the release still goes out, because a shared runner's speed is not the product's. When the
runner cannot exercise the installer headlessly it reports that the clock was not measured.

## Retry and tagged builds

Rerun the original failed workflow to recover an unfinished release. The planner reuses the tag
already reserved at that run's source SHA, even if a newer version has since shipped. A reserved
version is never reused for another SHA. Later conventional commits advance beyond the highest
reserved tag even if that version's installers or npm publication failed; gaps are acceptable.
Draft assets may be replaced during recovery; obsolete checksum-named SDK assets are removed
before the draft becomes public. Published GitHub releases and their assets are left unchanged.
An older recovery never replaces a newer GitHub or npm `latest` version.

A tag-triggered run assigns the version from its tag before building, so future tags reproduce
the correct version even when the committed desktop manifest still shows `0.2.2`. Manual
workflow runs on main use the same conventional-commit planner. Release runs are serialized.

## npm desktop SDK

`@jmoak/keywork-desktop` contains the compiled runtime and renderer, declarations, external runtime
dependencies (including `node-pty`), and `build.json` with
`{version, engine, contract, electron, mover, helper, host?}`.
Its package manifest records `gitHead` as the immutable source SHA. Consumers pin the exact npm
version and lockfile integrity; the GitHub release tag identifies the same source independently
of installer availability.

The `publish-sdk` job uses Node 24 and npm 12.2.2 with OIDC trusted publishing and public provenance.
The package owner must first bootstrap a genuine legacy SDK version to create the npm package.
A local bootstrap carries no provenance: preserve that version's
actual release SHA and build tuple, and use a new version for the first automated publication.
Configure the npm trusted publisher for `@jmoak/keywork-desktop` with owner **JMoak**, repository **keywork-app**, workflow
filename **release.yml** (the file is `.github/workflows/release.yml`), and no environment name.
Allow direct `npm publish`. After setup, set the GitHub repository variable
`NPM_TRUSTED_PUBLISHING_READY` to `true`. No npm token secret is used. Until setup is complete,
the job reports `setup-needed` and the native installer path can still finish.

The built archive's package identity and build tuple are checked before it is published. A
publish that npm accepts counts as published: the job does not wait for npm to list the version,
which can take minutes, and does not download the package again. A retry accepts an existing
version only when it was published from the same source commit, and does not publish it again.

Publication notifies no consumer, and this repository holds no credential for another
repository. A consumer such as Stead reads the public npm version and its `build.json` tuple
when it advances its own pin. The same rule runs upstream: [engine-updates.md](engine-updates.md)
describes how this repository adopts a published engine by itself.

See [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) for the package-side setup.

## Signing secrets

Signing and notarization run only when the secret exists; without them the workflow is still
green and the artifacts are unsigned.

| secret | used for |
|---|---|
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` | Authenticode signing of the NSIS installer and `keywork.exe` |
| `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD` | Developer ID signing of the macOS app and dmg |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | notarization after signing |

Linux artifacts are never signed; their `.sha256` is the integrity story.

## The updater

`packages/desktop/src/main/updater.ts` holds the policy and `updater-electron.ts` the wiring:
electron-updater against the `JMoak/keywork-app` GitHub releases, a check 30 s after launch
and every 6 h, downloads in the background, and `update-ready` surfaced to the renderer over
`HostPort.onUpdateReady`. Nothing installs until the user accepts (`HostPort.acceptUpdate`),
and then only on quit. The updater is disabled in dev (`app.isPackaged` is false).

**Windows updates need a signed build.** electron-updater verifies the downloaded installer's
Authenticode signature against the running app's publisher. An unsigned build updates only
with a warning: the installer runs, Windows SmartScreen interrupts it with an unknown-publisher
prompt, and users have to click through. Set the `WIN_CSC_*` secrets before shipping an
update that is meant to be quiet. macOS updates require a signed and notarized app outright;
unsigned dmgs install by hand only.

## Locally

```sh
bun run fetch:sidecar                       # the host platform's keywork, verified
bun run fetch:mover                         # Windows x64
bun run fetch:host                          # Windows x64, Vignette 0.6.0 or later
bun run fetch:helper                        # the host platform's input helper
bun run --cwd packages/desktop build        # electron-vite build
bun run --cwd packages/desktop pack         # electron-builder --publish never → packages/desktop/release/
bun run dist                                # both, the publish behavior left to electron-builder
```

## Pins

Every action in `.github/workflows/` is pinned to a full commit SHA with the version as a
comment (`scripts/check-pins.ts` enforces it), and `release.yml` uses the same Bun as
`ci.yml`. Bump by looking up the tag's commit (`git ls-remote --tags
https://github.com/<owner>/<action>`) and updating both the SHA and the comment.
