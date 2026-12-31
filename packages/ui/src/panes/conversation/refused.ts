import type { RanchClient } from "@keywork-app/client";
import { isControlRefusal, isServedRefusal } from "@keywork-app/protocol";
import type { ControlsStore } from "../../shell/controls-store.ts";
import { candidateOf, narrowHint } from "../../shell/models.ts";
import type { ControlAsk } from "./control-row.tsx";

export const modelSettings = "model settings";
export const choosesAModel = "choose a model";
export const chooseHint = "↑ ↓ choose · enter picks it · esc later";
export const narrowingHint = `↑ ↓ choose · ${narrowHint} · enter picks it · esc later`;
export const modelsSeenAtOnce = 8;

export function modelsAsk(
  reason: string | undefined,
  models: readonly string[],
  settings = false,
): ControlAsk {
  const options = models.map((model) => ({ key: model, text: model }));
  if (settings) options.push({ key: modelSettings, text: modelSettings });
  return {
    kind: "pick",
    label: choosesAModel,
    reason,
    hint: options.length > modelsSeenAtOnce ? narrowingHint : chooseHint,
    first: true,
    narrows: true,
    options,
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
