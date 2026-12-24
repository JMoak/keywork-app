// The offline sample's one long job: a creature rebuilds a booking form, as a real long run goes.
// It reads, searches, edits, runs the tests, fails once, mends that, and answers at length in
// Markdown. All of it is made up and none of it ever runs. It is held in the shapes every other
// sample job has, so the window draws it with what draws a real one.
import { countsOf, hunkRows } from "./changes.ts";
import type { Deed } from "./deeds.ts";
import { apiPage, bookingFiles, slotsTest, visitPage } from "./sample-long-files.ts";
import { sampleMark, samplePictures } from "./sample-pictures.ts";
import type { Part, Said, SampleJob } from "./sample-work.ts";

const minute = 60_000;
const formTest = "test/booking/form.test.tsx";

const user = (at: number, text: string): Said => ({ role: "user", text, at });
const reply = (text: string): Said => ({ role: "assistant", text });
const did = (tool: string, subject: string, ms: number, more: Partial<Deed> = {}): Deed => ({
  tool,
  subject,
  state: "did",
  ms,
  ...more,
});

const linesOf = (text: string) => text.replace(/\n$/, "").split("\n");

function fileAt(path: string) {
  const file = bookingFiles.find((one) => one.path === path);
  if (!file) throw new Error(`The long sample has no ${path}`);
  return file;
}

/** A file as the creature first read it, and as it left it. */
const before = (path: string) => linesOf(fileAt(path).before ?? "");
const after = (path: string) => linesOf(fileAt(path).after ?? "");
const counts = (path: string) => countsOf(hunkRows(fileAt(path)));

/** Where in a file some words stand, counted as an editor counts lines. */
function lineIn(lines: readonly string[], words: string) {
  const at = lines.findIndex((line) => line.includes(words));
  if (at < 0) throw new Error(`The long sample's files do not say "${words}"`);
  return at + 1;
}
const lineOf = (path: string, words: string) => lineIn(after(path), words);

/** "+204 −58", as a table says it. */
function changed(path: string) {
  const { added, deleted } = counts(path);
  return [added ? `+${added}` : "", deleted ? `−${deleted}` : ""].filter(Boolean).join(" ");
}

/** A place in a file, as a link he could press. */
const link = (path: string, words: string) => {
  const line = lineOf(path, words);
  return `[${path}:${line}](${path}#L${line})`;
};

const asked = [
  'The booking form on the visit page is still the one from the first site: a table in plain HTML with a script file that checks it. It breaks on phones, it only says "Invalid" when something is wrong, and people book walks that are already full. Please rebuild it as a proper component. What I need from it:',
  "",
  "- each field says what is wrong, under the field, in plain words",
  "- the times it offers are only the walks that still have places",
  "- it works with the keyboard alone and on a narrow phone",
  "",
  "Keep the address it posts to and the names of the fields, because the booking API should not have to change. Take the old script out once nothing uses it any more.",
].join("\n");

const askedAfter =
  "Does it still work when someone has JavaScript switched off? The old one at least sent the form.";

/** What `bun test` prints for one test that passed; the times are made up, and stay the same. */
function passed(names: readonly string[], group: string, from = 0) {
  return names.map((name, i) => {
    const ms = (((from + i) * 37) % 190) / 10 + 0.21;
    return `✓ ${group} > ${name} [${ms.toFixed(2)}ms]`;
  });
}

const formTests = [
  "has the five fields the API reads",
  "posts to the bookings address",
  "says what is wrong under the field it is wrong in",
  "puts the keyboard in the first field that is wrong",
  "offers only the walks that still have places",
  "says how many places a walk has left",
  "refuses a party larger than a walk takes",
  "sends nothing while something is wrong",
  "says it is booked once the API takes it",
];
const slotTests = ["sorts the walks of a day", "an API that does not answer gives no walks"];

