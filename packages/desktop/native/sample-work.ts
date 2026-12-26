// The offline sample's work: made-up projects, jobs, conversations and files. Nothing here comes
// from a real workspace, and nothing it describes ever runs.

import type { ChangedFile } from "@keywork-app/protocol";
import type { Deed } from "./deeds.ts";
import type { JobState } from "./jobs.ts";
import type { Choice } from "./picks.ts";
import type { Offer } from "./programs.ts";
import type { Question } from "./questions.ts";
import { bookingFormJob } from "./sample-long.ts";
import { sampleMark, samplePictures } from "./sample-pictures.ts";
import type { ChatLine } from "./talk.ts";

/** Something said, and when, for his own words. */
export type Said = ChatLine & { readonly at?: number };
export type Part = Said | Deed;

export interface SampleJob {
  readonly id: string;
  readonly title: string;
  readonly project: string;
  readonly creature: string;
  readonly state: JobState;
  readonly at: number;
  readonly branch: string;
  readonly parts: readonly Part[];
  readonly files?: readonly ChangedFile[];
  /** The model that does it, by its id among the sample's; the usual one where none is said. */
  readonly agent?: string;
  /** Words of his that wait until it is done with what it is at, in their order. */
  readonly waiting?: readonly Waits[];
}

/** Words that wait, and the pictures that went with them. */
export interface Waits {
  readonly text: string;
  readonly pictures?: readonly { path: string; width: number; height: number }[];
}

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

const user = (at: number, text: string): Said => ({ role: "user", text, at });
const reply = (text: string): Said => ({ role: "assistant", text });
const did = (tool: string, subject: string, ms: number, more: Partial<Deed> = {}): Deed => ({
  tool,
  subject,
  state: "did",
  ms,
  ...more,
});

/** The files Pip's job touches, before and after, whose hunks the side panel shows. */
export const invitationFiles: readonly ChangedFile[] = [
  {
    path: "src/invitation.tsx",
    before: invitation(false),
    after: invitation(true),
    truncated: false,
  },
  { path: "src/times.ts", before: times(false), after: times(true), truncated: false },
];

