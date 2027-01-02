// What the pickers offer: the agent programs with their models, efforts and modes as the engine
// reports them, and after those the engine's own models. The words and their order are theirs.
import {
  type EffortLevel,
  effortLevels,
  type ModelsReport,
  type OutsideAgentReport,
} from "@keywork-app/protocol";
import { candidateOf, modelsOffered, whyNoModelAnswers } from "../../ui/src/shell/models.ts";
import { isBeingAsked, whyNotReady } from "./first.ts";
import type { Choice, Pick } from "./picks.ts";

export type Agents = readonly OutsideAgentReport[];

export function agentsIn(report: ModelsReport | undefined): Agents {
  return report?.agents ?? [];
}

/** The program a model belongs to, if one does. */
export function agentOf(report: ModelsReport | undefined, model: string | undefined) {
  const provider = model && candidateOf(model)?.provider;
  return agentsIn(report).find(({ id }) => id === provider);
}

/** Whether some program has yet to say how it stands. */
export function isAsking(report: ModelsReport | undefined): boolean {
  return !report?.agents || report.agents.some(isBeingAsked);
}

/**
 * The model a new job starts on when he never chose one, on a plan with some room left if there is
 * one. None while a program is still being asked: the first to answer would be taken, and changed
 * under his hands when the next one did.
 */
export function startingModel(
  report: ModelsReport | undefined,
  now = Date.now(),
): string | undefined {
  if (agentsIn(report).some(isBeingAsked)) return undefined;
  const ready = agentsIn(report).filter(({ standing }) => standing === "ready");
  const agent = ready.find((one) => !isNearlySpent(one, now)) ?? ready[0];
  const model = agent?.models.find(({ starting }) => starting) ?? agent?.models[0];
  if (agent && model) return `${agent.id}/${model.id}`;
  const own = report?.conversation;
  return own && !("refused" in own) ? `${own.provider}/${own.model}` : undefined;
}

function isNearlySpent({ plan }: OutsideAgentReport, now: number) {
  return (plan?.windows ?? []).some(
    ({ model, usedPercent, resetsAt }) =>
      !model && usedPercent >= 90 && !(resetsAt && Date.parse(resetsAt) <= now),
  );
}

/** Whether a model can still be given work: its program is ready, or the engine offers it. */
export function isOffered(report: ModelsReport | undefined, model: string) {
  const agent = agentOf(report, model);
  if (!agent) return modelsOffered(report).includes(model);
  return agent.standing === "ready" && agent.models.some(({ id }) => `${agent.id}/${id}` === model);
}

export function canStart(report: ModelsReport | undefined, model: string | undefined) {
  if (!model) return false;
  if (isOffered(report, model)) return true;
  if (agentOf(report, model)) return false;
  const own = report?.conversation;
  return own !== undefined && !("refused" in own) && model === `${own.provider}/${own.model}`;
}

export function somethingAnswers(report: ModelsReport | undefined) {
  if (agentsIn(report).some(({ standing }) => standing === "ready")) return true;
  return whyNoModelAnswers(report) === undefined && ownModels(report).length > 0;
}

/** The name of the program and of the model, as the head of a job and the picker say them. */
export function modelWords(report: ModelsReport | undefined, reference: string) {
  const agent = agentOf(report, reference);
  const { provider, model } = candidateOf(reference) ?? { provider: reference, model: "" };
  return {
    agent: agent?.label ?? provider,
    model: agent?.models.find(({ id }) => id === model)?.label ?? model,
  };
}

export function modelPick(report: ModelsReport | undefined, reference: string | undefined): Pick {
  if (!reference) return { id: "agent", words: "Choose a model", free: true };
  const { agent, model } = modelWords(report, reference);
  if (canStart(report, reference)) return { id: "agent", words: agent, quiet: model, free: true };
  const program = agentOf(report, reference);
  const state = program && isBeingAsked(program) ? "Checking" : "Unavailable";
  return { id: "agent", words: agent, quiet: `${state} · ${model}`, free: true };
}

