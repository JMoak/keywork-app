import type { FeedItem, FeedThing } from "@keywork-app/protocol";
import { describe, expect, it } from "vitest";
import { companionItemOf } from "../small-stead/companion-item.ts";
import { saidOnce, setChipOf } from "./look.ts";
import { feedItem, inState } from "./testing.ts";

function thing(standing: FeedThing["standing"], kind: FeedThing["kind"], at = 0): FeedThing {
  return {
    setting: standing === "planned" ? null : `setting-${kind}-${at}`,
    standing,
    kind,
    ref: `${kind}-${at}`,
    title: null,
  };
}

function withSet(item: FeedItem, things: readonly FeedThing[]): FeedItem {
  return {
    ...item,
    set: { by: "engine", out: things.some((each) => each.standing === "out"), things },
  };
}

const itsConversation = thing("planned", "thread");

describe("what an item says is ready", () => {
  it("says nothing of a set that is only the work's own conversation, working or done", () => {
    const working = withSet(feedItem("hinges", 1), [itsConversation]);
    const replied = withSet(inState(feedItem("pears", 2), "replied", 2), [itsConversation]);
    expect(setChipOf(working, true)).toBeUndefined();
    expect(setChipOf(replied, false)).toBeUndefined();
  });

  it("counts what a creature showed and left ready, and a delivery's changes, never the conversation", () => {
    const shown = withSet(feedItem("hedges", 3), [
      thing("ready", "note", 1),
      thing("ready", "note", 2),
      itsConversation,
    ]);
    const delivered = withSet(inState(feedItem("harvest", 4), "delivered", 4), [
      thing("planned", "diff", 1),
      thing("planned", "diff", 2),
      itsConversation,
    ]);
    expect(setChipOf(shown, true)?.words).toBe("2 ready");
    expect(setChipOf(delivered, false)?.words).toBe("2 things ready");
    expect(setChipOf(withSet(feedItem("one", 5), [thing("ready", "file")]), false)?.words).toBe(
      "1 thing ready",
    );
  });

  it("says what is out, and beside it only what is ready in the same sense", () => {
    const out = withSet(feedItem("fences", 6), [thing("out", "note", 1), itsConversation]);
    const outAndReady = withSet(feedItem("seedlings", 7), [
      thing("out", "note", 1),
      thing("ready", "note", 2),
      itsConversation,
    ]);
    expect(setChipOf(out, true)).toEqual({ words: "1 out", out: true });
    expect(setChipOf(outAndReady, true)?.words).toBe("1 out · 1 ready");
  });
});

describe("a title and a line said once", () => {
  it("lets the line stand alone where the title was cut from its start, as an honour's is", () => {
    expect(
      saidOnce(
        "Worked through the night: …",
        "Worked through the night: a turn finished at 03:49 on 6 December 2026, this...",
      ),
    ).toEqual({ title: false, line: true });
    expect(
      saidOnce("A hamlet: three creatures stand…", "A hamlet: three creatures standing at once."),
    ).toEqual({ title: false, line: true });
  });

  it("keeps the title alone where the line only repeats it, or there is no line", () => {
    expect(saidOnce("Oil the gate hinges", "Oil the gate hinges.")).toEqual({
      title: true,
      line: false,
    });
    expect(saidOnce("Oil the gate hinges", null)).toEqual({ title: true, line: false });
  });

  it("shows both where each says something of its own, a shared start of a word included", () => {
    expect(saidOnce("Gather Fences", "The fences are noted.")).toEqual({ title: true, line: true });
    expect(saidOnce("Count", "Counting the sheep")).toEqual({ title: true, line: true });
  });

  it("says the companion's working work once, and an honour's words once", () => {
    const facts = {
      nameOf: (slug: string) => (slug === "osk" ? "Moss" : slug),
      answersFor: () => [],
    };
    const working = feedItem("hinges", 8, { title: "Oil the gate hinges" });
    expect(companionItemOf(working, facts)).toMatchObject({
      title: "Moss · Oil the gate hinges",
      line: "working",
    });
    const honour = inState(
      feedItem("night", 9, {
        title: "Worked through the night: …",
        line: {
          text: "Worked through the night: a turn finished at 03:49.",
          by: "engine",
          at: "2026-12-05T10:09:00.000Z",
          since: "2026-12-05T10:09:00.000Z",
        },
      }),
      "earned",
      9,
    );
    expect(companionItemOf(honour, facts)).toMatchObject({
      title: "Moss",
      line: "earned · Worked through the night: a turn finished at 03:49.",
    });
  });
});
