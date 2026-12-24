//! What a creature waits for, over the message box: the request it asks leave for, and the
//! question it puts to him.

use super::*;
use crate::conversation::{Asked, MOST_OFFERS, Question, hex};
use chat::ASK;
use paint::{Align, CARD_NAME, CARD_WORDS, Canvas, Press, Role, SMALL, WORK, kit, kit_button};
use room::{CARD_PAD, CODE_LINE};

/// The height of a choice that stands on a row of its own, and from one to the next.
pub(super) const OFFER_ROW: i32 = 30;
/// The lines under the request that say why the program asks, and what sets them off from it.
pub(super) const REASON_LINE: i32 = 16;
pub(super) const REASON_GAP: i32 = 7;
const ONE_LINE: i32 = 28;
const TWO_LINES: i32 = 42;

#[derive(Default)]
struct Cards {
    /// Who asks: the short name, and the creature's key for its coat.
    who: (String, String),
    asked: Option<Asked>,
    question: Option<Question>,
    picked: Vec<usize>,
    /// The whole request shows, with the choices under it.
    reading: bool,
}
thread_local! {
    static CARDS: RefCell<Cards> = RefCell::default();
    /// The card's width in device pixels as it was last laid out: its words are drawn in the
    /// lines they were counted in.
    static CARD: Cell<i32> = const { Cell::new(0) };
}
/// How wide the card is within its edge. The controls on it end one pixel sooner, clear of an
/// edge that a scale between two makes wider.
fn within(c: &Canvas) -> i32 {
    c.w + c.px(1)
}

pub(super) fn show_request(who: (String, String), asked: Option<Asked>) {
    CARDS.with_borrow_mut(|cards| {
        cards.who = who;
        cards.asked = asked;
    });
}
pub(super) fn show_whole(on: bool) {
    CARDS.with_borrow_mut(|cards| cards.reading = on);
}
pub(super) fn reading() -> bool {
    CARDS.with_borrow(|cards| cards.reading)
}
pub(super) fn show_question(who: (String, String), question: Option<Question>) {
    CARDS.with_borrow_mut(|cards| {
        cards.who = who;
        cards.question = question;
        cards.picked.clear();
    });
}
/// How many choices the request offers; 0 with none.
pub(super) fn offers() -> i32 {
    CARDS.with_borrow(|cards| {
        cards
            .asked
            .as_ref()
            .map_or(0, |asked| asked.offers.len() as i32)
    })
}
/// Whether a choice says no: what he has written in the message box goes along with it.
pub(super) fn refuses(place: i32) -> bool {
    CARDS.with_borrow(|cards| {
        let offers = cards.asked.as_ref().map(|asked| asked.offers.as_slice());
        let offer = offers.unwrap_or_default().get(place as usize);
        offer.is_some_and(|offer| offer.key == 'n')
    })
}
/// The choice a letter takes.
pub(super) fn offer_of(key: usize) -> Option<i32> {
    let key = char::from(u8::try_from(key).ok()?).to_ascii_lowercase();
    CARDS.with_borrow(|cards| {
        let offers = &cards.asked.as_ref()?.offers;
        Some(offers.iter().position(|offer| offer.key == key)? as i32)
    })
}
/// The choice that says no, where the request has one: what he writes in the message box goes
/// with it, and Enter there says it.
pub(super) fn refusal() -> Option<i32> {
    (0..offers()).find(|&place| refuses(place))
}
/// Whether the question that stands may be answered in his own words.
pub(super) fn takes_words() -> bool {
    CARDS.with_borrow(|cards| cards.question.as_ref().is_some_and(|question| question.own))
}
pub(super) fn asking() -> Option<room::Asking> {
    CARDS.with_borrow(|cards| {
        cards.question.as_ref().map(|question| room::Asking {
            choices: question.choices.len() as i32,
            own: question.own,
            several: question.several,
        })
    })
}

fn cells(c: &Canvas, card: i32) -> usize {
    let inner = card - 2 * c.px(CARD_PAD) - 2 * c.px(11);
    (inner / c.width("0", WORK).max(1)).max(1) as usize
}
/// All of what is asked, in the lines it takes in a box `cells` letters wide: each of its own
/// lines wrapped, none cut and none ended with a mark of ours.
fn all_lines(text: &str, cells: usize) -> Vec<String> {
    text.lines()
        .flat_map(|line| match paint::code_wrap(line, cells) {
            lines if lines.is_empty() => vec![String::new()],
            lines => lines,
        })
        .collect()
}
/// What the box shows in `rows` rows of a request whose lines are `lines`, and whose sheet has
/// `more` to read beyond them: the lines, and under them the press that shows the whole request.
#[derive(Debug, PartialEq)]
struct Boxed {
    /// How many of the lines show, from the first.
    lines: usize,
    /// The words of the press, where it stands: always where something is left to read.
    press: Option<String>,
}
fn boxed(lines: usize, more: bool, rows: i32) -> Boxed {
    // A line of what is asked always shows over the press.
    let rows = (rows.max(1) as usize).max((lines + usize::from(more)).min(2));
    if lines + usize::from(more) <= rows {
        let press = more.then(|| SHOW_WHOLE.to_owned());
        return Boxed { lines, press };
    }
    Boxed {
        lines: rows - 1,
        press: Some(format!("Show all {lines} lines")),
    }
}
/// The press under a request that shows whole, when its sheet has more: a file's old and new
/// text, or what else the call carries.
const SHOW_WHOLE: &str = "Show the whole request";
/// The key of that press: with Alt from a field, as an answer's is.
pub(super) const SHOW_KEY: char = 's';

