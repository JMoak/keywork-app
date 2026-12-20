import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Match,
  onCleanup,
  onMount,
  type Ref,
  Show,
  Switch,
} from "solid-js";
import { KeyHint } from "../chrome/key-act.tsx";
import { chainEnd, chainMark } from "../keys/chain.ts";
import { chordsOfKey, formatChord } from "../keys/chord.ts";
import type { LiveKeys } from "../keys/live.ts";
import { definitionOf, type PaneKind, paneRegistry } from "../panes/index.ts";
import { type CommandRegistry, fuzzyMatches } from "./commands.ts";
import {
  argumentOf,
  completionOf,
  descriptionOf,
  hintOf,
  invocationOf,
  resolveSlash,
  type Suggestion,
  slashSuggestions,
} from "./slash.ts";
import "./palette.css";

export type PaletteMode = "go" | "commands";

export const paletteRowLimit = 10;
const modes = ["go", "commands"] as const;

export function paletteShortcut(
  event: KeyboardEvent,
  keys?: Pick<LiveKeys, "describeAll">,
): PaletteMode | undefined {
  if (!keys || !(event.ctrlKey || event.metaKey || event.altKey)) return undefined;
  const pressed = chordsOfKey(event).map(formatChord);
  return modes.find((name) =>
    keys.describeAll(`palette.${name}`).some((chord) => pressed.includes(chord)),
  );
}

export function paletteModeOf(query: string): PaletteMode {
  return query.startsWith("/") || query.startsWith(">") ? "commands" : "go";
}

export function searchTextOf(query: string): string {
  return paletteModeOf(query) === "commands" ? query.slice(1) : query;
}

export interface MatchRun {
  readonly text: string;
  readonly matched: boolean;
}

export function matchRuns(text: string, query: string): MatchRun[] {
  const hits = new Set(fuzzyMatches(query, text) ?? []);
  const runs: MatchRun[] = [];
  Array.from(text).forEach((character, index) => {
    const matched = hits.has(index);
    const last = runs.at(-1);
    if (last?.matched === matched) runs[runs.length - 1] = { text: last.text + character, matched };
    else runs.push({ text: character, matched });
  });
  return runs;
}

function commandText(registry: CommandRegistry, text: string, scope?: string): string {
  const { verb, rest } = invocationOf(text);
  if (rest === undefined || registry.find(verb, scope)?.argument !== undefined) return text;
  return text.trim().replace(/\s+/g, "-");
}

export function paletteRows(
  registry: CommandRegistry,
  query: string,
  scope?: string | undefined,
): Suggestion[] {
  const text = searchTextOf(query);
  if (paletteModeOf(query) === "commands") {
    const typed = commandText(registry, text, scope);
    const results = slashSuggestions({ registry, scope }, typed, Infinity);
    if (typed.length < 3 || invocationOf(typed).rest !== undefined) return results;
    const term = typed.toLowerCase();
    const direct = results.filter(({ command }) =>
      [command.name, command.label, ...(command.aliases ?? [])].some((name) =>
        name?.toLowerCase().replace(/\s+/g, "-").includes(term),
      ),
    );
    return direct.length > 0 ? direct : results;
  }
  return registry
    .search(text, scope)
    .filter((command) => command.jump === true)
    .map((command) => ({ kind: "command", command }));
}

export interface PaletteState {
  readonly query: string;
  readonly selected: string | undefined;
}

export interface PaletteProps {
  registry: CommandRegistry;
  scope?: string | undefined;
  initialQuery?: string | undefined;
  remembered?: PaletteState | undefined;
  keys?: Pick<LiveKeys, "describeAll"> | undefined;
  recall?: ((mode: PaletteMode) => PaletteState | undefined) | undefined;
  onRemember?: ((state: PaletteState) => void) | undefined;
  onDismiss: () => void;
}

