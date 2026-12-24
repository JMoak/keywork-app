// The files of the offline sample's long job, as they stood before it and as it left them. All of
// it is made up: a small garden's website, whose booking form a creature rebuilds. Nothing here is
// ever run; the side panel shows the difference between the two, and the log shows what was read.
import type { ChangedFile } from "@keywork-app/protocol";

const formBefore = `import { useEffect, useRef } from "react";
import "./form.css";
import "./legacy-form.js";

declare global {
  interface Window {
    initBookingForm?: (form: HTMLFormElement) => void;
  }
}

/** The booking form of the first site. The script it came with checks it and loads the times. */
export function BookingForm() {
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (form.current) window.initBookingForm?.(form.current);
  }, []);

  return (
    <form ref={form} className="booking" action="/api/bookings" method="post">
      <table>
        <tbody>
          <tr>
            <td>Name</td>
            <td>
              <input name="name" />
            </td>
          </tr>
          <tr>
            <td>Email</td>
            <td>
              <input name="email" />
            </td>
          </tr>
          <tr>
            <td>Date (dd/mm/yyyy)</td>
            <td>
              <input name="date" />
            </td>
          </tr>
          <tr>
            <td>Time</td>
            <td>
              <select name="slot" />
            </td>
          </tr>
          <tr>
            <td>People</td>
            <td>
              <input name="party" defaultValue="2" />
            </td>
          </tr>
          <tr>
            <td />
            <td>
              <button type="submit">Book</button>
            </td>
          </tr>
        </tbody>
      </table>
    </form>
  );
}
`;

const formAfter = `import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import "./form.css";
import { label, open, type Slot, slotsOn } from "./slots.ts";
import {
  type Booking,
  type Field,
  firstProblem,
  MAX_PARTY,
  type Problems,
  problems,
} from "./validate.ts";

type Sending = "no" | "yes" | "booked" | "failed";

const blank: Booking = { name: "", email: "", date: "", slot: "", party: 2 };

/** Books places on a garden walk. It posts the fields the first form posted, to the same address. */
export function BookingForm() {
  const id = useId();
  const [booking, setBooking] = useState(blank);
  const [slots, setSlots] = useState<readonly Slot[]>([]);
  const [found, setFound] = useState<Problems>({});
  const [sending, setSending] = useState<Sending>("no");
  const controls = useRef(new Map<Field, HTMLElement>());

  useEffect(() => {
    let wanted = true;
    setSlots([]);
    if (!booking.date) return;
    void slotsOn(booking.date).then((day) => {
      if (wanted) setSlots(day);
    });
    return () => {
      wanted = false;
    };
  }, [booking.date]);

  const offered = open(slots, booking.party);

  function change<K extends Field>(field: K, value: Booking[K]) {
    setBooking((now) => ({ ...now, [field]: value }));
    // A problem goes as soon as the field it was about is touched.
    setFound(({ [field]: _gone, ...rest }) => rest);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const wrong = problems(booking, slots);
    setFound(wrong);
    const first = firstProblem(wrong);
    if (first) {
      controls.current.get(first)?.focus();
      return;
    }
    setSending("yes");
    const body = new URLSearchParams({ ...booking, party: String(booking.party) });
    const response = await fetch(event.currentTarget.action, { method: "POST", body }).catch(
      () => undefined,
    );
    setSending(response?.ok ? "booked" : "failed");
  }

  if (sending === "booked")
    return (
      <p className="booking-done" role="status">
        You are booked. The details are on their way to {booking.email}.
      </p>
    );

  const row = (field: Field, words: string, hint?: string) => ({
    id: id + field,
    words,
    hint,
    problem: found[field],
    keep: (control: HTMLElement | null) => {
      if (control) controls.current.set(field, control);
    },
  });

  return (
    <form className="booking" action="/api/bookings" method="post" noValidate onSubmit={submit}>
      <Row {...row("name", "Your name")}>
        {(says) => (
          <input
            {...says}
            name="name"
            autoComplete="name"
            value={booking.name}
            onChange={(event) => change("name", event.target.value)}
          />
        )}
      </Row>
      <Row {...row("email", "Email", "We send the booking here.")}>
        {(says) => (
          <input
            {...says}
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={booking.email}
            onChange={(event) => change("email", event.target.value)}
          />
        )}
      </Row>
      <Row {...row("date", "Day of your visit")}>
        {(says) => (
          <input
            {...says}
            name="date"
            type="date"
            value={booking.date}
            onChange={(event) => change("date", event.target.value)}
          />
        )}
      </Row>
      <Row {...row("party", "How many of you?", "A walk takes " + MAX_PARTY + " people at most.")}>
        {(says) => (
          <input
            {...says}
            name="party"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_PARTY}
            value={booking.party}
            onChange={(event) => change("party", event.target.valueAsNumber)}
          />
        )}
      </Row>
      <Row {...row("slot", "Walk", walksHint(booking.date, slots, offered))}>
        {(says) => (
          <select
            {...says}
            name="slot"
            value={booking.slot}
            disabled={offered.length === 0}
            onChange={(event) => change("slot", event.target.value)}
          >
            <option value="">Pick a walk</option>
            {offered.map((slot) => (
              <option key={slot.id} value={slot.id}>
                {label(slot)}
              </option>
            ))}
          </select>
        )}
      </Row>
      {sending === "failed" && (
        <p className="booking-problem" role="alert">
          The booking did not go through. Nothing was taken; please try again.
        </p>
      )}
      <button type="submit" disabled={sending === "yes"}>
        {sending === "yes" ? "Booking…" : "Book the walk"}
      </button>
    </form>
  );
}

/** What stands under the list of walks when nothing is wrong with it. */
function walksHint(date: string, slots: readonly Slot[], offered: readonly Slot[]) {
  if (!date) return "Pick a day first.";
  if (slots.length === 0) return "There are no walks on that day.";
  if (offered.length === 0) return "Every walk that day is full for a party this size.";
  return undefined;
}

interface Says {
  readonly id: string;
  readonly ref: (control: HTMLElement | null) => void;
  readonly "aria-invalid": boolean;
  readonly "aria-describedby": string | undefined;
}

interface RowProps {
  readonly id: string;
  readonly words: string;
  readonly hint: string | undefined;
  readonly problem: string | undefined;
  readonly keep: (control: HTMLElement | null) => void;
  readonly children: (says: Says) => ReactNode;
}

/** One field: its label, its control, and under it what is wrong or a word of help. */
function Row({ id, words, hint, problem, keep, children }: RowProps) {
  const says = problem ?? hint;
  const below = id + "-says";
  return (
    <div className={problem ? "booking-row is-wrong" : "booking-row"}>
      <label htmlFor={id}>{words}</label>
      {children({
        id,
        ref: keep,
        "aria-invalid": problem !== undefined,
        "aria-describedby": says ? below : undefined,
      })}
      {says && (
        <p
          id={below}
          className={problem ? "booking-problem" : "booking-hint"}
          role={problem ? "alert" : undefined}
        >
          {says}
        </p>
      )}
    </div>
  );
}
`;

