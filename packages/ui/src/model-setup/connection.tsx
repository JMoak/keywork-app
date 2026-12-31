import type { RanchClient } from "@keywork-app/client";
import {
  isServedRefusal,
  type ModelConnectionReport,
  type ModelProbeReport,
  type ModelsReport,
} from "@keywork-app/protocol";
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  on,
  onCleanup,
  Show,
} from "solid-js";
import { z } from "zod";
import type { OpenConversation } from "../onboarding/controller.ts";
import {
  localSetupAddress,
  loopback,
  type ModelInventory,
  type ModelProvider,
  missingText,
  offeredForConversation,
  type ProviderModel,
  type SelectedModel,
  safeEndpoint,
} from "./inventory.ts";
import { connectionTargets, SaveConnection, submitSelection } from "./save-connection.tsx";

interface ConnectionProps {
  readonly client: Pick<RanchClient, "probeModels" | "connectModel" | "chooseStartingModel">;
  readonly inventory: ModelInventory | undefined;
  readonly conversation: OpenConversation | undefined;
  readonly status: string | undefined;
  readonly busy: boolean;
  readonly canSave: boolean | undefined;
  readonly terminalRoutes: boolean;
  readonly canChoose: boolean;
  onUse(model: SelectedModel): Promise<string | undefined>;
  onReturn(): void;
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
  const [silent, setSilent] = createSignal<ReadonlySet<string>>(new Set());
  const [providerError, setProviderError] = createSignal<string>();
  const [invalidAddress, setInvalidAddress] = createSignal(false);
  const providerIssue = createUniqueId();
  const noticeId = createUniqueId();
  const helpId = createUniqueId();
  const checksId = createUniqueId();
  const checkHint = createUniqueId();
  let providerPicker!: HTMLSelectElement;
  let modelPicker: HTMLSelectElement | undefined;
  let serverAddress: HTMLInputElement | undefined;
  const providers = () => props.inventory?.providers ?? [];
  const custom = () => route() === "custom" && props.canSave === false;
  const target = () => props.canSave && connectionTargets.find((entry) => entry.id === route());
  const provider = createMemo(() => providers().find((row) => providerId(row) === route()));
  const unreachable = () => silent().has(safeEndpoint(provider()?.endpoint) ?? "");
  const discovered = () =>
    props.canSave && !unreachable() && !props.status && localSetupAddress(provider());
  const choices = () => provider()?.models.map((row) => row.id) ?? listed() ?? [];
  const picked = () => provider()?.models.find((row) => row.id === model());
  const checkable = () => {
    const choice = picked();
    return (
      custom() ||
      ((!props.conversation || props.canChoose) &&
        provider()?.endpoint &&
        choice &&
        !missingText(choice))
    );
  };
  const explanation = () =>
    (!custom() ? props.status : undefined) ??
    notice() ??
    (unreachable()
      ? noReply
      : providerLine(provider(), picked(), props.canSave, props.conversation?.current));
  const selected = (): SelectedModel | undefined => {
    const row = provider();
    const choice = picked();
    if (
      !row?.connection ||
      row.health === "down" ||
      !choice ||
      !offeredForConversation(choice) ||
      unreachable()
    )
      return undefined;
    return { provider: row.connection, model: choice.id };
  };
  let chooseCurrent = true;
  createEffect(
    on([() => props.inventory, () => props.conversation?.current], ([inventory, current]) => {
      if (!inventory || custom() || target()) return;
      if (chooseCurrent && current) {
        chooseCurrent = false;
        const saved = inventory.providers.find((row) => row.connection === current.provider);
        if (saved) {
          setRoute(providerId(saved));
          if (saved.models.some((row) => row.id === current.model)) setModel(current.model);
        }
      }
      if (!provider()) setRoute("");
      if (!picked()) setModel("");
    }),
  );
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
      if (!custom()) {
        const servers = new Set(silent());
        if (probe.status === "unreachable") servers.add(endpoint);
        else servers.delete(endpoint);
        setSilent(servers);
      }
      if (custom() && !id && probe.status !== "unreachable") {
        setListed([...new Set([...probe.listedOnly, ...recordsOf(probe).map((row) => row.model)])]);
      }
      const answer = answerOf(probe, id);
      const down = provider()?.health === "down" || picked()?.health.state === "down";
      setNotice(
        down && probe.status !== "unreachable"
          ? `${answer.replace(/\.$/, "")}. reload connections to check availability.`
          : answer,
      );
    } catch {
      if (ticket === attempt) setNotice(checkFailed);
    } finally {
      if (ticket === attempt) setChecking(false);
    }
  };

  const choose = async (choice: SelectedModel) => {
    const ticket = ++attempt;
    const problem = await props.onUse(choice);
    if (ticket !== attempt || !problem) return;
    setNotice(problem);
    modelPicker?.focus();
  };

  const review = (endpoint: string) => {
    reset();
    setAddress(endpoint);
    setRoute("custom");
  };

  const connected = ({ models, connection, choices }: ModelConnectionReport) => {
    props.onConnected(models);
    if (!props.conversation) return;
    const saved = providers().find((row) => row.connection === connection.name);
    const keep =
      saved?.health !== "down" &&
      safeEndpoint(connection.endpoint) === address() &&
      choices.includes(`${connection.name}/${model()}`) &&
      saved?.models.some((row) => row.id === model() && offeredForConversation(row));
    setRoute(saved ? providerId(saved) : "");
    setSilent(new Set<string>());
    if (!keep) setModel("");
    setAddress("");
    setNotice(
      keep
        ? "connection saved. this model is ready to try."
        : saved?.models.length
          ? "connection saved. choose a model for this conversation."
          : "connection saved. reload connections to look for models.",
    );
    queueMicrotask(() => (modelPicker?.isConnected ? modelPicker : providerPicker).focus());
  };

  const reload = () => {
    reset();
    setSilent(new Set<string>());
    if (!props.conversation || !provider()) {
      setRoute("");
      setModel("");
    }
    setListed(undefined);
    setAddress("");
    props.onRefresh();
  };

  return (
    <div class="kw-model-connection">
      <label>
        provider
        <select
          ref={providerPicker}
          aria-invalid={!!providerError()}
          aria-describedby={
            providerError()
              ? providerIssue
              : props.conversation && !target() && !custom()
                ? noticeId
                : undefined
          }
          disabled={props.busy}
          onChange={(event) => {
            chooseCurrent = false;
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
                {providerLabel(row)}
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
            initialAddress={address() || undefined}
            client={props.client}
            busy={props.busy}
            onProviderError={(line) => {
              setProviderError(line);
              if (line) queueMicrotask(() => providerPicker.focus());
            }}
            onWriting={props.onWriting}
            onConnected={connected}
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
            ref={modelPicker}
            aria-describedby={custom() && !notice() ? helpId : noticeId}
            form={checksId}
            onKeyDown={(event) => {
              if (props.canChoose && selected()) submitSelection(event);
            }}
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
          {explanation()}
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
      <Show when={model() && checkable()}>
        <p class="kw-model-notice" id={checkHint}>
          checking tools sends a short test without a key. the provider may charge for it.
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
          const explicitCheck = event.submitter?.getAttribute("value") === "check";
          if (props.canChoose && choice && !explicitCheck) void choose(choice);
          else if (checkable() && (explicitCheck || custom())) void check();
        }}
      >
        <Show when={checkable()}>
          <button
            type="submit"
            value="check"
            class={props.conversation ? "kw-model-link" : "kw-model-primary"}
            aria-describedby={model() ? checkHint : undefined}
            aria-disabled={checking() || props.busy}
          >
            {model() ? "check tools" : "find models"}
          </button>
        </Show>
        <Show when={discovered()}>
          {(endpoint) => (
            <button
              type="button"
              class="kw-model-primary"
              disabled={checking() || props.busy}
              onClick={() => review(endpoint())}
            >
              set up this server
            </button>
          )}
        </Show>
        <Show when={props.canChoose && selected()}>
          <button type="submit" class="kw-model-primary" aria-disabled={checking() || props.busy}>
            {props.conversation ? "use for this conversation" : "use this model"}
          </button>
        </Show>
        <div class="kw-model-other-actions" data-conversation={props.conversation ? "" : undefined}>
          <button
            type="button"
            class="kw-model-link"
            disabled={props.busy || checking()}
            onClick={reload}
          >
            reload connections
          </button>
          <Show when={props.conversation}>
            <button type="button" class="kw-model-link" onClick={props.onReturn}>
              back to conversation
            </button>
          </Show>
        </div>
      </form>
    </div>
  );
}

