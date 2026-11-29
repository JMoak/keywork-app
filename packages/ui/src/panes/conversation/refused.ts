import { PromptRefusal, type RanchClient } from "@keywork-app/client";
import { isControlRefusal, isServedRefusal } from "@keywork-app/protocol";
import type { ControlsStore } from "../../shell/controls-store.ts";
import { candidateOf, narrowHint } from "../../shell/models.ts";
import type { ControlAsk } from "./control-row.tsx";

export interface RefusedPrompt {
  readonly reason: string;
  readonly code: string;
}

export type WayOn =
  | { readonly kind: "connect" }
  | { readonly kind: "models"; readonly models: readonly string[] }
  | { readonly kind: "words" };

export const connectsAModel = "connect a model";
export const connectKey = "connect";
export const connectHint = "enter connects a model · esc later";
export const choosesAModel = "choose a model";
export const chooseHint = "↑ ↓ choose · enter picks it · esc later";
export const narrowingHint = `↑ ↓ choose · ${narrowHint} · enter picks it · esc later`;
export const modelsSeenAtOnce = 8;

const noneChosen: ReadonlySet<string> = new Set(["ambiguous", "unconfigured"]);
const serverSilent = "unreachable";

export function refusedPromptOf(cause: unknown): RefusedPrompt | undefined {
  return cause instanceof PromptRefusal
    ? { reason: cause.message, code: cause.refused }
    : undefined;
}

export function wayOnAfter(refused: RefusedPrompt, offered: readonly string[]): WayOn {
  if (refused.code === serverSilent) return { kind: "words" };
  if (offered.length > 0) return { kind: "models", models: offered };
  return noneChosen.has(refused.code) ? { kind: "connect" } : { kind: "words" };
}

export function connectAsk(reason: string | undefined): ControlAsk {
  return {
    kind: "pick",
    label: connectsAModel,
    reason,
    hint: connectHint,
    options: [{ key: connectKey, text: connectsAModel }],
  };
}

export function modelsAsk(reason: string | undefined, models: readonly string[]): ControlAsk {
  return {
    kind: "pick",
    label: choosesAModel,
    reason,
    hint: models.length > modelsSeenAtOnce ? narrowingHint : chooseHint,
    first: true,
    narrows: true,
    options: models.map((model) => ({ key: model, text: model })),
  };
}

export type ModelSet =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string; readonly usable: readonly string[] };

export interface ModelSetting {
  readonly client: Pick<RanchClient, "updateCreature">;
  readonly controls: Pick<ControlsStore, "setModel">;
}

export async function setTalkingModel(
  setting: ModelSetting,
  session: string,
  creature: string | undefined,
  reference: string,
): Promise<ModelSet> {
  const chosen = candidateOf(reference);
  if (creature !== undefined && chosen !== undefined) {
    const kept = await setting.client.updateCreature(creature, { models: { strong: chosen } });
    if (isServedRefusal(kept)) return { ok: false, reason: kept.detail, usable: kept.usable ?? [] };
  }
  const reading = await setting.controls.setModel(session, reference);
  if (reading === "missing") return { ok: false, reason: sessionGone, usable: [] };
  return isControlRefusal(reading)
    ? { ok: false, reason: reading.detail, usable: [] }
    : { ok: true };
}

const sessionGone = "this session is gone";
