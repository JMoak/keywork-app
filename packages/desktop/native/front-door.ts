import { existsSync } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import type { ServerTicket } from "@keywork-app/client";
import { steadProfile } from "@keywork-app/product";
import { notOpenedLine, openFailureView, startingLine } from "../../ui/src/shell/opening-words.ts";
import { runsToItsEnd } from "../src/main/engine-forward.ts";
import { localWorkspaceSeams } from "../src/main/local-workspaces.ts";
import {
  type NodeConsentSeams,
  offerNodeAtFirstRun,
  sidecarNodeServing,
} from "../src/main/node-consent.ts";
import {
  localConsentSeams,
  nodeInstallPatienceMs,
  nodeVerbPatienceMs,
  sidecarRunner,
} from "../src/main/node-seams.ts";
import { folderName } from "../src/main/product.ts";
import { type FileSeams, latestStillThere, type RecentStore } from "../src/main/recents.ts";
import type { ServeFailure } from "../src/main/serve-process.ts";
import { fileSeams } from "../src/main/system.ts";
import { systemAppData, userDataDirFor } from "../src/main/user-data.ts";
import {
  chooseEngine,
  type EngineSeams,
  publicFailure,
  type WorkspaceOpen,
  type WorkspaceSeams,
  workspaceHost,
} from "../src/main/workspace.ts";
import { engineBesideReader } from "../src/shared/sidecar.ts";
import { consentGate, startingCard, toldGate, updatingCard } from "./first.ts";
import type { Gates } from "./gates.ts";
import { keptPicks } from "./kept.ts";
import { openReadied, readiedEngine } from "./ready.ts";
import { type Door, projectServers } from "./servers.ts";
import { homeSnapshot, NotOpened, type Snapshot, serverOf } from "./source.ts";
import { clean } from "./town.ts";

const didNotOpen = "Stead did not open";

export interface ReaderPlace {
  readonly directory: string;
  readonly environment: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
  readonly home: string;
}

export interface FrontDoor extends Door {
  last(): Promise<string | undefined>;
  /** The creatures' own home, which holds them all and knows every project they work in. */
  openHome(): Promise<ServerTicket>;
  close(): Promise<void>;
}

/** Everything the window needs of this computer, for as long as it is open. */
export interface Stead {
  attach(folder: string | undefined, gates: Gates): Promise<Snapshot>;
  close(): Promise<void>;
}

export function openStead(place: ReaderPlace, announce: (line: string) => void): Stead {
  const home = homePathOf(place);
  const files = makingFolders(fileSeams);
  // Starting is told while the window waits for the home; a project opens behind the scenes.
  let waiting = true;
  const door = frontDoor((line) => {
    if (waiting) announce(line);
  }, readerSeams(place));
  const projects = projectServers(onlyFolders(door));
  const picks = keptPicks(join(readerUserData(place), "native-window.json"), files);
  let come = false;
  // Trying again while a card stands, or an update runs, waits for that one.
  let preparing: Promise<boolean> | undefined;
  const prepare = (gates: Gates) => {
    preparing ??= prepareEngine(consentPlace(place), gates).finally(() => {
      preparing = undefined;
    });
    return preparing;
  };
  const beside = readerEngines(place).bundledBinary;
  const readied = readiedEngine(join(readerUserData(place), "native-engine"), beside, files);
  const openHome = () => serverOf(home, { open: door.openHome, identity: door.identity });
  return {
    async attach(folder, gates) {
      waiting = true;
      const server = readerEngines(place).packaged
        ? await openReadied(readied, () => prepare(gates), openHome)
        : await openHome();
      waiting = false;
      const [snapshot, kept, last] = await Promise.all([homeSnapshot(server), picks, door.last()]);
      if (!come) kept.named = folder;
      come = true;
      return { ...snapshot, projects, kept, last };
    },
    close: door.close,
  };
}

export function frontDoor(
  announce: (line: string) => void,
  seams: WorkspaceSeams,
  isFolder: (path: string) => Promise<boolean> = folderAt,
): FrontDoor {
  const home = seams.homePath ?? "";
  let opening = "";
  const ticketOf = (path: string, result: WorkspaceOpen) => {
    if (result.ok) return result.opened.server;
    const [line = "", ...why] = openFailureLines(path, result.failure);
    throw new NotOpened([path === home ? didNotOpen : line, ...why]);
  };
  const workspaces = workspaceHost({
    ...seams,
    engine: () => {
      const line =
        opening === home
          ? `starting ${steadProfile.name}`
          : startingLine(folderName(opening), steadProfile);
      announce(`status\t${clean(line)}`);
      return seams.engine();
    },
  });
  return {
    last: async () => latestStillThere(await workspaces.recent(), isFolder),
    async openHome() {
      opening = home;
      return ticketOf(home, (await workspaces.openHome?.()) ?? (await workspaces.open(home)));
    },
    async open(workspace) {
      opening = workspace;
      return ticketOf(workspace, await workspaces.open(workspace));
    },
    again: async (workspace) => ticketOf(workspace, await workspaces.restart(workspace)),
    identity: async (workspace) => (await seams.locateTickets(workspace)).identity,
    leave: (workspace) => workspaces.close(workspace),
    close: () => workspaces.closeAll(),
  };
}

