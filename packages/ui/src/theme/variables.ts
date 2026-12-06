import { legibleInks } from "./legible.ts";
import type { Theme } from "./schema.ts";
import { densityLevels, diffKeys, syntaxKeys, terminalKeys } from "./sections.ts";
import { keyworkNight } from "./themes.ts";

export type ThemeVariables = Readonly<Record<string, string>>;

export const fontVariables: ThemeVariables = {
  "--kw-font-mono":
    '"JetBrains Mono", "Cascadia Code", Consolas, "DejaVu Sans Mono", Menlo, ui-monospace, monospace',
  "--kw-font-prose": '"Source Serif 4", "Newsreader", Georgia, "Times New Roman", serif',
};

export const swappingAttribute = "data-theme-swap";

export function themeVariables(theme: Theme): ThemeVariables {
  const { tokens } = theme;
  const inks = legibleInks(theme);
  return {
    "--kw-background": tokens.background,
    "--kw-panel": tokens.panel,
    "--kw-panel-lift": tokens.panelLift,
    "--kw-text": inks.text,
    "--kw-text-mid": inks.textMid,
    "--kw-text-dim": inks.textDim,
    "--kw-text-faint": inks.textFaint,
    "--kw-border": tokens.border,
    "--kw-house-border": tokens.border,
    "--kw-border-focus": inks.borderFocus,
    "--kw-scrollbar": inks.scrollbar,
    "--kw-accent": inks.accent,
    "--kw-accent-soft": inks.accentSoft,
    "--kw-success": inks.success,
    "--kw-error": inks.error,
    ...Object.fromEntries(inks.identities.map((ink, index) => [`--kw-ramp-${index + 1}`, ink])),
    ...Object.fromEntries(
      densityLevels.map((level) => [
        `--kw-density-${level}`,
        `var(--kw-${kebab(theme.density[level])})`,
      ]),
    ),
    ...sectionVariables("terminal", terminalKeys, theme.terminal),
    ...sectionVariables("syntax", syntaxKeys, theme.syntax),
    ...sectionVariables("diff", diffKeys, theme.diff),
    "--kw-selection": theme.selection.background,
    "--kw-selection-text": theme.selection.text ?? tokens.text,
    "--kw-cursor": theme.cursor,
    "--kw-gap": String(theme.gap),
    "--kw-appearance": theme.appearance,
    ...fontVariables,
  };
}

export function themeStylesheet(theme: Theme): string {
  const lines = Object.entries(themeVariables(theme)).map(([name, value]) =>
    declaration(name, value),
  );
  return `:root {\n${lines.join("\n")}\n}\n`;
}

export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  swapAtOnce(root, () => {
    for (const [name, value] of Object.entries(themeVariables(theme))) {
      root.style.setProperty(name, value);
    }
    root.style.colorScheme = theme.appearance;
    Object.assign(root.dataset, themeAttributes(theme));
  });
}

export function dressElement(element: HTMLElement, theme: Theme): void {
  swapAtOnce(element, () => {
    for (const [name, value] of Object.entries(paneVariables(theme))) {
      element.style.setProperty(name, value);
    }
    element.style.colorScheme = theme.appearance;
    Object.assign(element.dataset, paneAttributes(theme));
  });
}

export function undressElement(element: HTMLElement): void {
  swapAtOnce(element, () => {
    for (const name of Object.keys(paneVariables(keyworkNight))) element.style.removeProperty(name);
    element.style.removeProperty("color-scheme");
    for (const attribute of Object.keys(paneAttributes(keyworkNight)))
      delete element.dataset[attribute];
  });
}

// Dresses an element as another already is: in its theme, or in none where that one wears the
// window's.
export function matchDress(dressed: HTMLElement, element: HTMLElement): void {
  swapAtOnce(element, () => {
    for (const name of Object.keys(paneVariables(keyworkNight))) {
      const value = dressed.style.getPropertyValue(name);
      if (value === "") element.style.removeProperty(name);
      else element.style.setProperty(name, value);
    }
    element.style.colorScheme = dressed.style.colorScheme;
    for (const attribute of Object.keys(paneAttributes(keyworkNight))) {
      const value = dressed.dataset[attribute];
      if (value === undefined) delete element.dataset[attribute];
      else element.dataset[attribute] = value;
    }
  });
}

export function swapAtOnce(element: HTMLElement, swap: () => void): void {
  element.setAttribute(swappingAttribute, "");
  swap();
  settleStyles(element);
  element.removeAttribute(swappingAttribute);
}

export function themeAttributes(theme: Theme): Readonly<Record<string, string>> {
  return {
    theme: theme.name,
    appearance: theme.appearance,
    chrome: theme.chromeWeight,
    instruments: theme.instruments,
    gap: String(theme.gap),
  };
}

export function variablesOfStylesheet(css: string): ThemeVariables {
  return Object.fromEntries(
    [...css.matchAll(/(--kw-[a-z0-9-]+):\s*([^;]+);/g)].map(([, name, value]) => [
      name ?? "",
      (value ?? "").trim(),
    ]),
  );
}

const houseVariables: ReadonlySet<string> = new Set(["--kw-gap", "--kw-house-border"]);
const houseAttributes: ReadonlySet<string> = new Set(["gap"]);

function paneVariables(theme: Theme): ThemeVariables {
  return withoutKeys(themeVariables(theme), houseVariables);
}

function paneAttributes(theme: Theme): Readonly<Record<string, string>> {
  return withoutKeys(themeAttributes(theme), houseAttributes);
}

function withoutKeys(
  record: Readonly<Record<string, string>>,
  dropped: ReadonlySet<string>,
): Readonly<Record<string, string>> {
  return Object.fromEntries(Object.entries(record).filter(([key]) => !dropped.has(key)));
}

const stylesheetWidth = 100;

function declaration(name: string, value: string): string {
  const inline = `  ${name}: ${value};`;
  return inline.length <= stylesheetWidth ? inline : `  ${name}:\n    ${value};`;
}

function sectionVariables<Key extends string>(
  section: string,
  keys: readonly Key[],
  colors: Readonly<Record<Key, string>>,
): Record<string, string> {
  return Object.fromEntries(keys.map((key) => [`--kw-${section}-${kebab(key)}`, colors[key]]));
}

function kebab(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

function settleStyles(element: HTMLElement): void {
  // Transitions start at the style recalc that sees a change; reading a computed style runs it now.
  element.ownerDocument.defaultView?.getComputedStyle(element).getPropertyValue("color");
}