/// How many rows the box needs to show all of the request on a card this wide in device pixels,
/// its press included.
pub(super) fn code_lines(c: &Canvas, card: i32) -> i32 {
    CARD.set(card);
    CARDS.with_borrow(|cards| {
        cards.asked.as_ref().map_or(1, |asked| {
            let lines = all_lines(&asked.subject, cells(c, card)).len().max(1);
            (lines + usize::from(asked.more > 0)) as i32
        })
    })
}
/// Why the program asks, in the quiet tone under the request: two lines at most, the whole of it
/// on the request's own page.
fn reason_words(c: &Canvas, card: i32, reason: &str) -> Vec<Vec<prose::Run>> {
    let room = card - 2 * c.px(CARD_PAD + 1);
    prose::at_most(prose::broken(c, room, reason, SMALL), 2)
}
pub(super) fn reason_lines(c: &Canvas, card: i32) -> i32 {
    CARDS.with_borrow(|cards| {
        let asked = cards.asked.as_ref();
        asked.map_or(0, |asked| reason_words(c, card, &asked.reason).len() as i32)
    })
}
/// The question's own lines on a card this wide.
fn question_words(c: &Canvas, card: i32, text: &str) -> Vec<Vec<prose::Run>> {
    let mut lines = prose::broken(c, card - 2 * c.px(CARD_PAD + 1), text, CARD_WORDS);
    lines.truncate(6);
    lines
}
pub(super) fn question_lines(c: &Canvas, card: i32) -> i32 {
    CARDS.with_borrow(|cards| {
        cards.question.as_ref().map_or(1, |question| {
            question_words(c, card, &question.text).len().max(1) as i32
        })
    })
}
/// Every choice takes the height the longest needs: a line for its name, and one for its note.
pub(super) fn choice_height() -> i32 {
    CARDS.with_borrow(|cards| {
        let noted = cards
            .question
            .as_ref()
            .is_some_and(|q| q.choices.iter().any(|(_, note)| !note.is_empty()));
        if noted { TWO_LINES } else { ONE_LINE }
    })
}

/// The mark, who asks, and the words after the name: the line both cards open with.
fn opening(c: &Canvas, cards: &Cards, words: &str, end: i32) {
    let k = kit();
    let (x, y, tall) = (c.px(CARD_PAD), c.px(9), c.px(20));
    c.state("needs-you", x, y + (tall - c.px(12)) / 2, k.amber);
    let x = x + c.px(12 + 8);
    c.run(
        [x, y, end - x, tall],
        &[
            (&cards.who.0, CARD_NAME, scene::coat_of(&cards.who.1)),
            (words, CARD_WORDS, k.prose),
        ],
        c.px(8),
    );
}

/// How high the lines under the request that say why the program asks stand, in device pixels.
fn reason_height(c: &Canvas, lines: usize) -> i32 {
    if lines == 0 {
        0
    } else {
        c.px(REASON_GAP) + lines as i32 * c.px(REASON_LINE)
    }
}

pub(super) fn draw_request(c: &Canvas, press: Press) {
    CARDS.with_borrow(|cards| {
        let Some(asked) = &cards.asked else {
            return;
        };
        let k = kit();
        opening(c, cards, &asked.verb, within(c) - c.px(CARD_PAD));
        let top = c.px(38);
        let reason = reason_words(c, CARD.get(), &asked.reason);
        let lines = all_lines(&asked.subject, cells(c, CARD.get()));
        // As many rows as the card was given: all of the request, or its first lines over the
        // press that shows the rest.
        let rows = (c.h - top - c.px(14) - reason_height(c, reason.len())) / c.px(CODE_LINE);
        let shown = boxed(lines.len().max(1), asked.more > 0, rows);
        let count = shown.lines + usize::from(shown.press.is_some());
        let left = c.px(CARD_PAD);
        let area = [
            left,
            top,
            within(c) - 2 * left,
            c.px(14) + count as i32 * c.px(CODE_LINE),
        ];
        let lit = press.hot || press.focused;
        c.boxed(area, k.well, if lit { k.edge_hi } else { k.rule });
        let row = |i: usize| top + c.px(7) + i as i32 * c.px(CODE_LINE);
        for (i, line) in lines.iter().take(shown.lines).enumerate() {
            c.write(
                [left + c.px(11), row(i), area[2] - c.px(18), c.px(CODE_LINE)],
                line,
                WORK,
                k.glyph,
                Align::Left,
            );
        }
        if let Some(words) = &shown.press {
            // The way to the whole request: a line of the box, with its key, lit under the hand.
            // It stands a little under the lines, clear of their tails.
            let y = row(shown.lines) + c.px(2);
            if shown.lines > 0 {
                c.fill(
                    left + c.px(1),
                    y - c.px(1),
                    area[2] - 2 * c.px(1),
                    c.px(1),
                    k.rule,
                );
            }
            let ink = if lit { k.ink } else { k.label };
            let cap = cap_of(SHOW_KEY);
            let mut x = left + c.px(11);
            let cap_y = y + (c.px(CODE_LINE) - c.px(paint::KEY_CAP[1])) / 2 + c.px(1);
            x += paint::key_cap(c, x, cap_y, &cap, k.well, ink) + c.px(8);
            c.write(
                [
                    x,
                    y + c.px(1),
                    area[0] + area[2] - c.px(8) - x,
                    c.px(CODE_LINE),
                ],
                words,
                paint::BUTTON_WORDS,
                ink,
                Align::Left,
            );
        }
        let under = top + area[3] + c.px(REASON_GAP);
        for (i, line) in reason.iter().enumerate() {
            let y = under + i as i32 * c.px(REASON_LINE);
            if y + c.px(REASON_LINE) > c.h {
                break;
            }
            let area = [left, y, area[2], c.px(REASON_LINE)];
            prose::draw(c, area, line, SMALL, [k.label, k.prose]);
        }
        if press.focused {
            c.focus(area);
        }
    });
}