/** The rest of the site's tests, which the job never touched and ran at the end. */
const otherTests: readonly (readonly [file: string, group: string, ...names: string[]])[] = [
  [
    "test/invitation.test.ts",
    "invitation",
    "the card says when the doors open",
    "the card says when the talk starts",
    "both times are in the reader's zone",
    "a cancelled event says so",
    "the greeting uses the first name",
    "a reader without a name is a friend",
    "free seats ask for a reservation",
    "paid seats say to pay at the gate",
    "the subject names the event",
    "seats left never go below nought",
    "a full event says it is full",
    "the address stands under the times",
  ],
  [
    "test/times.test.ts",
    "times",
    "a clock time has two digits for its minutes",
    "midnight is 0:00",
    "a time is shown in the reader's zone",
    "a zone nobody knows falls back to the garden's",
    "summer time moves the hour",
    "the reader's zone comes from the browser",
  ],
  [
    "test/menu.test.tsx",
    "menu",
    "starts closed on a phone",
    "the button opens it",
    "choosing a page closes it",
    "a press outside closes it",
    "Escape closes it",
    "the open menu holds the keyboard",
    "the current page is marked",
    "a wide window shows it open",
    "the button says what it does",
  ],
  [
    "test/hours.test.ts",
    "hours",
    "the garden opens at nine",
    "it closes at dusk in winter",
    "Mondays are closed",
    "a holiday keeps Sunday hours",
    "the café closes an hour before the gate",
    "the last walk leaves before closing",
    "today is marked",
    "closed days say so in words",
  ],
  [
    "test/gallery.test.tsx",
    "gallery",
    "shows twelve photos a page",
    "loads the next page when asked",
    "every photo has words for it",
    "a photo opens large",
    "the arrow keys go to the next photo",
    "Escape closes the large photo",
    "small photos load when they come into view",
  ],
  [
    "test/layout.test.tsx",
    "layout",
    "every page has one main heading",
    "the footer says the opening times",
    "the skip link goes to the content",
    "the title names the page",
    "the menu is in the header",
  ],
  [
    "test/map.test.ts",
    "map",
    "marks the gate",
    "lists the paths with their length",
    "draws a closed path dashed",
    "highlights the route of the walk",
    "the print view has no menu",
    "the legend names every mark",
  ],
];

const banner = ["bun test v1.3.14 (0d9b296a)", ""];

/** The booking tests as they stood before anything was changed. */
const firstRun = [
  ...banner,
  "test/booking/slots.test.ts:",
  ...passed(slotTests, "walks"),
  "",
  `${formTest}:`,
  ...passed(
    [
      "has the five fields the API reads",
      "posts to the bookings address",
      "has a button to send it",
    ],
    "booking form",
    2,
  ),
  "",
  " 5 pass",
  " 0 fail",
  " 6 expect() calls",
  "Ran 5 tests across 2 files. [1.12s]",
];

/** The lines of the test's file around a failed expectation, as `bun test` shows them. */
function failure(words: string, matcher: string, expected: string, got: string) {
  const at = lineOf(formTest, words);
  const source = after(formTest);
  const shown = [at - 2, at - 1, at].map((line) => `${line} | ${source[line - 1] ?? ""}`);
  const column = (source[at - 1] ?? "").indexOf(`.${matcher}(`) + 1;
  return [
    ...shown,
    `${" ".repeat(String(at).length + 3 + column)}^`,
    `error: expect(received).${matcher}(expected)`,
    "",
    `Expected: ${expected}`,
    `Received: ${got}`,
    "",
    `      at <anonymous> (/work/garden-site/${formTest}:${at}:${column + 1})`,
  ];
}

const failed = (name: string, ms: string) => `✗ booking form > ${name} [${ms}ms]`;
const formPassed = passed(formTests, "booking form", 4);

/** The run that failed: two of the new tests, each with what it expected and what it got. */
const failedRun = [
  ...banner,
  `${formTest}:`,
  ...formPassed.slice(0, 2),
  ...failure(
    "toHaveAccessibleDescription",
    "toHaveAccessibleDescription",
    '"That does not look like an email address."',
    '""',
  ),
  failed(formTests[2] ?? "", "41.07"),
  ...formPassed.slice(3, 6),
  ...failure(
    "A walk takes 12 people at most.",
    "toBe",
    '"A walk takes 12 people at most."',
    '"A walk takes 8 people at most."',
  ),
  failed(formTests[6] ?? "", "27.91"),
  ...formPassed.slice(7),
  "",
  " 7 pass",
  " 2 fail",
  " 24 expect() calls",
  "Ran 9 tests across 1 file. [1.92s]",
];