/** The quiet day: three creatures, six jobs in three projects. */
export function quietJobs(now: number): SampleJob[] {
  const invitationSource = invitation(false).split("\n");
  return [
    {
      id: "sample-times",
      title: "Show the times on the invitation",
      project: "garden-site",
      creature: "Pip",
      state: "working",
      at: now - 2 * minute - 5_000,
      branch: "pip/times",
      files: invitationFiles,
      parts: [
        user(
          now - 2 * minute - 5_000,
          "The invitation says when the garden opens but not when the talk starts. Put both on the card, in the reader's own time zone.",
        ),
        reply(
          // A file with its line, a page on the web and a file named plainly: each is a press
          // that leaves the window. `event.opens` and `localhost:3000` are written the same ways
          // and are no files.
          "Both times live in `src/times.ts:2`, so I will format them there, the way [the page on time zones](https://developer.mozilla.org/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat) has it, and show them together under the date in `src/invitation.tsx`, from `event.opens` and the talk's own start. The card already has room for a second line; it is up on `localhost:3000`.",
        ),
        did("read", "src/invitation.tsx", 210, { output: invitationSource.slice(0, 48) }),
        did("read", "src/times.ts", 90, { output: times(false).split("\n") }),
        did("read", "src/layout.tsx", 120, {
          output: ["export function Layout(props) {", "  …", "}"],
        }),
        did("read", "src/event.ts", 80, { output: ["export interface GardenEvent {", "  …", "}"] }),
        did("read", "test/invitation.test.ts", 140, {
          output: ['test("the card", () => {', "  …"],
        }),
        did("read", "README.md", 60, { output: ["# garden-site", "", "The garden's own pages."] }),
        did("edit", "src/invitation.tsx", 640, {
          added: 18,
          deleted: 4,
          output: ["Changed 3 places in src/invitation.tsx."],
        }),
        did("bash", "bun test invitation", 4_300, {
          note: "12 passed",
          output: [
            "bun test v1.3.14",
            "",
            "test/invitation.test.ts:",
            "✓ the card says when the doors open",
            "✓ the card says when the talk starts",
            "✓ both times are in the reader's zone",
            "",
            " 12 pass",
            " 0 fail",
            "Ran 12 tests across 1 file. [412.00ms]",
          ],
        }),
        { tool: "edit", subject: "src/times.ts", state: "doing", since: now - 8_000 },
      ],
    },
    {
      id: "sample-menu",
      title: "Fix the menu on phones",
      project: "garden-site",
      creature: "Osk",
      state: "delivered",
      at: now - hour - 4 * minute,
      branch: "osk/menu",
      files: [
        {
          path: "src/menu.tsx",
          before: "const [open, setOpen] = useState(true);\n\nreturn <nav hidden={!open} />;\n",
          after:
            "const [open, setOpen] = useState(false);\nuseOutsidePress(() => setOpen(false));\n\nreturn <nav hidden={!open} />;\n",
          truncated: false,
        },
      ],
      parts: [
        user(
          now - hour - 20 * minute,
          "On a phone the menu covers the whole page. Can it close again?",
        ),
        did("read", "src/menu.tsx", 120),
        did("read", "src/layout.tsx", 90),
        did("edit", "src/menu.tsx", 480, { added: 2, deleted: 1 }),
        did("bash", "bun test menu", 3_100, { note: "9 passed" }),
        reply(
          "The menu now closes when you choose a page or press outside it. I tried it 360 and 414 wide.",
        ),
      ],
    },
    {
      id: "sample-photos",
      title: "Compress the header photos",
      project: "garden-site",
      creature: "Pip",
      state: "delivered",
      at: now - 4 * hour - 10 * minute,
      branch: "pip/photos",
      parts: [
        user(now - 5 * hour, "The front page loads slowly. I think it is the photos."),
        did("bash", "bun scripts/photos.ts public/header", 9_400, { note: "3 written" }),
        reply(
          "It was. The three header photos went from 4.2 MB to 610 KB, and I cannot see a difference side by side.",
        ),
      ],
    },
    {
      id: "sample-sundays",
      title: "Take bookings on Sundays",
      project: "booking-api",
      creature: "Moss",
      state: "working",
      at: now - 6 * minute - 5_000,
      branch: "moss/sundays",
      parts: [
        user(now - 6 * minute - 5_000, "People ask for Sundays. Please open them for bookings."),
        reply("I will add Sunday to the opening hours and check what else counts the days."),
        did("grep", "openingHours", 160),
        did("read", "src/hours.ts", 80),
        did("read", "src/calendar.ts", 110),
        { tool: "bash", subject: "bun test hours", state: "doing", since: now - 21_000 },
      ],
      // He wrote again while it worked: his words wait, in sight, until it is done with this.
      waiting: [{ text: "Keep Saturday's hours as they are." }],
    },
    {
      id: "sample-dates",
      title: "Move to the new date library",
      project: "booking-api",
      creature: "Moss",
      state: "stopped",
      at: now - 3 * hour - 5 * minute,
      branch: "moss/dates",
      parts: [
        user(now - 3 * hour - 30 * minute, "Can we drop the old date library this week?"),
        did("read", "package.json", 60),
        did("bash", "bun test", 12_800, { state: "slip", note: "3 failed" }),
        { role: "failure", text: "Stopped: three tests expect the old library's rounding." },
      ],
    },
    {
      id: "sample-notes",
      title: "Sort the March meeting notes",
      project: "notes",
      creature: "Osk",
      state: "delivered",
      at: pastMonday(now),
      branch: "",
      parts: [
        user(pastMonday(now) - hour, "Put the March notes in order and list what we decided."),
        did("read", "march.md", 90),
        did("write", "march-decisions.md", 210, { added: 31, deleted: 0 }),
        reply("The notes run by date now, and the seven decisions stand in `march-decisions.md`."),
      ],
    },
  ];
}

/** What Moss asks before it opens Sundays. */
/** Why the open job asks before it adds a package, as a program says it. */
export const sampleReason =
  "`src/times.ts` needs the reader's own time zone, and `date-fns` leaves that to this package.";

