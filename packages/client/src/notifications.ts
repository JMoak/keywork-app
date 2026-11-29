import type {
  BusEnvelope,
  Digest,
  DigestPutAway,
  Notice,
  NotificationSettingsChange,
  NotificationState,
  ServedRefusal,
} from "@keywork-app/protocol";
import { type RanchRequest, servedRefusalOf } from "./ranch.ts";

export interface NotificationsClient {
  notifications(): Promise<NotificationState | ServedRefusal>;
  changeNotifications(
    change: NotificationSettingsChange,
  ): Promise<NotificationState | ServedRefusal>;
  putDigestAway(digestId: string): Promise<Digest | ServedRefusal>;
}

export const notificationOperations = {
  notifications: "readNotifications",
  changeNotifications: "changeNotifications",
  putDigestAway: "putDigestAway",
} as const satisfies Record<keyof NotificationsClient, string>;

export function notificationRoutes(request: RanchRequest): NotificationsClient {
  const stateOf = async (response: Response): Promise<NotificationState | ServedRefusal> =>
    (await servedRefusalOf(response)) ?? ((await response.json()) as NotificationState);
  return {
    notifications: async () => stateOf(await request("GET", "/notifications")),
    changeNotifications: async (change) =>
      stateOf(await request("PATCH", "/notifications", change)),
    putDigestAway: async (digestId) => {
      const response = await request(
        "POST",
        `/notifications/digests/${encodeURIComponent(digestId)}/seen`,
      );
      return (await servedRefusalOf(response)) ?? ((await response.json()) as DigestPutAway).digest;
    },
  };
}

export type NotificationChange =
  | { readonly kind: "notice"; readonly notice: Notice; readonly replay: boolean }
  | { readonly kind: "quiet"; readonly quiet: NotificationState["quiet"] }
  | { readonly kind: "digest"; readonly digest: Digest; readonly seen: boolean }
  | { readonly kind: "settings"; readonly settings: NotificationState["settings"] };

export function notificationChangeOf(envelope: BusEnvelope): NotificationChange | undefined {
  switch (envelope.type) {
    case "notifications.notice":
      return {
        kind: "notice",
        notice: envelope.payload.notice,
        replay: envelope.payload.replay === true,
      };
    case "notifications.quiet":
      return { kind: "quiet", quiet: envelope.payload.quiet };
    case "notifications.digest":
      return {
        kind: "digest",
        digest: envelope.payload.digest,
        seen: envelope.payload.change === "seen",
      };
    case "notifications.settings":
      return { kind: "settings", settings: envelope.payload.settings };
    default:
      return undefined;
  }
}

export function rings(notice: Pick<Notice, "tier" | "held">): boolean {
  return notice.tier === "interrupt" && !notice.held;
}
