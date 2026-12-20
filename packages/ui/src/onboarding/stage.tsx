import "./onboarding.css";
import { temperamentWords } from "@keywork-app/client";
import {
  createEffect,
  createSignal,
  createUniqueId,
  For,
  on,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { KeyAct } from "../chrome/key-act.tsx";
import { WaitedSeconds } from "../page/opening-note.tsx";
import { keepInView } from "../panes/overview/rows.tsx";
import { loadSkin } from "../panes/stead/habitat-render.ts";
import { paletteSourceOf, watchTheme } from "../panes/stead/painter.ts";
import { raiseStageWords } from "../panes/workshop/copy.ts";
import { useKeyboardScope } from "../shell/keyboard-claim.ts";
import type { OnboardingController } from "./controller.ts";
import {
  anotherName,
  chooseActs,
  closeActs,
  coatName,
  coatsName,
  connectActs,
  conversationActs,
  detailsLabel,
  eggActs,
  eggName,
  lookLine,
  meetActs,
  moreModelsLine,
  nameField,
  narrowModelsField,
  nextLook,
  noModelMatches,
  notNowAct,
  previousLook,
  retryActs,
  type StageAct,
  stageName,
  wakingLine,
} from "./copy.ts";
import { nameLimit } from "./names.ts";
import {
  coats,
  type Made,
  type ModelsToChoose,
  type Onboarding,
  type Phase,
  type Verb,
} from "./onboarding.ts";
import { StageCanvas, type StageMeasures } from "./stage-canvas.tsx";

export interface HatchStageProps {
  readonly onboarding: Onboarding;
  readonly controller?: OnboardingController | undefined;
  readonly random?: (() => number) | undefined;
}

export function HatchStage(props: HatchStageProps) {
  const keyboard = useKeyboardScope();
  const keysId = createUniqueId();
  const coatsId = createUniqueId();
  let root: HTMLElement | undefined;
  let egg: HTMLButtonElement | undefined;
  let field: HTMLInputElement | undefined;
  const [measures, setMeasures] = createSignal<StageMeasures>();
  const [colours, setColours] = createSignal<readonly string[]>([]);
  const [nameEdited, setNameEdited] = createSignal(false);
  const phase = (): Phase => props.onboarding.phase();
  const kind = (): Phase["kind"] => phase().kind;
  const editing = () => kind() === "meet" && nameEdited();
  const hatchling = () => props.onboarding.hatchling();
  const trouble = () => props.onboarding.trouble()?.line;
  const detail = () => props.onboarding.trouble()?.detail ?? made()?.detail;
  const made = (): Made | undefined => madeIn(phase());
  const named = (): boolean => kind() === "meet" || kind() === "making";
  const who = (): string => whoLine(hatchling()?.skin);
  const colour = (coat: number) => colours()[coat - 1];
  const said = (): string =>
    saidIn(phase(), trouble(), who(), colour(props.onboarding.coat() ?? 0));
  const raisingNow = (): string | undefined => raisingIn(phase());

  const act = (verb: Verb): boolean => {
    const taken = props.onboarding.act(verb);
    if (taken && verb === "another") selectName();
    return taken;
  };
  const selectName = (): void => {
    field?.focus({ preventScroll: true });
    field?.select();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
    if (editing() && event.target instanceof HTMLButtonElement) {
      if (event.key === "Tab" && !event.shiftKey && !detail()) {
        event.preventDefault();
        field?.focus();
      }
      return;
    }
    const summary = root?.querySelector("summary");
    if (summary && event.target === summary && (event.key === "Enter" || event.key === space))
      return;
    if (
      summary &&
      event.key === "Tab" &&
      (event.shiftKey || kind() !== "meet" || event.target === summary)
    ) {
      event.preventDefault();
      if (event.target === summary)
        (root?.querySelector<HTMLElement>("input, .kw-hatch-egg") ?? root)?.focus();
      else summary.focus();
      return;
    }
    if (editing() && event.target === field && event.key !== "Enter") return;
    const verb = verbOf(event);
    if (verb === undefined) return;
    if (act(verb) || event.key === "Tab") event.preventDefault();
  };
  const keepFocus = (event: MouseEvent): void => {
    if (!(event.target instanceof Element && event.target.closest("input, details"))) {
      event.preventDefault();
    }
  };
  const measure = (next: StageMeasures): void => {
    const held = measures();
    if (held === undefined || !sameMeasures(held, next)) setMeasures(next);
  };

  createEffect(
    on(kind, (current) => {
      if (current === "meet") selectName();
      else if (current === "egg" && egg !== undefined) egg.focus({ preventScroll: true });
      else if (current !== "making") root?.focus({ preventScroll: true });
    }),
  );
  createEffect(() => {
    const held = root;
    if (kind() !== "meet" || held === undefined) return;
    const read = () => {
      const source = paletteSourceOf(held);
      setColours(coats().map((coat) => coatName(source.read(`--kw-ramp-${coat}`))));
    };
    read();
    onCleanup(watchTheme(read, held));
  });
  onMount(() => {
    if (root === undefined) return;
    if (props.controller !== undefined) onCleanup(props.controller.bindCard(root));
    if (keyboard !== undefined) onCleanup(keyboard.claim(root));
    void props.onboarding.begin();
  });

  return (
    <section
      class="kw-hatch"
      aria-label={stageName}
      aria-busy={kind() === "making"}
      tabIndex={-1}
      ref={root}
      data-keys-owned={editing() ? "" : undefined}
      data-phase={kind()}
      style={measureStyle(measures())}
      onKeyDown={onKeyDown}
      onMouseDown={keepFocus}
    >
      <StageCanvas
        phase={phase()}
        coat={props.onboarding.coat()}
        skin={hatchling()?.skin}
        label={kind() === "egg" || kind() === "hatching" ? eggName : who()}
        random={props.random}
        onMeasure={measure}
      />
      <p class="kw-hatch-said" role="status">
        {said()}
      </p>
      <Show when={kind() === "egg"}>
        <button
          type="button"
          class="kw-hatch-egg"
          aria-label={eggName}
          aria-describedby={keysId}
          ref={egg}
          onClick={() => act("accept")}
        />
      </Show>
      <Show when={kind() === "meet"}>
        <button
          type="button"
          class="kw-hatch-turn"
          data-side="before"
          aria-label={previousLook}
          tabIndex={-1}
          onClick={() => act("previous")}
        >
          ‹
        </button>
        <button
          type="button"
          class="kw-hatch-turn"
          data-side="after"
          aria-label={nextLook}
          tabIndex={-1}
          onClick={() => act("next")}
        >
          ›
        </button>
      </Show>
      <div
        class="kw-hatch-words"
        data-choosing={props.onboarding.choosing() === undefined ? undefined : ""}
      >
        <Show when={named()}>
          <div class="kw-hatch-name" data-shaken={shakenAs(props.onboarding.shakes())}>
            <Show when={hatchling()}>
              {(hatched) => (
                <span class="kw-hatch-temperament">{temperamentWords[hatched().temperament]}</span>
              )}
            </Show>
            <input
              class="kw-hatch-name-field"
              aria-label={nameField}
              aria-describedby={keysId}
              ref={field}
              value={hatchling()?.name ?? ""}
              maxLength={nameLimit}
              readOnly={kind() === "making"}
              spellcheck={false}
              autocomplete="off"
              style={{ width: `${fieldWidth(hatchling()?.name ?? "")}ch` }}
              onInput={(event) => {
                setNameEdited(true);
                props.onboarding.rename(event.currentTarget.value);
              }}
            />
            <Show when={kind() === "meet"}>
              <button
                type="button"
                class="kw-hatch-reroll"
                aria-label={anotherName}
                tabIndex={-1}
                onClick={() => act("another")}
              >
                ↻
              </button>
            </Show>
          </div>
          <p
            class="kw-hatch-line"
            data-tone={
              trouble() === undefined
                ? raisingNow() === undefined
                  ? undefined
                  : "raising"
                : "error"
            }
          >
            {trouble() ?? raisingNow() ?? who()}
            <Show when={kind() === "making"}>
              <WaitedSeconds />
            </Show>
          </p>
        </Show>
        <Show when={kind() === "meet"}>
          <fieldset class="kw-hatch-coats" aria-label={coatsName}>
            <For each={coats()}>
              {(coat) => (
                <input
                  type="radio"
                  class="kw-hatch-coat"
                  name={coatsId}
                  checked={hatchling()?.coat === coat}
                  aria-label={colour(coat)}
                  tabIndex={-1}
                  style={{ "--kw-hatch-coat": `var(--kw-ramp-${coat})` }}
                  onChange={() => props.onboarding.wear(coat)}
                />
              )}
            </For>
          </fieldset>
        </Show>
        <Show when={made()}>
          {(kept) => (
            <>
              <p class="kw-hatch-name">{kept().name}</p>
              <For each={kept().lines}>
                {(line, index) => (
                  <p class="kw-hatch-line" data-tone={index() === 0 ? "made" : "quiet"}>
                    {line}
                  </p>
                )}
              </For>
              <Show when={trouble()}>
                {(reason) => (
                  <p class="kw-hatch-line" data-tone="error">
                    {reason()}
                  </p>
                )}
              </Show>
            </>
          )}
        </Show>
        <Show when={props.onboarding.choosing()}>
          {(choice) => (
            <ModelChoice
              choice={choice()}
              onNarrow={(text) => props.onboarding.narrow(text)}
              onPick={(model) => props.onboarding.pick(model)}
            />
          )}
        </Show>
        <Show when={kind() === "egg" && trouble()}>
          {(reason) => (
            <p class="kw-hatch-line" data-tone="error">
              {reason()}
            </p>
          )}
        </Show>
        <p class="kw-hatch-keys" id={keysId}>
          <StageActs
            acts={editing() && !detail() ? editingActs : actsIn(phase(), trouble(), detail())}
            editing={editing()}
            onAct={act}
          />
        </p>
        <Show when={kind() === "meet" && !detail()}>
          <p class="kw-hatch-keys" data-aside="">
            <StageActs acts={[notNowAct]} editing={editing()} onAct={act} />
          </p>
        </Show>
        <Show when={detail()} keyed>
          {(text) => (
            <details class="kw-hatch-details">
              <summary>{detailsLabel}</summary>
              {text}
            </details>
          )}
        </Show>
      </div>
    </section>
  );
}

const keyVerbs: Readonly<Record<string, Verb>> = {
  Enter: "accept",
  Escape: "leave",
  ArrowLeft: "previous",
  ArrowRight: "next",
  ArrowUp: "up",
  ArrowDown: "down",
  Tab: "another",
};

const space = " ";
const narrowestField = 3;

function verbOf(event: KeyboardEvent): Verb | undefined {
  const typing = event.target instanceof HTMLInputElement;
  return event.key === space && !typing ? "accept" : keyVerbs[event.key];
}

function madeIn(phase: Phase): Made | undefined {
  return phase.kind === "made" ? phase.made : undefined;
}

function whoLine(skin: string | undefined): string {
  if (skin === undefined) return "";
  const loaded = loadSkin(skin);
  return lookLine(skin, loaded.ok ? loaded.skin.displayName : skin);
}

function saidIn(
  phase: Phase,
  trouble: string | undefined,
  who: string,
  colour: string | undefined,
): string {
  switch (phase.kind) {
    case "egg":
      return trouble ?? eggName;
    case "meet":
      return trouble ?? (colour === undefined ? who : `${who} · ${colour}`);
    case "made":
      return trouble ?? [phase.made.name, ...phase.made.lines].join(" · ");
    case "making":
      return raisingIn(phase) ?? "";
    default:
      return "";
  }
}

function raisingIn(phase: Phase): string | undefined {
  if (phase.kind !== "making" || phase.stage === undefined) return undefined;
  return phase.stage === "waking" ? wakingLine : raiseStageWords[phase.stage];
}

function actsIn(
  phase: Phase,
  trouble: string | undefined,
  detail: string | undefined,
): readonly StageAct[] {
  switch (phase.kind) {
    case "egg":
      return trouble === undefined ? eggActs : retryActs;
    case "meet":
      return detail ? retryActs : meetActs;
    case "made":
      return madeActs[phase.made.next.kind];
    case "hatching":
      return [notNowAct];
    default:
      return [];
  }
}

const madeActs = {
  conversation: conversationActs,
  connect: connectActs,
  choose: chooseActs,
  nothing: closeActs,
} as const;

const editingActs = meetActs.filter((act) => act.keys[0]?.verb === "accept");

function ModelsField(props: { typed: string; onNarrow(text: string): void }) {
  let field: HTMLInputElement | undefined;
  onMount(() => field?.focus({ preventScroll: true }));
  return (
    <input
      class="kw-hatch-models-field"
      aria-label={narrowModelsField}
      placeholder={narrowModelsField}
      value={props.typed}
      spellcheck={false}
      autocomplete="off"
      ref={field}
      onInput={(event) => props.onNarrow(event.currentTarget.value)}
    />
  );
}

function ModelChoice(props: {
  choice: ModelsToChoose;
  onNarrow(text: string): void;
  onPick(model: string): void;
}) {
  return (
    <div class="kw-hatch-models">
      <Show when={props.choice.narrows}>
        <ModelsField typed={props.choice.typed} onNarrow={props.onNarrow} />
      </Show>
      <Show when={props.choice.typed !== "" && props.choice.shown.rows.length === 0}>
        <p class="kw-hatch-models-more" role="status">
          {noModelMatches(props.choice.typed)}
        </p>
      </Show>
      <For each={props.choice.shown.rows}>
        {(model) => (
          <button
            type="button"
            class="kw-hatch-model"
            tabIndex={-1}
            aria-current={model === props.choice.picked ? "true" : undefined}
            ref={(row) => keepInView(row, () => model === props.choice.picked)}
            onClick={() => props.onPick(model)}
          >
            {model}
          </button>
        )}
      </For>
      <Show when={props.choice.shown.more > 0}>
        <p class="kw-hatch-models-more">{moreModelsLine(props.choice.shown.more)}</p>
      </Show>
    </div>
  );
}

interface StageActsProps {
  readonly acts: readonly StageAct[];
  readonly editing?: boolean;
  onAct(verb: Verb): void;
}

function StageActs(props: StageActsProps) {
  return (
    <For each={props.acts}>
      {(act, at) => (
        <>
          <Show when={at() > 0}> · </Show>
          <Show
            when={act.keys.length > 1 ? undefined : act.keys[0]}
            fallback={
              <>
                <For each={act.keys}>
                  {(held) => (
                    <>
                      <KeyAct
                        chord={held.key}
                        spoken={held.spoken}
                        offTheTabPath
                        onPress={() => props.onAct(held.verb)}
                      />{" "}
                    </>
                  )}
                </For>
                {act.words}
              </>
            }
          >
            {(held) => (
              <KeyAct
                chord={props.editing && held().verb === "leave" ? undefined : held().key}
                label={act.words}
                keyLeads
                offTheTabPath={!props.editing || held().verb !== "leave"}
                onPress={() => props.onAct(held().verb)}
              />
            )}
          </Show>
        </>
      )}
    </For>
  );
}

function shakenAs(shakes: number): "once" | "again" | undefined {
  if (shakes === 0) return undefined;
  return shakes % 2 === 1 ? "once" : "again";
}

function fieldWidth(name: string): number {
  return Math.max(narrowestField, [...name].length) + 1;
}

function sameMeasures(a: StageMeasures, b: StageMeasures): boolean {
  return a.floor === b.floor && a.figureTop === b.figureTop && a.figureWidth === b.figureWidth;
}

function measureStyle(measures: StageMeasures | undefined): Record<string, string> {
  if (measures === undefined) return {};
  return {
    "--kw-hatch-floor": `${measures.floor}px`,
    "--kw-hatch-figure-top": `${measures.figureTop}px`,
    "--kw-hatch-figure": `${measures.figureWidth}px`,
  };
}
