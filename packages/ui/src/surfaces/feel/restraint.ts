import type { SmallMove, SurfaceId } from "../port.ts";
import { type Level, liveliest, smallMoveMs, tellingMoves, tempered } from "./manner.ts";

export const restraintMetrics = { liveliestEveryMs: 10_000 } as const;

export interface Restraint {
  levelAllowed(creature: string, level: Level, now: number): Level;
  playedItsLiveliest(creature: string, now: number): void;
  movesAllowed(
    asked: readonly SmallMove[],
    now: number,
    keeperHolds: (id: SurfaceId) => boolean,
  ): SmallMove[];
  forget(id: SurfaceId): void;
}

// The liveliest effects play at most once in a while for a creature, and within that while the
// same act plays one level down. A window makes one small move at a time, and none while the
// keeper has hold of it: a move that tells something takes the place of whatever is playing,
// and one that only decorates waits for nothing and is dropped.
export function createRestraint(): Restraint {
  const lastLiveliest = new Map<string, number>();
  const moving = new Map<SurfaceId, number>();

  const stillMoving = (id: SurfaceId, at: number): number | undefined => {
    const untilMs = moving.get(id);
    return untilMs !== undefined && at < untilMs ? untilMs : undefined;
  };

  const mayStart = (move: SmallMove, at: number): boolean =>
    tellingMoves.has(move.name) || stillMoving(move.id, at) === undefined;

  return {
    levelAllowed: (creature, level, now) => {
      const last = lastLiveliest.get(creature);
      const tooSoon = last !== undefined && now - last < restraintMetrics.liveliestEveryMs;
      return level === liveliest && tooSoon ? tempered : level;
    },
    playedItsLiveliest: (creature, now) => void lastLiveliest.set(creature, now),
    movesAllowed: (asked, now, keeperHolds) =>
      asked.filter((move) => {
        const at = now + (move.atMs ?? 0);
        if (keeperHolds(move.id) || !mayStart(move, at)) return false;
        moving.set(move.id, at + smallMoveMs[move.name]);
        return true;
      }),
    forget: (id) => void moving.delete(id),
  };
}
