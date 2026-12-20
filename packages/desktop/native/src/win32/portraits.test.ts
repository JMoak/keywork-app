import { expect, test } from "bun:test";
import { kits } from "../../../../habitat/src/block/index.ts";
import { wcagContrast } from "../../../../ui/src/theme/contrast.ts";
import { mixOklab } from "../../../../ui/src/theme/oklab.ts";
import { keyworkDay, keyworkNight } from "../../../../ui/src/theme/themes.ts";
import { portraits } from "./portraits.ts";

test("every name in the native palette stays readable on lifted rows", () => {
  const night = keyworkNight.tokens;
  const bytes = portraits(
    mixOklab(night.background, night.panel, 0.56),
    keyworkDay.tokens.background,
  );
  let offset = 7 * 3;
  for (const _kit of kits) {
    for (const { tokens } of [keyworkNight, keyworkDay]) {
      for (let coat = 0; coat < 8; coat++, offset += 8 * 3) {
        const ink = `#${bytes.subarray(offset, offset + 3).toString("hex")}`;
        expect(wcagContrast(ink, tokens.panelLift)).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});
