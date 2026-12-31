import type { RanchClient } from "@keywork-app/client";
import {
  isServedRefusal,
  type ModelConnectionRefusal,
  type ModelConnectionReport,
  type ModelConnectionRequest,
  type ModelConnectionTarget,
} from "@keywork-app/protocol";
import { createSignal, createUniqueId, For, onCleanup, onMount, Show } from "solid-js";
import { needsHttpConsent, safeEndpoint } from "./inventory.ts";

interface Target {
  id: ModelConnectionTarget;
  label: string;
  address?: string;
}

export const connectionTargets: readonly Target[] = [
  { id: "openrouter", label: "OpenRouter" },
  { id: "openai", label: "OpenAI" },
  { id: "anthropic", label: "Anthropic" },
  { id: "ollama", label: "Ollama", address: "http://localhost:11434/v1" },
  { id: "lmstudio", label: "LM Studio", address: "http://localhost:1234/v1" },
  { id: "llamacpp", label: "llama.cpp server", address: "http://localhost:9931/v1" },
  { id: "vllm", label: "vLLM", address: "http://localhost:8000/v1" },
  { id: "custom", label: "custom OpenAI-compatible address", address: "" },
];

interface SaveProps {
  readonly client: Pick<RanchClient, "connectModel" | "chooseStartingModel">;
  readonly target: Target;
  readonly initialAddress?: string | undefined;
  readonly busy: boolean;
  onProviderError(line: string | undefined): void;
  onWriting(active: boolean): void;
  onConnected(report: ModelConnectionReport): void;
  onStarting(reference: string): Promise<void>;
  onUnavailable(): void;
}

interface Problem {
  field: "provider" | "name" | "address" | "key" | "consent";
  line: string;
}

type Saved = Pick<ModelConnectionReport, "choices" | "cannotTalk" | "starting">;