export const sundayQuestions: readonly Question[] = [
  {
    header: "Sunday hours",
    text: "Which hours should Sundays have?",
    several: false,
    own: true,
    choices: [
      { name: "10 to 4", note: "The hours the café keeps on a Sunday." },
      { name: "The same as Saturday", note: "9 to 6, with the last walk at 5." },
      { name: "Mornings only", note: "9 to 1." },
    ],
  },
  {
    header: "Who to tell",
    text: "Who should hear that Sundays are open?",
    several: true,
    own: true,
    choices: [
      { name: "Members", note: "214 people on the members' list." },
      { name: "Staff", note: "The nine who work weekends." },
      { name: "Everyone who asked", note: "17 people wrote in about Sundays." },
    ],
  },
];

const busyProjects: readonly (readonly [project: string, ...titles: string[]])[] = [
  [
    "garden-site",
    "Check the garden paths",
    "Show the opening times in the footer",
    "Make the gallery load faster",
    "Fix the menu on phones",
    "Write the page for the winter walk",
    "Let visitors print the map",
    "Remove the old event banner",
    "Say when the café is closed",
    "Check every link on the visiting page",
  ],
  [
    "booking-api",
    "Take bookings on Sundays",
    "Stop two people taking the same place",
    "Send a reminder the day before a walk",
    "Move to the new date library",
    "Let groups book in one go",
    "Refund a cancelled walk by itself",
    "Count the walks that were full",
  ],
  [
    "notes",
    "Sort the March meeting notes",
    "List what we decided in autumn",
    "Find the plan for the new greenhouse",
    "Turn the sketches into a page",
  ],
  [
    "greenhouse-sensors",
    "Read the temperature every minute",
    "Warn when the door stays open",
    "Keep a week of readings",
    "Draw the night's temperatures",
    "Replace the battery check",
    "Explain why sensor four goes quiet",
  ],
  [
    "seed-catalogue",
    "Add the spring seeds",
    "Merge the two lists of beans",
    "Show which seeds are sold out",
    "Fix the prices with commas",
    "Sort the herbs by season",
    "Check the Latin names",
    "Print labels for the trays",
    "Say how deep to sow each seed",
  ],
  [
    "newsletter",
    "Write the December letter",
    "Fix the pictures in dark mail apps",
    "Remove addresses that bounce",
    "Try a shorter subject line",
    "Send it on Sunday mornings",
    "Count who opened the last one",
  ],
];

/**
 * A request one of the busy day's jobs waits with, besides the first job's: each shows the card
 * another way. The answers are worded as the two programs word theirs.
 */
export interface SampleAsk {
  readonly id: string;
  readonly title: string;
  readonly project: string;
  /** Whose job it is, by its seat among the sixteen. */
  readonly seat: number;
  readonly said: string;
  readonly tool: "bash" | "edit" | "file_change";
  /** The command, the file, or the folder of files a program has not listed yet. */
  readonly subject: string;
  /** A change to a file: its text before and after. */
  readonly change?: { readonly before: string; readonly after: string };
  readonly offers: readonly Offer[];
  readonly reason?: string;
  /** The model that asks, where it is not the usual one: its program's own answers are these. */
  readonly agent?: string;
}

const teaCommand = "printf 'matcha\\n' >> teas.txt && cat teas.txt";
const teaFolder =
  "C:\\Users\\keeper\\AppData\\Local\\Temp\\claude\\newsletter-drafts\\2026-autumn\\tea-shop\\orders";

/** Thirty lines: a list written to a file, then the script that reads it. */
const openDayCommand = [
  "cat > open-day.csv <<'EOF'",
  "walk,plot,leaves,places",
  ...Array.from({ length: 26 }, (_, i) => {
    const plot = ["North path", "Orchard", "Fern house", "Courtyard"][i % 4];
    const hour = 9 + Math.floor(i / 4);
    return `walk-${i + 1},${plot},${hour}:${i % 2 ? "30" : "00"},${8 + ((i * 5) % 9)}`;
  }),
  "EOF",
  "bun run scripts/open-day.ts open-day.csv --dry-run",
].join("\n");