export function modelChoices(
  report: ModelsReport | undefined,
  now: string | undefined,
  active?: string,
): Choice[] {
  const agents = agentsIn(report);
  const ready = agents.filter(({ standing }) => standing === "ready");
  const others = agents.filter(({ standing }) => standing !== "ready");
  const from = active && candidateOf(active)?.provider;
  function tag(id: string, starting = false) {
    if (id === active) return "active";
    if (active && id === now) return "next";
    return starting ? "default" : undefined;
  }
  return [
    ...ready.flatMap((agent) =>
      agent.models.map((model) => {
        const id = `${agent.id}/${model.id}`;
        return {
          id,
          group: agent.label,
          name: model.label,
          note:
            from && agent.id !== from
              ? ["Recent conversation may follow", model.note].filter(Boolean).join(" · ")
              : model.note,
          tag: tag(id, model.starting),
          chosen: id === now,
        };
      }),
    ),
    ...ownModels(report).map((id) => {
      const model = candidateOf(id);
      const note =
        from && model?.provider !== from
          ? "Earlier messages and tool results may follow"
          : undefined;
      return {
        id,
        group: model?.provider,
        name: model?.model ?? id,
        note,
        tag: tag(id),
        chosen: id === now,
      };
    }),
    ...others.map((agent) => ({
      id: agent.id,
      name: agent.label,
      note: whyNotReady(agent),
      tells: true,
    })),
  ];
}

/** The efforts a model takes. The engine does not say which its own models take, so all of them. */
export function effortsOf(report: ModelsReport | undefined, reference: string | undefined) {
  const agent = agentOf(report, reference);
  if (!agent) return { levels: effortLevels, starting: undefined };
  const model = agent.models.find(({ id }) => `${agent.id}/${id}` === reference);
  return {
    levels: effortLevels.filter((level) => model?.efforts.includes(level)),
    starting: effortLevels.find((level) => level === model?.startingEffort),
  };
}

export function effortPick(
  report: ModelsReport | undefined,
  reference: string | undefined,
  now: string | undefined,
): Pick[] {
  const { levels, starting } = effortsOf(report, reference);
  if (!reference || !levels.length) return [];
  const level = levels.find((one) => one === now) ?? starting;
  return [{ id: "effort", words: level ? effortWords(level) : "Its own effort", free: true }];
}

export function effortChoices(
  report: ModelsReport | undefined,
  reference: string | undefined,
  now: string | undefined,
): Choice[] {
  const { levels, starting } = effortsOf(report, reference);
  const chosen = levels.find((one) => one === now) ?? starting;
  return levels.map((level) => ({
    id: level,
    name: effortWords(level),
    tag: level === starting ? "default" : undefined,
    chosen: level === chosen,
  }));
}

/**
 * The models some limit of a plan is for that are in use, by the name the limit gives them: it says
 * "Opus" where the list of models says "Opus 5.6".
 */
export function modelsInUse(report: ModelsReport | undefined, references: readonly string[]) {
  const names = references.map((reference) =>
    `${modelWords(report, reference).model}\n${reference}`.toLocaleLowerCase(),
  );
  const limited = agentsIn(report).flatMap(({ plan }) =>
    (plan?.windows ?? []).flatMap(({ model }) => model ?? []),
  );
  return [...new Set(limited)].filter((model) =>
    names.some((name) => name.includes(model.toLocaleLowerCase())),
  );
}

function effortWords(level: EffortLevel) {
  return level.charAt(0).toUpperCase() + level.slice(1);
}

function ownModels(report: ModelsReport | undefined) {
  const programs = new Set(agentsIn(report).map(({ id }) => id));
  return modelsOffered(report).filter((id) => !programs.has(candidateOf(id)?.provider ?? ""));
}