export function SaveConnection(props: SaveProps) {
  const [saved, setSaved] = createSignal<Saved>();
  const [problem, setProblem] = createSignal<Problem>();
  const [sending, setSending] = createSignal(false);
  const [plainAddress, setPlainAddress] = createSignal<string>();
  const [approved, setApproved] = createSignal<string>();
  const issueId = createUniqueId();
  const keyHint = createUniqueId();
  const httpHint = createUniqueId();
  let name: HTMLInputElement | undefined;
  let address: HTMLInputElement | undefined;
  let consent: HTMLInputElement | undefined;
  let key!: HTMLInputElement;
  let disposed = false;
  onMount(() => {
    if (props.initialAddress) name?.focus();
  });
  onCleanup(() => {
    disposed = true;
    key.value = "";
  });

  const clearProblem = () => {
    setProblem(undefined);
    props.onProviderError(undefined);
  };
  const fail = (issue: Problem) => {
    if (issue.field === "provider") return props.onProviderError(issue.line);
    setProblem(issue);
    const field = { name, address, key, consent }[issue.field];
    queueMicrotask(() => {
      if (!disposed) field?.focus();
    });
  };
  const submit = async () => {
    if (props.busy || sending() || saved()) return;
    clearProblem();
    const draft: ModelConnectionRequest = { target: props.target.id };
    if (name && address) {
      const label = name.value.trim();
      if (!label) return fail({ field: "name", line: "give this connection a name" });
      const endpoint = safeEndpoint(address.value.trim());
      if (!endpoint) {
        address.value = "";
        return fail({
          field: "address",
          line: "enter an http or https address without a key, sign-in or query",
        });
      }
      if (label !== props.target.id || props.target.id === "custom") draft.name = label;
      if (endpoint !== props.target.address) draft.endpoint = endpoint;
      if (needsHttpConsent(endpoint) || plainAddress() === endpoint) {
        setPlainAddress(endpoint);
        if (approved() !== endpoint)
          return fail({ field: "consent", line: "use https or allow plain http for this address" });
        draft.insecureTransport = true;
      }
    }
    setSending(true);
    props.onWriting(true);
    try {
      const suppliedKey = key.value.trim() !== "";
      const result = await sendOnce(props.client, draft, key);
      if (disposed) return;
      if (isServedRefusal(result)) {
        if (result.refused === "missing" || result.refused === "unserved")
          return props.onUnavailable();
        return fail(unconfirmed);
      }
      if ("refused" in result) {
        if (result.refused === "plain-http" && address) {
          setApproved(undefined);
          setPlainAddress(safeEndpoint(address.value.trim()));
        }
        return fail(problemOf(result, address !== undefined, suppliedKey));
      }
      const { choices, cannotTalk, starting } = result;
      props.onConnected(result);
      if (!disposed) setSaved({ choices, cannotTalk, starting });
    } catch {
      if (!disposed) fail(unconfirmed);
    } finally {
      setSending(false);
      props.onWriting(false);
    }
  };

  const issue = (field: Problem["field"]) => (problem()?.field === field ? issueId : undefined);
  const message = (field: Problem["field"]) => (
    <Show when={issue(field)}>
      <p id={issueId} role="alert" class="kw-model-notice">
        {problem()?.line}
      </p>
    </Show>
  );
  return (
    <Show
      when={saved()}
      keyed
      fallback={
        <form
          class="kw-model-connection"
          novalidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Show when={props.target.address !== undefined}>
            <label>
              connection name
              <input
                ref={name}
                value={props.target.id === "custom" ? "" : props.target.id}
                autocomplete="off"
                spellcheck={false}
                readOnly={props.busy}
                aria-invalid={!!issue("name")}
                aria-describedby={issue("name")}
                onInput={clearProblem}
              />
            </label>
            {message("name")}
            <label>
              server address
              <input
                type="url"
                ref={address}
                value={props.initialAddress ?? props.target.address}
                placeholder="http://localhost:1234/v1"
                autocomplete="off"
                spellcheck={false}
                readOnly={props.busy}
                aria-invalid={!!issue("address")}
                aria-describedby={issue("address")}
                onInput={(event) => {
                  clearProblem();
                  setApproved(undefined);
                  const endpoint = safeEndpoint(event.currentTarget.value.trim());
                  setPlainAddress(endpoint && needsHttpConsent(endpoint) ? endpoint : undefined);
                }}
              />
            </label>
            {message("address")}
            <Show when={plainAddress()}>
              <p id={httpHint} class="kw-model-notice">
                plain http leaves your key and messages readable in transit. use https if you can.
              </p>
              <label class="kw-model-consent">
                <input
                  type="checkbox"
                  ref={consent}
                  disabled={props.busy}
                  checked={approved() === plainAddress()}
                  aria-invalid={!!issue("consent")}
                  aria-describedby={[httpHint, issue("consent")].filter(Boolean).join(" ")}
                  onChange={(event) => {
                    setApproved(event.currentTarget.checked ? plainAddress() : undefined);
                    if (issue("consent")) clearProblem();
                  }}
                />
                allow plain http for this address
              </label>
              {message("consent")}
            </Show>
          </Show>
          <label>
            API key
            <input
              type="password"
              ref={key}
              autocomplete="off"
              spellcheck={false}
              readOnly={props.busy}
              aria-invalid={!!issue("key")}
              aria-describedby={[keyHint, issue("key")].filter(Boolean).join(" ")}
              onInput={() => {
                if (issue("key")) clearProblem();
              }}
            />
          </label>
          {message("key")}
          <p id={keyHint} class="kw-model-notice">
            {props.target.address === undefined
              ? "leave blank to use a key already set for this provider. the provider may charge for replies."
              : "leave blank if this server needs no key."}
          </p>
          <div class="kw-model-actions">
            <button class="kw-model-primary" type="submit" aria-disabled={props.busy || sending()}>
              {sending() ? "checking the connection…" : "save connection"}
            </button>
          </div>
        </form>
      }
    >
      {(report) => <StartingModel {...props} report={report} />}
    </Show>
  );
}

function sendOnce(
  client: SaveProps["client"],
  draft: ModelConnectionRequest,
  field: HTMLInputElement,
) {
  const key = field.value.trim();
  field.value = "";
  return client.connectModel(key ? { ...draft, key } : draft);
}

const unconfirmed: Problem = {
  field: "provider",
  line: "couldn’t tell whether the connection was saved. reload connections before trying again.",
};

function problemOf(
  refusal: ModelConnectionRefusal,
  editable: boolean,
  suppliedKey: boolean,
): Problem {
  switch (refusal.field) {
    case "name":
      if (!editable) break;
      return refusal.refused === "target"
        ? { field: "name", line: "that name belongs to a provider. choose another name." }
        : { field: "name", line: "use lowercase letters, numbers, dots, underscores or hyphens" };
    case "endpoint":
      if (!editable || refusal.refused === "plain-http") break;
      return refusal.refused === "verification"
        ? {
            field: "address",
            line: "couldn’t read the model list. check the address and that the server is running.",
          }
        : { field: "address", line: "check the server address, including http or https" };
    case "key":
      return suppliedKey
        ? {
            field: "key",
            line: "the provider didn’t accept the key. check it and enter it again.",
          }
        : { field: "key", line: "this provider needs an API key" };
  }
  if (editable && refusal.refused === "plain-http")
    return {
      field: "address",
      line: "use https or allow plain http and enter your key again if needed.",
    };
  if (refusal.refused === "target")
    return { field: "provider", line: "this provider isn’t available here. choose another." };
  return {
    field: "provider",
    line: "couldn’t save this connection. check its details and try again.",
  };
}

