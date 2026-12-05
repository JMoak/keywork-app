export type Turn = 1 | -1;

export interface Signature {
  readonly turn: Turn;
  readonly pace: number;
  readonly reach: number;
}

export const signatureMetrics = { paceLean: 0.1, reaches: 4 } as const;

export const plainSignature: Signature = { turn: 1, pace: 1, reach: 0 };

export function signatureOf(creature: string | undefined): Signature {
  if (creature === undefined || creature === "") return plainSignature;
  const { paceLean, reaches } = signatureMetrics;
  const turn = shareOf(creature, "turn") < 0.5 ? 1 : -1;
  const lean = (shareOf(creature, "pace") * 2 - 1) * paceLean;
  return {
    turn,
    pace: Number((1 + lean).toFixed(3)),
    reach: Math.floor(shareOf(creature, "reach") * reaches),
  };
}

function shareOf(creature: string, trait: string): number {
  return hashOf(`${trait}:${creature}`) / 2 ** 32;
}

// FNV-1a over UTF-16 code units, with a final avalanche so ids that differ by one letter part ways.
function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at += 1) {
    hash ^= text.charCodeAt(at);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  return hash >>> 0;
}
