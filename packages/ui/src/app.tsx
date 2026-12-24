import {
  type ConsoleClient,
  keyworkClientOver,
  retryWaker,
  type ServerFeed,
  ServerRefusal,
  serverFeed,
} from "@keywork-app/client";
import { keyworkProfile, type ProductProfile } from "@keywork-app/product";
import type { SteadPlace, WorkspaceView as WorkspaceReading } from "@keywork-app/protocol";
import {
  type Accessor,
  createSignal,
  ErrorBoundary,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from "solid-js";
import { AppFaultCard, createAppFault } from "./chrome/app-fault.tsx";
import { ProductProvider, useProductProfile } from "./chrome/product.ts";
import { sessionName } from "./chrome/session-name.ts";
import { tellTheEngineWhereTheSteadStands } from "./feed/front.ts";
import { createFeedStore, type FeedStore } from "./feed/store.ts";
import { reportNeedsYou } from "./host/needs-you-report.ts";
import { followConsoleShown } from "./host/page-shown.ts";
import {
  describeFailure,
  type HostPort,
  type OpenedWorkspace,
  type StancePort,
} from "./host/port.ts";
import { hostFetch } from "./host/transport.ts";
import { homeFailedLine } from "./onboarding/copy.ts";
import { failureOf } from "./onboarding/failure.ts";
import { type HomeFailure, HomeNotOpened, homeFailureOf } from "./page/home.tsx";
import { OpeningNote } from "./page/opening-note.tsx";
import { type PaneSpec, parsePaneSpec } from "./panes/index.ts";
import type { PaneSpecBase, ShellSeams } from "./panes/registry.ts";
import { homeOpeningLine } from "./panes/stead/creature-home.tsx";
import type {
  CreatureProjectsPort,
  SteadHomeScope,
  SteadProjectContext,
  SteadSessionReference,
} from "./panes/stead/home-scope.ts";
import { homeShell } from "./panes/stead/home-shell.ts";
import { frameTick } from "./shell/frame-tick.ts";
import {
  createNeedsYouQueue,
  createWaiting,
  type NeedsYouQueue,
  sessionVerdicts,
} from "./shell/needs-you-queue.ts";
import {
  createKeeperNotifications,
  createNotificationSource,
  type KeeperNotifications,
} from "./shell/notifications.ts";
import type { OpenFailureNotice } from "./shell/open-failure.tsx";
import { OpenScreen } from "./shell/open-screen.tsx";
import { type OpenFailureView, openFailureView, plainOpenFailure } from "./shell/opening-words.ts";
import {
  type ServerStanding,
  serverUp,
  standingAfterFailure,
  standingAfterLoss,
} from "./shell/server-standing.ts";
import { createSessionStore, type SessionStore } from "./shell/session-store.ts";
import { createTrustFlow, type TrustFlow } from "./shell/trust.ts";
import { creatureThemesIn, tellTheEngineWhetherThemesShow } from "./shell/window-themes.ts";
import { WorkspaceView } from "./shell/workspace-view.tsx";
import { wearRememberedTheme } from "./theme/wardrobe.ts";
import "./shell/shell.css";

export interface AppProps {
  host: HostPort;
  profile?: ProductProfile;
  connect?: ((host: HostPort, workspace: string) => ConsoleClient) | undefined;
}

export function App(props: AppProps) {
  return (
    <ProductProvider value={props.profile ?? keyworkProfile}>
      <ConnectedApp {...props} />
    </ProductProvider>
  );
}

interface Connection {
  readonly client: ConsoleClient;
  readonly feed: ServerFeed;
  readonly store: SessionStore;
  readonly feedItems: FeedStore;
  readonly trust?: TrustFlow;
  identity: Accessor<WorkspaceReading | undefined>;
  opened: Accessor<OpenedWorkspace>;
  standing: Accessor<ServerStanding>;
  mark(standing: ServerStanding): void;
  keepWatch(): void;
  regain(opened: OpenedWorkspace): void;
  close(): void;
}

function ConnectedApp(props: AppProps) {
  const profile = useProductProfile();
  const startsAtHome = profile.startup === "creature" && props.host.openHome !== undefined;
  wearRememberedTheme({ storage: localStorageOrNone() });
  const needsYou = createNeedsYouQueue();
  const notifications = createKeeperNotifications();
  const appFault = createAppFault(props.host);
  const [project, setProject] = createSignal<Connection>();
  const [home, setHome] = createSignal<Connection>();
  const [homePane, setHomePane] = createSignal<PaneSpec>();
  const [pressWhenOpen, setPressWhenOpen] = createSignal<SteadPlace>();
  const [opening, setOpening] = createSignal<string>();
  const [failure, setFailure] = createSignal<OpenFailureView>();
  const [homeFailure, setHomeFailure] = createSignal<HomeFailure>();
  const [visited, setVisited] = createSignal<readonly Connection[]>([]);
  const visiting = new Map<string, Promise<Connection | undefined>>();
  const active = () => project() ?? (startsAtHome ? home() : undefined);
  const connect =
    props.connect ?? ((host: HostPort, path: string) => keyworkClientOver(hostFetch(host, path)));
  let disposed = false;
  let openingHome = false;
  let openingProject = Promise.resolve();
  let newestOpen = 0;
  let lastRequestedProject: string | undefined;

  const liveFor = (path: string): Connection | undefined =>
    [project(), home(), ...visited()].find((each) => each?.opened().workspace === path);

  const withIdentity = (identity: string): Connection | undefined =>
    [project(), home(), ...visited()].find((each) => each?.identity()?.identity === identity);

  const reachProject = async (identity: string): Promise<Connection | undefined> => {
    const sites = await home()
      ?.client.creatureWorksites()
      .catch(() => undefined);
    const root = Array.isArray(sites)
      ? sites.find((site) => site.project === identity)?.root
      : undefined;
    if (root === undefined || disposed) return undefined;
    const result =
      props.host.visitWorkspace === undefined
        ? await props.host.openWorkspace(root)
        : await props.host.visitWorkspace(root);
    if (!result.ok || disposed) return undefined;
    const connection = await attach(
      result.opened,
      "visit",
      host,
      connect,
      needsYou,
      notifications,
      stance,
    );
    if (disposed) connection.close();
    else setVisited((held) => [...held, connection]);
    return disposed ? undefined : connection;
  };

  const visitProject = (identity: string): Promise<Connection | undefined> => {
    const live = withIdentity(identity);
    if (live !== undefined) return Promise.resolve(live);
    const underway = visiting.get(identity) ?? reachProject(identity).catch(() => undefined);
    visiting.set(identity, underway);
    void underway.then((reached) => {
      if (reached === undefined) visiting.delete(identity);
    });
    return underway;
  };

  const takeOverAVisit = (workspace: string): Connection | undefined => {
    const held = visited().find((each) => each.opened().workspace === workspace);
    if (held === undefined) return undefined;
    setVisited((all) => all.filter((each) => each !== held));
    held.keepWatch();
    for (const [identity, visit] of visiting) {
      void visit.then((reached) => {
        if (reached === held) visiting.delete(identity);
      });
    }
    return held;
  };

  onCleanup(reportNeedsYou(needsYou, notifications, props.host));
  onCleanup(followConsoleShown(props.host.stance));
  const stance = profile.worksBehind ? props.host.stance : undefined;

  const host: HostPort = {
    ...props.host,
    restartServer: async (path) => {
      const result = await props.host.restartServer(path);
      const connection = liveFor(path);
      if (result.ok) connection?.regain(result.opened);
      else connection?.mark(standingAfterFailure(result.failure));
      return result;
    },
  };

  const open = (path: string): Promise<void> => {
    const request = ++newestOpen;
    lastRequestedProject = path;
    setFailure(undefined);
    setOpening(path);
    const run = async (): Promise<void> => {
      if (disposed || request !== newestOpen) return;
      try {
        const result = await props.host.openWorkspace(path);
        if (disposed || request !== newestOpen) return;
        if (!result.ok) {
          setFailure(openFailureView(path, result.failure, profile));
          return;
        }
        const connection =
          takeOverAVisit(result.opened.workspace) ??
          (await attach(result.opened, "project", host, connect, needsYou, notifications, stance));
        if (disposed || request !== newestOpen) {
          connection.close();
          return;
        }
        const previous = project();
        setProject(connection);
        previous?.close();
      } catch (cause) {
        if (!disposed && request === newestOpen)
          setFailure(plainOpenFailure(path, `could not open ${path} · ${messageOf(cause)}`));
      } finally {
        if (!disposed && request === newestOpen) setOpening(undefined);
      }
    };
    openingProject = openingProject.then(run);
    return openingProject;
  };

  const attachHome = async (retry: boolean): Promise<void> => {
    let failure: HomeFailure | undefined;
    try {
      if (retry) await props.host.enableRuntime?.();
      if (disposed) return;
      const result = await props.host.openHome?.();
      if (result === undefined || disposed) return;
      if (!result.ok) {
        failure = startsAtHome
          ? homeFailureOf(result.failure, props.host.enableRuntime !== undefined)
          : { line: describeFailure(result.failure) };
        return;
      }
      const connection = await attach(
        result.opened,
        "home",
        host,
        connect,
        needsYou,
        notifications,
        stance,
      );
      if (disposed) connection.close();
      else setHome(connection);
    } catch (cause) {
      failure = startsAtHome ? failureOf(cause, homeFailedLine) : { line: messageOf(cause) };
    } finally {
      openingHome = false;
      if (!disposed) setHomeFailure(failure);
    }
  };

  const ensureHome = (retry = false): void => {
    if (props.host.openHome === undefined || home() !== undefined || openingHome) return;
    openingHome = true;
    setHomeFailure(undefined);
    void attachHome(retry);
  };
  const enableProjectRuntime = async (): Promise<void> => {
    try {
      await props.host.enableRuntime?.();
      if (lastRequestedProject !== undefined) await open(lastRequestedProject);
    } catch (cause) {
      if (!disposed) setFailure(plainOpenFailure(lastRequestedProject ?? "", messageOf(cause)));
    }
  };
  const chooseProject = async (): Promise<void> => {
    const chosen = await props.host.pickFolder();
    if (chosen !== undefined) await open(chosen);
  };

  // The console goes home as it was. The project is not closed: its server keeps serving and it
  // keeps watch, so work running there goes on and still reaches him, and opening it again takes
  // it up where it is.
  const goHome = (): void => {
    const leaving = project();
    if (leaving === undefined || home() === undefined) return;
    newestOpen += 1;
    setOpening(undefined);
    setHomePane(undefined);
    setPressWhenOpen(undefined);
    setProject(undefined);
    setVisited((held) => [...held, leaving]);
    void props.host.leaveWorkspace?.(leaving.opened().workspace);
  };

  const steadHome = (surface: ShellSeams): SteadHomeScope | undefined => {
    const resident = home();
    const identity = resident?.identity()?.identity;
    if (resident === undefined || identity === undefined) return undefined;
    const homeIsActive = resident === active();
    const openPane = (spec: PaneSpecBase): void => {
      if (homeIsActive) surface.openPane(spec);
      else setHomePane(parsePaneSpec(spec));
    };
    const openSession = (reference: SteadSessionReference): void => {
      if (reference.workspace === identity) {
        if (homeIsActive) surface.sessions.openSession(reference.session);
        else {
          void resident.store.open(reference.session);
          setHomePane({ kind: "conversation", sessionId: reference.session });
        }
      } else if (reference.workspace === project()?.identity()?.identity) {
        setHomePane(undefined);
        surface.sessions.openSession(reference.session);
      }
    };
    return {
      shell: homeIsActive
        ? surface
        : homeShell(surface, resident, openPane, (session) =>
            openSession({ workspace: identity, session }),
          ),
      workspace: identity,
      projects: creatureProjects(resident.client),
      activeProject: () => activeProject(project(), surface),
      openSession,
      openProject: () => void chooseProject(),
      openBoundProject: (root, then) => {
        setPressWhenOpen(then);
        void open(root);
      },
      pressWhenOpen: () => {
        const place = pressWhenOpen();
        return place === undefined ? undefined : { place, done: () => setPressWhenOpen(undefined) };
      },
      openMemory: () => openPane({ kind: "memory" }),
      presentedPane: homePane,
      dismissPane: () => setHomePane(undefined),
    };
  };

  const enableRuntime =
    props.host.enableRuntime === undefined ? undefined : () => void enableProjectRuntime();
  const failureNotice = (): OpenFailureNotice | undefined => {
    const view = failure();
    if (view === undefined) return undefined;
    return {
      view,
      enableRuntime,
      retry: () => void open(view.path),
      dismiss: () => setFailure(undefined),
    };
  };

  const drawAgain = (connection: Connection): void => {
    const path = connection.opened().workspace;
    connection.close();
    if (connection === home()) {
      setHome(undefined);
      ensureHome();
    } else {
      setProject(undefined);
      void open(path);
    }
  };

  onMount(() => {
    if (startsAtHome) ensureHome();
  });
  onCleanup(props.host.onOpenRequested((path) => void open(path)));
  onCleanup(
    props.host.onServerLost((loss) => liveFor(loss.workspace)?.mark(standingAfterLoss(loss))),
  );
  onCleanup(
    props.host.onServerRegained((regained) => liveFor(regained.workspace)?.regain(regained.opened)),
  );
  onCleanup(() => {
    disposed = true;
    project()?.close();
    home()?.close();
    for (const connection of visited()) connection.close();
  });

  return (
    <Switch>
      <Match when={active()} keyed>
        {(connection) => (
          <ErrorBoundary
            fallback={(cause) => (
              <NotDrawn
                name={profile.name}
                reason={messageOf(cause)}
                again={connection === home() ? "Retry home" : "Open again"}
                onAgain={() => drawAgain(connection)}
              />
            )}
          >
            <WorkspaceView
              host={host}
              workspace={connection.opened().workspace}
              serverLabel={serverLabel(connection.opened())}
              attached={connection.opened().attached}
              standing={connection.standing()}
              store={connection.store}
              client={connection.client}
              feed={connection.feed}
              feedItems={home()?.feedItems ?? connection.feedItems}
              visits={{ visited, visit: visitProject }}
              needsYou={needsYou}
              notifications={notifications}
              home={connection === home()}
              goHome={connection !== home() && home() !== undefined ? goHome : undefined}
              steadHome={steadHome}
              prepareSteadHome={props.host.openHome === undefined ? undefined : ensureHome}
              steadHomeFailure={homeFailure()?.line}
              openFailure={failureNotice()}
              appFault={appFault}
            />
          </ErrorBoundary>
        )}
      </Match>
      <Match when={startsAtHome}>
        <main class="kw-open">
          <div class="kw-open-sheet">
            <h1 class="kw-open-name">{profile.name}</h1>
            <Show when={homeFailure()} fallback={<OpeningNote line={homeOpeningLine} />}>
              {(reason) => <HomeNotOpened failure={reason()} retry={() => ensureHome(true)} />}
            </Show>
          </div>
        </main>
        <AppFaultCard fault={appFault} pinned />
      </Match>
      <Match when={true}>
        <OpenScreen
          host={host}
          failure={failure()}
          opening={opening()}
          onOpen={open}
          onEnableRuntime={enableRuntime}
        />
        <AppFaultCard fault={appFault} pinned />
      </Match>
    </Switch>
  );
}

interface NotDrawnProps {
  readonly name: string;
  readonly reason: string;
  readonly again: string;
  onAgain(): void;
}

function NotDrawn(props: NotDrawnProps) {
  return (
    <main class="kw-open">
      <div class="kw-open-sheet">
        <h1 class="kw-open-name">{props.name}</h1>
        <p class="kw-open-failure" role="status">
          The workspace could not be drawn.
        </p>
        <details>
          <summary>Details</summary>
          {props.reason}
        </details>
        <button type="button" class="kw-open-pick" onClick={() => props.onAgain()}>
          {props.again}
        </button>
      </div>
    </main>
  );
}

// A home or a project opened here keeps watch for what needs him and rings; a bound project's
// server reached only for a feed item's windows does not, since the home already carries its work,
// until the keeper opens that project here.
type Attached = "home" | "project" | "visit";

async function attach(
  firstOpen: OpenedWorkspace,
  attached: Attached,
  host: HostPort,
  connect: NonNullable<AppProps["connect"]>,
  needsYou: NeedsYouQueue,
  notifications: KeeperNotifications,
  stance: StancePort | undefined,
): Promise<Connection> {
  const path = firstOpen.workspace;
  const isHome = attached === "home";
  const client = connect(host, path);
  const waker = retryWaker();
  const feed = serverFeed(client, { tick: frameTick(), retry: waker });
  const store = createSessionStore(client, feed);
  const [opened, setOpened] = createSignal(firstOpen);
  const [standing, mark] = createSignal<ServerStanding>(serverUp);
  const [identity, setIdentity] = createSignal<WorkspaceReading>();
  const readIdentity = async (): Promise<void> => {
    if (host.openHome === undefined) return;
    const workspace = await onceItAnswers(() => client.workspace()).catch(() => undefined);
    if (workspace !== undefined) setIdentity(workspace);
  };
  try {
    await Promise.all([readIdentity(), onceItAnswers(() => store.refresh())]);
    if (isHome && identity()?.identity === undefined)
      throw new Error("Could not read your creature home identity.");
  } catch (cause) {
    store.dispose();
    feed.close();
    throw cause;
  }
  const trust = isHome
    ? createTrustFlow({
        client,
        feed,
        folder: path,
        restart: async () => {
          await host.restartServer(path);
        },
        attached: () => opened().attached,
        composedTrusted: async () => (await client.permissions()).trusted,
      })
    : undefined;
  let stopWatching: (() => void) | undefined;
  const keepWatch = (): void => {
    if (stopWatching !== undefined) return;
    const stopWaiting = needsYou.attach(
      createWaiting({
        workspace: path,
        feed,
        asks: () => client.asks(),
        chores: () => client.routineNeeds(),
        reviews: () => sessionVerdicts(client),
        memory: store.memory,
        sessionName: (sessionId) =>
          sessionName(store.summary(sessionId), store.projection(sessionId)),
      }),
    );
    const stopNotifications = notifications.attach(
      createNotificationSource({ workspace: path, client, feed }),
    );
    stopWatching = () => {
      stopWaiting();
      stopNotifications();
    };
  };
  if (attached !== "visit") keepWatch();
  const feedItems = createFeedStore({ client, feed });
  const stopTellingTheFront = tellTheEngineWhereTheSteadStands(stance, client, feed);
  const stopTellingOfThemes = tellTheEngineWhetherThemesShow(
    creatureThemesIn(localStorageOrNone()),
    client,
    feed,
  );
  void store.surfaces.load();
  return {
    client,
    feed,
    store,
    feedItems,
    opened,
    standing,
    mark,
    identity,
    ...(trust !== undefined && { trust }),
    keepWatch,
    regain: (next) => {
      setOpened(next);
      mark(serverUp);
      waker.wake();
      void readIdentity();
      if (isHome) void store.refresh().catch(() => undefined);
      void trust?.refresh();
    },
    close: () => {
      stopWatching?.();
      stopTellingTheFront();
      stopTellingOfThemes();
      feedItems.dispose();
      trust?.dispose();
      store.dispose();
      feed.close();
    },
  };
}

const justStartedWaitsMs: readonly number[] = [200, 600, 1500];

async function onceItAnswers<Answer>(ask: () => Promise<Answer>): Promise<Answer> {
  for (const waitMs of justStartedWaitsMs) {
    try {
      return await ask();
    } catch (cause) {
      if (!relayHeardNothing(cause)) throw cause;
      await new Promise((resume) => setTimeout(resume, waitMs));
    }
  }
  return ask();
}

function relayHeardNothing(cause: unknown): boolean {
  return cause instanceof ServerRefusal && cause.status === relayRefusedStatus;
}

const relayRefusedStatus = 503;

function activeProject(
  connection: Connection | undefined,
  surface: ShellSeams,
): SteadProjectContext | undefined {
  const project = connection?.identity();
  if (connection === undefined || project === undefined) return undefined;
  const focused = surface.currentIdeSession?.();
  const selected = focused === undefined ? undefined : connection.store.summary(focused);
  return {
    workspace: project.identity,
    label: project.name ?? project.anchor.root,
    ...(selected !== undefined && {
      ideSession: { workspace: project.identity, session: selected.id },
    }),
    store: connection.store,
    shell: surface,
    session: (reference) => {
      if (reference.workspace !== project.identity) return undefined;
      const row = connection.store.summary(reference.session);
      if (row === undefined) return undefined;
      const status =
        (row.waiting?.asks ?? 0) > 0 ? "Waiting for approval" : row.working ? "Working" : "Ready";
      return { label: sessionName(row, connection.store.projection(reference.session)), status };
    },
  };
}

function creatureProjects(client: ConsoleClient): CreatureProjectsPort {
  return {
    list: async (slug) => (await client.listCreatureProjects(slug)).projects,
    bind: async (slug, workspace) => {
      await client.bindCreatureProject(slug, workspace);
    },
    unbind: async (slug, workspace) => {
      await client.unbindCreatureProject(slug, workspace);
    },
    start: async (slug, workspace, draft) =>
      (await client.startCreatureProjectThread(slug, workspace, draft)).session,
    discuss: async (slug, workspace, draft) =>
      (await client.discussCreatureProjectSession(slug, workspace, draft)).session,
  };
}

function serverLabel(opened: OpenedWorkspace): string {
  return opened.attached ? `attached · ${opened.serverLabel}` : opened.serverLabel;
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function localStorageOrNone(): Storage | undefined {
  try {
    return typeof localStorage === "object" ? localStorage : undefined;
  } catch {
    return undefined;
  }
}
