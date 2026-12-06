import { type ShortcutPort, shortcutVerdict } from "../companion/shortcut.ts";

export interface SharedKeySeams {
  chord(): string | null;
  heard(): void;
  // The panel standing in the companion's place takes the key it would have had: true once taken.
  takenByThePanel(): boolean;
  log(line: string): void;
}

export interface SharedKey {
  readonly forTheCompanion: ShortcutPort;
  review(): void;
  dispose(): void;
}

// The companion's global key, shared with the small stead. The companion registers it only while
// it is on; whenever it does not hold the key, the small stead does, so the key reaches the panel
// that is on by default. The companion takes it over whenever it asks, and while the panel stands
// in its place the panel hears it first.
export function sharedKey(port: ShortcutPort, seams: SharedKeySeams): SharedKey {
  let companions: string | undefined;
  let panels: string | undefined;

  const wanted = (): string | undefined => {
    if (companions !== undefined) return undefined;
    const chord = seams.chord();
    const verdict = chord === null ? undefined : shortcutVerdict(chord);
    return verdict?.ok === true ? verdict.accelerator : undefined;
  };

  const letGoOfIt = (): void => {
    if (panels !== undefined) port.unregister(panels);
    panels = undefined;
  };

  const review = (): void => {
    const want = wanted();
    if (want === panels) return;
    letGoOfIt();
    if (want === undefined) return;
    if (port.register(want, seams.heard)) panels = want;
    else seams.log(`the panel's key: ${want} is held by another app`);
  };

  return {
    forTheCompanion: {
      register: (accelerator, handler) => {
        if (panels === accelerator) letGoOfIt();
        const registered = port.register(accelerator, () => {
          if (!seams.takenByThePanel()) handler();
        });
        if (registered) companions = accelerator;
        else review();
        return registered;
      },
      unregister: (accelerator) => {
        port.unregister(accelerator);
        if (companions === accelerator) companions = undefined;
        review();
      },
    },
    review,
    dispose: letGoOfIt,
  };
}
