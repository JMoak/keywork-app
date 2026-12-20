import type { TopBarMode } from "@keywork-app/product";
import { Match, Show, Switch } from "solid-js";
import type { LiveKeys } from "../keys/live.ts";
import { needsYouGlyph } from "../shell/needs-you.ts";
import { KeyHint } from "./key-act.tsx";
import type { StripLine } from "./needs-you-strip.tsx";
import "./top-bar.css";

export interface TopBarProps {
  mode: TopBarMode;
  home: string | undefined;
  // What the home mark does where it leads back home from a project; absent, it shows the town.
  homeSays?: string | undefined;
  attention: StripLine | undefined;
  outside: number;
  keys: Pick<LiveKeys, "describeAll">;
  onHome(): void;
  onNextNeed(): void;
  onGoTo(): void;
  onCommands(): void;
  onBringInside(): void;
  onKeys(): void;
}

export function TopBar(props: TopBarProps) {
  return (
    <Show when={props.mode !== "off"}>
      <nav class="kw-top-bar" aria-label="top bar" data-native-activation>
        <Show when={props.home}>
          {(name) => (
            <button
              type="button"
              class="kw-top-bar-home"
              title={props.homeSays}
              onClick={() => props.onHome()}
            >
              <Show when={props.homeSays !== undefined}>
                <span class="kw-top-bar-back" aria-hidden="true">
                  ‹{" "}
                </span>
              </Show>
              <span aria-hidden="true">◆</span> {name()}
            </button>
          )}
        </Show>
        <Switch>
          <Match when={props.mode === "attention"}>
            <AttentionLine line={props.attention} onNext={() => props.onNextNeed()} />
          </Match>
          <Match when={props.mode === "search"}>
            <SearchField
              chord={quickestChord(props.keys.describeAll("palette.go"))}
              onOpen={() => props.onGoTo()}
            />
          </Match>
        </Switch>
        <div class="kw-top-bar-ends">
          <Show when={props.outside > 0}>
            <span class="kw-top-bar-outside">
              {props.outside} outside ·{" "}
              <button type="button" class="kw-quiet-button" onClick={() => props.onBringInside()}>
                bring all back inside
              </button>
            </span>
          </Show>
          <button
            type="button"
            class="kw-quiet-button"
            aria-haspopup="dialog"
            onClick={() => props.onCommands()}
            title={quickestChord(props.keys.describeAll("palette.commands"))}
          >
            commands
          </button>
          <button
            type="button"
            class="kw-quiet-button kw-top-bar-keys"
            onClick={() => props.onKeys()}
          >
            keys <ChordHint chord={quickestChord(props.keys.describeAll("help.toggle"))} />
          </button>
        </div>
      </nav>
    </Show>
  );
}

function AttentionLine(props: { line: StripLine | undefined; onNext(): void }) {
  return (
    <div class="kw-top-bar-middle" role="status">
      <Show when={props.line} fallback={<span class="kw-top-bar-calm">nothing needs you</span>}>
        {(line) => (
          <button
            type="button"
            class="kw-top-bar-need"
            aria-label={spokenLine(line())}
            onClick={() => props.onNext()}
          >
            <span class="kw-top-bar-stamp" aria-hidden="true">
              {needsYouGlyph}
            </span>
            <span class="kw-top-bar-count">{line().count}</span>
            <Show when={line().next}>
              {(next) => (
                <>
                  <span class="kw-top-bar-gloss">{next().gloss}</span>
                  <span class="kw-top-bar-where">({next().where})</span>
                  <ChordHint chord={next().hint} />
                </>
              )}
            </Show>
          </button>
        )}
      </Show>
    </div>
  );
}

function SearchField(props: { chord: string | undefined; onOpen(): void }) {
  return (
    <div class="kw-top-bar-middle">
      <button type="button" class="kw-top-bar-search" onClick={() => props.onOpen()}>
        <span class="kw-top-bar-prompt">go to a pane or command…</span>{" "}
        <ChordHint chord={props.chord} />
      </button>
    </div>
  );
}

function ChordHint(props: { chord: string | undefined }) {
  return (
    <Show when={props.chord}>
      {(chord) => <KeyHint class="kw-top-bar-chord">{chord()}</KeyHint>}
    </Show>
  );
}

function spokenLine(line: StripLine): string {
  const next = line.next;
  return next === undefined
    ? line.count
    : `${line.count} · ${next.gloss} (${next.where}) · ${next.hint}`;
}

function quickestChord(chords: readonly string[]): string | undefined {
  return chords.toSorted((one, other) => pressesIn(one) - pressesIn(other))[0];
}

function pressesIn(chord: string): number {
  return chord.split(" ").length;
}
