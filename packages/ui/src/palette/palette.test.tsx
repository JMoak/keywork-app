import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { Keymap } from "../keys/keymap.ts";
import { CommandRegistry, fuzzyMatches, fuzzyScore } from "./commands.ts";
import { helpRows, Palette, type PaletteState, paletteModeOf, paletteRows } from "./palette.tsx";

const namesOf = (rows: ReturnType<typeof paletteRows>) => rows.map((row) => row.command.name);

afterEach(cleanup);

function registry(ran: string[]): CommandRegistry {
  const commands = new CommandRegistry();
  commands.register({
    name: "zoom",
    description: "zoom the pane",
    shortcut: "ctrl+k z",
    run: () => ran.push("zoom"),
  });
  commands.register({
    name: "split",
    description: "new pane",
    aliases: ["new"],
    run: () => ran.push("split"),
  });
  commands.register({
    name: "dock-cycle",
    description: "cycle home",
    run: () => ran.push("dock-cycle"),
  });
  commands.addSource(() => [
    {
      name: "go-alpha",
      label: "alpha",
      description: "jump",
      jump: true,
      run: () => ran.push("go-alpha"),
    },
  ]);
  return commands;
}

describe("CommandRegistry", () => {
  it("refuses a second claim on a name or alias", () => {
    const commands = registry([]);
    expect(() => commands.register({ name: "new", description: "", run: () => undefined })).toThrow(
      'palette name "new" is claimed by both split and new',
    );
  });

  it("ranks exact, prefix, and fuzzy matches in that order", () => {
    const commands = registry([]);
    expect(commands.search("zoom").map((c) => c.name)[0]).toBe("zoom");
    expect(commands.search("dc").map((c) => c.name)).toEqual(["dock-cycle"]);
    expect(fuzzyScore("zm", "zoom")).toBeGreaterThan(0);
    expect(fuzzyScore("zz", "zoom")).toBeUndefined();
  });

  it("runs by name or alias", () => {
    const ran: string[] = [];
    const commands = registry(ran);
    expect(commands.run("new")).toBe(true);
    expect(commands.run("nope")).toBe(false);
    expect(ran).toEqual(["split"]);
  });
});

describe("the fuzzy match as density", () => {
  it("finds the characters the score counted, a prefix first", () => {
    expect(fuzzyMatches("zo", "zoom")).toEqual([0, 1]);
    expect(fuzzyMatches("dy", "dock-cycle")).toEqual([0, 6]);
    expect(fuzzyMatches("DY", "Dock-Cycle")).toEqual([0, 6]);
    expect(fuzzyMatches("zz", "zoom")).toBeUndefined();
  });
});

describe("palette entries", () => {
  it("finds a creature by its name and passes its slug to the command", () => {
    const commands = new CommandRegistry();
    const opened: string[] = [];
    commands.register({
      name: "bot",
      description: "open",
      argument: { hint: "", choices: () => [{ value: "wren-2", label: "Little Wren" }] },
      run: (slug) => opened.push(slug ?? ""),
    });
    render(() => <Palette registry={commands} initialQuery="/bot little" onDismiss={() => {}} />);
    expect(screen.getByRole("option").textContent).toContain("Little Wren");
    fireEvent.keyDown(screen.getByLabelText("palette"), { key: "Enter" });
    expect(opened).toEqual(["wren-2"]);
  });

  it("shows jump targets by default and commands behind a slash", () => {
    const commands = registry([]);
    expect(paletteModeOf("/zo")).toBe("commands");
    expect(namesOf(paletteRows(commands, ""))).toEqual(["go-alpha"]);
    expect(namesOf(paletteRows(commands, "/"))).toEqual(["zoom", "split", "dock-cycle"]);
    expect(namesOf(paletteRows(commands, "/spl"))).toEqual(["split"]);
  });
});