const validateAfter = String.raw`// The booking form's rules, apart from the form, so that tests can try them without a page.
import { left, type Slot } from "./slots.ts";

export interface Booking {
  readonly name: string;
  readonly email: string;
  readonly date: string;
  readonly slot: string;
  readonly party: number;
}

export type Field = keyof Booking;
export type Problems = Partial<Record<Field, string>>;

/** The most people one walk takes. The booking API refuses more: docs/booking-api.md. */
export const MAX_PARTY = 12;

const emailShape = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A day as the date field gives it, 2026-12-24, at its first minute here. */
export function dayOf(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return undefined;
  const at = new Date(year, month - 1, day);
  return at.getMonth() === month - 1 && at.getDate() === day ? at : undefined;
}

function startOfToday(now: Date) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/** What is wrong with a booking, in the words the form shows under each field. */
export function problems(booking: Booking, slots: readonly Slot[], now = new Date()): Problems {
  const found: Problems = {};
  if (booking.name.trim().length < 2) found.name = "Tell us who is coming.";
  if (!emailShape.test(booking.email.trim()))
    found.email = "That does not look like an email address.";

  const day = dayOf(booking.date);
  if (!day) found.date = "Pick the day of your visit.";
  else if (day < startOfToday(now)) found.date = "That day has passed. Pick a later one.";

  if (!Number.isInteger(booking.party) || booking.party < 1)
    found.party = "Tell us how many of you are coming.";
  else if (booking.party > MAX_PARTY)
    found.party = "A walk takes " + MAX_PARTY + " people at most.";

  const slot = slots.find((one) => one.id === booking.slot);
  if (!slot) found.slot = "Pick one of the walks.";
  else if (!found.party && left(slot) < booking.party)
    found.slot =
      left(slot) === 0
        ? "That walk is full. Pick another."
        : "That walk has " + left(slot) + " places left. Pick another, or come as fewer.";
  return found;
}

/** The first field with a problem, in the order the form shows them. */
export function firstProblem(found: Problems): Field | undefined {
  const order: readonly Field[] = ["name", "email", "date", "party", "slot"];
  return order.find((field) => found[field] !== undefined);
}
`;