thread_local! {
    /// The card has the keyboard: its keys answer bare. Elsewhere they answer with Alt.
    static BARE: Cell<bool> = const { Cell::new(false) };
}
/// Where the keyboard is, as the card's caps show it. True when that changed.
pub(super) fn keyboard_on_card(on: bool) -> bool {
    BARE.replace(on) != on
}
/// A key as its cap shows it at this moment: bare while the card has the keyboard, with Alt
/// while it is in a field or anywhere else.
pub(super) fn cap_of(key: char) -> String {
    cap_for(key, BARE.get())
}
fn cap_for(key: char, bare: bool) -> String {
    if bare {
        key.to_string()
    } else {
        format!("Alt {}", key.to_ascii_uppercase())
    }
}
/// The widest a cap ever is, whatever its key and wherever the keyboard: the words beside it
/// stand where they stood when the keyboard moves.
fn widest_cap(c: &Canvas) -> i32 {
    paint::cap_width(c, "Alt W")
}

/// A row's own lines: its words, and what they mean under them.
const ANSWER_LINE: i32 = 18;
const NOTE_LINE: i32 = 16;
/// Between one row and the next.
pub(super) const ROW_GAP: i32 = 4;
/// An answer's own words take three lines at most, where shortening a path can keep them to it.
const MOST_LINES: usize = 3;
/// A path is never shortened below this many letters.
const LEAST_PATH: usize = 24;

/// One answer on a row of its own, as it is written there.
#[derive(Debug, Default, PartialEq)]
struct Written {
    /// The lines of its words.
    label: Vec<Vec<prose::Run>>,
    /// What they mean: behind the words on their last line where it fits there, else on lines
    /// of its own under them.
    note: Vec<Vec<prose::Run>>,
    beside: bool,
    /// A path in the words was shortened in its middle to keep them to three lines: its tip
    /// says them whole.
    short: bool,
}
impl Written {
    /// How high its row stands, in logical pixels: a button's height at least.
    fn height(&self) -> i32 {
        let under = if self.beside {
            0
        } else {
            self.note.len() as i32
        };
        (8 + ANSWER_LINE * self.label.len().max(1) as i32 + NOTE_LINE * under)
            .max(paint::BUTTON_HEIGHT)
    }
}

/// A path in the words, shortened in its middle to `keep` letters: its drive or root and its
/// last folders stay, which say where it is.
fn path_shortened(label: &str, keep: usize) -> Option<String> {
    let token = label
        .split_whitespace()
        .map(|word| word.trim_matches('`'))
        .filter(|word| word.contains(['\\', '/']) && word.chars().count() > keep)
        .max_by_key(|word| word.chars().count())?;
    let letters: Vec<char> = token.chars().collect();
    let head = (keep - 1) / 2;
    let tail = keep - 1 - head;
    let short: String = letters[..head]
        .iter()
        .chain(['…'].iter())
        .chain(&letters[letters.len() - tail..])
        .collect();
    Some(label.replacen(token, &short, 1))
}

/// An answer's words on a row `room` wide: wrapped, and never cut. Only a path that would make
/// them more than three lines is shortened, in its middle, as far as it must be.
fn written_by(
    room: i32,
    label: &str,
    note: &str,
    gap: i32,
    wide: impl Fn(&[prose::Run]) -> i32,
    small: impl Fn(&[prose::Run]) -> i32,
) -> Written {
    let mut lines = prose::broken_by(room, label, &wide);
    let mut short = false;
    if lines.len() > MOST_LINES {
        let longest = label.split_whitespace().map(|w| w.chars().count()).max();
        let mut keep = longest.unwrap_or(0).saturating_sub(4);
        while keep >= LEAST_PATH {
            let Some(shorter) = path_shortened(label, keep) else {
                break;
            };
            let fewer = prose::broken_by(room, &shorter, &wide);
            let fits = fewer.len() <= MOST_LINES;
            if fits || keep < LEAST_PATH + 4 {
                (lines, short) = (fewer, true);
            }
            if fits {
                break;
            }
            keep -= 4;
        }
    }
    if lines.is_empty() {
        lines.push(Vec::new());
    }
    if note.trim().is_empty() {
        return Written {
            label: lines,
            short,
            ..Written::default()
        };
    }
    // What it means stands behind the words where their last line has room for all of it.
    let last = lines.last().map_or(0, |line| wide(line));
    let one = prose::line(note);
    if last + gap + small(&one) <= room {
        return Written {
            label: lines,
            note: vec![one],
            beside: true,
            short,
        };
    }
    Written {
        label: lines,
        note: prose::broken_by(room, note, &small),
        beside: false,
        short,
    }
}

