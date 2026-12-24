import type { JobsReport, ServedRefusal } from "@keywork-app/protocol";
import { type RanchRequest, servedRefusalOf } from "./ranch.ts";

export interface JobsClient {
  jobs(): Promise<JobsReport | ServedRefusal>;
}

export const jobOperations = {
  jobs: "listJobs",
} as const satisfies Record<keyof JobsClient, string>;

export function jobsRoutes(request: RanchRequest): JobsClient {
  return {
    jobs: async () => {
      const response = await request("GET", "/jobs");
      return (await servedRefusalOf(response)) ?? ((await response.json()) as JobsReport);
    },
  };
}
