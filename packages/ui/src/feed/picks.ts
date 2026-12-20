// Choices the keeper has not ruled on yet, each with its alternatives. The values in `feedPicks`
// are the design's picks; a ruling changes one line there.

// A second press on an item whose windows are out: by where he has been since they came out or
// were last brought forward (another window used meanwhile brings them forward, none takes them
// in), always take them in, or always bring them forward and leave taking them in to its own act.
export const secondPresses = ["by-where-he-has-been", "take-in", "bring-forward"] as const;

export type SecondPress = (typeof secondPresses)[number];

// When an item that does not need him may enter while the stead is behind his other work: the
// moment it happens, at his next pause, or with the next batch.
export const enteringPaces = ["at-once", "next-pause", "batches"] as const;

export type EnteringPace = (typeof enteringPaces)[number];

export interface FeedPicks {
  readonly secondPress: SecondPress;
  readonly pace: EnteringPace;
}

export const feedPicks: FeedPicks = { secondPress: "by-where-he-has-been", pace: "next-pause" };

export const feedTimes = {
  pauseIdleSeconds: 2,
  pauseAtMostMs: 20_000,
  batchEveryMs: 15 * 60_000,
  afterInputMs: 500,
  stoppedSettlesMs: 1_000,
  idleAskedEveryMs: 500,
  unattendedAfterSeconds: 60,
  undoTakeInMs: 5_000,
  stepBackWithinMs: 4_000,
  // How late the system's foreground probe may report a move: it looks every five seconds.
  foregroundSeenWithinMs: 5_000,
} as const;
