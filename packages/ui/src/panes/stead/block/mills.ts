import { type MillSummary, project } from "@keywork-app/habitat";
import type { Waiting } from "@keywork-app/habitat/block";
import type { ModelsReport, NodeModels } from "@keywork-app/protocol";
import { createEffect } from "solid-js";
import type { ModelsReading } from "../../../shell/models.ts";
import type { HabitatWorld } from "../habitat.ts";

export function followTheMill(
  habitat: HabitatWorld,
  models: ModelsReading,
  waiting: () => readonly Waiting[],
): void {
  createEffect(() => {
    const here = thisMachine(models.report());
    if (here === undefined) return;
    const servers = millsOn(here, someoneWaitsOnALocalModel(waiting()));
    const ts = new Date().toISOString();
    habitat.update((world) =>
      project(world, { type: "keeper.mills", ts, node: here.node, servers }),
    );
  });
}

// The engine lists the machine it runs on first, then the machines its connections reach.
export function thisMachine(report: ModelsReport | undefined): NodeModels | undefined {
  return report?.nodes[0];
}

export function millsOn(node: NodeModels, awaited: boolean): MillSummary[] {
  return node.servers
    .filter((server) => server.health.state !== "down")
    .map((server) => ({
      id: server.root,
      name: server.connection ?? server.kind,
      loaded: server.models.filter((model) => model.loaded).map((model) => model.id),
      busy: awaited || server.health.state === "saturated",
    }));
}

function someoneWaitsOnALocalModel(waiting: readonly Waiting[]): boolean {
  return waiting.some((wait) => !wait.cloud && wait.reason === "busy");
}
