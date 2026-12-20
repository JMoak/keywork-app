import type { PanelMenuAsk } from "./channels.ts";
import type { PanelMenuItem } from "./window.ts";

// The panel's menu, as the companion's is: a native menu at the pointer, on a right press or the
// corner mark held. Each item has its key as well, in the panel or the console.
export function panelMenu(ask: PanelMenuAsk, preview?: boolean): PanelMenuItem[] {
  return [
    { label: "Bring the stead forward", action: "forward", enabled: true },
    { label: "Turn into the companion", action: "companion", enabled: ask.companion },
    { label: ask.large ? "Smaller" : "Larger", action: "size", enabled: true },
    ...(preview === undefined
      ? []
      : [
          {
            label: preview ? "Close the feed window" : "Show the feed window (preview)",
            action: "preview" as const,
            enabled: true,
          },
        ]),
    { label: "Turn the small panel off", action: "off", enabled: true, separatedAbove: true },
  ];
}
