export type ProductId = "keywork" | "stead";

export const topBarModes = ["attention", "search", "off"] as const;

export type TopBarMode = (typeof topBarModes)[number];

// What closing the console window does: "hides" keeps the app running behind the keeper's other
// work, reached again from the tray or a second launch; "closes" closes it as an ordinary window,
// and closing the last one quits where that is the system's way.
export type ConsoleClosing = "hides" | "closes";

// How the console stands the first time it opens, before it has a place of its own to return to:
// covering the work area, or as a window of its own size. After that it opens as he left it.
export type FirstStand = "covering" | "windowed";

export interface ProductProfile {
  readonly id: ProductId;
  readonly name: string;
  readonly appId: string;
  readonly userDataName: string;
  readonly protocolScheme: string;
  readonly executableName: string;
  readonly screenKillChord: string;
  readonly updateFeed: GithubUpdateFeed;
  readonly startup: "ide" | "creature";
  readonly firstFrame: "yard" | "tiles";
  readonly topBar: TopBarMode;
  readonly closing: ConsoleClosing;
  readonly firstStand: FirstStand;
  // The app goes on working while its console is behind other work: panes outside stand on their
  // own rather than beside the console, and the console's page is never throttled.
  readonly worksBehind: boolean;
}

export interface GithubUpdateFeed {
  readonly provider: "github";
  readonly owner: string;
  readonly repo: string;
}

export const keyworkProfile: ProductProfile = defineProduct("keywork", "keywork-app", {
  startup: "ide",
  firstFrame: "tiles",
  topBar: "off",
  closing: "closes",
  firstStand: "windowed",
  worksBehind: false,
});
export const steadProfile: ProductProfile = defineProduct("stead", "stead", {
  startup: "creature",
  firstFrame: "yard",
  topBar: "attention",
  closing: "hides",
  firstStand: "covering",
  worksBehind: true,
});

export const productProfiles = Object.freeze({ keywork: keyworkProfile, stead: steadProfile });

export function displayNameOf(profile: Pick<ProductProfile, "name">): string {
  return `${profile.name.charAt(0).toUpperCase()}${profile.name.slice(1)}`;
}

function defineProduct(
  id: ProductId,
  repository: string,
  surface: Pick<
    ProductProfile,
    "startup" | "firstFrame" | "topBar" | "closing" | "firstStand" | "worksBehind"
  >,
): ProductProfile {
  return Object.freeze({
    id,
    name: id,
    appId: `dev.${id}.app`,
    userDataName: id,
    protocolScheme: id,
    executableName: id,
    screenKillChord: `CommandOrControl+Alt+Shift+${id === "keywork" ? "X" : "Y"}`,
    updateFeed: Object.freeze({ provider: "github", owner: "JMoak", repo: repository }),
    startup: surface.startup,
    firstFrame: surface.firstFrame,
    topBar: surface.topBar,
    closing: surface.closing,
    firstStand: surface.firstStand,
    worksBehind: surface.worksBehind,
  });
}
