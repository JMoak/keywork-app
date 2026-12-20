import { ServerRefusal } from "@keywork-app/client";

export interface Failure {
  readonly line: string;
  readonly detail?: string;
}

export function failureOf(error: unknown, line: string): Failure {
  if (error instanceof ServerRefusal) return { line: error.message };
  return { line, detail: error instanceof Error ? error.message : String(error) };
}
