import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { expectedContract } from "../../../src/main/serve-process.ts";
import { session } from "../../bridge.ts";
import { openStead, type ReaderPlace, readerUserData } from "../../front-door.ts";
import { editorsIn } from "../../out.ts";
import { draftsFolderName, draftsIn } from "../../pictures.ts";
import { keptFolderName, keptIn } from "../../pictures-kept.ts";

export const readerEntry = import.meta.path;

if (import.meta.main) {
  const args = process.argv.slice(2);
  // A setup asks this before it puts an engine beside the reader.
  if (args.length === 1 && args[0] === "--contract") {
    console.log(expectedContract);
    process.exit(0);
  }
  const opening = openingOf(args);
  if (opening === undefined) process.exit(2);
  const send = (line: string) => process.stdout.write(`${line}\n`);
  const place: ReaderPlace = {
    directory: dirname(process.execPath),
    environment: process.env,
    platform: process.platform,
    home: homedir(),
  };
  const stead = opening.kind === "home" ? openStead(place, send) : undefined;
  const folder = opening.kind === "home" ? opening.folder : undefined;
  // The pictures of unsent messages, and beside them those of sent ones, lie under the reader's
  // own data folder. The sample keeps its own apart, among the temporary files, so that it leaves
  // nothing where his real work is kept.
  const data =
    opening.kind === "home" ? readerUserData(place) : join(tmpdir(), "stead-native-sample");
  const drafts = draftsIn(join(data, draftsFolderName));
  const kept = keptIn(join(data, keptFolderName));
  // A draft nobody sent for a week is nobody's any more.
  void drafts.sweep();
  // What leaves the window. A home looks for his editors where this machine keeps its programs;
  // the sample looks nowhere, and has made-up projects among the temporary files.
  const outside =
    opening.kind === "home" ? { finder: editorsIn(process.env) } : { work: join(data, "work") };
  const connection = session(
    folder,
    send,
    stead?.attach,
    undefined,
    undefined,
    drafts,
    kept,
    outside,
  );
  const input = createInterface({ input: process.stdin });
  input.on("line", connection.receive);
  input.once("close", () => {
    connection.dispose();
    void Promise.resolve(stead?.close()).finally(() => process.exit(0));
  });
}

type Opening = { kind: "sample" } | { kind: "home"; folder?: string };

function openingOf(args: readonly string[]): Opening | undefined {
  const [flag, folder, ...rest] = args;
  if (rest.length > 0) return undefined;
  if (flag === "--sample" && folder === undefined) return { kind: "sample" };
  if (flag === "--last" && folder === undefined) return { kind: "home" };
  if (flag === "--workspace" && folder) return { kind: "home", folder };
  return undefined;
}
