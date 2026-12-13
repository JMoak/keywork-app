import type { KeyworkClient } from "@keywork-app/client";
import type { FeedItem, FileReading, SessionDetail } from "@keywork-app/protocol";
import { sameFolder } from "../feed/order.ts";

export interface ResultReader {
  readonly client: Pick<KeyworkClient, "file" | "session">;
  readonly workspace: string;
}

export interface NativeResult {
  readonly file: number;
  readonly files: readonly string[];
  readonly reading?: FileReading | "unavailable";
}

const previewBytes = 64 * 1024;

export async function readNativeResult(
  item: FeedItem,
  reader: ResultReader,
  file = 0,
  current: () => boolean = () => true,
): Promise<NativeResult> {
  const empty = { files: [], file: 0 };
  if (item.state !== "delivered" && item.state !== "replied") return empty;
  const { client, workspace } = reader;
  const offered = [
    ...item.files.map(({ path }) => path),
    ...(item.set?.things
      .filter((entry) => entry.kind === "file" || entry.kind === "diff")
      .map(({ ref }) => ref) ?? []),
  ];
  if (
    item.project !== null ||
    !item.directory ||
    !workspace ||
    sameFolder(item.directory) !== sameFolder(workspace)
  )
    return offered.length ? { ...empty, reading: "outside-scope" } : empty;
  try {
    if (!current()) return empty;
    const paths = offered.length ? offered : await writtenFiles(item, reader);
    if (!current() || !paths.length) return empty;
    const files = [...new Set(paths.map(relativePath).filter((path) => path !== undefined))];
    if (!files.length) return { ...empty, reading: "outside-scope" };
    const index = Number.isSafeInteger(file) ? Math.max(0, Math.min(file, files.length - 1)) : 0;
    const path = files[index];
    if (path === undefined) return empty;
    const result = { files, file: index };
    const reading = await client
      .file(path, { from: 0, to: previewBytes })
      .catch(() => "unavailable" as const);
    if (!current()) return empty;
    if (
      typeof reading !== "string" &&
      (reading.path !== path ||
        reading.from !== 0 ||
        reading.to > previewBytes ||
        reading.text.length > previewBytes ||
        reading.encoding !== "utf-8")
    )
      return { ...result, reading: "unavailable" };
    return { ...result, reading };
  } catch {
    return { ...empty, reading: "unavailable" };
  }
}

function relativePath(path: string): string | undefined {
  if (!path || path.length > 4096 || /[<>:"|?*\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(path)) return;
  const relative = path.replaceAll("\\", "/").replace(/^\.\//, "");
  for (const part of relative.split("/")) {
    if (!part || /[. ]$/.test(part) || /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part))
      return;
  }
  return relative;
}

async function writtenFiles(item: FeedItem, reader: ResultReader): Promise<string[]> {
  if (
    item.state !== "delivered" ||
    item.about.kind !== "conversation" ||
    !item.about.turn ||
    !item.session ||
    !item.delivery
  )
    return [];
  const session = await reader.client.session(item.session);
  if (
    !session ||
    session.id !== item.session ||
    sameFolder(session.cwd) !== sameFolder(reader.workspace)
  )
    return [];
  const turn = item.about.turn;
  const marks = session.outcomes?.filter((mark) => mark.entryId === turn);
  const mark = marks?.[0];
  if (
    marks?.length !== 1 ||
    !mark ||
    mark.outcome !== "completed" ||
    mark.delivery !== item.delivery ||
    session.messages[mark.index]?.role !== "user"
  )
    return [];
  return completedWrites(session, mark.index);
}

function completedWrites(session: SessionDetail, start: number): string[] {
  const calls = new Map<string, string | undefined>();
  const finished = new Set<string>();
  for (let at = start + 1; at < session.messages.length; at++) {
    const message = session.messages[at];
    if (!message || message.role === "user") break;
    for (const part of message.parts) {
      if (part.type === "tool-call" && message.role === "assistant") {
        const path = part.arguments.path;
        const eligible = part.callId && !calls.has(part.callId) && part.name === "write";
        calls.set(part.callId, eligible && typeof path === "string" ? path : undefined);
      } else if (part.type === "tool-result" && message.role === "tool") {
        if (!calls.has(part.callId) || finished.has(part.callId) || part.isError !== false)
          calls.set(part.callId, undefined);
        finished.add(part.callId);
      }
    }
  }
  return [...finished].flatMap((id) => calls.get(id) ?? []);
}