function providerId(row: ModelProvider): string {
  return JSON.stringify([row.name, safeEndpoint(row.endpoint)]);
}

function providerLabel(row: ModelProvider): string {
  const endpoint = localSetupAddress(row);
  return endpoint ? `${row.name} · ${new URL(endpoint).host}` : row.name;
}

function providerLine(
  row: ModelProvider | undefined,
  model: ProviderModel | undefined,
  canSave: boolean | undefined,
  current: SelectedModel | undefined,
): string {
  if (!row)
    return canSave
      ? "choose a saved connection or add one"
      : "choose a saved connection or check another address";
  if (row.health === "down")
    return "this connection isn’t available. check the server, then reload connections.";
  if (model?.health.state === "down")
    return "this model isn’t available. choose another model or reload connections.";
  if (model && missingText(model))
    return "this model can’t take and return text. choose another model.";
  const mode =
    current && current.provider === row.connection && current.model === model?.id
      ? current.mode
      : undefined;
  if (row.endpoint === undefined) {
    const answer =
      row.health === "up" ? "this provider has answered before" : "no reply confirmed yet";
    const tools =
      mode === "tools"
        ? "tools are enabled"
        : mode === "chat" || model?.ineligible?.some((entry) => entry.missing.includes("tools"))
          ? "this model can’t use tools"
          : "tool use is unconfirmed";
    return `${answer}. ${tools}. replies may cost money.`;
  }
  if (!row.connection) return "save a connection to use this server.";
  if (!model) return "this server is saved. choose a model to check tools.";
  if (row.health === "loading" || model.health.state === "loading")
    return "still loading. give the server a moment, then reload connections.";
  if (row.health === "saturated" || model.health.state === "saturated")
    return "the server is busy. give it a moment or choose another model.";
  const where = loopback(row.endpoint) ? "on this computer" : "saved server";
  const status = model.loaded ? "loaded" : "listed";
  if (mode === "chat") return `${where} · ${status} · conversation only`;
  if (mode === "tools") return `${where} · ${status} · tools enabled`;
  if (model.classes?.includes("strong")) return `${where} · ${status} · listed for project work`;
  return `${where} · ${status} · tool use unconfirmed`;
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
const noReply = "the server didn’t answer. check that it’s running, then try again.";

function answerOf(probe: ModelProbeReport, id: string): string {
  if (probe.status === "unreachable") return noReply;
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
