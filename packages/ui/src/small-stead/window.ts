import { shareDelegatedEvents } from "../surfaces/runtime/delegation.ts";
import { mirrorDocument } from "../surfaces/runtime/mirror.ts";
import { type Realm, settleRealms } from "../surfaces/runtime/realm.ts";
import { smallSteadFrame, smallSteadPageUrl } from "./port.ts";

export interface PanelWindow {
  readonly realm: Realm;
  readonly body: HTMLElement;
  close(): void;
}

// The panel's window, opened by the console's page so the panel is drawn from the town's own state.
// Its document wears the console's styles and theme; keys pressed in it stay its own, since the
// console's keymap is never let into it.
export async function openPanelWindow(
  open: (url: string, frame: string) => Window | null = (url, frame) => window.open(url, frame),
): Promise<PanelWindow | undefined> {
  const opened = open(smallSteadPageUrl, smallSteadFrame);
  if (opened === null) return undefined;
  const realm = opened as Realm;
  const mirror = mirrorDocument(document, realm.document);
  const stopSharing = shareDelegatedEvents(realm.document);
  const close = (): void => {
    mirror.dispose();
    stopSharing();
    if (!realm.closed) realm.close();
  };
  try {
    await mirror.settled;
  } catch {
    close();
    return undefined;
  }
  realm.document.title = document.title;
  settleRealms();
  return { realm, body: realm.document.body, close };
}