fn written(c: &Canvas, room: i32, label: &str, note: &str) -> Written {
    written_by(
        room,
        label,
        note,
        c.px(10),
        |line| prose::width(c, line, paint::BUTTON_WORDS),
        |line| prose::width(c, line, SMALL),
    )
}
/// How wide a row's words may be on a card `card` wide in device pixels: between the widest cap
/// and the row's end.
fn row_room(c: &Canvas, card: i32) -> i32 {
    card - 2 * c.px(CARD_PAD + 1) - 2 * c.px(10) - widest_cap(c) - c.px(8)
}

/// What the request's choices need on a card `card` wide: each one's width as a button, whether
/// they stand on rows of their own, and then how high each row is in logical pixels. They stand
/// on rows where they do not fit beside one another, where there are more than three, or where
/// one says more than its name: nothing an answer says is ever cut.
pub(super) fn answers(c: &Canvas, card: i32) -> ([i32; MOST_OFFERS], bool, [i32; MOST_OFFERS]) {
    CARDS.with_borrow(|cards| {
        let mut widths = [0; MOST_OFFERS];
        let mut rows = [paint::BUTTON_HEIGHT; MOST_OFFERS];
        let Some(asked) = &cards.asked else {
            SHORT.set([false; MOST_OFFERS]);
            return (widths, false, rows);
        };
        for (width, offer) in widths.iter_mut().zip(&asked.offers) {
            let cap = cap_for(offer.key, false);
            *width = paint::button_width(c, &offer.label, &cap, Role::Secondary);
        }
        let gaps = (asked.offers.len() as i32 - 1) * c.px(8);
        let room = card - 2 * c.px(CARD_PAD + 1);
        let stacked = stacks(
            widths.iter().sum::<i32>() + gaps,
            room,
            asked.offers.len(),
            asked.offers.iter().any(|offer| !offer.note.is_empty()),
        );
        let mut short = [false; MOST_OFFERS];
        if stacked {
            for (i, offer) in asked.offers.iter().enumerate().take(MOST_OFFERS) {
                let row = written(c, row_room(c, card), &offer.label, &offer.note);
                (rows[i], short[i]) = (row.height(), row.short);
            }
        }
        SHORT.set(short);
        (widths, stacked, rows)
    })
}
/// Whether the choices stand on rows of their own.
fn stacks(wide: i32, room: i32, count: usize, noted: bool) -> bool {
    wide > room || count > 3 || noted
}

thread_local! {
    /// Which answers' rows had to shorten a path, as they were last measured.
    static SHORT: Cell<[bool; MOST_OFFERS]> = const { Cell::new([false; MOST_OFFERS]) };
}
/// A key as a tip names it where the keyboard is now: `Y`, or `Alt+Y`.
fn tip_key(key: char) -> String {
    if BARE.get() {
        key.to_ascii_uppercase().to_string()
    } else {
        format!("Alt+{}", key.to_ascii_uppercase())
    }
}
/// An answer's tip: its words whole, where its row had to shorten a path in them, and its key.
/// None where the row says all of it.
pub(super) fn answer_tip(place: usize) -> Option<String> {
    if !SHORT.get().get(place).copied().unwrap_or(false) {
        return None;
    }
    CARDS.with_borrow(|cards| {
        let offer = cards.asked.as_ref()?.offers.get(place)?;
        Some(format!(
            "{}  {}",
            prose::plain(&offer.label),
            tip_key(offer.key)
        ))
    })
}
/// The tip of the box of what is asked: a press shows the whole request, and so does its key.
pub(super) fn whole_tip() -> String {
    format!("Show the whole request  {}", tip_key(SHOW_KEY))
}
/// What Send's tip says: while something waits that his own words answer, what they do.
pub(super) fn send_tip() -> &'static str {
    if takes_words() {
        "Answer in your own words  Enter or Ctrl+Enter"
    } else if refusal().is_some() {
        "Say no with your words  Enter or Ctrl+Enter"
    } else {
        "Send  Enter or Ctrl+Enter"
    }
}

