import { createEffect, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { KeyAct } from "../../../chrome/key-act.tsx";
import type { Rect } from "../../../layout/index.ts";
import "./porch-cards.css";
import type { StageSize } from "./block-world.tsx";
import { followSeenSpan, type SeenSpan, wholeOnStage } from "./card-seat.ts";
import { type Delivery, shownLine } from "./deliveries.ts";
import { dayWord } from "./site-card.tsx";

export interface StoreCardProps {
  readonly deliveries: readonly Delivery[];
  readonly older: number;
  readonly store: Rect | undefined;
  readonly stage: StageSize;
  readonly now: number;
  nameOf(creature: string | undefined): string;
  whereOf(delivery: Delivery): string | undefined;
  open(delivery: Delivery): void;
  // A delivery whose files are inside a sealed workshop, not on this computer: each opens there.
  inWorkshop?(delivery: Delivery): boolean;
  openFile?(delivery: Delivery, file: string): void;
  close(): void;
}

export const storeCardWidthPx = 380;

export const storeWords = {
  heading: "Delivered",
  unopened: "not opened yet",
  done: "done",
  nothingYet: "Nothing delivered yet.",
} as const;

export const filesNamedInFull = 3;

export const inWorkshopTitle = "inside its sealed workshop · each opens there";

export function filesNamed(files: readonly string[]): string | undefined {
  const names = files.map(shortPath);
  if (names.length === 0) return undefined;
  if (names.length <= filesNamedInFull) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

export function olderLine(older: number): string {
  return `and ${older} older`;
}

export function StoreCard(props: StoreCardProps) {
  let card: HTMLElement | undefined;
  let shelf: HTMLUListElement | undefined;
  const [wanted, setWanted] = createSignal(0);
  const [seen, setSeen] = createSignal<SeenSpan>();
  const rows = (): HTMLElement[] => [
    ...(shelf?.querySelectorAll<HTMLElement>("button.kw-stead-away-what") ?? []),
  ];
  const stepTo = (row: HTMLElement | undefined): void => {
    row?.focus({ preventScroll: true });
    row?.closest(".kw-stead-store-work")?.scrollIntoView?.({ block: "nearest" });
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    event.stopPropagation();
    const step = steps.get(event.key);
    if (event.key === "Escape") props.close();
    else if (step !== undefined) {
      const all = rows();
      stepTo(step(all, all.indexOf(event.target as HTMLElement)));
    } else return;
    event.preventDefault();
  };
  onMount(() => (rows()[0] ?? card)?.focus({ preventScroll: true }));
  onMount(() => {
    if (card !== undefined) onCleanup(followSeenSpan(card, setSeen));
  });
  createEffect(
    on([() => props.deliveries, () => props.older, () => props.stage.width], () => {
      if (card === undefined || shelf === undefined) return;
      setWanted(card.offsetHeight - shelf.clientHeight + shelf.scrollHeight);
    }),
  );

  return (
    <aside
      class="kw-stead-porch-card kw-stead-store"
      ref={card}
      tabIndex={-1}
      aria-label={storeWords.heading}
      data-keys-owned
      data-native-activation
      style={wholeOnStage(props.store, props.stage, storeCardWidthPx, wanted(), seen())}
      onKeyDown={onKeyDown}
      onClick={(event) => event.stopPropagation()}
    >
      <strong class="kw-stead-away-heading">{storeWords.heading}</strong>
      <ul class="kw-stead-away-waited kw-stead-store-shelf" ref={shelf}>
        <For each={props.deliveries}>
          {(delivery) => (
            <li>
              <span class="kw-stead-away-who">{props.nameOf(delivery.creature)}</span>
              <span class="kw-stead-store-work">
                <button
                  type="button"
                  class="kw-stead-away-what"
                  onClick={() => props.open(delivery)}
                >
                  {shownLine(delivery)}
                </button>
                <Show
                  when={props.inWorkshop?.(delivery) === true ? props.openFile : undefined}
                  fallback={
                    <Show when={filesNamed(delivery.files)}>
                      {(named) => (
                        <span class="kw-stead-store-files" title={delivery.files.join("\n")}>
                          {named()}
                        </span>
                      )}
                    </Show>
                  }
                >
                  {(openFile) => (
                    <span class="kw-stead-store-files" title={inWorkshopTitle}>
                      <For each={delivery.files.slice(0, filesNamedInFull)}>
                        {(file) => (
                          <button
                            type="button"
                            class="kw-stead-store-file"
                            onClick={() => openFile()(delivery, file)}
                          >
                            {shortPath(file)}
                          </button>
                        )}
                      </For>
                      <Show when={delivery.files.length > filesNamedInFull}>
                        {` and ${delivery.files.length - filesNamedInFull} more`}
                      </Show>
                    </span>
                  )}
                </Show>
                <Show when={askedFor(delivery)}>
                  {(asked) => <span class="kw-stead-store-asked">{asked()}</span>}
                </Show>
                <span class="kw-stead-store-facts">
                  {factsOf(delivery, props.whereOf(delivery), props.now)}
                </span>
              </span>
            </li>
          )}
        </For>
      </ul>
      <Show when={props.older > 0}>
        <p class="kw-stead-away-folded">{olderLine(props.older)}</p>
      </Show>
      <p class="kw-stead-away-acts">
        <KeyAct label={storeWords.done} chord="esc" onPress={props.close} />
      </p>
    </aside>
  );
}

// What it was asked, when the delivery names it and its line does not already say it.
export function askedFor(delivery: Delivery): string | undefined {
  const asked = delivery.request;
  return asked === null || asked === shownLine(delivery) ? undefined : `asked: ${asked}`;
}

export function factsOf(delivery: Delivery, where: string | undefined, now: number): string {
  return [
    where,
    delivery.opened ? undefined : storeWords.unopened,
    dayWord(Date.parse(delivery.at), now),
  ]
    .filter((part) => part !== undefined)
    .join(" · ");
}

type Step = (rows: readonly HTMLElement[], at: number) => HTMLElement | undefined;

const next: Step = (rows, at) => rows[Math.min(rows.length - 1, at + 1)];
const previous: Step = (rows, at) => rows[Math.max(0, at - 1)];

const steps: ReadonlyMap<string, Step> = new Map([
  ["ArrowDown", next],
  ["j", next],
  ["ArrowUp", previous],
  ["k", previous],
  ["Home", (rows) => rows[0]],
  ["End", (rows) => rows.at(-1)],
]);

function shortPath(path: string): string {
  const parts = path.split(/[\\/]/).filter((part) => part !== "");
  return parts.length <= 2 ? parts.join("/") : `…/${parts.slice(-2).join("/")}`;
}
