import { createSignal, onCleanup, Show } from "solid-js";
import type { HostPort, MainFault } from "../host/port.ts";
import type { CommandSpec } from "../palette/commands.ts";
import { clockWord } from "./clock-word.ts";
import "./app-fault.css";
import "./key-act.css";

export type FaultHost = Pick<
  HostPort,
  "onMainFault" | "standingMainFault" | "putMainFaultAway" | "writeClipboard"
>;

export interface AppFault {
  standing(): MainFault | undefined;
  detailShown(): boolean;
  toggleDetail(): void;
  copy(): void;
  putAway(): void;
}

const rendererFaults = new Set<(message: string) => void>();

export function reportRendererFault(cause: unknown): void {
  const message = cause instanceof Error ? cause.message : String(cause);
  for (const report of rendererFaults) report(message);
}

export function createAppFault(host: FaultHost): AppFault {
  const [standing, setStanding] = createSignal<MainFault>();
  const [detailShown, setDetailShown] = createSignal(false);
  const report = (message: string) =>
    setStanding((prior) => ({
      at: new Date().toISOString(),
      message,
      logPath: "",
      count: (prior?.count ?? 0) + 1,
    }));
  rendererFaults.add(report);
  onCleanup(() => rendererFaults.delete(report));
  onCleanup(host.onMainFault?.(setStanding) ?? (() => {}));
  host.standingMainFault?.().then(
    (fault) => setStanding((newer) => newer ?? fault),
    () => undefined,
  );
  return {
    standing,
    detailShown,
    toggleDetail: () => setDetailShown((shown) => !shown),
    copy: () => {
      const fault = standing();
      if (fault !== undefined) void host.writeClipboard(faultDetail(fault)).catch(() => undefined);
    },
    putAway: () => {
      setStanding(undefined);
      setDetailShown(false);
      void host.putMainFaultAway?.().catch(() => undefined);
    },
  };
}

export function faultLine(fault: Pick<MainFault, "count">): string {
  const hit = fault.count > 1 ? `${fault.count} errors` : "an error";
  return `the app hit ${hit} and kept running`;
}

export function faultWhere(
  fault: Pick<MainFault, "at" | "logPath">,
  offsetMinutes: number,
): string {
  const when = clockWord(Date.parse(fault.at), offsetMinutes);
  return fault.logPath === "" ? when : `${when} · written to ${fault.logPath}`;
}

export function faultDetail(fault: MainFault): string {
  return [fault.message, fault.at, fault.logPath].filter((part) => part !== "").join("\n");
}

export const faultWords = {
  show: "show",
  hide: "hide",
  copy: "copy",
  putAway: "put away",
} as const;

export function faultCommands(fault: AppFault): CommandSpec[] {
  if (fault.standing() === undefined) return [];
  return [
    {
      name: "app-error",
      description: fault.detailShown() ? "hide the app's error" : "show the error the app hit",
      run: () => fault.toggleDetail(),
    },
    {
      name: "put-app-error-away",
      description: "put the app's error away",
      run: () => fault.putAway(),
    },
  ];
}

export function AppFaultCard(props: { fault: AppFault; pinned?: boolean | undefined }) {
  let keysWereIn: EventTarget | null = null;
  const noteWhereTheKeysWere = (event: FocusEvent & { currentTarget: HTMLElement }): void => {
    const from = event.relatedTarget;
    if (!(from instanceof Node && event.currentTarget.contains(from))) keysWereIn = from;
  };
  const putAway = (): void => {
    props.fault.putAway();
    if (props.pinned === true && keysWereIn instanceof HTMLElement && keysWereIn.isConnected) {
      keysWereIn.focus({ preventScroll: true });
    }
  };
  return (
    <Show when={props.fault.standing()}>
      {(fault) => (
        <aside
          class="kw-app-fault"
          aria-label={faultLine(fault())}
          data-pinned={props.pinned === true ? "" : undefined}
          data-native-activation
          onFocusIn={noteWhereTheKeysWere}
        >
          <p class="kw-app-fault-line" role="status">
            <span class="kw-app-fault-said">{faultLine(fault())}</span>
            <button
              type="button"
              class="kw-quiet-button kw-app-fault-act"
              aria-expanded={props.fault.detailShown()}
              onClick={() => props.fault.toggleDetail()}
            >
              {props.fault.detailShown() ? faultWords.hide : faultWords.show}
            </button>
            <button type="button" class="kw-quiet-button kw-app-fault-act" onClick={putAway}>
              {faultWords.putAway}
            </button>
          </p>
          <Show when={props.fault.detailShown()}>
            <p class="kw-app-fault-detail">{fault().message}</p>
            <p class="kw-app-fault-where">
              <span>{faultWhere(fault(), -new Date().getTimezoneOffset())}</span>
              <button
                type="button"
                class="kw-quiet-button kw-app-fault-act"
                onClick={() => props.fault.copy()}
              >
                {faultWords.copy}
              </button>
            </p>
          </Show>
        </aside>
      )}
    </Show>
  );
}
