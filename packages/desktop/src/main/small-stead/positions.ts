import { z } from "zod";
import { storedPositionSchema } from "../companion/preferences.ts";
import type { FileSeams } from "../recents.ts";
import type { Positions } from "./placement.ts";

export const smallSteadBookSchema = z
  .object({
    version: z.literal(1),
    positions: z
      .record(z.string(), storedPositionSchema)
      .default({})
      .describe(
        "Where the keeper left the panel that shows the town on top of other apps, one place per layout of displays; exists so the panel stands where he put it when the same displays come back, and first stands at the foot of the right side of a layout it has not seen.",
      ),
  })
  .describe("The panel's memory of where it stood; it keeps nothing else.");

export interface PositionBook {
  read(): Promise<Positions>;
  write(positions: Positions): Promise<void>;
}

export function positionBook(file: string, seams: FileSeams): PositionBook {
  return {
    read: async () => positionsIn(await seams.readText(file)),
    write: async (positions) => {
      const temporary = `${file}.tmp`;
      const book = { version: 1, positions };
      await seams.writeText(temporary, `${JSON.stringify(book, null, 2)}\n`);
      await seams.rename(temporary, file);
    },
  };
}

export function positionsIn(text: string | undefined): Positions {
  if (text === undefined) return {};
  const parsed = smallSteadBookSchema.safeParse(tryJson(text));
  return parsed.success ? parsed.data.positions : {};
}

function tryJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