pub(super) fn draw_answer(c: &Canvas, id: i32, mut press: Press) {
    // Its pause is over before he could mean it: the choice never looks shut meanwhile.
    press.disabled = false;
    CARDS.with_borrow(|cards| {
        let Some(asked) = &cards.asked else {
            return;
        };
        let Some(offer) = asked.offers.get((id - ASK) as usize) else {
            return;
        };
        let u = c.px(2);
        let area = [u, u, c.w - 2 * u, c.h - 2 * u];
        let key = cap_of(offer.key);
        let widest = cap_for(offer.key, false);
        let button = paint::button_width(c, &offer.label, &widest, Role::Secondary);
        if c.h <= c.px(paint::BUTTON_HEIGHT + 4) && area[2] <= button + c.px(1) {
            kit_button(
                c,
                area,
                &offer.label,
                &key,
                Role::Secondary,
                Align::Centre,
                press,
            );
            return;
        }
        // On a row of its own: the key, the words in as many lines as they take, and what they
        // mean in the quiet tone.
        let k = kit();
        let lit = press.hot || press.focused || press.pressed;
        let ground = if lit { k.on } else { k.raise };
        c.boxed(area, ground, if lit { k.edge_hi } else { k.edge });
        let ink = if lit { k.ink } else { k.glyph };
        let left = u + c.px(10);
        let line = c.px(ANSWER_LINE);
        let first = u + c.px(4);
        paint::key_cap(
            c,
            left,
            first + (line - c.px(paint::KEY_CAP[1])) / 2,
            &key,
            ground,
            ink,
        );
        let x = left + widest_cap(c) + c.px(8);
        let end = c.w - u - c.px(10);
        // In the lines it was measured in: the row is as high as those take.
        let row = written(c, row_room(c, CARD.get()), &offer.label, &offer.note);
        let mut y = first;
        let mut after = x;
        for words in &row.label {
            prose::draw(
                c,
                [x, y, end - x, line],
                words,
                paint::BUTTON_WORDS,
                [ink; 2],
            );
            after = x + prose::width(c, words, paint::BUTTON_WORDS);
            y += line;
        }
        if row.beside {
            let at = after + c.px(10);
            let area = [at, y - line, end - at, line];
            prose::draw(c, area, &row.note[0], SMALL, [k.label, k.prose]);
        } else {
            for words in &row.note {
                let area = [x, y, end - x, c.px(NOTE_LINE)];
                prose::draw(c, area, words, SMALL, [k.label, k.prose]);
                y += c.px(NOTE_LINE);
            }
        }
        if press.focused {
            c.focus([0, 0, c.w, c.h]);
        }
    });
}

pub(super) fn draw_question(c: &Canvas) {
    CARDS.with_borrow(|cards| {
        let Some(question) = &cards.question else {
            return;
        };
        let k = kit();
        let end = within(c) - c.px(CARD_PAD);
        let place = c.width(&question.place, SMALL);
        c.write(
            [end - place, c.px(9), place + 1, c.px(20)],
            &question.place,
            SMALL,
            k.label,
            Align::Left,
        );
        let words = if question.header.is_empty() {
            "asks"
        } else {
            &question.header
        };
        opening(c, cards, words, end - place - c.px(10));
        let lines = question_words(c, CARD.get(), &question.text);
        for (i, line) in lines.iter().enumerate() {
            let wide = within(c) - 2 * c.px(CARD_PAD) + c.px(4);
            let area = [c.px(CARD_PAD), c.px(34 + 20 * i as i32), wide, c.px(20)];
            prose::draw(c, area, line, CARD_WORDS, [k.ink; 2]);
        }
    });
}

pub(super) fn draw_choice(c: &Canvas, row: paint::Row) {
    CARDS.with_borrow(|cards| {
        let Some(question) = &cards.question else {
            return;
        };
        let Some((name, note)) = question.choices.get(row.index) else {
            return;
        };
        let k = if row.focused {
            paint::chosen_kit()
        } else {
            kit()
        };
        let picked = cards.picked.contains(&row.index);
        if row.hot || row.focused || picked {
            c.boxed(c.full(), k.on, if picked { k.edge_hi } else { k.on });
        }
        let ground = if row.hot || row.focused || picked {
            k.on
        } else {
            k.amber_ground
        };
        let line = if note.is_empty() { c.h } else { c.px(23) };
        let mut x = c.px(8);
        if row.index < 9 {
            // The digit that takes it, as it works at this moment; the words keep their place.
            let key = cap_of(char::from(b'1' + row.index as u8));
            let wide = paint::cap_width(c, "Alt 8");
            let y =
                (line - c.px(paint::KEY_CAP[1])) / 2 + if note.is_empty() { 0 } else { c.px(2) };
            paint::key_cap(c, x, y, &key, ground, k.glyph);
            x += wide + c.px(9);
        } else {
            x += paint::cap_width(c, "Alt 8") + c.px(9);
        }
        let end = c.w - c.px(8) - if question.several { c.px(20) } else { 0 };
        let top = if note.is_empty() { 0 } else { c.px(3) };
        let ink = if row.hot || row.focused || picked {
            k.ink
        } else {
            k.prose
        };
        let area = [x, top, end - x, line - top];
        prose::draw(c, area, &prose::line(name), CARD_WORDS, [ink; 2]);
        let area = [x, c.px(23), end - x, c.px(15)];
        prose::draw(c, area, &prose::line(note), SMALL, [k.label, k.prose]);
        if question.several {
            let y = (c.h - c.px(12)) / 2;
            if picked {
                c.state("delivered", c.w - c.px(22), y, k.done);
            } else {
                c.rounded([c.w - c.px(22), y, c.px(12), c.px(12)], 2, None, k.edge);
            }
        }
        if row.focused {
            c.focus(c.full());
        }
    });
}