export function Palette(props: PaletteProps) {
  const [query, setQuery] = createSignal(props.initialQuery ?? props.remembered?.query ?? "");
  const rows = createMemo(() => paletteRows(props.registry, query(), props.scope));
  const positionOf = (selected?: string): number =>
    selected === undefined
      ? 0
      : Math.max(
          0,
          rows().findIndex((row) => identityOf(row) === selected),
        );
  const [position, setIndex] = createSignal(positionOf(props.remembered?.selected));
  const index = () => Math.min(position(), Math.max(0, rows().length - 1));
  const [shown, setShown] = createSignal(paletteRowLimit * 2);
  const visible = createMemo(() => rows().slice(0, Math.max(shown(), index() + paletteRowLimit)));
  const listId = createUniqueId();
  const rowId = (at: number) => `${listId}-${at}`;
  let input: HTMLInputElement | undefined;
  let list: HTMLDivElement | undefined;
  const remember = (): void => {
    const selected = rows()[index()];
    props.onRemember?.({
      query: query(),
      selected: selected === undefined ? undefined : identityOf(selected),
    });
  };
  onCleanup(remember);
  const mode = () => paletteModeOf(query());
  const title = () => (mode() === "commands" ? "commands" : "go to");
  const listed = () => rows().length > 0;
  const typed = createMemo(() =>
    mode() === "commands"
      ? commandText(props.registry, searchTextOf(query()), props.scope)
      : searchTextOf(query()),
  );
  const needle = () => (mode() === "commands" ? invocationOf(typed()).verb : typed());
  const retype = (next: string): void => {
    setQuery(next);
    setIndex(0);
    setShown(paletteRowLimit * 2);
    if (list) list.scrollTop = 0;
  };
  const reveal = () => {
    list?.children[index()]?.scrollIntoView?.({ block: "nearest" });
  };
  const focusSearch = () => {
    input?.focus();
    input?.setSelectionRange(mode() === "commands" ? 1 : 0, input.value.length);
    reveal();
  };
  const switchMode = (next: PaletteMode) => {
    if (next !== mode()) {
      remember();
      const saved = props.recall?.(next);
      retype(saved?.query ?? (next === "commands" ? "/" : ""));
      setIndex(positionOf(saved?.selected));
    }
    focusSearch();
  };
  const shortcut = (name: PaletteMode) =>
    props.keys?.describeAll(`palette.${name}`).find((chord) => !chord.includes(" "));
  const move = (step: number) => {
    setIndex(Math.max(0, Math.min(index() + step, rows().length - 1)));
    reveal();
  };
  const fill = (text: string): void => {
    retype(`${query().slice(0, 1)}${text}`);
    input?.focus();
  };
  const choose = (row: number): void => {
    const chosen = rows()[row];
    setIndex(row);
    if (mode() === "go") {
      if (chosen === undefined) return;
      props.onDismiss();
      chosen.command.run();
      return;
    }
    const context = { registry: props.registry, scope: props.scope };
    const resolution = resolveSlash(context, typed(), chosen);
    if (resolution.kind === "complete") fill(resolution.text);
    else if (resolution.kind === "run") {
      props.onDismiss();
      resolution.command.run(resolution.argument);
    }
  };
  const complete = (): boolean => {
    const chosen = rows()[index()];
    if (chosen === undefined || mode() !== "commands") return false;
    const completion = completionOf(chosen);
    if (completion === typed()) return false;
    fill(completion);
    return true;
  };
  const onKeyDown = (event: KeyboardEvent & { currentTarget: HTMLDivElement }): void => {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      props.onDismiss();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "a" &&
        event.target === input &&
        mode() === "commands"
      ) {
        event.preventDefault();
        input?.setSelectionRange(1, input.value.length);
        return;
      }
      const next = paletteShortcut(event, props.keys);
      if (next !== undefined) {
        event.preventDefault();
        switchMode(next);
      }
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      if (event.target === input && !event.shiftKey && complete()) return;
      const stops = [...event.currentTarget.querySelectorAll<HTMLElement>("button, input")];
      const at = event.target instanceof HTMLElement ? stops.indexOf(event.target) : -1;
      stops[(at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
      return;
    }
    if (event.target !== input) return;
    const steps: Record<string, number> = {
      ArrowDown: 1,
      ArrowUp: -1,
      PageDown: paletteRowLimit,
      PageUp: -paletteRowLimit,
    };
    const step = steps[event.key];
    if (typeof step === "number") {
      event.preventDefault();
      move(step);
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(index());
    }
  };
  onMount(focusSearch);
  return (
    <div class="kw-overlay">
      <button
        type="button"
        class="kw-overlay-backdrop"
        aria-label="close"
        onClick={() => props.onDismiss()}
      />
      <div
        class="kw-palette"
        role="dialog"
        aria-label={title()}
        aria-modal="true"
        onKeyDown={onKeyDown}
      >
        <fieldset class="kw-palette-modes" aria-label="search in">
          <For each={modes}>
            {(name) => (
              <button
                type="button"
                class="kw-quiet-button"
                aria-pressed={mode() === name}
                onClick={() => switchMode(name)}
              >
                {name === "go" ? "go to" : "commands"}
                <Show when={shortcut(name)}>{(chord) => <KeyHint>{chord()}</KeyHint>}</Show>
              </button>
            )}
          </For>
          <Show when={searchTextOf(query()).length > 0}>
            <button
              class="kw-quiet-button kw-palette-clear"
              type="button"
              aria-label="clear search"
              onClick={() => {
                retype(mode() === "commands" ? "/" : "");
                focusSearch();
              }}
            >
              clear
            </button>
          </Show>
          <span class="kw-palette-count" role="status">
            {rows().length} {rows().length === 1 ? "result" : "results"}
          </span>
        </fieldset>
        <div class="kw-palette-ask">
          <input
            ref={input}
            class="kw-palette-input"
            aria-label="palette"
            role="combobox"
            aria-expanded={listed()}
            aria-autocomplete="list"
            aria-controls={listed() ? listId : undefined}
            aria-activedescendant={rows()[index()] === undefined ? undefined : rowId(index())}
            value={query()}
            placeholder={mode() === "go" ? "find a pane or creature" : "find a command"}
            onInput={(event) => retype(event.currentTarget.value)}
          />
          <EscapeKey label={`close ${title()}`} onPress={props.onDismiss} />
        </div>
        <Show
          when={listed()}
          fallback={<p class="kw-palette-empty">nothing matches · esc closes</p>}
        >
          <div
            class="kw-palette-rows"
            ref={list}
            onScroll={({ currentTarget }) => {
              const { scrollTop, scrollHeight, clientHeight } = currentTarget;
              if (scrollHeight - scrollTop < clientHeight * 2 && visible().length < rows().length)
                setShown(visible().length + paletteRowLimit * 2);
            }}
            role="listbox"
            id={listId}
            aria-label={mode() === "commands" ? "commands" : "destinations"}
            data-searching={typed().trim() === "" ? undefined : ""}
          >
            <For each={visible()}>
              {(row, at) => (
                <div
                  class="kw-palette-row"
                  role="option"
                  id={rowId(at())}
                  tabIndex={-1}
                  aria-selected={at() === index()}
                  data-selected={at() === index() ? "" : undefined}
                  aria-setsize={rows().length}
                  aria-posinset={at() + 1}
                  title={descriptionOf(row)}
                  onMouseMove={() => setIndex(at())}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(at())}
                  onKeyDown={(event) => {
                    if (!event.isComposing && (event.key === "Enter" || event.key === " ")) {
                      event.preventDefault();
                      choose(at());
                    }
                  }}
                >
                  <span class="kw-palette-name">
                    <RowName
                      row={row}
                      needle={needle()}
                      argument={argumentOf(invocationOf(typed()))}
                    />
                  </span>
                  <span class="kw-palette-description">{descriptionOf(row)}</span>
                  <KeyHint class="kw-palette-shortcut">{row.command.shortcut ?? ""}</KeyHint>
                </div>
              )}
            </For>
          </div>
        </Show>
      </div>
    </div>
  );
}