export function readerSeams(place: ReaderPlace): WorkspaceSeams {
  const engines = readerEngines(place);
  const seams = localWorkspaceSeams({
    profile: steadProfile,
    homePath: homePathOf(place),
    userData: readerUserData(place),
    engine: () => chooseEngine(engines),
    files: makingFolders(fileSeams),
    ...(engines.packaged && {
      node: sidecarNodeServing({
        sidecar: engines.bundledBinary,
        run: sidecarRunner(nodeVerbPatienceMs),
        consolePid: process.pid,
        profile: steadProfile,
      }),
    }),
  });
  return { ...seams, recents: onlyRead(seams.recents) };
}

/** A project opened to follow its work is not one he opened, so the shared list stays as it is. */
function onlyRead(recents: RecentStore): RecentStore {
  return { ...recents, touch: recents.list };
}

function homePathOf(place: ReaderPlace) {
  return join(place.home, ".keywork", "home");
}

/** A folder that is gone or no folder says so here, before an engine is started in it. */
function onlyFolders(door: Door, isFolder = folderAt): Door {
  const checked = (open: Door["open"]) => async (folder: string) => {
    if (!isAbsolute(folder) || !(await isFolder(folder)))
      throw new NotOpened([notOpenedLine(folder), "there is no folder there"]);
    return open(folder);
  };
  return { ...door, open: checked(door.open), again: checked(door.again) };
}

function consentPlace(place: ReaderPlace): EnginePlace {
  return {
    userData: readerUserData(place),
    sidecar: engineBesideReader(place.directory, place.platform),
  };
}
type EnginePlace = Pick<NodeConsentSeams, "userData" | "sidecar"> & Partial<NodeConsentSeams>;

/**
 * Sees that the shared engine is there, agreed to and new enough, on the cards of the first minute.
 * A card that only tells of something in the way offers to try again; what he declines stays as it
 * is, and the window says that Stead did not open. Answers whether the engine beside the reader is
 * the one in charge: `false` while it waits behind an older one, which the next start asks about again.
 */
export async function prepareEngine(place: EnginePlace, gates: Gates): Promise<boolean> {
  const run = place.run ?? sidecarRunner(nodeInstallPatienceMs);
  let declined = false;
  /** From his yes until the engine is up, which takes a moment and says so. */
  let starting: "asked" | "shown" | undefined;
  let updated = false;
  const seams = localConsentSeams({
    ...place,
    profile: steadProfile,
    folder: undefined,
    async ask(card) {
      const { answer } = await gates.ask(consentGate(card));
      const yes = answer === "yes";
      // A card he may pass by leaves the window to open on the engine that runs now.
      declined = !yes && card.optional !== true;
      starting = yes ? "asked" : undefined;
      return yes;
    },
    async tell(card) {
      await gates.ask(toldGate(card, updated || card.goesOn ? "Go on" : "Try again"));
    },
    async run(binary, args, cwd) {
      const updating = runsToItsEnd(args);
      if (!updating && !starting) return run(binary, args, cwd);
      if (updating) gates.show(updatingCard);
      else if (starting === "asked") gates.show(startingCard);
      if (starting) starting = "shown";
      const ran = await run(binary, args, cwd);
      if (updating) updated = ran.code === 0;
      // Before it is started, the engine is asked how it stands.
      if (updating || args.includes("install")) {
        starting = undefined;
        gates.show(undefined);
      }
      return ran;
    },
  });
  while (true) {
    const offer = await offerNodeAtFirstRun(seams, { reconsiderDecline: true });
    if (declined)
      throw new NotOpened([
        didNotOpen,
        offer.kind === "declined"
          ? "It works through the shared engine, which background work turns on."
          : "It needs the newer engine. Nothing was changed.",
      ]);
    if (offer.kind !== "failed" && offer.kind !== "kept-older")
      return !("waits" in offer && offer.waits === true);
  }
}

// The product's window opens a keeper's real workspace, so it starts only the engine it ships with
// or one named outright. It never takes whichever keywork a nearby checkout or PATH happens to hold:
// an engine of another version would open the workspace's state before its contract is checked.
export function readerEngines(place: ReaderPlace, exists = existsSync): EngineSeams {
  const bundledBinary = engineBesideReader(place.directory, place.platform);
  return {
    packaged: exists(bundledBinary),
    bundledBinary,
    keyworkBin: place.environment.KEYWORK_BIN,
    siblingCheckout: async () => undefined,
    keyworkOnPath: async () => undefined,
  };
}

export function readerUserData(place: ReaderPlace): string {
  return userDataDirFor(
    {
      appData: () => systemAppData(place.platform, place.environment, place.home),
      switchValue: "",
      environment: place.environment,
      packaged: true,
    },
    steadProfile,
  );
}

export function openFailureLines(workspace: string, failure: ServeFailure): string[] {
  const view = openFailureView(workspace, publicFailure(failure, steadProfile), steadProfile);
  return [notOpenedLine(workspace), view.line, view.fix ?? ""].filter((line) => line !== "");
}

function makingFolders(files: FileSeams): FileSeams {
  return {
    ...files,
    async writeText(path, text) {
      await mkdir(dirname(path), { recursive: true });
      await files.writeText(path, text);
    },
  };
}

function folderAt(path: string): Promise<boolean> {
  return stat(path).then(
    (found) => found.isDirectory(),
    () => false,
  );
}