describe("Palette", () => {
  it("keeps independent searches and selections when switching by click and remapped shortcut", () => {
    const ran: string[] = [];
    const remembered = new Map<string, PaletteState>();
    const keys = {
      describeAll: (action: string) =>
        action === "palette.go" ? ["ctrl+o"] : ["ctrl+k i", "ctrl+shift+o"],
    };
    render(() => (
      <Palette
        keys={keys}
        registry={registry(ran)}
        initialQuery="/sp"
        recall={(mode) => remembered.get(mode)}
        onRemember={(state) => remembered.set(paletteModeOf(state.query), state)}
        onDismiss={() => {}}
      />
    ));
    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.click(screen.getByRole("button", { name: /go to ctrl\+o/ }));
    fireEvent.input(input, { target: { value: "alpha" } });
    fireEvent.keyDown(input, { key: "O", ctrlKey: true, shiftKey: true });
    expect(input.value).toBe("/sp");
    expect(input.selectionStart).toBe(1);
    fireEvent.keyDown(input, { key: "p", ctrlKey: true });
    expect(input.value).toBe("/sp");
    fireEvent.keyDown(input, { key: "o", ctrlKey: true });
    expect(input.value).toBe("alpha");
    expect(ran).toEqual([]);
  });

  it("prefers literal terms, retains fuzzy fallback and clears only the search", () => {
    const commands = registry([]);
    commands.register({ name: "camera-angle", description: "view", run: () => {} });
    commands.register({
      name: "creatures-among-every-ranch-animal",
      description: "unrelated",
      run: () => {},
    });
    expect(namesOf(paletteRows(commands, "/camera"))).toEqual(["camera-angle"]);
    expect(namesOf(paletteRows(commands, "/zom"))).toEqual(["zoom"]);
    render(() => <Palette registry={commands} initialQuery="/camera" onDismiss={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "clear search" }));
    const field = screen.getByRole("combobox") as HTMLInputElement;
    expect(field.value).toBe("/");
    expect(document.activeElement).toBe(field);
  });

  it("browses past the first ten commands and jumps without losing the keyboard cursor", () => {
    const commands = new CommandRegistry();
    const ran: number[] = [];
    for (let i = 0; i < 35; i++) {
      commands.register({ name: `choice-${i}`, description: "test", run: () => ran.push(i) });
      commands.register({
        name: `go-${i}`,
        description: "destination",
        jump: true,
        run: () => ran.push(i),
      });
    }
    expect(paletteRows(commands, "")).toHaveLength(35);
    render(() => <Palette registry={commands} initialQuery="/" onDismiss={() => {}} />);
    const input = screen.getByRole("combobox");
    for (let i = 0; i < 3; i++) fireEvent.keyDown(input, { key: "PageDown" });
    expect(screen.getByRole("option", { selected: true }).textContent).toContain("choice-30");
    fireEvent.keyDown(input, { key: "PageUp" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(ran).toEqual([20]);
  });

  it("treats a spaced view name as a search while preserving real arguments", () => {
    const ran: string[] = [];
    const commands = registry(ran);
    commands.register({ name: "turn", description: "split", run: () => ran.push("split") });
    commands.register({
      name: "town-right",
      aliases: ["turn-right"],
      description: "town",
      run: () => ran.push("town"),
    });
    commands.register({
      name: "rename",
      argument: { hint: "title" },
      description: "title",
      run: (text) => ran.push(text ?? ""),
    });
    render(() => <Palette registry={commands} initialQuery="/turn right" onDismiss={() => {}} />);
    const input = screen.getByRole("combobox");
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.input(input, { target: { value: "/rename two words" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(ran).toEqual(["town", "two words"]);
  });
  it.each(["/", ">zoom", "go-alpha"])("keeps the mode when replacing %s on open", (query) => {
    render(() => (
      <Palette
        registry={registry([])}
        remembered={{ query, selected: undefined }}
        onDismiss={() => {}}
      />
    ));
    const input = screen.getByRole("combobox") as HTMLInputElement;
    input.setRangeText("split");
    fireEvent.input(input);
    expect(input.value).toBe(query === "go-alpha" ? "split" : `${query.charAt(0)}split`);
  });

  it("remembers the selected destination by identity even when the rows reorder", () => {
    const commands = registry([]);
    let reversed = false;
    const options = ["beta", "gamma"].map((name) => ({
      name: `go-${name}`,
      label: name,
      description: "jump",
      jump: true as const,
      run: () => undefined,
    }));
    commands.addSource(() => (reversed ? [...options].reverse() : options));
    let remembered: PaletteState | undefined;
    const first = render(() => (
      <Palette
        registry={commands}
        onDismiss={() => undefined}
        onRemember={(state) => {
          remembered = state;
        }}
      />
    ));
    const input = screen.getByRole("combobox");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getByRole("option", { selected: true }).textContent).toContain("beta");
    first.unmount();
    reversed = true;
    render(() => (
      <Palette registry={commands} remembered={remembered} onDismiss={() => undefined} />
    ));
    expect(screen.getByRole("option", { selected: true }).textContent).toContain("beta");
    expect(screen.getByRole("combobox").getAttribute("aria-activedescendant")).toBe(
      screen.getByRole("option", { selected: true }).id,
    );
  });

  it("lets Tab reach the esc key, keeps command completion, and ignores IME confirmation", () => {
    const ran: string[] = [];
    let dismissed = 0;
    render(() => (
      <Palette
        registry={registry(ran)}
        onDismiss={() => {
          dismissed += 1;
        }}
      />
    ));
    const input = screen.getByRole("combobox") as HTMLInputElement;
    const close = screen.getByRole("button", { name: "close go to" });
    fireEvent.keyDown(input, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(input);
    fireEvent.input(input, { target: { value: "/sp" } });
    fireEvent.keyDown(input, { key: "Tab" });
    expect(input.value).toBe("/split");
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(ran).toEqual([]);
    expect(dismissed).toBe(0);
    fireEvent.keyDown(input, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: "Escape" });
    expect(dismissed).toBe(1);
    expect(ran).toEqual([]);
  });

  it("filters as you type, shows bindings beside rows, and runs the selection on enter", async () => {
    const ran: string[] = [];
    let dismissed = 0;
    render(() => (
      <Palette registry={registry(ran)} initialQuery="/" onDismiss={() => (dismissed += 1)} />
    ));
    expect(screen.getByText("ctrl+k z")).toBeTruthy();
    const input = screen.getByLabelText("palette") as HTMLInputElement;
    input.value = "/sp";
    fireEvent.input(input);
    expect(screen.getAllByRole("option")).toHaveLength(1);
    const lit = [...document.querySelectorAll(".kw-palette-run[data-match]")];
    expect(lit.map((run) => run.textContent)).toEqual(["sp"]);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(ran).toEqual(["split"]);
    expect(dismissed).toBe(1);
  });

  it("moves the selection with the arrows and dismisses on escape", () => {
    const ran: string[] = [];
    let dismissed = 0;
    render(() => (
      <Palette registry={registry(ran)} initialQuery="/" onDismiss={() => (dismissed += 1)} />
    ));
    const input = screen.getByLabelText("palette");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(ran).toEqual(["split"]);
    render(() => <Palette registry={registry(ran)} onDismiss={() => (dismissed += 1)} />);
    fireEvent.keyDown(screen.getAllByLabelText("palette").at(-1) as Element, { key: "Escape" });
    expect(dismissed).toBe(2);
  });
});

describe("helpRows", () => {
  it("lists every bound action with all of its chords, then the composer keys", () => {
    const keymap = new Keymap({ bindings: { "pane.zoom": ["leader z", "alt+z"] } });
    const rows = helpRows(keymap, { "pane.zoom": "zoom pane" });
    expect(rows[0]).toEqual({ keys: "ctrl+k z · alt+z", help: "zoom pane" });
    expect(rows.at(-1)?.keys).toBe("esc");
  });
});