const menuBefore = [
  "export function Menu({ pages }: MenuProps) {",
  "  const [open, setOpen] = useState(true);",
  "  return (",
  "    <nav hidden={!open}>",
  "      {pages.map((page) => (",
  "        <a key={page.path} href={page.path}>",
  "          {page.name}",
  "        </a>",
  "      ))}",
  "    </nav>",
  "  );",
  "}",
].join("\n");
const menuAfter = menuBefore
  .replace("useState(true);", "useState(false);\n  useOutsidePress(() => setOpen(false));")
  .replace("href={page.path}>", "href={page.path} onClick={() => setOpen(false)}>");

export const busyAsks: readonly SampleAsk[] = [
  {
    id: "sample-ask-tea",
    title: "Add matcha to the tea list",
    project: "newsletter",
    seat: 12,
    said: "Matcha is missing from the tea list. Add it and show me the list.",
    tool: "bash",
    subject: teaCommand,
    offers: [
      { id: "allow", label: "Allow", plain: "allow" },
      {
        id: "allow-1",
        label: `Allow, and don't ask again about commands like \`${teaCommand}\` in this conversation`,
      },
      { id: "allow-2", label: `Allow, and let it work in ${teaFolder} in this conversation` },
      { id: "deny", label: "Deny", plain: "deny" },
      { id: "stop", label: "Deny and stop" },
    ],
  },
  {
    id: "sample-ask-open-day",
    title: "Fill the open day's walks",
    project: "booking-api",
    seat: 4,
    said: "Put the open day's twenty-six walks into the booking list. Try it without saving first.",
    agent: "gpt",
    tool: "bash",
    subject: openDayCommand,
    reason: "The script writes to the booking list, so it wants a look at what it would add first.",
    offers: [
      { id: "accept", label: "Allow", plain: "allow" },
      {
        id: "acceptForSession",
        label: "Allow for this session",
        note: "Codex does not ask about this command again in this session.",
      },
      { id: "decline", label: "Decline", note: "Codex goes on without it.", plain: "deny" },
      { id: "cancel", label: "Stop", note: "Declines it and ends this turn." },
    ],
  },
  {
    id: "sample-ask-menu",
    title: "Close the menu after a choice",
    project: "garden-site",
    seat: 3,
    said: "The menu stays open after I pick a page. It should close, and when I press beside it.",
    tool: "edit",
    subject: "src/menu.tsx",
    change: { before: menuBefore, after: menuAfter },
    offers: [
      { id: "allow", label: "Allow", plain: "allow" },
      { id: "allow-1", label: "Allow, and use “Accept edits” in this conversation" },
      { id: "deny", label: "Deny", plain: "deny" },
      { id: "stop", label: "Deny and stop" },
    ],
  },
  {
    // Codex asks leave to change files before it says which: it names their folder and why.
    id: "sample-ask-prices",
    title: "Round the catalogue's prices",
    project: "seed-catalogue",
    seat: 9,
    said: "Round every price in the catalogue to the nearest five pence.",
    agent: "gpt",
    tool: "file_change",
    subject: "C:\\Users\\keeper\\work\\seed-catalogue\\prices",
    reason: "The price lists are outside the folder this conversation may write in.",
    offers: [
      { id: "accept", label: "Allow", plain: "allow" },
      {
        id: "acceptForSession",
        label: "Allow for this session",
        note: "Codex does not ask about changes here again in this session.",
      },
      { id: "decline", label: "Decline", note: "Codex goes on without it.", plain: "deny" },
      { id: "cancel", label: "Stop", note: "Declines it and ends this turn." },
    ],
  },
];

/** Whose project is whose: neighbours along the street share one. */
const busyHands = [0, 1, 0, 0, 1, 2, 2, 3, 3, 4, 4, 5, 5, 4, 4, 5];

const busyStates: readonly JobState[] = [
  "working",
  "delivered",
  "replied",
  "stopped",
  "delivered",
  "working",
  "replied",
  "delivered",
];

/** Which of the busy day's jobs is the long one: the first creature's second, a delivery. */
const longJob = 16;

/**
 * Which of the busy day's jobs he wrote to twice while it worked, and what waits there: words
 * alone, and words with a picture.
 */
const waitingJob = 1;

/**
 * Which of the busy day's jobs no agent program works: the engine works it itself, on the small
 * model of this computer. It is at work, and words sent to it while it works only ever wait.
 */
