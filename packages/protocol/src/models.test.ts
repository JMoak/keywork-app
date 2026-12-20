import { expect, it } from "vitest";
import { modelConnectionRoutes } from "./models.ts";
import { operationIds, routes } from "./routes.ts";

it("requires the two connection operations of the pinned server", () => {
  expect(modelConnectionRoutes).toEqual([
    { method: "POST", path: "/models/connections", operationId: "connectModel" },
    { method: "PUT", path: "/models/starting", operationId: "chooseStartingModel" },
  ]);
  for (const route of modelConnectionRoutes) {
    expect(operationIds).toContain(route.operationId);
    expect(routes).toContainEqual(route);
  }
});
