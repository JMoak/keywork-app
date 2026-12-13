import type { FeedItem } from "@keywork-app/protocol";
import { type Accessor, createMemo, createSignal } from "solid-js";
import { nativeTownFrame } from "./native-town.ts";
import type { PanelTownProps } from "./town.ts";

interface TownSeams {
  readonly town: Accessor<PanelTownProps> | undefined;
  readonly live: Accessor<readonly FeedItem[]>;
  readonly portrait: Parameters<typeof nativeTownFrame>[2];
  readonly colors: Accessor<Parameters<typeof nativeTownFrame>[3]>;
  readonly commands: Accessor<boolean>;
  choose(slug: string, item?: FeedItem): void;
}

export function createTownPreview(seams: TownSeams) {
  const [view, setView] = createSignal<{ page: number; slug?: string }>();
  const [quarter, setQuarter] = createSignal(0);
  const frame = createMemo(() => {
    const shown = view();
    if (!shown || !seams.town) return;
    return nativeTownFrame(
      seams.town(),
      seams.live(),
      seams.portrait,
      seams.colors(),
      shown.page,
      shown.slug,
      seams.commands(),
      quarter(),
    );
  });
  const close = () => setView(undefined);
  const reset = () => {
    close();
    setQuarter(0);
  };
  const act = (token: number) => {
    const page = frame();
    if (!page) return;
    if (token === 17) return void close();
    if (token === 4 || token === 5) {
      const next = page.page + (token === 4 ? -1 : 1);
      if (next >= 0 && next < page.pages) setView({ page: next });
      return;
    }
    if (token === 22 || token === 23) {
      setQuarter((q) => (q + (token === 22 ? 3 : 1)) % 4);
      return;
    }
    const item = page.activityPicks.get(token);
    if (item?.creature) return seams.choose(item.creature, item);
    const slug = page.picks.get(token);
    if (slug) seams.choose(slug);
  };
  const handle = (event: KeyboardEvent) => {
    const page = frame();
    if (!page || event.ctrlKey || event.metaKey) return false;
    const key = event.key;
    const picks = [...page.picks.values()];
    const at = Math.max(0, picks.indexOf(view()?.slug ?? ""));
    if (key === "Escape" || key === "Backspace" || key === "F6") close();
    else if (key === "PageUp") act(4);
    else if (key === "PageDown") act(5);
    else if (key === "[") act(22);
    else if (key === "]") act(23);
    else if (!event.repeat && !event.shiftKey && /^[1-3]$/.test(key)) act(24 + Number(key));
    else if (key === "Enter" && !event.repeat && picks[at]) seams.choose(picks[at]);
    else if (picks.length) {
      const step: Record<string, number> = {
        ArrowDown: 1,
        ArrowRight: 1,
        j: 1,
        ArrowUp: -1,
        ArrowLeft: -1,
        k: -1,
        Tab: event.shiftKey ? -1 : 1,
      };
      const by = step[key];
      if (by) {
        const slug = picks[(at + by + picks.length) % picks.length];
        if (slug) setView({ page: page.page, slug });
      }
    }
    return true;
  };
  return { frame, show: () => setView({ page: 0 }), close, reset, act, handle };
}
