import type { ChoreAccept } from "../companion/port.ts";
import { hostFetch } from "../host/transport.ts";
import { choresOverFetch } from "../panes/chores/port.ts";
import type { ShellSeams } from "../panes/registry.ts";
import { choreAcceptedLine } from "./needs-you.ts";

export async function acceptHeldChore(
  shell: Pick<ShellSeams, "host" | "workspace">,
  accept: ChoreAccept,
): Promise<string> {
  const chores = choresOverFetch(hostFetch(shell.host, shell.workspace));
  const answer = await chores.accept(accept.creature, accept.routineId, accept.digest);
  return answer.ok ? choreAcceptedLine(accept.routineId) : answer.error;
}