const slotsHead = `/** A walk a visitor can book: when it starts, and how many places it has. */
export interface Slot {
  readonly id: string;
  readonly starts: string;
  readonly places: number;
  readonly taken: number;
}

/** The walks of one day, earliest first. */
export async function slotsOn(date: string): Promise<Slot[]> {
  const response = await fetch("/api/slots?date=" + encodeURIComponent(date));
  if (!response.ok) return [];
  const slots: Slot[] = await response.json();
  return slots.sort((a, b) => a.starts.localeCompare(b.starts));
}
`;

const slotsBefore = `${slotsHead}
export function label(slot: Slot) {
  const time = new Date(slot.starts).toLocaleTimeString("en-GB", { timeStyle: "short" });
  return time + " walk";
}
`;

const slotsAfter = `${slotsHead}
/** How many places a walk still has. */
export function left(slot: Slot) {
  return Math.max(0, slot.places - slot.taken);
}

/** The walks that can still take a party of this size. */
export function open(slots: readonly Slot[], party = 1) {
  return slots.filter((slot) => left(slot) >= Math.max(1, party));
}

export function label(slot: Slot) {
  const time = new Date(slot.starts).toLocaleTimeString("en-GB", { timeStyle: "short" });
  const places = left(slot);
  if (places === 1) return time + " walk, 1 place left";
  return time + " walk, " + places + " places left";
}
`;

const cssBefore = `.booking table {
  width: 640px;
  border-collapse: collapse;
}

.booking td {
  padding: 6px 12px 6px 0;
  vertical-align: top;
}

.booking input,
.booking select {
  width: 280px;
  font: inherit;
  padding: 6px 8px;
  border: 1px solid #b9b4a7;
}

.booking .invalid {
  border-color: red;
}

.booking .error {
  color: red;
  font-size: 12px;
}

.booking button {
  font: inherit;
  padding: 8px 20px;
  background: #2f5d3a;
  color: white;
  border: 0;
}
`;

const cssAfter = `.booking {
  display: grid;
  gap: 1rem;
  max-width: 34rem;
}

.booking-row {
  display: grid;
  gap: 0.25rem;
}

.booking-row label {
  font-weight: 600;
}

.booking input,
.booking select {
  width: 100%;
  min-height: 2.75rem;
  box-sizing: border-box;
  font: inherit;
  padding: 0.5rem 0.75rem;
  border: 1px solid #8a8577;
  border-radius: 0.375rem;
}

.booking input:focus-visible,
.booking select:focus-visible,
.booking button:focus-visible {
  outline: 3px solid #1d6fb8;
  outline-offset: 2px;
}

.booking-row.is-wrong input,
.booking-row.is-wrong select {
  border: 2px solid #a3261b;
}

.booking-problem {
  margin: 0;
  color: #a3261b;
}

.booking-problem::before {
  content: "! ";
  font-weight: 700;
}

.booking-hint {
  margin: 0;
  color: #5c574b;
}

.booking button {
  justify-self: start;
  min-height: 2.75rem;
  font: inherit;
  padding: 0.5rem 1.5rem;
  background: #2f5d3a;
  color: white;
  border: 0;
  border-radius: 0.375rem;
}

.booking button[disabled] {
  opacity: 0.6;
}

@media (max-width: 30rem) {
  .booking button {
    justify-self: stretch;
  }
}
`;