export interface HelpRow {
  readonly keys: string;
  readonly help: string;
  readonly chained?: true;
}

export interface HelpSection {
  readonly heading?: string | undefined;
  readonly rows: readonly HelpRow[];
}

export type HelpKeys = Pick<LiveKeys, "actions" | "describeAll" | "chains">;

export const composerKeys: readonly HelpRow[] = [
  { keys: "enter", help: "send · queues behind a running turn" },
  { keys: "alt+enter", help: "steer the running turn" },
  { keys: "shift+enter", help: "newline in the prompt" },
  { keys: "/", help: "a command at the start of the prompt · tab completes it" },
  { keys: "esc", help: "interrupt the running turn" },
];

export function helpRows(keys: HelpKeys, help: Record<string, string>): HelpRow[] {
  return [...boundRows(keys, help, keys.actions()), ...composerKeys];
}

export function helpSections(
  keys: HelpKeys,
  help: Record<string, string>,
  scopes: Readonly<Record<string, string>>,
): HelpSection[] {
  const everywhere: string[] = [];
  const byPane = new Map<PaneKind, string[]>();
  for (const action of keys.actions()) {
    const scope = scopes[action];
    if (scope === undefined || !isPaneKind(scope)) everywhere.push(action);
    else byPane.set(scope, [...(byPane.get(scope) ?? []), action]);
  }
  return [
    { heading: "anywhere", rows: boundRows(keys, help, everywhere) },
    ...[...byPane].map(([kind, actions]) => ({
      heading: definitionOf(kind).heading,
      rows: boundRows(keys, help, actions),
    })),
    { heading: "in the prompt", rows: composerKeys },
  ].filter((section) => section.rows.length > 0);
}

