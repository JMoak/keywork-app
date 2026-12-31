import { observeSize } from "../surfaces/runtime/realm.ts";

export interface TailFollow {
  resume(): void;
  dispose(): void;
}

export const tailSlackPx = 48;

export function followTail(
  scroller: HTMLElement,
  content: HTMLElement,
  onFollowing: (following: boolean) => void = () => {},
): TailFollow {
  let following = true;
  const follow = (now: boolean): void => {
    if (now === following) return;
    following = now;
    onFollowing(now);
  };
  const atTail = (): boolean =>
    scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= tailSlackPx;
  const toTail = (): void => {
    scroller.scrollTop = scroller.scrollHeight;
  };
  const onScroll = (): void => follow(atTail());
  scroller.addEventListener("scroll", onScroll, { passive: true });
  // A shorter viewport can hide the last line without resizing the transcript.
  const followResize = (): void => {
    if (following) toTail();
  };
  const stopContent = observeSize(content, followResize);
  const stopViewport = observeSize(scroller, followResize);
  return {
    resume: () => {
      follow(true);
      toTail();
    },
    dispose: () => {
      scroller.removeEventListener("scroll", onScroll);
      stopContent();
      stopViewport();
    },
  };
}
