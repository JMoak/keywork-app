import type { RanchClient } from "@keywork-app/client";
import { isServedRefusal, type ModelProbeReport, type ModelsReport } from "@keywork-app/protocol";
import { createMemo, createSignal, createUniqueId, For, onCleanup, Show } from "solid-js";
import { z } from "zod";
import {
  type ModelInventory,
  type ModelProvider,
  type ProviderModel,
  type SelectedModel,
  safeEndpoint,
} from "./inventory.ts";
import { connectionTargets, SaveConnection, submitSelection } from "./save-connection.tsx";

interface ConnectionProps {
  readonly client: Pick<RanchClient, "probeModels" | "connectModel" | "chooseStartingModel">;
  readonly inventory: ModelInventory | undefined;
  readonly busy: boolean;
  readonly canSave: boolean | undefined;
  readonly terminalRoutes: boolean;
  readonly canChoose: boolean;
  onUse(model: SelectedModel): void;
  onRefresh(): void;
  onWriting(busy: boolean): void;
  onConnected(report: ModelsReport): void;
  onStarting(model: string): Promise<void>;
  onUnavailable(): void;
}

export function ConnectionFields(props: ConnectionProps) {
  const [route, setRoute] = createSignal("");
  const [address, setAddress] = createSignal("");
  const [model, setModel] = createSignal("");
  const [listed, setListed] = createSignal<readonly string[]>();
  const [notice, setNotice] = createSignal<string>();
  const [checking, setChecking] = createSignal(false);
  const [providerError, setProviderError] = createSignal<string>();
  const [invalidAddress, setInvalidAddress] = createSignal(false);
  const providerIssue = createUniqueId();
  const noticeId = createUniqueId();
  const helpId = createUniqueId();
  const checksId = createUniqueId();
  let providerPicker!: HTMLSelectElement;
  let serverAddress: HTMLInputElement | undefined;
  const providers = () => props.inventory?.providers ?? [];
  const custom = () => route() === "custom" && props.canSave === false;
  const target = () => props.canSave && connectionTargets.find((entry) => entry.id === route());
  const provider = createMemo(() => providers().find((row) => providerId(row) === route()));
  const choices = () => provider()?.models.map((row) => row.id) ?? listed() ?? [];
  const picked = () => provider()?.models.find((row) => row.id === model());
  const selected = (): SelectedModel | undefined => {
    const row = provider();
    if (!row?.connection || row.health === "down" || !picked() || picked()?.health.state === "down")
      return undefined;
    return { provider: row.connection, model: model() };
  };
  let attempt = 0;
  const reset = () => {
    attempt++;
    setProviderError(undefined);
    setInvalidAddress(false);
    setChecking(false);
    setNotice(undefined);
  };
  onCleanup(() => attempt++);

  const check = async () => {
    if (checking() || props.busy) return;
    const endpoint = safeEndpoint(custom() ? address() : provider()?.endpoint);
    if (endpoint === undefined) {
      setAddress("");
      setNotice("enter an http or https address without a key, sign-in or query");
      setInvalidAddress(true);
      serverAddress?.focus();
      return;
    }
    const id = model().trim();
    const ticket = ++attempt;
    if (custom() && !id) setListed(undefined);
    setChecking(true);
    setNotice(id ? "checking whether the model can use tools…" : "looking for models…");
    try {
      const probe = await props.client.probeModels({
        endpoint,
        ...(id && { model: id, behaviour: true }),
        refresh: true,
      });
      if (ticket !== attempt) return;
      if (isServedRefusal(probe)) return setNotice(checkFailed);
      if (custom() && !id && probe.status !== "unreachable") {
        setListed([...new Set([...probe.listedOnly, ...recordsOf(probe).map((row) => row.model)])]);
      }
      setNotice(answerOf(probe, id));
    } catch {
      if (ticket === attempt) setNotice(checkFailed);
    } finally {
      if (ticket === attempt) setChecking(false);
    }
  };

  return (
    <div class="kw-model-connection">
      <label>
        provider
        <select
          ref={providerPicker}
          aria-invalid={!!providerError()}
          aria-describedby={providerError() ? providerIssue : undefined}
          disabled={props.busy}
          onChange={(event) => {
            reset();
            setRoute(event.currentTarget.value);
            setAddress("");
            setModel("");
            setListed(undefined);
          }}
        >
          <option value="" selected={route() === ""}>
            choose a provider
          </option>
          <For each={providers()}>
            {(row) => (
              <option value={providerId(row)} selected={providerId(row) === route()}>
                {row.name}
              </option>
            )}
          </For>
          <Show when={props.canSave === false}>
            <option value="custom" selected={custom()}>
              custom OpenAI-compatible address
            </option>
          </Show>
          <Show when={props.canSave}>
            <optgroup label="new connection">
              <For each={connectionTargets}>
                {(entry) => (
                  <option value={entry.id} selected={route() === entry.id}>
                    {entry.label}
                  </option>
                )}
              </For>
            </optgroup>
          </Show>
        </select>
      </label>
      <Show when={providerError()}>
        <p id={providerIssue} class="kw-model-notice" role="alert">
          {providerError()}
        </p>
      </Show>
      <Show when={target()} keyed>
        {(entry) => (
          <SaveConnection
            target={entry}
            client={props.client}
            busy={props.busy}
            onProviderError={(line) => {
              setProviderError(line);
              if (line) queueMicrotask(() => providerPicker.focus());
            }}
            onWriting={props.onWriting}
            onConnected={props.onConnected}
            onStarting={async (reference) => {
              await props.onStarting(reference);
              setRoute("");
            }}
            onUnavailable={() => {
              setRoute("");
              props.onUnavailable();
            }}
          />
        )}
      </Show>
      <Show when={custom()}>
        <label>
          server address
          <input
            ref={serverAddress}
            form={checksId}
            type="url"
            aria-invalid={invalidAddress()}
            aria-describedby={notice() ? noticeId : helpId}
            autocomplete="off"
            spellcheck={false}
            placeholder="http://localhost:1234/v1"
            value={address()}
            onInput={(event) => {
              reset();
              setAddress(event.currentTarget.value);
              setListed(undefined);
              setModel("");
            }}
          />
        </label>
      </Show>
      <Show when={custom() && listed()?.length === 0}>
        <label>
          model name
          <input
            form={checksId}
            autocomplete="off"
            spellcheck={false}
            value={model()}
            onInput={(event) => {
              reset();
              setModel(event.currentTarget.value);
            }}
          />
        </label>
      </Show>
      <Show when={choices().length > 0}>
        <label>
          model
          <select
            form={checksId}
            onKeyDown={submitSelection}
            disabled={props.busy}
            onChange={(event) => {
              reset();
              setModel(event.currentTarget.value);
            }}
          >
            <option value="" selected={model() === ""}>
              choose a model
            </option>
            <For each={choices()}>
              {(id) => (
                <option value={id} selected={id === model()}>
                  {id}
                </option>
              )}
            </For>
          </select>
        </label>
      </Show>
      <Show when={!target() && (!custom() || notice())}>
        <p id={noticeId} class="kw-model-notice" role="status">
          {notice() ?? providerLine(provider(), picked(), props.canSave)}
        </p>
      </Show>
      <Show
        when={
          props.canSave === false &&
          (custom() || provider()?.connection === undefined || provider()?.health === "down")
        }
      >
        <p id={helpId} class="kw-model-notice">
          this card can check a server address without a key. it can’t save a new connection or a
          key.{" "}
          {props.terminalRoutes
            ? "to save one, choose a setup option below."
            : "to save one and choose a starting model, run `keywork connect --first-model` in a terminal, then choose reload connections here. the installed app keeps the command in its sidecar folder."}
        </p>
      </Show>
      <Show when={model() && (custom() || provider()?.endpoint)}>
        <p class="kw-model-notice">
          the check can send one short request with a test tool and no key. the provider may charge
          for it.
        </p>
      </Show>
      <form
        class="kw-model-actions"
        id={checksId}
        novalidate
        onSubmit={(event) => {
          event.preventDefault();
          if (checking() || props.busy || target()) return;
          const choice = selected();
          if (props.canChoose && choice && event.submitter?.getAttribute("value") !== "check")
            props.onUse(choice);
          else if (custom() || (provider()?.endpoint && model())) void check();
        }}
      >
        <Show when={custom() || (provider()?.endpoint && model())}>
          <button
            type="submit"
            value="check"
            class="kw-model-primary"
            aria-disabled={checking() || props.busy}
          >
            {model() ? "check tools" : "find models"}
          </button>
        </Show>
        <Show when={props.canChoose && selected()}>
          <button type="submit" class="kw-model-primary" aria-disabled={checking() || props.busy}>
            use this model
          </button>
        </Show>
        <button
          type="button"
          class="kw-model-link"
          disabled={props.busy || checking()}
          onClick={() => {
            reset();
            setRoute("");
            setModel("");
            setListed(undefined);
            setAddress("");
            props.onRefresh();
          }}
        >
          reload connections
        </button>
      </form>
    </div>
  );
}

