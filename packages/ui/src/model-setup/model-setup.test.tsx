import { keyworkProfile } from "@keywork-app/product";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { browserHost } from "../host/browser.ts";
import type { HostPort, PtyExit, ServerResponseHead } from "../host/port.ts";
import { createOnboardingController } from "../onboarding/controller.ts";
import { fakeSurface } from "../panes/terminal/session-testing.ts";
import { OpenScreen } from "../shell/open-screen.tsx";
import { type OpenFailureView, openFailureView, plainOpenFailure } from "../shell/opening-words.ts";
import { ModelSetupDialog } from "./dialog.tsx";
import { ModelSetup } from "./index.tsx";
import { setupInventory } from "./inventory.ts";

vi.mock("../panes/terminal/surface.ts", () => ({
  xtermSurface: () => Object.assign(fakeSurface(), { setTheme: () => {}, remeasure: () => {} }),
}));

afterEach(cleanup);

describe("connecting in the app", () => {
  it.each([
    ["target", undefined, "provider", "provider isn’t available"],
    ["target", "name", "connection name", "belongs to a provider"],
    ["draft", "name", "connection name", "lowercase letters"],
    ["draft", "endpoint", "server address", "check the server address"],
    ["plain-http", "endpoint", "server address", "allow plain http"],
    ["verification", "endpoint", "server address", "couldn’t read the model list"],
    ["verification", "key", "API key", "needs an API key"],
    ["verification", undefined, "provider", "couldn’t save this connection"],
    ["draft", undefined, "provider", "couldn’t save this connection"],
  ] as const)("puts the %s refusal for %s beside %s", async (refused, wireField, field, line) => {
    const error = "name the environment variable · HTTP 401";
    const { host } = setupHost(
      async (_workspace, path) =>
        path === "/models" ? json(200, report()) : json(422, { refused, field: wireField, error }),
      connectionDocument,
    );
    showSetup(host);
    await chooseOption("provider", "Ollama");
    fireEvent.click(screen.getByRole("button", { name: "save connection" }));
    const issue = await screen.findByRole("alert");
    expect(issue.textContent).toContain(line);
    expect(document.body.textContent).not.toContain(error);
    const input = screen.getByLabelText(field);
    expect(input.closest("label")?.nextElementSibling).toBe(issue);
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")?.split(" ")).toContain(issue.id);
    if (refused === "plain-http") {
      expect(screen.getByText(/readable in transit/)).toBeTruthy();
      expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(false);
      expect(screen.getByRole("button", { name: "save connection" })).toBeTruthy();
    }
    expect(screen.queryByLabelText("starting model")).toBeNull();
    expect(host.pty.open).not.toHaveBeenCalled();
  });

  it("requires fresh permission for plain http after an edit and never replays a key", async () => {
    const attempts: { target: string; endpoint: string; allowed: boolean; keyed: boolean }[] = [];
    const { host } = setupHost(async (_workspace, path, init) => {
      if (path === "/models") return json(200, report());
      const body = JSON.parse(String(init.body));
      attempts.push({
        target: body.target,
        endpoint: body.endpoint,
        allowed: body.insecureTransport === true,
        keyed: "key" in body,
      });
      return body.insecureTransport === true
        ? json(200, savedConnection())
        : json(422, {
            refused: "plain-http",
            error: "plain http off loopback is refused until you allow it",
          });
    }, connectionDocument);
    showSetup(host);
    await chooseOption("provider", "LM Studio");
    const address = screen.getByLabelText<HTMLInputElement>("server address");
    expect(address.value).toBe("http://localhost:1234/v1");
    for (const host of [
      "localhost",
      "model.localhost",
      "127.1.2.3",
      "[::1]",
      "model.ts.net",
      "100.64.0.1",
      "100.127.255.255",
      "[fd7a:115c:a1e0::1]",
    ]) {
      fireEvent.input(address, { target: { value: `http://${host}/v1` } });
      expect(screen.queryByRole("checkbox")).toBeNull();
    }
    fireEvent.input(address, { target: { value: "https://one.test/v1" } });
    expect(screen.queryByRole("checkbox")).toBeNull();
    for (const host of ["100.63.255.255", "100.128.0.0", "192.168.1.2", "model.ts.net.test"]) {
      fireEvent.input(address, { target: { value: `http://${host}/v1` } });
      expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(false);
    }
    fireEvent.input(address, { target: { value: "http://one.test/v1" } });
    const key = screen.getByLabelText<HTMLInputElement>("API key");
    fireEvent.input(key, { target: { value: "use-once" } });
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "save connection" });
    const consent = screen.getByRole<HTMLInputElement>("checkbox", { name: /allow plain http/ });
    const warning = screen.getByText(/readable in transit/);
    expect(consent.getAttribute("aria-describedby")).toBe(warning.id);
    expect(key.form).toBe(save.form);
    if (!key.form) throw new Error("the key needs a submit form");
    key.form.requestSubmit();
    fireEvent.click(save);
    await waitFor(() => expect(document.activeElement).toBe(consent));
    expect(consent.getAttribute("aria-invalid")).toBe("true");
    expect(attempts).toHaveLength(0);
    expect(key.value).toBe("use-once");
    fireEvent.click(consent);
    fireEvent.input(address, { target: { value: "http://two.test/v1" } });
    expect(consent.checked).toBe(false);
    expect(screen.queryByRole("button", { name: "use it anyway" })).toBeNull();
    fireEvent.click(save);
    expect(attempts).toHaveLength(0);
    fireEvent.click(consent);
    key.form.requestSubmit();
    await screen.findByText("connection saved");
    expect(key.value).toBe("");
    expect(attempts).toEqual([
      { target: "lmstudio", endpoint: "http://two.test/v1", allowed: true, keyed: true },
    ]);
    expect(host.pty.open).not.toHaveBeenCalled();
  });

  it("uses the configured reference, requires a fresh choice after 409 and keeps the connection after 422", async () => {
    const writes: unknown[] = [];
    const { host } = setupHost(async (_workspace, path, init) => {
      if (path === "/models") return json(200, report());
      if (path === "/models/connections") {
        expect(JSON.parse(String(init.body))).toEqual({ target: "llamacpp" });
        return json(200, {
          ...savedConnection(),
          starting: { model: "effective/a", configured: "saved/b" },
        });
      }
      writes.push(JSON.parse(String(init.body)));
      return writes.length === 1
        ? json(409, { error: "changed", configured: "other/c" })
        : json(422, { error: "unusable" });
    }, connectionDocument);
    showSetup(host);
    await chooseOption("provider", "llama.cpp server");
    fireEvent.click(screen.getByRole("button", { name: "save connection" }));
    await screen.findByText(/currently start on effective\/a/);
    await chooseOption("starting model", "mill/local/chat");
    const choose = screen.getByRole<HTMLButtonElement>("button", { name: "set starting model" });
    const picker = screen.getByLabelText<HTMLSelectElement>("starting model");
    fireEvent.keyDown(picker, { key: "Enter" });
    const conflict = await screen.findByText(/changed to other\/c/);
    expect(document.activeElement).toBe(picker);
    expect(picker.getAttribute("aria-invalid")).toBe("true");
    expect(picker.getAttribute("aria-describedby")?.split(" ")).toContain(conflict.id);
    expect(choose.disabled).toBe(true);
    expect(screen.getByLabelText<HTMLSelectElement>("starting model").value).toBe("");
    expect(writes).toEqual([{ model: "mill/local/chat", previous: "saved/b" }]);
    await chooseOption("starting model", "mill/local/chat");
    expect(picker.getAttribute("aria-invalid")).toBe("false");
    choose.focus();
    fireEvent.click(choose);
    const refusal = await screen.findByText(/can’t start a conversation/);
    expect(document.activeElement).toBe(picker);
    expect(picker.getAttribute("aria-describedby")?.split(" ")).toContain(refusal.id);
    expect(screen.getByText("connection saved")).toBeTruthy();
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual({ model: "mill/local/chat", previous: "other/c" });
    expect(host.pty.open).not.toHaveBeenCalled();
  });

  it("shows the engine’s reason and offers no starting model when none can talk", async () => {
    const detail =
      "None of mill’s models takes text and gives text, so none can hold a conversation.";
    const { host } = setupHost(
      async (_workspace, path) =>
        path === "/models"
          ? json(200, report())
          : json(200, {
              ...savedConnection(),
              choices: [],
              starting: { model: null, configured: null, detail },
            }),
      connectionDocument,
    );
    showSetup(host);
    await chooseOption("provider", "vLLM");
    fireEvent.click(screen.getByRole("button", { name: "save connection" }));
    await screen.findByText(detail);
    expect(document.activeElement).toBe(screen.getByText("connection saved"));
    expect(screen.getByRole("list").textContent).toBe("mill/audio");
    expect(screen.queryByLabelText("starting model")).toBeNull();
    expect(screen.queryByRole("button", { name: "set starting model" })).toBeNull();
    expect(host.pty.open).not.toHaveBeenCalled();
  });

  it.each([404, 503])(
    "returns to checking only if an advertised write is unavailable (%d)",
    async (status) => {
      const { host } = setupHost(
        async (_workspace, path) =>
          path === "/models" ? json(200, report()) : json(status, { error: "unavailable" }),
        connectionDocument,
      );
      const controller = createOnboardingController();
      render(() => <ModelSetupDialog controller={controller} host={host} />);
      controller.connect("home");
      await chooseOption("provider", "OpenAI");
      fireEvent.click(screen.getByRole("button", { name: "save connection" }));
      await screen.findByText(/can’t save a new connection/);
      await chooseOption("provider", "custom OpenAI-compatible address");
      expect(screen.getByRole("button", { name: "find models" })).toBeTruthy();
      expect(screen.queryByLabelText("API key")).toBeNull();
      expect(host.pty.open).not.toHaveBeenCalled();
    },
  );

  it("sends a password once, clears it while waiting and never renders it on refusal or success", async () => {
    const secret = "only-for-this-request";
    const supplied: boolean[] = [];
    let answer!: (head: ServerResponseHead) => void;
    const pending = new Promise<ServerResponseHead>((resolve) => {
      answer = resolve;
    });
    const { host } = setupHost(async (_workspace, path, init) => {
      if (path === "/models") return json(200, report());
      const sent = JSON.parse(String(init.body));
      expect(sent.target).toBe("openai");
      expect(Object.keys(sent).sort()).toEqual(supplied.length ? ["target"] : ["key", "target"]);
      supplied.push(sent.key === secret);
      return supplied.length === 1 ? pending : json(200, savedConnection());
    }, connectionDocument);
    const controller = createOnboardingController();
    render(() => <ModelSetupDialog controller={controller} host={host} />);
    controller.connect("home");
    await chooseOption("provider", "OpenAI");
    const key = screen.getByLabelText<HTMLInputElement>("API key");
    expect(key.type).toBe("password");
    fireEvent.input(key, { target: { value: secret } });
    const save = screen.getByRole("button", { name: "save connection" });
    save.focus();
    fireEvent.click(save);
    expect(document.activeElement).toBe(save);
    expect(save.getAttribute("aria-disabled")).toBe("true");
    expect(save.hasAttribute("disabled")).toBe(false);
    fireEvent.click(save);
    expect(supplied).toEqual([true]);
    expect(key.value).toBe("");
    expect(document.body.innerHTML.includes(secret)).toBe(false);
    answer(json(422, { refused: "verification", field: "key", error: `provider error ${secret}` }));
    const issue = await screen.findByRole("alert");
    expect(issue.textContent).toMatch(/didn’t accept the key/);
    expect(document.activeElement).toBe(key);
    expect(key.getAttribute("aria-describedby")?.split(" ")).toEqual([
      screen.getByText(/leave blank to use a key/).id,
      issue.id,
    ]);
    expect(key.value).toBe("");
    expect(document.body.innerHTML.includes(secret)).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "save connection" }));
    await screen.findByText("connection saved");
    expect(supplied).toEqual([true, false]);
    expect(screen.queryByLabelText("API key")).toBeNull();
    expect(document.body.innerHTML.includes(secret)).toBe(false);
    expect(host.pty.open).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    "keeps the password out of a saved card, including after leaving early (%s)",
    async (leave) => {
      let finish!: (head: ServerResponseHead) => void;
      const response = new Promise<ServerResponseHead>((resolve) => {
        finish = resolve;
      });
      const { host } = setupHost(
        async (_workspace, path) => (path === "/models" ? json(200, report()) : response),
        connectionDocument,
      );
      const controller = createOnboardingController();
      render(() => <ModelSetupDialog controller={controller} host={host} />);
      controller.connect("home");
      await chooseOption("provider", "OpenRouter");
      const key = screen.getByLabelText<HTMLInputElement>("API key");
      fireEvent.input(key, { target: { value: "never-in-the-receipt" } });
      fireEvent.click(screen.getByRole("button", { name: "save connection" }));
      if (leave) fireEvent.click(screen.getByRole("button", { name: "not now" }));
      finish(json(200, savedConnection()));
      if (leave) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(screen.queryByRole("dialog")).toBeNull();
      } else await screen.findByText("connection saved");
      expect(key.value).toBe("");
      expect(document.body.innerHTML.includes("never-in-the-receipt")).toBe(false);
      expect(host.pty.open).not.toHaveBeenCalled();
    },
  );

  it("clears an unsent password on changing provider and on closing the card", async () => {
    const { host } = setupHost(async () => json(200, report()), connectionDocument);
    const controller = createOnboardingController();
    render(() => <ModelSetupDialog controller={controller} host={host} />);
    controller.connect("home");
    await chooseOption("provider", "Anthropic");
    const first = screen.getByLabelText<HTMLInputElement>("API key");
    fireEvent.input(first, { target: { value: "unsent" } });
    await chooseOption("provider", "OpenRouter");
    const second = screen.getByLabelText<HTMLInputElement>("API key");
    expect(first.value).toBe("");
    expect(second.value).toBe("");
    fireEvent.input(second, { target: { value: "also-unsent" } });
    fireEvent.keyDown(second, { key: "Escape" });
    expect(second.value).toBe("");
    expect(controller.connection()).toBeUndefined();
    expect(host.pty.open).not.toHaveBeenCalled();
  });

  it("saves a custom address, chooses among the models that talk, then opens the waiting conversation", async () => {
    const use = vi.fn();
    const requests: string[] = [];
    const choice = { provider: "mill", model: "local/chat" };
    const { host } = setupHost(async (_workspace, path, init) => {
      requests.push(`${init.method} ${path}`);
      if (path === "/models/connections") {
        expect(JSON.parse(String(init.body))).toEqual({
          target: "custom",
          name: "mill",
          endpoint: "https://mill.test/v1",
        });
        return json(200, savedConnection());
      }
      if (path === "/models/starting") {
        expect(JSON.parse(String(init.body))).toEqual({ model: "mill/local/chat", previous: null });
        return json(200, { model: "mill/local/chat" });
      }
      return json(200, requests.length === 1 ? report() : report(choice));
    }, connectionDocument);
    const controller = createOnboardingController();
    render(() => <ModelSetupDialog controller={controller} host={host} />);
    controller.connect("home", use);
    await chooseOption("provider", "custom OpenAI-compatible address");
    fireEvent.input(screen.getByLabelText("connection name"), { target: { value: "mill" } });
    fireEvent.input(screen.getByLabelText("server address"), {
      target: { value: "https://mill.test/v1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "save connection" }));
    const start = await screen.findByLabelText<HTMLSelectElement>("starting model");
    expect([...start.options].map((option) => option.value)).toEqual(["", "mill/local/chat"]);
    expect(screen.getByRole("list").textContent).toBe("mill/audio");
    expect(screen.getByText(/don’t take text and give text/)).toBeTruthy();
    expect(requests).toEqual(["GET /models", "POST /models/connections"]);
    await chooseOption("starting model", "mill/local/chat");
    fireEvent.click(screen.getByRole("button", { name: "set starting model" }));
    await screen.findByText("new conversations start on mill/local/chat");
    expect(requests.slice(2)).toEqual(["PUT /models/starting", "GET /models"]);
    const open = screen.getByRole<HTMLButtonElement>("button", { name: "open conversation" });
    await waitFor(() => expect(open.disabled).toBe(false));
    expect(use).not.toHaveBeenCalled();
    fireEvent.click(open);
    await waitFor(() => expect(use).toHaveBeenCalledWith("mill/local/chat"));
    expect(host.pty.open).not.toHaveBeenCalled();
  });

  it("reviews a discovered server and keeps the chosen model without changing any defaults", async () => {
    const change = vi.fn().mockResolvedValue(undefined);
    const saved = savedConnection();
    const endpoint = "http://127.0.0.1:8123/v1";
    const health = { state: "up" };
    const server = {
      kind: "vllm",
      connection: "mill",
      root: endpoint,
      health,
      models: [{ id: "local/chat", loaded: true, health, classes: [] }],
    };
    const models = { nodes: [{ servers: [server] }] };
    const discovered = { ...server, root: "http://127.0.0.1:8123", connection: null };
    const remote = { ...discovered, kind: "remote", root: "https://remote.test" };
    const writes: string[] = [];
    const connections: unknown[] = [];
    const { host } = setupHost(async (_workspace, path, init) => {
      if (init.method !== "GET") writes.push(`${init.method} ${path}`);
      if (path === "/models/connections") {
        connections.push(JSON.parse(String(init.body)));
        return json(200, { ...saved, connection: { ...saved.connection, endpoint }, models });
      }
      if (path === "/models/refresh") return json(503, { error: "unavailable" });
      return json(200, { nodes: [{ servers: [discovered, remote] }] });
    }, connectionDocument);
    const controller = createOnboardingController();
    render(() => <ModelSetupDialog controller={controller} host={host} />);
    controller.conversationModel("home", { title: "A quick look", current: undefined, change });
    await chooseOption("provider", "remote");
    expect(screen.queryByRole("button", { name: "set up this server" })).toBeNull();
    await chooseOption("provider", "vllm · 127.0.0.1:8123");
    await chooseOption("model", "local/chat");
    fireEvent.click(screen.getByRole("button", { name: "set up this server" }));
    expect(document.activeElement).toBe(screen.getByLabelText("connection name"));
    expect(screen.getByLabelText<HTMLInputElement>("server address").value).toBe(endpoint);
    expect(writes).toEqual([]);
    fireEvent.input(screen.getByLabelText("connection name"), { target: { value: "mill" } });
    fireEvent.click(screen.getByRole("button", { name: "save connection" }));
    const picker = await screen.findByLabelText<HTMLSelectElement>("model");
    await waitFor(() => expect(document.activeElement).toBe(picker));
    expect(screen.queryByLabelText("starting model")).toBeNull();
    expect(change).not.toHaveBeenCalled();
    expect(connections).toEqual([{ target: "custom", name: "mill", endpoint }]);
    expect(picker.value).toBe("local/chat");
    const use = { name: "use for this conversation" };
    expect(screen.getByRole("button", use)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "reload connections" }));
    await screen.findByText(/couldn’t reload connections/);
    expect(picker.value).toBe("local/chat");
    expect(screen.queryByRole("button", use)).toBeNull();
    expect(writes).toEqual(["POST /models/connections", "POST /models/refresh"]);
    fireEvent.click(screen.getByRole("button", { name: "back to conversation" }));
    expect(controller.connection()).toBeUndefined();
    expect(change).not.toHaveBeenCalled();
  });

  it.each(["1.45", "partial", "unavailable"])(
    "keeps checks without writes when /doc is %s",
    async (version) => {
      const document = vi.fn(() => {
        if (version === "unavailable") return json(503, {});
        return json(200, {
          info: { version: "test", "x-keywork-contract": version === "1.45" ? "1.45" : "1.46" },
          paths:
            version === "1.45"
              ? {}
              : { "/models/connections": { post: { operationId: "connectModel" } } },
        });
      });
      const { host } = setupHost(async () => json(200, report()), document);
      const controller = createOnboardingController();
      render(() => <ModelSetupDialog controller={controller} host={host} />);
      controller.connect("home", vi.fn());
      const instructions = await screen.findByText(/can’t save a new connection/);
      expect(instructions.textContent).toContain("check a server address without a key");
      expect(instructions.textContent).toContain(
        "run `keywork connect --first-model` in a terminal",
      );
      expect(instructions.textContent).toContain("sidecar folder");
      expect(instructions.textContent).toContain("then choose reload connections here");
      expect(screen.getByRole("button", { name: "reload connections" })).toBeTruthy();
      await chooseOption("provider", "custom OpenAI-compatible address");
      expect(screen.getByText(/can’t save a new connection/)).toBe(instructions);
      expect(screen.getByLabelText("server address").getAttribute("aria-describedby")).toBe(
        instructions.id,
      );
      expect(document).toHaveBeenCalledOnce();
      expect(screen.getByRole("button", { name: "find models" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "save connection" })).toBeNull();
      expect(screen.queryByLabelText(/api key/i)).toBeNull();
      expect(host.pty.open).not.toHaveBeenCalled();
    },
  );

  it("reloads saved providers and chooses a model without claiming a reply or opening a terminal", async () => {
    const serverFetch = vi.fn<HostPort["serverFetch"]>(async (_workspace, path) =>
      json(200, {
        nodes: [],
        market: [
          {
            kind: "openrouter",
            connection: "saved",
            health: { state: path === "/models/refresh" ? "unverified" : "down" },
            models: [
              { id: "vendor/model", health: { state: "unverified" } },
              { id: "chat", health: { state: "unverified" }, ineligible: [{ missing: ["tools"] }] },
            ],
          },
        ],
      }),
    );
    const { host } = setupHost(serverFetch);
    const controller = createOnboardingController();
    const use = vi.fn();
    render(() => <ModelSetupDialog controller={controller} host={host} />);
    controller.connect("home", use);
    await chooseOption("provider", "saved");
    await chooseOption("model", "vendor/model");
    expect(screen.queryByRole("button", { name: "use this model" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "reload connections" }));
    await waitFor(() =>
      expect(
        screen.getByRole<HTMLButtonElement>("button", { name: "reload connections" }).disabled,
      ).toBe(false),
    );
    await chooseOption("provider", "saved");
    await chooseOption("model", "chat");
    expect(screen.getByText(/this model can’t use tools/)).toBeTruthy();
    await chooseOption("model", "vendor/model");
    expect(screen.getByText(/no reply confirmed yet/)).toBeTruthy();
    expect(screen.getByText(/tool use is unconfirmed/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "use this model" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(use).toHaveBeenCalledWith("saved/vendor/model");
    expect(serverFetch.mock.calls.map((call) => call[0])).toEqual(["home", "home"]);
    expect(serverFetch.mock.calls.map((call) => call[1])).toEqual(["/models", "/models/refresh"]);
    expect(host.pty.open).not.toHaveBeenCalled();
  });

  it("checks a custom server from the opening screen and asks only the chosen model about tools", async () => {
    const endpoint = "http://localhost:1234/v1";
    const serverFetch = vi.fn<HostPort["serverFetch"]>(async (_workspace, path, init) => {
      if (path !== "/models/probe") return json(200, report());
      const asked = init.body?.includes("behaviour");
      const evidence = { source: "behaviour-probe" };
      return json(200, {
        status: "unrecognized",
        listedOnly: ["first", "second"],
        records: asked
          ? [
              { model: "first", tools: { known: true, value: true, evidence } },
              { model: "second", tools: { known: true, value: false, evidence } },
            ]
          : [],
      });
    });
    const { host } = setupHost(serverFetch);
    render(() => (
      <OpenScreen host={host} failure={undefined} opening={undefined} onOpen={vi.fn()} />
    ));
    fireEvent.click(screen.getByRole("button", { name: "Set up a model" }));
    await chooseOption("provider", "custom OpenAI-compatible address");
    const input = screen.getByLabelText<HTMLInputElement>("server address");
    fireEvent.input(input, { target: { value: endpoint } });
    expect(input.form).toBe(
      screen.getByRole<HTMLButtonElement>("button", { name: "find models" }).form,
    );
    if (!input.form) throw new Error("the address needs a submit form");
    input.form.requestSubmit();
    await screen.findByText(/the server listed models/);
    expect(serverFetch.mock.calls[1]?.[2].body).toBe(JSON.stringify({ endpoint, refresh: true }));
    await chooseOption("model", "second");
    expect(serverFetch).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "check tools" }));
    await screen.findByText(/answered in words/);
    expect(serverFetch.mock.calls[2]?.[2].body).toBe(
      JSON.stringify({ endpoint, model: "second", behaviour: true, refresh: true }),
    );
    await chooseOption("model", "first");
    expect(screen.queryByText(/answered in words/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "check tools" }));
    await screen.findByText(/answered and called the test tool/);
    expect(screen.queryByRole("button", { name: "use this model" })).toBeNull();
    expect(screen.getByText(/can’t save a new connection/).textContent).toContain(
      "choose a setup option below",
    );
    expect(screen.queryByText(/run `keywork connect/)).toBeNull();
    expect(host.pty.open).not.toHaveBeenCalled();
  });

  it("checks a model by name when there is no listing and keeps unknown tools distinct from a refusal", async () => {
    const serverFetch = vi
      .fn<HostPort["serverFetch"]>()
      .mockResolvedValueOnce(json(200, report()))
      .mockResolvedValueOnce(json(200, { status: "unrecognized", records: [], listedOnly: [] }))
      .mockResolvedValueOnce(
        json(200, {
          status: "recognized",
          records: [{ model: "local", tools: { known: false, reason: "private server detail" } }],
        }),
      )
      .mockResolvedValueOnce(
        json(200, {
          status: "recognized",
          records: [
            {
              model: "local",
              tools: { known: true, value: false, evidence: { source: "rejected-field" } },
            },
          ],
        }),
      );
    const { host } = setupHost(serverFetch);
    const controller = createOnboardingController();
    render(() => <ModelSetupDialog controller={controller} host={host} />);
    controller.connect("home");
    await chooseOption("provider", "custom OpenAI-compatible address");
    fireEvent.input(screen.getByLabelText("server address"), {
      target: { value: "http://localhost:1234" },
    });
    fireEvent.click(screen.getByRole("button", { name: "find models" }));
    fireEvent.input(await screen.findByLabelText("model name"), { target: { value: "local" } });
    const check = screen.getByRole("button", { name: "check tools" });
    fireEvent.click(check);
    await screen.findByText(/couldn’t tell whether this model can use tools/);
    expect(document.body.textContent).not.toContain("private server detail");
    fireEvent.click(check);
    await screen.findByText(/the server refused tools/);
    fireEvent.click(screen.getByRole("button", { name: "not now" }));
    expect(controller.connection()).toBeUndefined();
    expect(host.pty.open).not.toHaveBeenCalled();
  });

  it("keeps credentials out of probes and ignores late replies for an edited address", async () => {
    let answer!: (result: ServerResponseHead) => void;
    const probe = new Promise<ServerResponseHead>((resolve) => {
      answer = resolve;
    });
    const serverFetch = vi.fn<HostPort["serverFetch"]>(async (_workspace, path) =>
      path === "/models" ? json(200, report()) : probe,
    );
    const { host } = setupHost(serverFetch);
    const controller = createOnboardingController();
    render(() => <ModelSetupDialog controller={controller} host={host} />);
    controller.connect("home", vi.fn());
    await chooseOption("provider", "custom OpenAI-compatible address");
    const input = screen.getByLabelText<HTMLInputElement>("server address");
    const find = screen.getByRole("button", { name: "find models" });
    for (const value of [
      "https://user:secret@local.test",
      "https://local.test?key=secret",
      "file:///tmp",
    ]) {
      fireEvent.input(input, { target: { value } });
      fireEvent.click(find);
      expect(input.value).toBe("");
    }
    expect(serverFetch).toHaveBeenCalledTimes(1);
    fireEvent.input(input, { target: { value: "https://one.test" } });
    fireEvent.click(find);
    fireEvent.input(input, { target: { value: "https://two.test" } });
    answer(json(200, { status: "unreachable", detail: "secret", records: [], listedOnly: [] }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.body.textContent).not.toMatch(/secret|didn’t answer/);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(host.pty.open).not.toHaveBeenCalled();
  });
});

async function chooseOption(label: string, name: string): Promise<void> {
  const option = await screen.findByRole<HTMLOptionElement>("option", { name });
  fireEvent.change(screen.getByLabelText(label), { target: { value: option.value } });
}

describe("model setup", () => {
  it("uses the strong model for conversations on runtimes without a conversation field", () => {
    const model = { provider: "openai", model: "legacy-default" };
    expect(
      setupInventory({ nodes: [], inherits: { strong: model } }, "conversation").selected,
    ).toEqual(model);
  });

  it("checks only the named local model after an explicit request and uses fresh project eligibility", async () => {
    const target = { endpoint: "http://127.0.0.1:1234", model: "local/model" };
    const model = { provider: "local", model: target.model };
    const serverFetch = vi.fn<HostPort["serverFetch"]>(async (_workspace, path) => {
      if (path === "/models/probe") return json(200, { status: "unrecognized" });
      if (path === "/models/refresh") return json(200, report(model));
      return json(200, {
        ...report(),
        conversation: { ...model, mode: "chat", projectCheck: target },
        inherits: {
          strong: { refused: "missing-capability", detail: "Tool calls are unverified." },
        },
      });
    });
    const { host } = setupHost(serverFetch);
    showSetup(host);
    const check = await screen.findByRole("button", { name: "Check project capabilities" });
    expect(serverFetch).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    fireEvent.click(check);
    expect(
      await screen.findByText(/meets the starting requirements for project work/),
    ).toBeTruthy();
    expect(serverFetch).toHaveBeenNthCalledWith(
      2,
      "C:/managed-home",
      "/models/probe",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ ...target, behaviour: true, refresh: true }),
      }),
    );
    expect(serverFetch).toHaveBeenNthCalledWith(
      3,
      "C:/managed-home",
      "/models/refresh",
      expect.objectContaining({ method: "POST" }),
    );
    expect(screen.getByRole("button", { name: "Continue" })).toBeTruthy();
  });

  it("does not expose an opt-in project probe for a nonlocal endpoint", () => {
    expect(
      setupInventory({
        nodes: [],
        conversation: {
          provider: "remote",
          model: "remote-model",
          mode: "chat",
          projectCheck: { endpoint: "https://remote.test/v1", model: "remote-model" },
        },
      }).projectCheck,
    ).toBeUndefined();
  });

  it("refreshes a connection after cancellation while keeping the stopped status", async () => {
    const model = { provider: "openai", model: "existing" };
    const serverFetch = vi.fn<HostPort["serverFetch"]>(async () => json(200, report(model)));
    const { host, exit } = setupHost(serverFetch);
    const use = vi.fn();
    showSetup(host, use);
    await screen.findByText("existing");
    fireEvent.click(screen.getByRole("button", { name: /Flagship AI/ }));
    await waitFor(() => expect(host.pty.open).toHaveBeenCalledOnce());
    exit(130);
    expect(await screen.findByText(/Model setup stopped.*Starting model unchanged/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Check selection again" })).toBeTruthy();
    expect(serverFetch).toHaveBeenLastCalledWith(
      "C:/managed-home",
      "/models/refresh",
      expect.objectContaining({ method: "POST" }),
    );
    expect(use).not.toHaveBeenCalled();
  });
  it("keeps the current choice and the focused route when local discovery completes", async () => {
    let answer!: (result: ServerResponseHead) => void;
    const requests = new Promise<ServerResponseHead>((resolve) => {
      answer = resolve;
    });
    const { host } = setupHost(async () => requests);
    showSetup(host);
    const flagship = await screen.findByRole("button", { name: /Flagship AI/ });
    flagship.focus();
    answer(json(200, report({ provider: "openai", model: "current" }, true)));
    expect(await screen.findByText("current")).toBeTruthy();
    expect(screen.getByText("local-model is loaded locally.")).toBeTruthy();
    expect(document.activeElement).toBe(flagship);
    expect(
      screen.getByRole("button", { name: /On this computer/ }).hasAttribute("data-recommended"),
    ).toBe(false);
    expect(host.pty.open).not.toHaveBeenCalled();
  });

  it("does not call a network endpoint local or replace an unconfirmed saved creature choice", async () => {
    const { host } = setupHost(async () =>
      json(
        200,
        report({ provider: "default", model: "different" }, true, "http://192.168.0.10:11434"),
      ),
    );
    render(() => (
      <ModelSetup
        host={host}
        workspace="C:/managed-home"
        heading="Connect a model"
        continueLabel="Continue"
        current={{ provider: "saved", model: "preserved" }}
        onContinue={vi.fn()}
        onExplore={vi.fn()}
      />
    ));
    expect(await screen.findByText("No local service found yet.")).toBeTruthy();
    expect(screen.getByText(/Saved model · saved/)).toBeTruthy();
    expect(screen.queryByText("different")).toBeNull();
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  });

  it("runs only the chosen terminal route and reads the active model before offering to continue", async () => {
    const selected = { provider: "openrouter", model: "test/model" };
    const serverFetch = vi.fn<HostPort["serverFetch"]>(async (_workspace, path) =>
      json(200, report(path === "/models/refresh" ? selected : undefined)),
    );
    const { host, exit } = setupHost(serverFetch);
    const use = vi.fn();
    showSetup(host, use);
    await screen.findByText("No local service found yet.");
    fireEvent.click(screen.getByRole("button", { name: /OpenRouter/ }));
    await waitFor(() => expect(host.pty.open).toHaveBeenCalledOnce());
    expect(host.pty.open).toHaveBeenCalledWith(
      expect.objectContaining({
        workspace: "C:/managed-home",
        program: "keywork",
        args: ["connect", "--group", "openrouter", "--first-model"],
      }),
    );
    expect(serverFetch).toHaveBeenCalledTimes(1);
    exit(0);
    expect(await screen.findByText("test/model")).toBeTruthy();
    expect(serverFetch).toHaveBeenLastCalledWith(
      "C:/managed-home",
      "/models/refresh",
      expect.objectContaining({ method: "POST" }),
    );
    expect(use).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(use).toHaveBeenCalledWith(selected);
  });

  it.each([404, 503])(
    "keeps the previous choice visible while refusing an unverified refresh (%d)",
    async (status) => {
      const serverFetch = vi.fn<HostPort["serverFetch"]>(async (_workspace, path) =>
        path === "/models/refresh"
          ? json(status, { error: "unavailable" })
          : json(200, report({ provider: "openai", model: "previous" })),
      );
      const { host, exit } = setupHost(serverFetch);
      const use = vi.fn();
      showSetup(host, use);
      await screen.findByText("previous");
      fireEvent.click(screen.getByRole("button", { name: /Flagship AI/ }));
      await waitFor(() => expect(host.pty.open).toHaveBeenCalledOnce());
      exit(0);
      expect(
        await screen.findByText(/check again after updating this app and its engine/),
      ).toBeTruthy();
      expect(screen.getByText("previous")).toBeTruthy();
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "Continue" }).disabled).toBe(
        true,
      );
      expect(use).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Check selection again" }));
      await waitFor(() => expect(serverFetch).toHaveBeenCalledTimes(3));
      expect(host.pty.open).toHaveBeenCalledOnce();
    },
  );

  it("reports an unchanged starting model when the user keeps their existing default", async () => {
    const model = { provider: "openai", model: "previous" };
    const { host, exit } = setupHost(async () => json(200, report(model)));
    showSetup(host);
    await screen.findByText("previous");
    fireEvent.click(screen.getByRole("button", { name: /On this computer/ }));
    await waitFor(() => expect(host.pty.open).toHaveBeenCalledOnce());
    exit(0);
    expect(await screen.findByText("Starting model unchanged.")).toBeTruthy();
    expect(screen.getByText(/openai may charge for replies/)).toBeTruthy();
  });

  it("shows why a configured model was refused after terminal setup", async () => {
    const { host, exit } = setupHost(async (_workspace, path) =>
      json(
        200,
        path === "/models/refresh"
          ? {
              nodes: [],
              inherits: {
                strong: {
                  refused: "missing-capability",
                  detail: "This model needs a larger context window.",
                },
              },
            }
          : report(),
      ),
    );
    showSetup(host);
    await screen.findByText("No local service found yet.");
    fireEvent.click(screen.getByRole("button", { name: /Flagship AI/ }));
    await waitFor(() => expect(host.pty.open).toHaveBeenCalledOnce());
    exit(0);
    expect(await screen.findByText(/This model needs a larger context window/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  });

  it("can leave a failed setup without refreshing or opening a project", async () => {
    const serverFetch = vi.fn<HostPort["serverFetch"]>(async () => json(200, report()));
    const { host } = setupHost(serverFetch);
    host.pty.open = vi.fn(async () => {
      throw new Error("no PTY");
    });
    const explore = vi.fn();
    showSetup(host, vi.fn(), explore);
    await screen.findByText("No local service found yet.");
    fireEvent.click(screen.getByRole("button", { name: /On this computer/ }));
    expect(screen.getByText(/Install and open LM Studio or Ollama/)).toBeTruthy();
    expect(await screen.findByText(/terminal could not start/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Explore first" }));
    expect(explore).toHaveBeenCalledOnce();
    expect(serverFetch).toHaveBeenCalledTimes(1);
  });
});

it("keeps the chosen workspace while Keywork model setup uses the managed home", async () => {
  const { host } = setupHost(async () =>
    json(200, report({ provider: "openai", model: "current" })),
  );
  const open = vi.fn();
  host.pickFolder = async () => "C:/chosen-project";
  render(() => <OpenScreen host={host} failure={undefined} opening={undefined} onOpen={open} />);
  fireEvent.click(screen.getByRole("button", { name: "Set up a model" }));
  await screen.findByText("current");
  fireEvent.click(screen.getByRole("button", { name: "open a folder" }));
  expect(await screen.findByText("Folder to open after setup: C:/chosen-project")).toBeTruthy();
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Open this folder" }));
  expect(open).toHaveBeenCalledWith("C:/chosen-project");
  expect(host.pty.open).not.toHaveBeenCalled();
});

it("uses the latest folder if the user explores and then chooses another project", async () => {
  const { host } = setupHost(async () =>
    json(200, report({ provider: "openai", model: "current" })),
  );
  const picks = ["C:/first", "C:/second"];
  host.pickFolder = async () => picks.shift();
  const [failure, setFailure] = createSignal<OpenFailureView>();
  render(() => (
    <OpenScreen
      host={host}
      failure={failure()}
      opening={undefined}
      onOpen={(path) => {
        setFailure(plainOpenFailure(path, "A model is needed."));
      }}
    />
  ));
  fireEvent.click(screen.getByRole("button", { name: "Set up a model" }));
  await screen.findByText("current");
  fireEvent.click(screen.getByRole("button", { name: "open a folder" }));
  await screen.findByText("Folder to open after setup: C:/first");
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  fireEvent.click(screen.getByRole("button", { name: "open a folder" }));
  await screen.findByText("A model is needed.");
  fireEvent.click(screen.getByRole("button", { name: "Set up a model" }));
  expect(await screen.findByText("Folder to open after setup: C:/second")).toBeTruthy();
});

it("offers setting up a model as the one way on when a folder did not open for want of one, then opens that folder", async () => {
  const { host } = setupHost(async () =>
    json(200, report({ provider: "openai", model: "current" })),
  );
  const open = vi.fn();
  const keyless = openFailureView(
    "C:/work/keyless",
    {
      kind: "unresolved",
      message: "no inference provider is configured",
      nextAction: "run keywork connect",
    },
    keyworkProfile,
  );
  render(() => (
    <OpenScreen
      host={host}
      failure={keyless}
      opening={undefined}
      onOpen={open}
      onEnableRuntime={vi.fn()}
    />
  ));
  expect(screen.getByText("keyless did not open")).toBeTruthy();
  expect(screen.getByText("no model is connected")).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/inference provider|keywork connect/);
  expect(screen.queryByRole("button", { name: "Enable background work" })).toBeNull();
  expect(screen.getAllByRole("button", { name: "Set up a model" })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Set up a model" }));
  await screen.findByText("current");
  expect(screen.getByText("Folder to open after setup: C:/work/keyless")).toBeTruthy();
  expect(screen.queryByText("no model is connected")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open this folder" }));
  expect(open).toHaveBeenCalledWith("C:/work/keyless");
});

it("asks before enabling the managed runtime when setup needs background work", async () => {
  const { host } = setupHost(async () => json(200, report()));
  const available = host.openHome;
  if (available === undefined) throw new Error("Missing fixture home");
  let enabled = false;
  host.enableRuntime = vi.fn(async () => {
    enabled = true;
  });
  host.openHome = vi.fn<NonNullable<HostPort["openHome"]>>(async () =>
    enabled
      ? available()
      : {
          ok: false,
          failure: {
            kind: "unresolved",
            message: "Runtime consent is required.",
            nextAction: "Enable background work before opening your creature home or a project.",
          },
        },
  );
  render(() => <OpenScreen host={host} failure={undefined} opening={undefined} onOpen={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Set up a model" }));
  const enable = await screen.findByRole("button", { name: "Enable background work" });
  expect(host.enableRuntime).not.toHaveBeenCalled();
  fireEvent.click(enable);
  await screen.findByRole("heading", { name: "How would you like to connect a model?" });
  expect(host.enableRuntime).toHaveBeenCalledOnce();
  expect(host.openHome).toHaveBeenCalledTimes(2);
});

it("tabs from its heading to its own first choice, never back to the top of the pane around it", async () => {
  const laidOut = vi
    .spyOn(HTMLElement.prototype, "getClientRects")
    .mockReturnValue([{}] as unknown as DOMRectList);
  const { host } = setupHost(async () =>
    json(200, report({ provider: "openai", model: "current" })),
  );
  render(() => (
    <section>
      <button type="button">companion off</button>
      <ModelSetup
        host={host}
        workspace="C:/managed-home"
        heading="How would you like Wren to reply?"
        continueLabel="Open conversation"
        onContinue={vi.fn()}
        onExplore={vi.fn()}
      />
    </section>
  ));
  const continuing = await screen.findByRole("button", { name: "Open conversation" });
  const heading = screen.getByRole("heading", { name: "How would you like Wren to reply?" });
  expect(document.activeElement).toBe(heading);
  fireEvent.keyDown(heading, { key: "Tab" });
  expect(document.activeElement).toBe(continuing);
  laidOut.mockRestore();
});

function showSetup(host: HostPort, use = vi.fn(), explore = vi.fn()): void {
  render(() => (
    <ModelSetup
      host={host}
      workspace="C:/managed-home"
      heading="Connect a model"
      continueLabel="Continue"
      onContinue={use}
      onExplore={explore}
    />
  ));
}

function connectionDocument() {
  return json(200, {
    info: { version: "test", "x-keywork-contract": "1.46" },
    paths: {
      "/models/connections": { post: { operationId: "connectModel" } },
      "/models/starting": { put: { operationId: "chooseStartingModel" } },
    },
  });
}

function savedConnection() {
  return {
    connection: {
      name: "mill",
      endpoint: "https://mill.test/v1",
      verifiedAt: "now",
      models: ["local/chat", "audio"],
    },
    choices: ["mill/local/chat"],
    cannotTalk: ["mill/audio"],
    starting: { model: "mill/local/chat", configured: null },
    models: report(),
  };
}

function setupHost(
  serverFetch: HostPort["serverFetch"],
  document = () =>
    json(200, { info: { version: "test", "x-keywork-contract": "1.45" }, paths: {} }),
) {
  let onExit: ((exit: PtyExit) => void) | undefined;
  const browser = browserHost();
  const host: HostPort = {
    ...browser,
    serverFetch: async (workspace, path, init) =>
      path === "/doc" && init.method === "GET" ? document() : serverFetch(workspace, path, init),
    openHome: async () => ({
      ok: true,
      opened: {
        workspace: "C:/managed-home",
        serverLabel: "home",
        attached: false,
        version: "test",
        binary: undefined,
      },
    }),
    pty: {
      ...browser.pty,
      open: vi.fn(async () => ({ id: 1, title: "connect" })),
      onExit: (_id, listener) => {
        onExit = listener;
        return () => {
          onExit = undefined;
        };
      },
    },
  };
  return { host, exit: (exitCode: number) => onExit?.({ id: 1, exitCode, signal: undefined }) };
}

function json(status: number, body: unknown): ServerResponseHead {
  let bytes: Uint8Array | undefined = new TextEncoder().encode(JSON.stringify(body));
  return {
    status,
    statusText: "",
    headers: [["content-type", "application/json"]],
    read: async () => {
      const chunk = bytes;
      bytes = undefined;
      return chunk;
    },
    cancel: () => {
      bytes = undefined;
    },
  };
}

function report(
  selected?: { provider: string; model: string },
  loaded?: boolean,
  endpoint = "http://127.0.0.1:11434",
) {
  return {
    nodes:
      loaded === undefined
        ? []
        : [
            {
              servers: [
                {
                  kind: "ollama",
                  root: endpoint,
                  health: { state: "up" },
                  models: [
                    {
                      id: "local-model",
                      loaded,
                      health: { state: loaded ? "up" : "loading" },
                      classes: ["strong"],
                    },
                  ],
                },
              ],
            },
          ],
    inherits: selected === undefined ? undefined : { strong: selected },
    market: [{ kind: "openai" }, { kind: "openrouter" }],
  };
}