const engineJob = 6;
const busyWaiting: readonly Waits[] = [
  { text: "Count the places for the evening walk too." },
  {
    text: "And mark the plots that are full, as on this sketch.",
    pictures: [
      {
        path: `${sampleMark}sketch`,
        width: samplePictures.sketch.width,
        height: samplePictures.sketch.height,
      },
    ],
  },
];

/**
 * A busy day: sixteen creatures and thirty-six jobs in six projects, and three more that wait
 * with a request each (`busyAsks`). One of the thirty-six is a long run with all that a real one
 * has, and it is the newest delivery of the day.
 */
export function busyJobs(now: number, names: readonly string[]): SampleJob[] {
  return [...dayJobs(now, names), ...busyAsks.map((ask, at) => askingJob(ask, now, at, names))];
}

/** A job that has read what it needs and waits for leave to go on. */
function askingJob(ask: SampleAsk, now: number, at: number, names: readonly string[]): SampleJob {
  const asked = now - (at + 2) * minute;
  return {
    id: ask.id,
    title: ask.title,
    project: ask.project,
    creature: names[ask.seat % names.length] ?? "",
    state: "needs-you",
    at: asked,
    branch: "",
    ...(ask.agent ? { agent: ask.agent } : {}),
    parts: [
      // The menu's message came with a picture this window has no file of: it shows as a
      // tile of the picture's shape, as one does that is still being fetched.
      ask.id === "sample-ask-menu"
        ? {
            ...user(asked - 40_000, ask.said),
            pictures: [{ path: `${sampleMark}not-at-hand`, width: 1280, height: 720 }],
          }
        : user(asked - 40_000, ask.said),
      did("read", ask.tool === "edit" ? ask.subject : "README.md", 90),
    ],
  };
}

function dayJobs(now: number, names: readonly string[]): SampleJob[] {
  const used = busyProjects.map(() => 0);
  return Array.from({ length: 36 }, (_, i) => {
    const seat = i % names.length;
    const p = busyHands[seat] ?? 0;
    const [project = "", ...titles] = busyProjects[p] ?? [];
    const title = titles[used[p] ?? 0] ?? "";
    used[p] = (used[p] ?? 0) + 1;
    if (i === longJob) return bookingFormJob(now, names[seat] ?? "");
    const state = i === 0 ? "needs-you" : (busyStates[(i - 1) % busyStates.length] ?? "delivered");
    const at = now - (i < 20 ? i * 7 * minute + 30_000 : (i - 18) * 9 * hour);
    const words: Part[] = [];
    // The first conversation is a long one, so its scroll and its length are tried too.
    for (let turn = 0; turn < (i === 0 ? 64 : 1); turn++)
      words.push(
        user(at - 5 * minute, `How many places are left for the walk on plot ${i + turn + 1}?`),
        did("read", "bookings.csv", 70),
        reply(
          `There are ${5 + ((i + turn) % 9)} places left. I checked the bookings against the list at the gate.`,
        ),
      );
    if (state === "working")
      words.push({ tool: "read", subject: "bookings.csv", state: "doing", since: now - 4_000 });
    if (state === "stopped")
      words.push({ role: "failure", text: "Stopped: the booking list could not be opened." });
    return {
      id: `sample-busy-${i}`,
      title,
      project,
      creature: names[seat] ?? "",
      state,
      at,
      branch: "",
      parts: words,
      ...(i === waitingJob ? { waiting: busyWaiting } : {}),
      ...(i === engineJob ? { agent: "local" } : {}),
    };
  });
}

export const agents: readonly Choice[] = [
  { group: "Claude", id: "opus", name: "Opus 5.6", note: "Careful, for the hardest work" },
  { group: "Claude", id: "fable", name: "Fable 5.2", note: "For most work" },
  { group: "Claude", id: "haiku", name: "Haiku 4.5", note: "Quick, for small jobs" },
  { group: "ChatGPT", id: "gpt", name: "GPT-5.5", note: "For most work" },
  { group: "ChatGPT", id: "gpt-mini", name: "GPT-5.5 mini", note: "Quick, for small jobs" },
  // No agent program stands behind this one: the engine works it itself.
  { group: "This computer", id: "local", name: "Small local model", note: "Never leaves it" },
];