function providerId(row: ModelProvider): string {
  return JSON.stringify([row.name, safeEndpoint(row.endpoint)]);
}

function providerLine(
  row: ModelProvider | undefined,
  model: ProviderModel | undefined,
  canSave: boolean | undefined,
): string {
  if (!row)
    return canSave
      ? "choose a saved connection or add one"
      : "choose a saved connection or check another address";
  if (row.health === "down" || model?.health.state === "down")
    return "this connection isn’t available";
  if (row.endpoint === undefined) {
    const answer =
      row.health === "up" ? "this provider has answered before" : "no reply confirmed yet";
    const tools = model?.ineligible?.some((entry) => entry.missing.includes("tools"))
      ? "this model can’t use tools"
      : "tool use is unconfirmed";
    return `${answer}. ${tools}. replies may cost money.`;
  }
  return row.connection
    ? "this server is saved. choose a model to check tools."
    : "this server isn’t a saved connection.";
}

const record = z.object({
  model: z.string().min(1),
  tools: z
    .object({
      known: z.boolean(),
      value: z.boolean().optional(),
      evidence: z.object({ source: z.string() }).optional(),
    })
    .optional(),
});

function recordsOf(probe: ModelProbeReport) {
  return probe.records.flatMap((value) => {
    const parsed = record.safeParse(value);
    return parsed.success ? [parsed.data] : [];
  });
}

const checkFailed = "couldn’t check that server. check the address and try again.";

function answerOf(probe: ModelProbeReport, id: string): string {
  if (probe.status === "unreachable")
    return "the server didn’t answer. check the address and try again.";
  const records = recordsOf(probe);
  if (!id)
    return probe.listedOnly.length || records.length
      ? "the server listed models. choose one to check tools."
      : "no models were listed. enter a model name or check the address.";
  const tools = records.find((row) => row.model === id)?.tools;
  if (!tools?.known || tools.value === undefined)
    return "no reply confirmed. we couldn’t tell whether this model can use tools.";
  if (tools.evidence?.source === "behaviour-probe")
    return tools.value
      ? "the model answered and called the test tool"
      : "the model answered in words and didn’t call the test tool";
  if (tools.evidence?.source === "rejected-field")
    return "the server refused tools. no model reply confirmed.";
  return tools.value
    ? "the server reports tool support. no model reply confirmed."
    : "the server reports no tool support. no model reply confirmed.";
}