export interface HelpOverlayProps {
  sections: readonly HelpSection[];
  leader: string;
  footer?: readonly string[] | undefined;
  onDismiss: () => void;
}

export function HelpOverlay(props: HelpOverlayProps) {
  const titleId = createUniqueId();
  let panel: HTMLDivElement | undefined;
  onMount(() => panel?.focus());
  return (
    <div class="kw-overlay">
      <button
        type="button"
        class="kw-overlay-backdrop"
        aria-label="close"
        onClick={() => props.onDismiss()}
      />
      <div
        ref={panel}
        class="kw-help"
        role="dialog"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === "Escape" || event.key === "F1") {
            event.preventDefault();
            props.onDismiss();
          }
        }}
      >
        <div class="kw-help-heading-row">
          <p class="kw-help-title" id={titleId}>
            {helpTitle}
          </p>
          <EscapeKey label={`close ${helpTitle}`} onPress={props.onDismiss} />
        </div>
        <p class="kw-help-legend">
          {"rows marked "}
          <span class="kw-help-chained" aria-hidden="true">
            {chainMark}
          </span>
          {` repeat: keep pressing the key without ${props.leader} · ${chainEnd}`}
        </p>
        <div class="kw-help-sections">
          <For each={props.sections}>
            {(section) => (
              <section class="kw-help-section">
                <Show when={section.heading}>
                  {(heading) => <h3 class="kw-help-heading">{heading()}</h3>}
                </Show>
                <dl class="kw-help-rows">
                  <For each={section.rows}>
                    {(row) => (
                      <>
                        <dt class="kw-help-keys">
                          {row.keys}
                          <Show when={row.chained}>
                            <span class="kw-help-chained" role="img" aria-label="repeats">
                              {chainMark}
                            </span>
                          </Show>
                        </dt>
                        <dd class="kw-help-text">{row.help}</dd>
                      </>
                    )}
                  </For>
                </dl>
              </section>
            )}
          </For>
        </div>
        <For each={props.footer ?? []}>{(line) => <p class="kw-help-footer">{line}</p>}</For>
      </div>
    </div>
  );
}

