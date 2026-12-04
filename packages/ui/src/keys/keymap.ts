import {
  type Chord,
  ChordError,
  chordLabel,
  chordsEqual,
  formatChord,
  parseChord,
} from "./chord.ts";

export type Binding =
  | { kind: "chord"; chord: Chord; label: string }
  | { kind: "leader"; key: string; label: string };

export type KeymapResult =
  | { type: "action"; action: string }
  | { type: "leader-pending" }
  | { type: "cancelled" }
  | { type: "chain-ended" }
  | { type: "pass" };

export type BindingSpec = string | readonly string[];

export interface KeymapOptions {
  leader?: string | undefined;
  timeoutMs?: number | undefined;
  chainTimeoutMs?: number | undefined;
  bindings: Record<string, BindingSpec>;
  scopes?: Record<string, string> | undefined;
  exclusiveScopes?: readonly string[] | undefined;
  reserved?: readonly string[] | undefined;
  chained?: readonly string[] | undefined;
}

export class KeymapError extends Error {
  override readonly name = "KeymapError";
}

export const defaultLeader = "ctrl+k";
export const defaultLeaderTimeoutMs = 2000;
export const defaultChainTimeoutMs = 1000;
export const everyPane = "*";
export const leaderTwice = "leader";

export const defaultReserved: readonly string[] = [
  ...["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => `alt+${digit}`),
  "alt+z",
  "ctrl+shift+p",
];

export class Keymap {
  private table: BindingTable;
  private wait: Wait | undefined;

  constructor(options: KeymapOptions) {
    this.table = compile(options);
  }

  get leader(): string {
    return formatChord(this.table.leader);
  }

  rebind(options: KeymapOptions): void {
    const leader = this.table.leader;
    this.table = compile(options);
    if (!chordsEqual(leader, this.table.leader)) this.disarm();
  }

  press(
    pressed: Chord | readonly Chord[],
    nowMs: number,
    activeScope?: string,
    typing = false,
    repeat = false,
  ): KeymapResult {
    const chords = isChordList(pressed) ? pressed : [pressed];
    const waiting = this.waitAt(nowMs)?.kind;
    if (this.isLeader(chords)) return this.pressLeader(waiting, nowMs, activeScope, repeat);
    this.disarm();
    if (waiting === "leader") return this.completeLeader(chords, nowMs, activeScope);
    if (waiting === "chain") return this.continueChain(chords, nowMs, activeScope, typing);
    return this.pressChord(chords, activeScope, typing);
  }

  ownsKeyboard(scope: string | undefined): boolean {
    return scope !== undefined && this.table.exclusiveScopes.has(scope);
  }

  armed(nowMs: number): boolean {
    return this.waitAt(nowMs) !== undefined;
  }

  chaining(nowMs: number): boolean {
    return this.waitAt(nowMs)?.kind === "chain";
  }

  armedUntil(nowMs: number): number | undefined {
    return this.waitAt(nowMs)?.until;
  }

  disarm(): void {
    this.wait = undefined;
  }

  describe(action: string): string | undefined {
    return this.describeAll(action)[0];
  }

  describeAll(action: string): string[] {
    return this.bindingsOf(action).map((binding) => this.labelOf(binding));
  }

  leaderKeys(action: string): string[] {
    return this.bindingsOf(action).flatMap((binding) =>
      binding.kind === "leader" ? [binding.label] : [],
    );
  }

  chains(action: string): boolean {
    return this.table.chained.has(action);
  }

  isLeaderless(action: string): boolean {
    return this.bindingsOf(action).some((binding) => binding.kind === "chord");
  }

  actions(): readonly string[] {
    return [...this.table.bindings.keys()];
  }

  scopeOf(action: string): string | undefined {
    return this.table.scopes.get(action);
  }

  private waitAt(nowMs: number): Wait | undefined {
    if (this.wait !== undefined && nowMs > this.wait.until) this.disarm();
    return this.wait;
  }

  private arm(kind: WaitKind, nowMs: number): void {
    const lasts = kind === "chain" ? this.table.chainTimeoutMs : this.table.timeoutMs;
    this.wait = { kind, until: nowMs + lasts };
  }

  private isLeader(chords: readonly Chord[]): boolean {
    return chords.some((chord) => chordsEqual(chord, this.table.leader));
  }

  private pressLeader(
    waiting: WaitKind | undefined,
    nowMs: number,
    activeScope: string | undefined,
    repeat: boolean,
  ): KeymapResult {
    if (repeat && waiting !== undefined) return leaderPending;
    this.disarm();
    if (waiting === "leader") {
      return this.fire(this.findByLeaderKey(leaderTwice, activeScope), nowMs);
    }
    this.arm("leader", nowMs);
    return leaderPending;
  }

  private completeLeader(
    chords: readonly Chord[],
    nowMs: number,
    activeScope: string | undefined,
  ): KeymapResult {
    return this.fire(this.leaderActionOf(chords, activeScope), nowMs);
  }

  private continueChain(
    chords: readonly Chord[],
    nowMs: number,
    activeScope: string | undefined,
    typing: boolean,
  ): KeymapResult {
    if (endsChain(chords[0])) return chainEnded;
    const action = this.leaderActionOf(chords, activeScope);
    return action !== undefined && this.chains(action)
      ? this.fire(action, nowMs)
      : this.pressChord(chords, activeScope, typing);
  }

  private fire(action: string | undefined, nowMs: number): KeymapResult {
    if (action === undefined) return cancelled;
    if (this.chains(action)) this.arm("chain", nowMs);
    return { type: "action", action };
  }

  private leaderActionOf(
    chords: readonly Chord[],
    activeScope: string | undefined,
  ): string | undefined {
    const [typed] = chords;
    if (typed === undefined || typed.name === "escape" || typed.ctrl || typed.alt) return undefined;
    return firstOf(chords, (chord) => this.findByLeaderKey(leaderKeyOf(chord), activeScope));
  }

  private pressChord(
    chords: readonly Chord[],
    activeScope: string | undefined,
    typing: boolean,
  ): KeymapResult {
    const chordScope = typing ? undefined : activeScope;
    const action = firstOf(chords, (chord) => this.findByChord(chord, chordScope));
    return action === undefined ? passed : { type: "action", action };
  }

  private bindingsOf(action: string): readonly Binding[] {
    return this.table.bindings.get(action) ?? [];
  }

  private findByChord(chord: Chord, activeScope: string | undefined): string | undefined {
    const scopedOnly = this.ownsKeyboard(activeScope) && !this.reserves(chord);
    return this.find(
      (binding) => binding.kind === "chord" && chordsEqual(binding.chord, chord),
      activeScope,
      scopedOnly,
    );
  }

  private reserves(chord: Chord): boolean {
    return this.table.reserved.some((kept) => chordsEqual(kept, chord));
  }

  private findByLeaderKey(key: string, activeScope: string | undefined): string | undefined {
    return this.find((binding) => binding.kind === "leader" && binding.key === key, activeScope);
  }

  private labelOf(binding: Binding): string {
    if (binding.kind === "chord") return binding.label;
    return `${this.leader} ${binding.key === leaderTwice ? this.leader : binding.label}`;
  }

  private find(
    matches: (binding: Binding) => boolean,
    activeScope: string | undefined,
    scopedOnly = false,
  ): string | undefined {
    const hits = [...this.table.bindings.entries()]
      .filter(([, bindings]) => bindings.some(matches))
      .map(([action]) => action);
    const own = hits.find((action) => this.reaches(action, activeScope, scopedOnly));
    if (own !== undefined || activeScope === undefined || scopedOnly) return own;
    return hits.find((action) => this.table.scopes.get(action) === everyPane);
  }

  private reaches(action: string, activeScope: string | undefined, scopedOnly: boolean): boolean {
    const scope = this.table.scopes.get(action);
    return scope === undefined ? !scopedOnly : scope === activeScope;
  }
}

const leaderPending: KeymapResult = { type: "leader-pending" };
const cancelled: KeymapResult = { type: "cancelled" };
const chainEnded: KeymapResult = { type: "chain-ended" };
const passed: KeymapResult = { type: "pass" };

type WaitKind = "leader" | "chain";

interface Wait {
  readonly kind: WaitKind;
  readonly until: number;
}

interface BindingTable {
  readonly leader: Chord;
  readonly timeoutMs: number;
  readonly chainTimeoutMs: number;
  readonly bindings: ReadonlyMap<string, readonly Binding[]>;
  readonly scopes: ReadonlyMap<string, string>;
  readonly exclusiveScopes: ReadonlySet<string>;
  readonly reserved: readonly Chord[];
  readonly chained: ReadonlySet<string>;
}

interface Claim {
  readonly action: string;
  readonly scope: string | undefined;
}

function compile(options: KeymapOptions): BindingTable {
  const leader = parseChord(options.leader ?? defaultLeader);
  const scopes = new Map(Object.entries(options.scopes ?? {}));
  const bindings = new Map<string, Binding[]>();
  const claims = new Map<string, Claim[]>();
  for (const [action, spec] of Object.entries(options.bindings)) {
    const specs = typeof spec === "string" ? [spec] : spec;
    const parsed = specs.filter((entry) => entry !== "none").map((entry) => parseBinding(entry));
    for (const binding of parsed) {
      claim(claims, leader, binding, { action, scope: scopes.get(action) });
    }
    if (parsed.length > 0) bindings.set(action, parsed);
  }
  return {
    leader,
    timeoutMs: options.timeoutMs ?? defaultLeaderTimeoutMs,
    chainTimeoutMs: options.chainTimeoutMs ?? defaultChainTimeoutMs,
    bindings,
    scopes,
    exclusiveScopes: new Set(options.exclusiveScopes ?? []),
    reserved: (options.reserved ?? defaultReserved).map(parseChord),
    chained: new Set(options.chained ?? []),
  };
}

function claim(
  claims: Map<string, Claim[]>,
  leader: Chord,
  binding: Binding,
  claimant: Claim,
): void {
  const spec =
    binding.kind === "chord" ? formatChord(binding.chord) : `${formatChord(leader)} ${binding.key}`;
  if (binding.kind === "chord" && chordsEqual(binding.chord, leader)) {
    throw new KeymapError(`"${spec}" is the leader and cannot also run "${claimant.action}"`);
  }
  const holders = claims.get(spec) ?? [];
  const rival = holders.find((holder) => contends(holder, claimant));
  if (rival?.action === claimant.action) {
    throw new KeymapError(`"${spec}" is listed twice for "${claimant.action}"`);
  }
  if (rival !== undefined) {
    throw new KeymapError(`"${spec}" is bound to both "${rival.action}" and "${claimant.action}"`);
  }
  claims.set(spec, [...holders, claimant]);
}

function contends(holder: Claim, claimant: Claim): boolean {
  return (
    holder.scope === undefined || claimant.scope === undefined || holder.scope === claimant.scope
  );
}

function parseBinding(spec: string): Binding {
  const leaderMatch = spec.match(/^leader\s+(\S+)$/i);
  if (leaderMatch === null) {
    try {
      return { kind: "chord", chord: parseChord(spec), label: chordLabel(spec) };
    } catch (cause) {
      throw new KeymapError(cause instanceof ChordError ? cause.message : String(cause));
    }
  }
  const keySpec = leaderMatch[1] as string;
  if (keySpec.toLowerCase() === leaderTwice) {
    return { kind: "leader", key: leaderTwice, label: leaderTwice };
  }
  const key = parseChord(keySpec);
  if (key.ctrl || key.alt) {
    throw new KeymapError(
      `"${spec}" can never fire: leader keys take at most shift, since ctrl and alt end the leader`,
    );
  }
  return { kind: "leader", key: leaderKeyOf(key), label: chordLabel(keySpec) };
}

function leaderKeyOf(chord: Chord): string {
  return chord.shift ? `shift+${chord.name}` : chord.name;
}

function endsChain(typed: Chord | undefined): boolean {
  return typed?.name === "escape";
}

function isChordList(pressed: Chord | readonly Chord[]): pressed is readonly Chord[] {
  return Array.isArray(pressed);
}

function firstOf(
  chords: readonly Chord[],
  find: (chord: Chord) => string | undefined,
): string | undefined {
  for (const chord of chords) {
    const found = find(chord);
    if (found !== undefined) return found;
  }
  return undefined;
}
