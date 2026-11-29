import type { Notice } from "@keywork-app/protocol";
import { createEffect } from "solid-js";
import type { NeedsYouQueue } from "../shell/needs-you-queue.ts";
import type { KeeperNotifications, Ring } from "../shell/notifications.ts";
import type { HostNotice, HostPort, NeedsYouTrigger } from "./port.ts";

export function reportNeedsYou(
  queue: Pick<NeedsYouQueue, "count">,
  notifications: Pick<KeeperNotifications, "onRing">,
  host: Pick<HostPort, "setNeedsYou" | "notify">,
): () => void {
  let reported = 0;
  createEffect(() => {
    const count = queue.count();
    if (count === reported) return;
    reported = count;
    void host.setNeedsYou(count);
  });

  const stopRings = notifications.onRing((ring) => {
    void host.notify(toastFor(ring));
  });

  return () => {
    stopRings();
    if (reported !== 0) void host.setNeedsYou(0);
    reported = 0;
  };
}

export const awayToastTitle = "While you were away";

export function toastFor(ring: Ring): HostNotice {
  if (ring.kind === "away") {
    return {
      title: awayToastTitle,
      body: waitedLine(ring.notices),
      trigger: { kind: "porch", workspace: ring.workspace },
    };
  }
  return {
    title: ring.notice.title,
    body: "",
    trigger: triggerOf(ring.workspace, ring.notice),
  };
}

export function waitedLine(notices: readonly Notice[]): string {
  const [first, ...rest] = notices;
  if (first === undefined) return "";
  return rest.length === 0 ? first.title : `${first.title} · and ${rest.length} more`;
}

function triggerOf(workspace: string, notice: Notice): NeedsYouTrigger {
  const { about } = notice;
  switch (about.kind) {
    case "ask":
      return { kind: "ask", workspace, sessionId: notice.session ?? "", callId: about.callId };
    case "inbox":
      return { kind: "memory-inbox", workspace, pending: about.pending };
    case "question":
      return { kind: "porch", workspace };
    case "chore":
    case "run":
      return {
        kind: "chore",
        workspace,
        creature: notice.creature ?? "",
        routineId: about.routineId,
      };
  }
}