impl App {
    /// A question came, or was answered.
    pub(super) fn set_question(&mut self, serial: u64, question: Option<Question>) {
        let stood = self.chat.question.replace(serial);
        if question.is_none() {
            self.chat.question = None;
        } else if stood != Some(serial) {
            transcript::card_comes(self.window.0);
            self.something_came();
        }
        let who = self.chat.who();
        if let Some(question) = &question {
            let words: Vec<String> = question
                .choices
                .iter()
                .enumerate()
                .map(|(i, (name, note))| {
                    prose::plain(&if note.is_empty() {
                        format!("{}. {name}", i + 1)
                    } else {
                        format!("{}. {name}, {note}", i + 1)
                    })
                })
                .collect();
            let text = prose::plain(&question.text);
            let said = format!("{} asks: {text}", who.0);
            self.window.say(QUESTION, &said);
            if let Err(reason) = self.names.label(ANSWERS, &text) {
                self.window.note(reason);
            }
            show_question(who, Some(question.clone()));
            rail::fill(&self.window, ANSWERS, &words, None, 0);
            rail::set_heights(self.window.0, ANSWERS);
            access::announce(self.window.0, &said, true);
        } else {
            show_question(who, None);
        }
        // The message box is where he answers in his own words: it says so.
        self.say_reply();
        self.compose();
        layout(self.window.0);
        self.window.repaint(&[QUESTION, ANSWERS]);
        self.own_words();
    }

    /// The answer can go once he has written one, or picked where several may be.
    pub(super) fn own_words(&self) {
        let picked = CARDS.with_borrow(|cards| !cards.picked.is_empty());
        self.window
            .enable(REPLY, picked || !self.own_answer().is_empty());
        self.window.repaint(&[REPLY]);
    }
    /// His own words for the question that stands: what the message box holds, where the
    /// question takes words.
    fn own_answer(&self) -> String {
        if takes_words() {
            self.window.value(chat::DRAFT).trim().to_owned()
        } else {
            String::new()
        }
    }

    /// One choice answers by itself; where several may be picked it joins them or leaves.
    pub(super) fn pick_answer(&mut self, row: usize) -> Outcome {
        let several = CARDS.with_borrow_mut(|cards| {
            let question = cards.question.as_ref()?;
            if row >= question.choices.len() {
                return None;
            }
            if question.several {
                match cards.picked.iter().position(|&picked| picked == row) {
                    Some(at) => {
                        cards.picked.remove(at);
                    }
                    None => cards.picked.push(row),
                }
            } else {
                cards.picked = vec![row];
            }
            Some(question_several(cards))
        });
        match several {
            Some(true) => {
                self.window.repaint(&[ANSWERS]);
                self.own_words();
                Ok(())
            }
            Some(false) => self.answer_question(),
            None => Ok(()),
        }
    }

    pub(super) fn answer_question(&mut self) -> Outcome {
        let Some(serial) = self.chat.question else {
            return Ok(());
        };
        let own = self.own_answer();
        let mut picked = CARDS.with_borrow(|cards| cards.picked.clone());
        picked.sort_unstable();
        if picked.is_empty() && own.is_empty() {
            return Ok(());
        }
        let line = question_line(self.chat.turn(), serial, &picked, &own);
        if !own.is_empty() {
            // His words were the answer: they leave the message box with it.
            self.window.text(chat::DRAFT, "");
            self.save_draft();
        }
        self.reader.send(line)
    }