const helpTitle = "keys";

interface EscapeKeyProps {
  label: string;
  ref?: Ref<HTMLButtonElement> | undefined;
  onPress: () => void;
}

function EscapeKey(props: EscapeKeyProps) {
  return (
    <button
      type="button"
      class="kw-overlay-close"
      ref={props.ref}
      aria-label={props.label}
      onClick={() => props.onPress()}
    >
      <KeyHint>esc</KeyHint>
    </button>
  );
}

function RowName(props: { row: Suggestion; needle: string; argument: string | undefined }) {
  return (
    <Switch>
      <Match when={props.row.kind === "value" ? props.row : undefined}>
        {(value) => (
          <>
            <span class="kw-palette-run">{value().command.name} </span>
            <MatchedName text={value().label ?? value().value} query={props.argument ?? ""} />
          </>
        )}
      </Match>
      <Match when={props.row.kind === "command"}>
        <MatchedName
          text={props.row.command.label ?? props.row.command.name}
          query={props.needle}
        />
        <Show when={hintOf(props.row.command)}>
          {(hint) => <span class="kw-palette-hint"> {hint()}</span>}
        </Show>
      </Match>
    </Switch>
  );
}

function MatchedName(props: { text: string; query: string }) {
  return (
    <For each={matchRuns(props.text, props.query)}>
      {(run) => (
        <span class="kw-palette-run" data-match={run.matched ? "" : undefined}>
          {run.text}
        </span>
      )}
    </For>
  );
}

function identityOf(row: Suggestion): string {
  return row.kind === "value" ? `${row.command.name} ${row.value}` : row.command.name;
}

interface BoundRow {
  readonly action: string;
  readonly chords: readonly string[];
  readonly help: string;
  readonly chained: boolean;
}

const ordinalAction = /^focus\.pane\d$/;

function isPaneKind(scope: string): scope is PaneKind {
  return paneRegistry.has(scope as PaneKind);
}

function boundRows(
  keys: HelpKeys,
  help: Record<string, string>,
  actions: readonly string[],
): HelpRow[] {
  const bound = actions
    .map((action) => ({
      action,
      chords: keys.describeAll(action),
      help: help[action] ?? action,
      chained: keys.chains(action),
    }))
    .filter((row) => row.chords.length > 0);
  return mergedByHelp(withOrdinalsFolded(bound));
}

function withOrdinalsFolded(rows: readonly BoundRow[]): BoundRow[] {
  const ordinals = rows.filter((row) => ordinalAction.test(row.action));
  const first = ordinals[0];
  const prefix = first?.chords[0]?.slice(0, -1);
  const inStep = ordinals.every((row, at) => row.chords.join() === `${prefix}${at + 1}`);
  if (first === undefined || ordinals.length !== 9 || !inStep) return [...rows];
  const folded = {
    action: "focus.pane",
    chords: [`${prefix}1..9`],
    help: "focus pane 1 to 9",
    chained: false,
  };
  return rows.flatMap((row) => (row === first ? [folded] : ordinals.includes(row) ? [] : [row]));
}

function mergedByHelp(rows: readonly BoundRow[]): HelpRow[] {
  const merged = new Map<string, BoundRow[]>();
  for (const row of rows) merged.set(row.help, [...(merged.get(row.help) ?? []), row]);
  return [...merged].map(([help, alike]) => helpRowOf(help, alike));
}

function helpRowOf(help: string, alike: readonly BoundRow[]): HelpRow {
  const keys = alike.flatMap((row) => row.chords).join(" · ");
  return alike.some((row) => row.chained) ? { keys, help, chained: true } : { keys, help };
}
