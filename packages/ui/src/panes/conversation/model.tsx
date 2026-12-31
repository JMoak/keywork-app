import { isControlRefusal } from "@keywork-app/protocol";
import { createSignal, createUniqueId, onCleanup, Show } from "solid-js";
import { sessionName } from "../../chrome/session-name.ts";
import { connectedModels, offeredForConversation } from "../../model-setup/inventory.ts";
import {
  candidateOf,
  modelsReadingOf,
  startingModelOnlyTalksNote,
  talkingReadingOf,
} from "../../shell/models.ts";
import type { ShellSeams } from "../registry.ts";
import type { PendingAsk } from "./control-row.tsx";
import { refusalNotice } from "./controls.ts";
import { modelSettings, modelsAsk } from "./refused.ts";

interface ModelNote {
  readonly title: string;
  readonly detail?: string | undefined;
}

export function conversationModel(
  shell: ShellSeams,
  session: () => string | undefined,
  say: (line: string) => void,
) {
  const [refusal, setRefusal] = createSignal<ModelNote>();
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const here = (id: string) => !disposed && session() === id;
  const choice = () => candidateOf(shell.store.controlsOf(session()).model ?? "");
  const profile = () => {
    const creature = shell.store.summary(session())?.bot;
    if (!creature) return;
    const reading = talkingReadingOf(shell).of(creature);
    return reading?.conversation === session() ? reading : undefined;
  };
  const current = () => {
    const talking = profile()?.talking;
    return talking && !("refused" in talking) ? talking : choice();
  };
  const note = (): ModelNote | undefined => {
    const id = session();
    if (id === undefined) return;
    const held = profile();
    if (refusal()) return refusal();
    const last = shell.store.projection(id).entries.at(-1);
    if (last?.kind === "ending" && last.outcome === "failed")
      return {
        title: "last turn failed",
        detail: last.prompt ? "use /retry to send it again" : undefined,
      };
    const talking = held?.talking;
    if (talking && "refused" in talking)
      return { title: "model unavailable", detail: talking.detail };
    if (talking?.mode === "chat") return { title: "conversation only", detail: talking.detail };
    if (held && !talking) {
      const detail = startingModelOnlyTalksNote(
        modelsReadingOf(shell).report()?.conversation,
        choice(),
      );
      if (detail) return { title: "conversation only", detail };
    }
  };
  const change = async (id: string, reference: string): Promise<string | undefined> => {
    if (!here(id)) return "this conversation is no longer open here";
    try {
      const result = await shell.store.controls.setModel(id, reference);
      if (result === "missing" || isControlRefusal(result)) return refusalNotice(result);
      if (here(id)) {
        setRefusal(undefined);
        say(result.notice);
      }
    } catch {
      return "couldn’t confirm the model change. reload connections and try again.";
    }
  };
  const settings = () => {
    const id = session();
    if (id === undefined) return;
    shell.onboarding?.conversationModel(shell.workspace, {
      title: sessionName(shell.store.summary(id), shell.store.projection(id)),
      owner: shell.store.summary(id)?.bot,
      get current() {
        return here(id) ? current() : undefined;
      },
      change: (reference) => change(id, reference),
    });
  };
  const choose = async (
    id: string,
    reference: string | undefined,
    ask: (choice: PendingAsk) => void,
  ) => {
    const apply = async (model: string) => {
      const problem = await change(id, model);
      if (problem && here(id)) say(problem);
    };
    if (reference !== undefined) return apply(reference);
    const report = await modelsReadingOf(shell).read();
    if (!here(id)) return;
    const offered = report
      ? connectedModels(report, offeredForConversation)
      : shell.store.controls.models();
    if (!offered.length) return shell.onboarding ? settings() : say("no model is connected yet");
    ask({
      ask: modelsAsk(
        report ? undefined : "couldn’t check availability · previously seen models",
        offered,
        !!shell.onboarding,
      ),
      answer: async (chosen) => {
        if (!here(id)) return;
        if (chosen === modelSettings) settings();
        else await apply(String(chosen));
      },
    });
  };
  return { note, setRefusal, choose, settings: shell.onboarding ? settings : undefined };
}

export function ModelHelp(props: { note: ModelNote; settings: (() => void) | undefined }) {
  const status = createUniqueId();
  return (
    <div class="kw-conversation-note" data-native-activation>
      <div class="kw-conversation-status" id={status} role="status">
        <strong>{props.note.title}</strong>
        <Show when={props.note.detail}>{(detail) => <p>{detail()}</p>}</Show>
      </div>
      <Show when={props.settings}>
        <button
          type="button"
          data-walk=""
          aria-haspopup="dialog"
          aria-describedby={status}
          onClick={props.settings}
        >
          {modelSettings}
        </button>
      </Show>
    </div>
  );
}
