import type { ServerTicket } from "@keywork-app/client";
import { z } from "zod";
import type { RelayEnd, RelayHead, RelayRequest } from "../shared/channels.ts";

export interface RelaySeams {
  ticketFor(workspace: string): ServerTicket | undefined;
  fetch(input: string, init: RequestInit): Promise<Response>;
  suspect?: ((workspace: string) => void) | undefined;
}

export interface RelaySink {
  chunk(requestId: number, bytes: Uint8Array): void;
  end(end: RelayEnd): void;
}

export interface ServerRelay {
  start(input: unknown, sink: RelaySink): Promise<RelayHead>;
  abort(requestId: unknown): void;
  abortAll(): void;
}

export function serverRelay(seams: RelaySeams): ServerRelay {
  const inFlight = new Map<number, AbortController>();
  return {
    start: async (input, sink) => {
      const request = relayRequest.parse(input);
      const ticket = seams.ticketFor(request.workspace);
      if (ticket === undefined) {
        return refused(request, sink, `no server is open for ${request.workspace}`);
      }
      const url = relayUrl(ticket, request.path);
      if (url === undefined) return refused(request, sink, "invalid server path");
      const headers = new Headers(request.headers);
      headers.set("authorization", `Bearer ${ticket.token}`);
      const controller = new AbortController();
      inFlight.set(request.requestId, controller);
      let response: Response;
      try {
        response = await seams.fetch(url, {
          method: request.method,
          headers: Object.fromEntries(headers),
          ...(request.body !== undefined && { body: request.body }),
          signal: controller.signal,
        });
      } catch (cause) {
        inFlight.delete(request.requestId);
        if (!controller.signal.aborted) seams.suspect?.(request.workspace);
        return refused(request, sink, `the server did not answer: ${messageOf(cause)}`);
      }
      const broken = (): void => {
        if (!controller.signal.aborted) seams.suspect?.(request.workspace);
      };
      void pump(response, request.requestId, sink, broken, () =>
        inFlight.delete(request.requestId),
      );
      return {
        status: response.status,
        statusText: response.statusText,
        headers: [...response.headers.entries()],
      };
    },
    abort: (input) => {
      const id = requestId.safeParse(input);
      if (!id.success) return;
      inFlight.get(id.data)?.abort();
      inFlight.delete(id.data);
    },
    abortAll: () => {
      for (const controller of inFlight.values()) controller.abort();
      inFlight.clear();
    },
  };
}

export const relayRefusedStatus = 503;

const requestId = z.int().positive();
const relayRequest = z.object({
  requestId,
  workspace: z.string().min(1),
  path: z.string(),
  method: z.string().min(1),
  headers: z.record(z.string(), z.string()),
  body: z.string().optional(),
});

function relayUrl(ticket: ServerTicket, path: string): string | undefined {
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) return;
  if (/[\t\r\n]/.test(path)) return;
  const base = new URL(ticket.url);
  const url = new URL(path, base);
  return url.origin === base.origin ? url.href : undefined;
}

async function pump(
  response: Response,
  requestId: number,
  sink: RelaySink,
  broken: () => void,
  done: () => void,
): Promise<void> {
  const body = response.body;
  if (body === null) {
    done();
    sink.end({ requestId });
    return;
  }
  const reader = body.getReader();
  try {
    for (;;) {
      const { value, done: finished } = await reader.read();
      if (finished) break;
      sink.chunk(requestId, value);
    }
    sink.end({ requestId });
  } catch (cause) {
    broken();
    sink.end({ requestId, error: messageOf(cause) });
  } finally {
    done();
  }
}

function refused(
  request: Pick<RelayRequest, "requestId">,
  sink: RelaySink,
  detail: string,
): RelayHead {
  sink.chunk(request.requestId, refusalBody(detail));
  sink.end({ requestId: request.requestId });
  return {
    status: relayRefusedStatus,
    statusText: detail,
    headers: [["content-type", "application/json"]],
  };
}

function refusalBody(detail: string): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ error: detail }));
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