const mendedRun = [
  ...banner,
  `${formTest}:`,
  ...formPassed,
  "",
  " 9 pass",
  " 0 fail",
  " 26 expect() calls",
  "Ran 9 tests across 1 file. [1.74s]",
];

const wholeRun = [
  ...banner,
  "test/booking/slots.test.ts:",
  ...passed(slotTests, "walks"),
  "",
  `${formTest}:`,
  ...formPassed,
  ...otherTests.flatMap(([file, group, ...names], at) => [
    "",
    `${file}:`,
    ...passed(names, group, at * 11),
  ]),
  "",
  " 64 pass",
  " 0 fail",
  " 187 expect() calls",
  "Ran 64 tests across 9 files. [4.87s]",
];

const build = [
  "$ vite build",
  "vite v8.3.6 building client environment for production...",
  "transforming...",
  "✓ 148 modules transformed.",
  "rendering chunks...",
  "computing gzip size...",
  "dist/index.html                   1.42 kB │ gzip:  0.71 kB",
  "dist/assets/index-C4f1x2aQ.css   18.36 kB │ gzip:  4.12 kB",
  "dist/assets/visit-Bq7Lk0nd.js    11.08 kB │ gzip:  4.02 kB",
  "dist/assets/index-DdR81mZp.js   164.90 kB │ gzip: 53.27 kB",
  "✓ built in 3.41s",
];

/** The lines of a file that name some words, as a search prints them. */
function matches(path: string, lines: readonly string[], words: string) {
  return lines.flatMap((line, at) => (line.includes(words) ? [`${path}:${at + 1}:${line}`] : []));
}

/** A search, with how much it found. */
function searched(pattern: string, ms: number, output: readonly string[]) {
  const note = output.length === 1 ? "1 match" : `${output.length} matches`;
  return did("grep", pattern, ms, { note, output });
}

const form = "src/booking/form.tsx";
const rules = "src/booking/validate.ts";
const slots = "src/booking/slots.ts";
const styles = "src/booking/form.css";
const script = "src/booking/legacy-form.js";

const fence = "```";

