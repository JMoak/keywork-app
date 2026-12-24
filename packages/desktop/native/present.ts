import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pin from "../../../scripts/vignette.json" with { type: "json" };

export function verifiedPair(directory: string) {
  for (const name of ["pane-host", "panes-mover"] as const) {
    const file = join(directory, `kw-${name}.exe`);
    if (
      createHash("sha256").update(readFileSync(file)).digest("hex") !==
      pin.sha256[`kw-${name}-windows-x64.exe` as keyof typeof pin.sha256]
    ) {
      throw new Error("Vignette pair does not match the SDK");
    }
  }
  return join(directory, "kw-pane-host.exe");
}
