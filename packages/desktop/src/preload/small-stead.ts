import type { IpcRenderer } from "electron";
import {
  type PanelMenuAction,
  type PreviewPress,
  type SmallSteadPlaced,
  type SmallSteadPort,
  smallSteadChannels,
} from "../main/small-stead/channels.ts";

export type SmallSteadIpc = Pick<IpcRenderer, "invoke" | "send" | "on" | "removeListener">;

export function smallSteadPort(ipc: SmallSteadIpc): SmallSteadPort {
  const subscribe =
    <Payload>(channel: string) =>
    (listener: (payload: Payload) => void): (() => void) => {
      const relay = (_event: unknown, payload: Payload): void => listener(payload);
      ipc.on(channel, relay);
      return () => ipc.removeListener(channel, relay);
    };
  const sendFrame = (channel: string) => (scene: string | null, revision?: number) =>
    ipc.send(channel, scene === null || revision === undefined ? scene : { scene, revision });
  return {
    stand: (stand) => ipc.invoke(smallSteadChannels.stand, stand) as Promise<SmallSteadPlaced>,
    drag: (delta) => ipc.send(smallSteadChannels.drag, delta),
    dragEnd: () => ipc.send(smallSteadChannels.dragEnd),
    forward: () => ipc.invoke(smallSteadChannels.forward) as Promise<void>,
    keyboard: (hold) => ipc.invoke(smallSteadChannels.keyboard, hold) as Promise<SmallSteadPlaced>,
    onPlaced: subscribe<SmallSteadPlaced>(smallSteadChannels.placed),
    onKey: (listener) => subscribe<undefined>(smallSteadChannels.key)(() => listener()),
    previewFeed: sendFrame(smallSteadChannels.previewFeed),
    previewResult: sendFrame(smallSteadChannels.previewResult),
    onResultPress: subscribe<PreviewPress>(smallSteadChannels.resultPress),
    onPreviewPress: subscribe<PreviewPress>(smallSteadChannels.previewPress),
    openMenu: (ask) => ipc.send(smallSteadChannels.menu, ask),
    onMenu: subscribe<PanelMenuAction>(smallSteadChannels.menuChose),
  };
}