const legacyBefore = `// Booking form checks. Loaded on the visit page.
(function () {
  var MAX = 8;

  function byName(form, name) {
    return form.elements[name];
  }

  function mark(input, bad) {
    if (bad) {
      input.className += " invalid";
    } else {
      input.className = input.className.replace(" invalid", "");
    }
  }

  function showError(form, text) {
    var box = form.querySelector(".error");
    if (!box) {
      box = document.createElement("div");
      box.className = "error";
      form.appendChild(box);
    }
    box.innerHTML = text;
  }

  function checkEmail(value) {
    return value.indexOf("@") > 0 && value.indexOf(".") > 0;
  }

  function checkDate(value) {
    var parts = value.split("/");
    if (parts.length != 3) return false;
    var d = new Date(parts[2], parts[1] - 1, parts[0]);
    return !isNaN(d.getTime());
  }

  function loadTimes(form) {
    var select = byName(form, "slot");
    var xhr = new XMLHttpRequest();
    xhr.open("GET", "/api/slots?date=" + byName(form, "date").value);
    xhr.onload = function () {
      var slots = JSON.parse(xhr.responseText);
      select.innerHTML = "";
      for (var i = 0; i < slots.length; i++) {
        var option = document.createElement("option");
        option.value = slots[i].id;
        option.innerHTML = slots[i].starts.substr(11, 5);
        select.appendChild(option);
      }
    };
    xhr.send();
  }

  window.initBookingForm = function (form) {
    byName(form, "date").onchange = function () {
      loadTimes(form);
    };
    form.onsubmit = function () {
      var name = byName(form, "name");
      var email = byName(form, "email");
      var date = byName(form, "date");
      var party = byName(form, "party");
      mark(name, !name.value);
      mark(email, !checkEmail(email.value));
      mark(date, !checkDate(date.value));
      mark(party, !(party.value > 0 && party.value <= MAX));
      var ok = name.value && checkEmail(email.value) && checkDate(date.value);
      ok = ok && party.value > 0 && party.value <= MAX;
      if (!ok) {
        showError(form, "Invalid");
        return false;
      }
      return true;
    };
  };
})();
`;

const testBefore = `import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { BookingForm } from "../../src/booking/form.tsx";

afterEach(cleanup);

describe("booking form", () => {
  test("has the five fields the API reads", () => {
    const { container } = render(<BookingForm />);
    const fields = [...container.querySelectorAll("[name]")];
    expect(fields.map((field) => field.getAttribute("name"))).toEqual([
      "name",
      "email",
      "date",
      "slot",
      "party",
    ]);
  });

  test("posts to the bookings address", () => {
    const { container } = render(<BookingForm />);
    expect(container.querySelector("form")?.getAttribute("action")).toBe("/api/bookings");
  });

  test("has a button to send it", () => {
    render(<BookingForm />);
    expect(screen.getByRole("button")).toBeDefined();
  });
});
`;

const testAfter = `import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BookingForm } from "../../src/booking/form.tsx";

const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const walks = [
  { id: "w1", starts: tomorrow + "T10:00:00", places: 12, taken: 12 },
  { id: "w2", starts: tomorrow + "T13:00:00", places: 12, taken: 9 },
  { id: "w3", starts: tomorrow + "T15:30:00", places: 12, taken: 0 },
];
const posted: { to: string; fields: Record<string, string> }[] = [];

beforeEach(() => {
  posted.length = 0;
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    const to = new URL(String(url), "http://garden.test").pathname;
    if (to === "/api/slots") return Response.json(walks);
    posted.push({ to, fields: Object.fromEntries(new URLSearchParams(String(init?.body))) });
    return Response.json({}, { status: 201 });
  }) as unknown as typeof fetch;
});
afterEach(cleanup);

const good = { name: "Ada Fern", email: "ada@example.org", party: "2" };

/** Fills the form in as a visitor would, takes the last walk if it is offered, and sends it. */
async function book(given: Partial<typeof good> = {}) {
  const user = userEvent.setup();
  const { name, email, party } = { ...good, ...given };
  render(<BookingForm />);
  if (name) await user.type(screen.getByLabelText("Your name"), name);
  if (email) await user.type(screen.getByLabelText("Email"), email);
  await user.type(screen.getByLabelText("Day of your visit"), tomorrow);
  await user.clear(screen.getByLabelText("How many of you?"));
  await user.type(screen.getByLabelText("How many of you?"), party);
  await waitFor(() => expect(screen.getByLabelText("Walk")).toBeDefined());
  if (screen.queryByRole("option", { name: /15:30/ }))
    await user.selectOptions(screen.getByLabelText("Walk"), "w3");
  await user.click(screen.getByRole("button", { name: "Book the walk" }));
}

describe("booking form", () => {
  test("has the five fields the API reads", () => {
    const { container } = render(<BookingForm />);
    const fields = [...container.querySelectorAll("[name]")];
    expect(fields.map((field) => field.getAttribute("name")).sort()).toEqual([
      "date",
      "email",
      "name",
      "party",
      "slot",
    ]);
  });

  test("posts to the bookings address", async () => {
    await book();
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({
      to: "/api/bookings",
      fields: { name: "Ada Fern", email: "ada@example.org", date: tomorrow, slot: "w3", party: "2" },
    });
  });

  test("says what is wrong under the field it is wrong in", async () => {
    await book({ email: "ada at example" });
    const email = screen.getByLabelText("Email");
    expect(email).toHaveAccessibleDescription("That does not look like an email address.");
    expect(email.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByLabelText("Your name").getAttribute("aria-invalid")).toBe("false");
  });

  test("puts the keyboard in the first field that is wrong", async () => {
    await book({ name: "", email: "nobody" });
    expect(document.activeElement).toBe(screen.getByLabelText("Your name"));
  });

  test("offers only the walks that still have places", async () => {
    await book({ party: "4" });
    const offered = screen.getAllByRole("option").map((option) => option.getAttribute("value"));
    expect(offered).toEqual(["", "w3"]);
  });

  test("says how many places a walk has left", async () => {
    await book();
    expect(screen.getByRole("option", { name: "13:00 walk, 3 places left" })).toBeDefined();
  });

  test("refuses a party larger than a walk takes", async () => {
    await book({ party: "13" });
    expect(screen.getAllByRole("alert")[0]?.textContent).toBe("A walk takes 12 people at most.");
  });

  test("sends nothing while something is wrong", async () => {
    await book({ name: "" });
    expect(posted).toHaveLength(0);
    expect(screen.getByRole("alert").textContent).toBe("Tell us who is coming.");
  });

  test("says it is booked once the API takes it", async () => {
    await book();
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("You are booked."));
    expect(screen.queryByRole("button")).toBeNull();
  });
});
`;