export const efforts: readonly Choice[] = [
  { id: "low", name: "Low", note: "Answers at once" },
  { id: "medium", name: "Medium", note: "Thinks a little first" },
  { id: "high", name: "High", note: "Thinks longer before it acts" },
  { id: "highest", name: "Highest", note: "Takes the time it needs" },
];

function pastMonday(now: number) {
  for (let back = 2; back < 7; back++) {
    const at = now - back * day;
    if (new Date(at).getDay() === 1) return at;
  }
  return now - 3 * day;
}

function invitation(after: boolean) {
  const head = [
    'import { Address } from "./address.tsx";',
    'import { Card } from "./card.tsx";',
    'import type { GardenEvent } from "./event.ts";',
    'import { inZone } from "./times.ts";',
    "",
    "interface InvitationProps {",
    "  readonly event: GardenEvent;",
    "  readonly reader: { readonly name: string; readonly zone: string };",
    "}",
    "",
    "interface TimesProps {",
    "  readonly opens: string;",
    "  readonly starts: string;",
    "  readonly zone: string;",
    "}",
    "",
    "/** The words above the card. */",
    "export function greeting(name: string) {",
    "  const first = name.trim().split(/\\s+/)[0];",
    `  return first ? \`Dear \${first},\` : "Dear friend,";`,
    "}",
    "",
    "/** The words under the card. */",
    "export function closing(event: GardenEvent) {",
    "  return event.free",
    '    ? "Seats are free, but please reserve one."',
    '    : "You can pay at the gate.";',
    "}",
    "",
    "export function subject(event: GardenEvent) {",
    `  return \`You are invited: \${event.title}\`;`,
    "}",
    "",
    "export function Invitation({ event, reader }: InvitationProps) {",
    "  const hello = greeting(reader.name);",
    "  const bye = closing(event);",
    "  if (event.cancelled) {",
    "    return <Card>{event.title} is cancelled.</Card>;",
    "  }",
    "",
    "  return (",
    "    <Card>",
    "      <h2>{event.title}</h2>",
  ];
  const line = after
    ? [
        "      <Times",
        "        opens={event.opens}",
        "        starts={event.starts}",
        "        zone={reader.zone}",
        "      />",
      ]
    : ["      <p>Doors {event.opens}</p>"];
  const middle = ["      <Address of={event} />", "    </Card>", "  );", "}", ""];
  const added = after
    ? [
        "function Times(props: TimesProps) {",
        "  const doors = inZone(props.opens);",
        "  const talk = inZone(props.starts);",
        "  return (",
        "    <dl>",
        "      <dt>Doors</dt>",
        "      <dd>{doors}</dd>",
        "      <dt>Talk</dt>",
        "      <dd>{talk}</dd>",
        "    </dl>",
        "  );",
        "}",
        "",
      ]
    : [];
  const foot = [
    "export function seatsLeft(event: GardenEvent) {",
    "  return Math.max(0, event.seats - event.reserved);",
    "}",
    "",
    ...(after
      ? []
      : [
          "const opensAt = (event: GardenEvent) =>",
          "  new Date(event.opens).toLocaleString();",
          "",
        ]),
    "export function isFull(event: GardenEvent) {",
    "  return seatsLeft(event) === 0;",
    "}",
  ];
  return `${[...head, ...line, ...middle, ...added, ...foot].join("\n")}\n`;
}

function times(after: boolean) {
  return `${[
    "/** The times on the garden's pages. */",
    "export function clock(at: Date) {",
    ...(after
      ? ['  return at.toLocaleTimeString("en-GB", { timeStyle: "short" });']
      : [
          "  const hours = at.getHours();",
          "  const minutes = at.getMinutes();",
          `  return \`\${hours}:\${String(minutes).padStart(2, "0")}\`;`,
        ]),
    "}",
    ...(after
      ? [
          "",
          "/** A time as the reader's own clock shows it. */",
          "export function inZone(at: string, zone = readerZone()) {",
          "  const day = new Date(at);",
          '  const shown = day.toLocaleString("en-US", { timeZone: zone });',
          "  return clock(new Date(shown));",
          "}",
        ]
      : []),
    "",
    "export function readerZone() {",
    "  return Intl.DateTimeFormat().resolvedOptions().timeZone;",
    "}",
  ].join("\n")}\n`;
}