/** The answer: long, in Markdown, and saying only what the files and the runs above bear out. */
function answer() {
  const rulesFrom = lineOf(rules, "The most people one walk takes");
  const rulesTo = lineOf(rules, "return found;") + 1;
  const stylesFrom = lineOf(styles, ".booking input,");
  const stylesTo = lineOf(styles, "outline-offset") + 1;
  const total = bookingFiles.reduce(
    (sum, { path }) => {
      const { added, deleted } = counts(path);
      return { added: sum.added + added, deleted: sum.deleted + deleted };
    },
    { added: 0, deleted: 0 },
  );
  return [
    "The booking form is rebuilt as one component. It says what is wrong in plain words under the field it is wrong in, it offers only the walks that still have places, and it works with the keyboard alone and on a narrow phone. It still posts the same five fields to `/api/bookings`, so the booking API does not have to change. The old script is deleted.",
    "",
    "**All 64 tests pass**, the types check and the site builds.",
    "",
    "## What changed",
    "",
    "### The form",
    "",
    `The old form was a table of plain HTML in \`${form}\`, and everything it knew lived in \`legacy-form.js\`: the checks, the single word *Invalid*, and the request that filled in the times. The component now keeps its own state and does all of that itself. It starts at ${link(form, "export function BookingForm")}.`,
    "",
    "What a visitor meets now:",
    "",
    "- A label above each field and tied to it, so a press on the words puts the cursor in the field.",
    "- Under a field that is wrong, one sentence that says what is wrong and what to do about it.",
    "- Nothing at all under a field that is right, apart from a word of help where it is useful.",
    "- A problem leaves as soon as the field it was about is changed, not at the next press of the button.",
    `- After a press of **Book the walk** with something wrong, the cursor stands in the first field that needs attention (${link(form, "controls.current.get(first)?.focus()")}).`,
    "- While the booking is on its way the button says *Booking…* and cannot be pressed twice.",
    "- When the API takes it, the form gives way to one line: *You are booked. The details are on their way to* the address that was given.",
    "",
    `Each field is drawn by one small component, \`Row\`, at ${link(form, "function Row(")}. It ties the label, the control and the sentence under it together with \`aria-describedby\`, and marks the control \`aria-invalid\` while it is wrong. That is what a screen reader reads out, so the sentence is heard and not only seen; the pattern is the one in [the ARIA guide to describing a field](https://www.w3.org/WAI/tutorials/forms/notifications/).`,
    "",
    "### The rules",
    "",
    `The rules moved out of the page into a new file, [${rules}](${rules}). It is one function, \`problems\`, that takes a booking and the walks of the day and gives back what is wrong with each field. The form calls it when the button is pressed. The tests call it too, without drawing anything.`,
    "",
    `${fence}ts`,
    ...after(rules).slice(rulesFrom - 1, rulesTo),
    fence,
    "",
    "Two things in it are worth knowing:",
    "",
    "1. `MAX_PARTY` is **12**, as `docs/booking-api.md:15` says. The old script still had 8, from before the second guide started.",
    "2. A walk is only called full *for this party*. Three places left is fine for two people and not for four, and the sentence says which it is.",
    "",
    "### Only walks with places",
    "",
    "The list of walks used to show every time of the day, full or not, and the API refused the booking afterwards. Now it goes like this:",
    "",
    "1. Choosing a day asks `/api/slots` for the walks of that day, as before.",
    `2. \`open\`, at ${link(slots, "export function open")}, keeps the walks that can still take the party that was entered.`,
    "3. Each walk says how much room it has: `13:00 walk, 3 places left`.",
    "4. If the party is raised afterwards and the chosen walk no longer has room, the walk's own field says so.",
    "",
    "What stands under the list when it has nothing to offer depends on why:",
    "",
    "- No day is chosen yet",
    "  - *Pick a day first.*",
    "  - The list is switched off until one is.",
    "- The day has no walks",
    "  - *There are no walks on that day.*",
    "- Every walk of the day is taken for a party this size",
    "  - *Every walk that day is full for a party this size.*",
    "  - A smaller party brings the walks back at once, without loading them again.",
    "",
    "### A booking, step by step",
    "",
    "1. The visitor writes a name and an email.",
    "2. Choosing a day loads the walks of that day. Until then the list of walks is switched off.",
    "3. The party size narrows the list to the walks with room for that many.",
    "4. A press of **Book the walk** runs `problems` over everything at once.",
    "5. If anything is wrong, each wrong field gets its sentence and the cursor goes to the first of them.",
    "6. If nothing is wrong, the five fields are posted and the button waits.",
    "7. A `201` shows the line that says the booking is made. Anything else says that it did not go through, and nothing that was typed is lost.",
    "",
    "### Keyboard and phone",
    "",
    "Nothing in the form needs a pointer. Tab goes through the five fields and the button in the order they are read, Enter in any field sends the form, and the focus ring is a 3 px outline that shows on every background the site uses.",
    "",
    "On a phone the table is gone, so nothing is wider than the screen. Each field takes the full width, every control is at least 44 px tall, and the email and the party size bring up the keyboards meant for them. The day is the phone's own date picker. I tried it 320, 360 and 414 px wide.",
    "",
    `${fence}css`,
    ...after(styles).slice(stylesFrom - 1, stylesTo),
    fence,
    "",
    "### The old script",
    "",
    `\`${script}\` is deleted. Only the form loaded it. I searched for its name and for \`initBookingForm\` before and after, and looked for plain HTML pages that might have included it by hand. There are none.`,
    "",
    "## Files",
    "",
    "| File | Change | Lines | What it is now |",
    "|---|---|---|---|",
    `| \`${form}\` | rewritten | ${changed(form)} | The form as one component |`,
    `| \`${rules}\` | new | ${changed(rules)} | The rules, apart from the page |`,
    `| \`${slots}\` | edited | ${changed(slots)} | The walks, and which have room |`,
    `| \`${styles}\` | rewritten | ${changed(styles)} | The layout, without the table |`,
    `| \`${formTest}\` | edited | ${changed(formTest)} | Nine tests of the form |`,
    `| \`${script}\` | deleted | ${changed(script)} | Nothing used it but the form |`,
    "",
    "## Before and after",
    "",
    "- **Something is wrong**",
    "  - Before: the word *Invalid* at the foot of the form, and a red edge on the field.",
    "  - After: a sentence under the field, read out by a screen reader, and the cursor in the field.",
    "- **A full walk**",
    "  - Before: offered like any other, and refused by the API after sending.",
    "  - After: not offered at all.",
    "- **The day**",
    "  - Before: typed by hand as `24/12/2026`.",
    "  - After: the device's own date picker.",
    "- **A phone 360 px wide**",
    "  - Before: a table 640 px wide that had to be dragged sideways.",
    "  - After: one column that fits.",
    "- **The keyboard**",
    "  - Before: the button could be reached, and what was wrong could not be found.",
    "  - After: everything in reading order, with a focus ring that can be seen.",
    "",
    "## What each field says",
    "",
    "Every sentence is in `validate.ts` or beside the field it belongs to, so each can be changed in one place.",
    "",
    "- **Your name**",
    "  - *Tell us who is coming.* when it is empty or a single letter.",
    "- **Email**",
    "  - *That does not look like an email address.*",
    "  - When nothing is wrong: *We send the booking here.*",
    "- **Day of your visit**",
    "  - *Pick the day of your visit.* when none is chosen.",
    "  - *That day has passed. Pick a later one.*",
    "- **How many of you?**",
    "  - *Tell us how many of you are coming.*",
    "  - *A walk takes 12 people at most.*",
    "- **Walk**",
    "  - *Pick one of the walks.*",
    "  - *That walk is full. Pick another.*",
    "  - *That walk has 3 places left. Pick another, or come as fewer.*",
    "",
    "If the API itself refuses, for instance because someone else took the last place in the meantime, the form says *The booking did not go through. Nothing was taken; please try again.* and keeps everything that was typed.",
    "",
    "## What stays the same for the API",
    "",
    `The form posts to \`/api/bookings\` with the same five names: \`name\`, \`email\`, \`date\`, \`slot\` and \`party\`. They go as form fields and not as JSON, exactly as the old form sent them (${link(form, "const body = new URLSearchParams")}).`,
    "",
    "One value looks different:",
    "",
    "- `date` is now `2026-12-24`, because the field is a real date field.",
    "- The first form sent `24/12/2026`.",
    "- The API's page says it reads both (`docs/booking-api.md:13`), so nothing has to change there.",
    "",
    "## How I checked it",
    "",
    "1. Ran the booking tests before touching anything: 5 passed.",
    "2. Wrote the rules first, then the form, then the tests of the form from the API's page and from what you asked for.",
    "3. Ran the form's tests. **Two failed**, and both were right. More on that below.",
    "4. Mended both and ran them again: 9 passed.",
    "5. Removed the old script and searched for anything that still names it.",
    "6. Ran the type check, the whole suite and the build.",
    "",
    `${fence}sh`,
    "$ bun test",
    " 64 pass",
    " 0 fail",
    " 187 expect() calls",
    "Ran 64 tests across 9 files. [4.87s]",
    "$ bun run typecheck",
    "$ tsc --noEmit",
    "$ bun run build",
    "✓ built in 3.41s",
    fence,
    "",
    `The tests of the form, in \`${formTest}\`:`,
    "",
    ...formTests.map((name) => `- ${name}`),
    "",
    "### The two tests that failed",
    "",
    "Both failures were mistakes of mine that the new tests caught:",
    "",
    `- **The limit.** I took 8 from the old script. The API's page says 12, and the test was written from that page, so it failed with *Expected: "A walk takes 12 people at most."* The limit has one home now, \`MAX_PARTY\` at ${link(rules, "export const MAX_PARTY")}, and the word of help under the field is made from it.`,
    `- **The sentence nobody heard.** The email field pointed at an id that ended in \`-problem\`, and the sentence under it had an id that ended in \`-says\`. It looked right on the screen, and a screen reader would have read nothing. The row makes both from one name now (${link(form, 'const below = id + "-says"')}).`,
    "",
    "### What the tests do not cover",
    "",
    "- The look of the form. I checked that by eye at three widths.",
    "- A real answer from `booking-api`. The tests answer in its place, with the shapes from the API's page.",
    "- Screen readers themselves. The tests check the names and descriptions that a reader would speak, not a reader itself.",
    "",
    "## Notes on the code",
    "",
    "- **No form library.** Five fields and one file of rules did not seem worth a new dependency, and adding one would be yours to decide.",
    `- **The state stays in the component.** \`booking\`, \`slots\`, \`found\` and \`sending\` are four \`useState\` calls at the top (${link(form, "const [booking, setBooking]")}). Nothing else on the page needs them.`,
    "- **The walks are loaded in an effect** that ignores an answer that comes back after the day was changed again, so a slow answer cannot take the place of a newer one.",
    "- **`problems` takes the time as an argument**, which is how the tests can ask about a day that has passed without waiting for it.",
    "- **The styles keep the site's green** for the button. The red and the blue of the focus ring are new, and chosen to be read easily on white:",
    "  - The red of a problem has a contrast of 7.4 to 1.",
    "  - The grey of a word of help has 7.2 to 1.",
    "",
    "## To try it",
    "",
    "1. `bun run dev`, then open `/visit`.",
    "2. Press **Book the walk** with everything empty. Four fields say what they need, and the cursor is in the name.",
    "3. Pick tomorrow. The walks appear with their places.",
    "4. Write 13 for the party. The field says that a walk takes 12 at most.",
    "5. Write 4. Only the walks with four places or more are left.",
    "6. Fill in the rest and book. The line that says the booking is made takes the form's place.",
    "",
    "## For you to decide",
    "",
    "1. **The limit of 12 is written down twice**, here and in `booking-api`. If it changes again, the form is wrong until someone changes `MAX_PARTY`.",
    "   - The API could send the limit along with the walks.",
    "   - Or it stays as it is, with the test to catch it.",
    "2. **A walk that fills while someone types** is only noticed when the form is sent. The list is not loaded again by itself.",
    "   - Loading it again every minute would be a small change.",
    "3. **The words** under each field are mine. Say which you want different.",
    "",
    "## Not done",
    "",
    "- Nothing in `booking-api` is changed.",
    "- The other forms on the site are as they were. The newsletter form still uses a table.",
    "- The confirmation mail is as it was.",
    "",
    "## Summary",
    "",
    "- The booking form is one component with rules of its own, and the old script is deleted.",
    "- It says what is wrong under each field, offers only walks with room, and works by keyboard and on a phone.",
    `- 6 files changed, +${total.added} −${total.deleted}. All 64 tests pass.`,
  ].join("\n");
}