    /// Whether a question stands on the card.
    pub(super) fn asks_question(&self) -> bool {
        self.chat.question.is_some() && town::shown(self.window.0, QUESTION)
    }
    /// A digit takes the choice beside it. The caller says when digits answer: bare while the
    /// card has the keyboard, with Alt from anywhere else.
    pub(super) fn question_key(&mut self, key: usize) -> Outcome<bool> {
        if !self.asks_question() || !(0x31..=0x39).contains(&key) {
            return Ok(false);
        }
        let row = key - 0x31;
        let there = asking().is_some_and(|asking| (row as i32) < asking.choices);
        if there {
            self.pick_answer(row)?;
        }
        Ok(there)
    }
}
/// The line that answers a question: the choices he took, and his own words last.
fn question_line(turn: u64, serial: u64, picked: &[usize], own: &str) -> String {
    let picks = if picked.is_empty() {
        "-".to_owned()
    } else {
        let picks: Vec<String> = picked.iter().map(usize::to_string).collect();
        picks.join(",")
    };
    let own = hex(own.trim()).filter(|hex| !hex.is_empty());
    format!(
        "question-answer {turn} {serial} {picks} {}",
        own.as_deref().unwrap_or("-")
    )
}
fn question_several(cards: &Cards) -> bool {
    cards
        .question
        .as_ref()
        .is_some_and(|question| question.several)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every letter one wide, as the tests measure.
    fn wide(line: &[prose::Run]) -> i32 {
        line.iter()
            .map(|(text, _)| text.chars().count() as i32)
            .sum()
    }
    fn said(lines: &[Vec<prose::Run>]) -> Vec<String> {
        lines
            .iter()
            .map(|line| line.iter().map(|(text, _)| text.as_str()).collect())
            .collect()
    }
    fn row(room: i32, label: &str, note: &str) -> Written {
        written_by(room, label, note, 2, wide, wide)
    }

    #[test]
    fn what_is_asked_stands_in_whole_lines_and_no_line_ends_in_a_mark_of_ours() {
        // Restated when the box stopped cutting at six lines with an ellipsis: every line of
        // the request is kept now, wrapped, and what the box has no room for is behind a press.
        let many = "a ".repeat(20);
        let lines = all_lines(many.trim(), 3);
        assert_eq!(lines.len(), 10);
        assert!(lines.iter().all(|line| line == "a a"));
        assert_eq!(all_lines(many.trim(), 4).len(), 10);
        assert_eq!(all_lines("invitation.md", 13), ["invitation.md"]);
        // A command of several lines keeps them, an empty one between them too.
        assert_eq!(
            all_lines("bun test\r\n\r\nbun run build", 40),
            ["bun test", "", "bun run build"]
        );
        // A word longer than the box goes on in the next line, whole.
        let long = "x".repeat(50);
        let lines = all_lines(&format!("cat {long} now"), 20);
        assert!(lines.iter().all(|line| line.chars().count() <= 20));
        assert_eq!(lines.concat().replace(' ', ""), format!("cat{long}now"));
        for text in [many.trim(), "invitation.md", &long] {
            for cells in [1, 3, 13, 40] {
                assert!(all_lines(text, cells).iter().all(|l| !l.contains('…')));
            }
        }
    }

    #[test]
    fn the_box_shows_all_that_is_asked_or_its_first_lines_over_a_press_that_counts_them() {
        let all = |lines| Boxed { lines, press: None };
        let cut = |lines, of: usize| Boxed {
            lines,
            press: Some(format!("Show all {of} lines")),
        };
        // What fits shows whole, with no press and nothing of ours.
        assert_eq!(boxed(1, false, 6), all(1));
        assert_eq!(boxed(6, false, 6), all(6));
        assert_eq!(boxed(2, false, 3), all(2));
        // What does not is its first lines, and the last row is the press that says how many.
        assert_eq!(boxed(7, false, 6), cut(5, 7));
        assert_eq!(boxed(23, false, 6), cut(5, 23));
        assert_eq!(boxed(23, false, 3), cut(2, 23));
        assert_eq!(boxed(30, false, 4), cut(3, 30));
        // A line of it always shows over the press, however low the card.
        assert_eq!(boxed(23, false, 1), cut(1, 23));
        assert_eq!(boxed(23, false, 0), cut(1, 23));
        // A request that is whole in the box, whose sheet has more to read (a file's old and
        // new text), says so in the same place.
        let more = |lines| Boxed {
            lines,
            press: Some("Show the whole request".to_owned()),
        };
        assert_eq!(boxed(1, true, 6), more(1));
        assert_eq!(boxed(5, true, 6), more(5));
        assert_eq!(boxed(6, true, 6), cut(5, 6));
        assert_eq!(boxed(1, true, 1), more(1));
        for lines in 1..40 {
            for rows in 0..8 {
                for more in [false, true] {
                    let shown = boxed(lines, more, rows);
                    assert!(shown.lines >= 1, "{lines} lines in {rows} rows");
                    // Whatever is not in sight has its press.
                    assert_eq!(shown.press.is_some(), shown.lines < lines || more);
                }
            }
        }
    }

    #[test]
    fn an_answer_wraps_to_three_lines_and_only_a_path_past_them_is_shortened_in_its_middle() {
        // Short words on one line, as a button says them.
        let short = row(60, "Allow", "");
        assert_eq!(said(&short.label), ["Allow"]);
        assert_eq!(short.height(), paint::BUTTON_HEIGHT);
        // Long words wrap, and every one of them is there.
        let pattern =
            "Allow, and don't ask again about commands like `printf:*` in this conversation";
        let wrapped = row(30, pattern, "");
        assert!((2..=3).contains(&wrapped.label.len()));
        assert!(!wrapped.short);
        assert_eq!(
            said(&wrapped.label).join(" "),
            pattern.replace('`', ""),
            "nothing is cut and nothing is added"
        );
        assert!(wrapped.label.iter().all(|line| wide(line) <= 30));
        assert_eq!(
            wrapped.height(),
            8 + ANSWER_LINE * wrapped.label.len() as i32
        );
        // A path that fits in three lines is whole, broken after its separators.
        let folder =
            r"C:\Users\keeper\AppData\Local\Temp\claude\orchard-press\orders\2026\autumn\receipts";
        let label = format!("Allow, and let it work in {folder} in this conversation");
        let whole = row(60, &label, "");
        assert!(whole.label.len() <= 3 && !whole.short);
        assert_eq!(
            said(&whole.label).concat().replace(' ', ""),
            label.replace(' ', "")
        );
        // One that would take more is shortened in its middle, as little as keeps it to three:
        // its drive and its last folder still stand.
        let narrow = row(30, &label, "");
        assert!(narrow.short);
        assert_eq!(narrow.label.len(), 3);
        let text = said(&narrow.label).join(" ");
        assert_eq!(text.matches('…').count(), 1);
        assert!(text.starts_with("Allow, and let it work in") && text.contains(r"C:\Users"));
        assert!(text.contains("receipts") && text.ends_with("in this conversation"));
        // Words that are no path are never shortened, however many lines they take.
        let sentence = "one two three four five six seven eight nine ten eleven twelve";
        let tall = row(10, sentence, "");
        assert!(tall.label.len() > 3 && !tall.short);
        assert_eq!(said(&tall.label).join(" "), sentence);
    }

    #[test]
    fn what_an_answer_means_stands_behind_its_words_or_under_them_and_is_never_cut() {
        let beside = row(60, "Allow for this session", "Codex does not ask again.");
        assert!(beside.beside);
        assert_eq!(beside.height(), paint::BUTTON_HEIGHT);
        let note = "Codex does not ask about this command again in this session.";
        let under = row(40, "Allow for this session", note);
        assert!(!under.beside);
        assert_eq!(said(&under.note).join(" "), note);
        assert!(under.note.iter().all(|line| wide(line) <= 40));
        assert_eq!(
            under.height(),
            8 + ANSWER_LINE + NOTE_LINE * under.note.len() as i32
        );
    }

    #[test]
    fn answers_stand_on_rows_when_one_is_too_long_or_there_are_more_than_three() {
        // Three short ones side by side, as buttons.
        assert!(!stacks(300, 600, 3, false));
        // Too wide for the card, more than three, or one that says what it means: rows.
        assert!(stacks(601, 600, 2, false));
        assert!(stacks(300, 600, 4, false));
        assert!(stacks(300, 600, 2, true));
    }

    #[test]
    fn a_cap_says_the_key_that_works_where_the_keyboard_is() {
        assert_eq!(cap_for('y', true), "y");
        assert_eq!(cap_for('y', false), "Alt Y");
        assert_eq!(cap_for('1', true), "1");
        assert_eq!(cap_for('1', false), "Alt 1");
        // It changes when the keyboard moves to the card or leaves it, and says so once.
        keyboard_on_card(false);
        assert!(keyboard_on_card(true));
        assert!(!keyboard_on_card(true));
        assert_eq!(cap_of('n'), "n");
        assert_eq!(whole_tip(), "Show the whole request  S");
        assert!(keyboard_on_card(false));
        assert_eq!(cap_of('n'), "Alt N");
        assert_eq!(whole_tip(), "Show the whole request  Alt+S");
    }

    #[test]
    fn a_shortened_answer_says_its_whole_words_in_its_tip_and_the_others_have_none() {
        use crate::conversation::Offer;
        let folder = r"C:\Users\keeper\AppData\Local\Temp\claude\newsletter-drafts\orders";
        let offer = |key: char, label: String| Offer {
            key,
            label,
            note: String::new(),
        };
        let asked = Asked {
            sheet: "asks to run ls".into(),
            verb: "asks to run".into(),
            subject: "ls".into(),
            more: 0,
            offers: vec![
                offer('y', "Allow".into()),
                offer(
                    'b',
                    format!("Allow, and let it work in `{folder}` in this conversation"),
                ),
                offer('n', "Deny".into()),
            ],
            reason: String::new(),
        };
        show_request(Default::default(), Some(asked));
        keyboard_on_card(false);
        // As the card was last measured: the second row had to shorten its path.
        SHORT.set([false, true, false, false, false, false]);
        assert_eq!(answer_tip(0), None);
        assert_eq!(
            answer_tip(1),
            Some(format!(
                "Allow, and let it work in {folder} in this conversation  Alt+B"
            ))
        );
        assert_eq!(
            [answer_tip(2), answer_tip(3), answer_tip(9)],
            [None, None, None]
        );
        // While the card has the keyboard the tip names the letter alone, as the cap does.
        keyboard_on_card(true);
        assert!(answer_tip(1).unwrap().ends_with("  B"));
        keyboard_on_card(false);
        // Send's tip says what his words do while this request waits, and its usual words after.
        assert_eq!(send_tip(), "Say no with your words  Enter or Ctrl+Enter");
        SHORT.set([false; MOST_OFFERS]);
        show_request(Default::default(), None);
        assert_eq!(send_tip(), "Send  Enter or Ctrl+Enter");
        assert_eq!(answer_tip(1), None);
    }

    #[test]
    fn the_line_that_answers_a_question_carries_the_picks_and_his_own_words() {
        assert_eq!(question_line(4, 9, &[1], ""), "question-answer 4 9 1 -");
        assert_eq!(
            question_line(4, 9, &[0, 2], ""),
            "question-answer 4 9 0,2 -"
        );
        // His own words come from the message box, and go alone or with what he picked.
        assert_eq!(
            question_line(4, 9, &[], "Oolong"),
            "question-answer 4 9 - 4f6f6c6f6e67"
        );
        assert_eq!(
            question_line(4, 9, &[1], " Oolong "),
            "question-answer 4 9 1 4f6f6c6f6e67"
        );
    }
}
