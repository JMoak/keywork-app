import { keyworkProfile, type ProductProfile } from "@keywork-app/product";
import { describeFailure, type WorkspaceFailure } from "../host/port.ts";

export interface OpenFailureView {
  readonly path: string;
  readonly line: string;
  readonly fix?: string | undefined;
  readonly connectsAModel: boolean;
  readonly enablesBackgroundWork: boolean;
}

export const connectFix = "check your model connection, then open it again";

export const setUpModelWord = "Set up a model";

export function startingLine(path: string, profile: ProductProfile = keyworkProfile): string {
  return `starting ${profile.name} in ${path}`;
}

export function setUpThenOpensLine(path: string): string {
  return `set up a model here and ${folderName(path)} opens right after`;
}

export function openFailureView(
  path: string,
  failure: WorkspaceFailure,
  profile: ProductProfile = keyworkProfile,
): OpenFailureView {
  const enablesBackgroundWork = backgroundWorkFixes(failure);
  if (failure.kind === "unresolved" && connectingFixes(failure.nextAction)) {
    const line = engineReasonsInPlainWords.get(failure.message) ?? failure.message;
    return { path, line, fix: connectFix, connectsAModel: true, enablesBackgroundWork };
  }
  if (profile.id === "stead") return { path, ...nextStepOf(failure), enablesBackgroundWork };
  return { path, line: describeFailure(failure), connectsAModel: false, enablesBackgroundWork };
}

export function plainOpenFailure(path: string, line: string): OpenFailureView {
  return { path, line, connectsAModel: false, enablesBackgroundWork: false };
}

export function notOpenedLine(path: string): string {
  return `${folderName(path)} did not open`;
}

const engineReasonsInPlainWords: ReadonlyMap<string, string> = new Map([
  ["no inference provider is configured", "no model is connected"],
]);

function nextStepOf(
  failure: WorkspaceFailure,
): Pick<OpenFailureView, "line" | "fix" | "connectsAModel"> {
  if (failure.kind !== "unresolved") {
    return { line: describeFailure(failure), connectsAModel: false };
  }
  const fix = failure.nextAction === "" ? undefined : `${failure.nextAction}, then open it again`;
  return { line: failure.message, fix, connectsAModel: false };
}

function connectingFixes(nextAction: string): boolean {
  return /\bkeywork connect\b/.test(nextAction);
}

function backgroundWorkFixes(failure: WorkspaceFailure): boolean {
  return failure.kind === "unresolved" && /\benable background work\b/i.test(failure.nextAction);
}

function folderName(path: string): string {
  return path.split(/[\\/]/).findLast((segment) => segment !== "") ?? path;
}