function answerAfter() {
  return `Partly, and no worse than before. It is still a real form with \`action="/api/bookings"\` and \`method="post"\` (${link(form, '<form className="booking"')}), so without JavaScript the button sends the five fields to the API as the old one did. But the list of walks is filled in by script, in the old form as in this one, so there is no walk to choose and the API answers \`422\` for \`slot\`. If that matters, the visit page could list the walks of the next days itself. That is a change to the page and not to the form, so I left it for you to decide.`;
}

/** Wren's long job, delivered a few minutes ago: the newest of the busy day's deliveries. */
export function bookingFormJob(now: number, creature: string): SampleJob {
  const wrote = (path: string) => `Wrote ${after(path).length} lines to ${path}.`;
  const edited = (path: string, places: number) => `Changed ${places} places in ${path}.`;
  const parts: Part[] = [
    user(now - 41 * minute, asked),
    reply("I will read the form as it stands first, and what it posts to."),
    did("read", form, 180, { output: before(form) }),
    did("read", script, 140, { output: before(script) }),
    did("read", slots, 90, { output: before(slots) }),
    did("read", styles, 80, { output: before(styles) }),
    did("read", "src/pages/visit.tsx", 110, { output: linesOf(visitPage) }),
    did("read", formTest, 120, { output: before(formTest) }),
    reply(
      'The form is a table in plain HTML, and everything it knows lives in `legacy-form.js`: the checks, the one word "Invalid", and loading the times. Before that file goes I want to know what else leans on it.',
    ),
    searched("legacy-form", 210, matches(form, before(form), "legacy-form")),
    searched("initBookingForm", 190, [
      ...matches(form, before(form), "initBookingForm"),
      ...matches(script, before(script), "initBookingForm"),
    ]),
    did("glob", "public/**/*.html", 60, { note: "no files", output: ["No files found."] }),
    did("bash", "bun test test/booking", 2_900, { note: "5 passed", output: firstRun }),
    did("read", "docs/booking-api.md", 70, { output: linesOf(apiPage) }),
    did("read", "test/booking/slots.test.ts", 90, { output: linesOf(slotsTest) }),
    searched("slotsOn", 170, [
      ...matches(slots, before(slots), "slotsOn"),
      ...matches("test/booking/slots.test.ts", linesOf(slotsTest), "slotsOn"),
    ]),
    reply(
      "Only the form itself uses the script, and the API's own page says what it accepts. I will put the rules in a file of their own, so they can be tested without a page, and rebuild the form on top of them.",
    ),
    did("write", rules, 940, { ...counts(rules), output: [wrote(rules)] }),
    did("edit", slots, 420, { ...counts(slots), output: [edited(slots, 2)] }),
    did("edit", form, 1_860, { ...counts(form), output: [edited(form, 5)] }),
    did("edit", styles, 710, { ...counts(styles), output: [edited(styles, 4)] }),
    did("edit", formTest, 1_320, { ...counts(formTest), output: [edited(formTest, 6)] }),
    did("bash", `bun test ${formTest}`, 3_400, {
      state: "slip",
      note: "2 failed",
      output: failedRun,
    }),
    reply(
      "Two tests fail, and both are right. The limit is 12 on the API's page and I wrote 8, the number in the old script. And the sentence under the email field is never read out: the field points at an id that the sentence does not have.",
    ),
    // At that moment the limit was still the old script's.
    searched(
      "MAX_PARTY",
      150,
      [
        ...matches(rules, after(rules), "MAX_PARTY"),
        ...matches(form, after(form), "MAX_PARTY"),
      ].map((line) => line.replace("MAX_PARTY = 12", "MAX_PARTY = 8")),
    ),
    did("edit", rules, 310, { added: 2, deleted: 2, output: [edited(rules, 2)] }),
    did("edit", form, 380, { added: 4, deleted: 4, output: [edited(form, 2)] }),
    did("bash", `bun test ${formTest}`, 3_100, { note: "9 passed", output: mendedRun }),
    did("bash", `git rm ${script}`, 240, { output: [`rm '${script}'`] }),
    did("grep", "legacy-form|initBookingForm", 180, {
      note: "no matches",
      output: ["No matches."],
    }),
    did("bash", "bun run typecheck", 6_200, { output: ["$ tsc --noEmit"] }),
    did("bash", "bun test", 9_800, { note: "64 passed", output: wholeRun }),
    did("bash", "bun run build", 12_400, { output: build }),
    did("bash", "git status --short", 120, {
      output: [
        ` M ${styles}`,
        ` M ${form}`,
        `D  ${script}`,
        ` M ${slots}`,
        ` M ${formTest}`,
        `?? ${rules}`,
      ],
    }),
    reply(answer()),
    // Two pictures went with it: the form on a wide screen, and on a phone.
    {
      ...user(now - 7 * minute, askedAfter),
      pictures: (["wide", "tall"] as const).map((name) => ({
        path: `${sampleMark}${name}`,
        width: samplePictures[name].width,
        height: samplePictures[name].height,
      })),
    },
    searched("action=", 140, matches(form, after(form), "action=")),
    reply(answerAfter()),
  ];
  return {
    id: "sample-booking-form",
    title: "Rebuild the booking form",
    project: "garden-site",
    creature,
    state: "delivered",
    at: now - 4 * minute,
    branch: "wren/booking-form",
    files: bookingFiles,
    parts,
  };
}