export function submitSelection(event: KeyboardEvent & { currentTarget: HTMLSelectElement }) {
  if (event.key !== "Enter" || event.isComposing || !event.currentTarget.value) return;
  event.preventDefault();
  event.currentTarget.form?.requestSubmit();
}

function StartingModel(props: SaveProps & { report: Saved }) {
  const [model, setModel] = createSignal("");
  const [previous, setPrevious] = createSignal(props.report.starting.configured);
  const [notice, setNotice] = createSignal<string>();
  const noticeId = createUniqueId();
  const pickerHint = createUniqueId();
  const failed = () => !!notice() && !props.busy;
  let confirmation!: HTMLParagraphElement;
  let picker: HTMLSelectElement | undefined;
  let submitButton: HTMLButtonElement | undefined;
  let disposed = false;
  queueMicrotask(() => {
    if (!disposed) (picker ?? confirmation).focus();
  });
  onCleanup(() => {
    disposed = true;
  });

  const choose = async () => {
    const reference = model();
    if (props.busy || !props.report.choices.includes(reference)) return;
    if (document.activeElement === picker) submitButton?.focus();
    props.onWriting(true);
    setNotice("saving the starting model…");
    try {
      const answer = await props.client.chooseStartingModel({
        model: reference,
        previous: previous(),
      });
      if (disposed) return;
      if (isServedRefusal(answer)) {
        if (answer.refused === "missing" || answer.refused === "unserved")
          return props.onUnavailable();
        return setNotice(startingFailed);
      }
      if ("configured" in answer) {
        setPrevious(answer.configured);
        setModel("");
        return setNotice(
          answer.configured === null
            ? "the starting model was cleared elsewhere. choose again."
            : `the starting model changed to ${answer.configured} elsewhere. choose again.`,
        );
      }
      if ("error" in answer)
        return setNotice("this model can’t start a conversation. choose another.");
      await props.onStarting(answer.model);
    } catch {
      if (!disposed) setNotice(startingFailed);
    } finally {
      props.onWriting(false);
      if (!disposed && failed()) picker?.focus();
    }
  };

  return (
    <form
      class="kw-model-connection"
      onSubmit={(event) => {
        event.preventDefault();
        void choose();
      }}
    >
      <p ref={confirmation} tabIndex={-1} class="kw-model-notice" role="status">
        connection saved
      </p>
      <Show when={props.report.choices.length > 0}>
        <Show
          when={
            !notice() &&
            previous() === props.report.starting.configured &&
            props.report.starting.model
          }
        >
          {(current) => (
            <p class="kw-model-notice">new conversations currently start on {current()}</p>
          )}
        </Show>
        <label>
          starting model
          <select
            ref={picker}
            disabled={props.busy}
            aria-invalid={failed()}
            aria-describedby={failed() ? `${pickerHint} ${noticeId}` : pickerHint}
            onKeyDown={submitSelection}
            onChange={(event) => {
              setNotice(undefined);
              setModel(event.currentTarget.value);
            }}
          >
            <option value="" selected={!model()}>
              choose a model for new conversations
            </option>
            <For each={props.report.choices}>
              {(choice) => (
                <option value={choice} selected={model() === choice}>
                  {choice}
                </option>
              )}
            </For>
          </select>
        </label>
        <p id={pickerHint} class="kw-model-notice">
          open conversations keep their own model.
        </p>
        <button
          ref={submitButton}
          type="submit"
          class="kw-model-primary"
          disabled={!model()}
          aria-disabled={!model() || props.busy}
        >
          set starting model
        </button>
      </Show>
      <Show when={notice()}>
        {(line) => (
          <p id={noticeId} role="status" class="kw-model-notice">
            {line()}
          </p>
        )}
      </Show>
      <Show when={props.report.cannotTalk.length > 0}>
        <p class="kw-model-notice">
          {props.report.choices.length === 0 && props.report.starting.detail
            ? props.report.starting.detail
            : "these models don’t take text and give text, so they can’t hold a conversation."}
        </p>
        <ul class="kw-model-silent" aria-label="models that can’t hold a conversation">
          <For each={props.report.cannotTalk}>{(id) => <li>{id}</li>}</For>
        </ul>
      </Show>
      <Show when={!props.report.choices.length && !props.report.cannotTalk.length}>
        <p class="kw-model-notice">
          {props.report.starting.detail ?? "this connection offered no models for conversation."}
        </p>
      </Show>
    </form>
  );
}

const startingFailed = "couldn’t confirm the starting model. check the connection and try again.";