/** What the creature read on its way that it left as it was. */
export const visitPage = `import { BookingForm } from "../booking/form.tsx";
import { OpeningHours } from "../hours.tsx";
import { Layout } from "../layout.tsx";

export function VisitPage() {
  return (
    <Layout title="Visit the garden">
      <h1>Visit the garden</h1>
      <OpeningHours />
      <h2>Book a walk</h2>
      <p>Guided walks leave from the gate three times a day.</p>
      <BookingForm />
    </Layout>
  );
}
`;

export const apiPage = `# Booking API

The site posts bookings to /api/bookings, which the booking-api project serves.

## POST /api/bookings

Form fields, named as the first site sent them:

| Field | What it holds |
|---|---|
| name | Who is coming |
| email | Where the confirmation goes |
| date | The day: 2026-12-24, or 24/12/2026 as the first form sent it |
| slot | The id of the walk, from /api/slots |
| party | How many people, 1 to 12 (raised from 8 in March) |

It answers 201 when the walk is booked, 409 when the walk is full, and 422 with the name of
the field when a field is wrong.

## GET /api/slots?date=

The walks of that day, each with id, starts, places and taken.
`;

export const slotsTest = `import { afterEach, describe, expect, mock, test } from "bun:test";
import { slotsOn } from "../../src/booking/slots.ts";

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

describe("walks", () => {
  test("sorts the walks of a day", async () => {
    const late = { id: "b", starts: "2026-12-24T15:30:00", places: 12, taken: 0 };
    const early = { id: "a", starts: "2026-12-24T10:00:00", places: 12, taken: 3 };
    globalThis.fetch = mock(async () => Response.json([late, early])) as unknown as typeof fetch;
    expect((await slotsOn("2026-12-24")).map((slot) => slot.id)).toEqual(["a", "b"]);
  });

  test("an API that does not answer gives no walks", async () => {
    globalThis.fetch = mock(async () => new Response("", { status: 503 })) as unknown as typeof fetch;
    expect(await slotsOn("2026-12-24")).toEqual([]);
  });
});
`;

/** The six files the job changed: four rewritten or edited, one new and one deleted. */
export const bookingFiles: readonly ChangedFile[] = [
  { path: "src/booking/form.tsx", before: formBefore, after: formAfter, truncated: false },
  {
    path: "src/booking/validate.ts",
    before: null,
    after: validateAfter,
    note: "new",
    truncated: false,
  },
  { path: "src/booking/slots.ts", before: slotsBefore, after: slotsAfter, truncated: false },
  { path: "src/booking/form.css", before: cssBefore, after: cssAfter, truncated: false },
  { path: "test/booking/form.test.tsx", before: testBefore, after: testAfter, truncated: false },
  {
    path: "src/booking/legacy-form.js",
    before: legacyBefore,
    after: null,
    note: "deleted",
    truncated: false,
  },
];
