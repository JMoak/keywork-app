// How something that went away is looked for again: soon at first, then less and less often.
const waitsMs = [300, 1_000, 2_000, 4_000, 8_000, 15_000];
/** What came back and stayed this long is looked for from the start when it goes away again. */
const steadyMs = 60_000;

export function looksAgain() {
  let looks = 0;
  let since = 0;
  return {
    /** It is there. */
    found() {
      since = Date.now();
    },
    /** How long to wait before the next look; nothing once there were enough of them. */
    wait() {
      if (since && Date.now() - since > steadyMs) looks = 0;
      since = 0;
      return waitsMs[looks++];
    },
    afresh() {
      looks = 0;
    },
  };
}
