//! The pickers under the message box, and the one list they all open: a find field over grouped
//! rows, taken with the pointer or by key.

use super::*;
use crate::conversation::{Choice, Choices, Control, hex};
use paint::{Align, Canvas, PICK_WORDS, Press, SMALL, WORK, kit};

const ONE_LINE: i32 = 28;
const TWO_LINES: i32 = 42;
const HEADING: i32 = 28;
/// A list this tall shows whole in the smallest room there is for one.
const SHORT: i32 = 200;
/// The most of a list that shows at once; a longer one scrolls.
const MOST: i32 = 336;
const PAD: i32 = 7;
const CHEVRON: [u16; 5] = [387, 198, 108, 56, 16];

#[derive(Default)]
pub(super) struct Picker {
    /// The picker whose list shows, or is on its way from the reader.
    asked: Option<usize>,
    shown: bool,
    /// A press closed this one just now: the same press must not open it again.
    shut: Option<(usize, Instant)>,
}
impl Picker {
    pub(super) fn open(&self) -> bool {
        self.shown
    }
    /// The picker whose list the room lays out.
    pub(super) fn listed(&self) -> Option<usize> {
        self.asked.filter(|_| self.shown)
    }
}

#[derive(Default)]
struct List {
    rows: Vec<Choice>,
    empty: String,
    /// As it was first shown: typing to find leaves the list its size.
    size: [i32; 2],
}
thread_local! {
    static CONTROLS: RefCell<Vec<Control>> = const { RefCell::new(Vec::new()) };
    static CHOICES: RefCell<List> = RefCell::default();
    /// Send stops the work instead.
    static STOPS: Cell<bool> = const { Cell::new(false) };
}

fn heads(rows: &[Choice], i: usize) -> bool {
    rows.get(i)
        .is_some_and(|row| !row.group.is_empty() && (i == 0 || rows[i - 1].group != row.group))
}
fn height_of(rows: &[Choice], i: usize) -> i32 {
    let Some(row) = rows.get(i) else {
        return ONE_LINE;
    };
    let lines = if row.note.is_empty() {
        ONE_LINE
    } else {
        TWO_LINES
    };
    lines + if heads(rows, i) { HEADING } else { 0 }
}
pub(super) fn row_height(i: usize) -> i32 {
    CHOICES.with_borrow(|list| height_of(&list.rows, i))
}
pub(super) fn heading_height(i: usize) -> i32 {
    CHOICES.with_borrow(|list| if heads(&list.rows, i) { HEADING } else { 0 })
}
/// Whether a press on a row takes it: one that only tells him something stays where it is.
pub(super) fn takes(i: usize) -> bool {
    CHOICES.with_borrow(|list| list.rows.get(i).is_some_and(|row| !row.tells))
}
/// The most rows that stand whole in `room`, in logical pixels: the list never ends inside one.
pub(super) fn whole_rows(room: i32) -> i32 {
    CHOICES.with_borrow(|list| rows_within(&list.rows, room))
}
fn rows_within(rows: &[Choice], room: i32) -> i32 {
    let mut tall = 0;
    for i in 0..rows.len() {
        let next = tall + height_of(rows, i);
        if next > room {
            break;
        }
        tall = next;
    }
    if tall > 0 { tall } else { room }
}
/// The row `step` on from `at` among those he can take; `at` where there is none that way.
fn step_to(rows: &[Choice], at: usize, step: isize) -> usize {
    let last = rows.len().saturating_sub(1) as isize;
    let aim = (at as isize + step).clamp(0, last) as usize;
    let takes = |i: &usize| rows.get(*i).is_some_and(|row| !row.tells);
    // Past a row that only tells, the next one the way he goes; at the end of the list, the last
    // one before it.
    let (on, back): (Vec<usize>, Vec<usize>) = if step < 0 {
        ((0..=aim).rev().collect(), (aim..at).collect())
    } else {
        ((aim..rows.len()).collect(), (at..aim).rev().collect())
    };
    on.into_iter()
        .chain(back)
        .find(takes)
        .unwrap_or(at.min(last as usize))
}
pub(super) fn empty_words() -> String {
    CHOICES.with_borrow(|list| list.empty.clone())
}
/// The open list's width and the height of its rows, in logical pixels.
pub(super) fn size() -> [i32; 2] {
    CHOICES.with_borrow(|list| list.size)
}

/// Which pickers the message has, in the order they are known by.
pub(super) fn shown() -> [bool; 5] {
    let mut shown = [false; 5];
    CONTROLS.with_borrow(|controls| {
        for control in controls {
            shown[control.picker] = true;
        }
    });
    shown
}

/// How wide a picker's words make it, in device pixels.
pub(super) fn width(c: &Canvas, picker: usize) -> i32 {
    CONTROLS.with_borrow(|controls| {
        let Some(control) = controls.iter().find(|control| control.picker == picker) else {
            return 0;
        };
        let mut wide = 2 * c.px(PAD) + c.width(&control.words, PICK_WORDS);
        if !control.quiet.is_empty() {
            wide += c.px(6) + c.width(&control.quiet, PICK_WORDS);
        }
        wide + if control.free { c.px(6 + 9) } else { 0 } + c.px(1)
    })
}

pub(super) fn draw_pick(c: &Canvas, picker: usize, press: Press) {
    CONTROLS.with_borrow(|controls| {
        let Some(control) = controls.iter().find(|control| control.picker == picker) else {
            return;
        };
        let k = kit();
        if control.free && (press.hot || press.pressed) {
            let fill = if press.pressed { k.well } else { k.on };
            c.boxed(c.full(), fill, fill);
        }
        let lit = press.hot || press.focused;
        // One that opens no list is plain words.
        let words = if !control.free {
            k.label
        } else if lit {
            k.ink
        } else {
            k.glyph
        };
        let chevron = if control.free { c.px(6 + 9) } else { 0 };
        let end = c.w - c.px(PAD) - chevron;
        let mut x = c.px(PAD);
        let [own, quiet] = spread(
            end - x,
            c.px(6),
            [&control.words, &control.quiet].map(|words| c.width(words, PICK_WORDS)),
        );
        c.write(
            [x, 0, own + 1, c.h],
            &control.words,
            PICK_WORDS,
            words,
            Align::Left,
        );
        x += own;
        if quiet > 0 {
            x += c.px(6);
            c.write(
                [x, 0, quiet + 1, c.h],
                &control.quiet,
                PICK_WORDS,
                k.quiet,
                Align::Left,
            );
            x += quiet;
        }
        if control.free {
            let ink = if lit { k.glyph } else { k.quiet };
            c.glyph(&CHEVRON, 9, x + c.px(6) + 9 * c.px(1) / 2, c.h / 2, ink);
        }
        if press.focused {
            c.focus(c.full());
        }
    });
}

/// How much of a picker's words and of the quiet ones after them stands in the room it has. Its
/// own words are the last to be cut.
fn spread(room: i32, gap: i32, [own, quiet]: [i32; 2]) -> [i32; 2] {
    let own = own.min(room);
    [own, quiet.min(room - own - gap).max(0)]
}

/// The message box's key: champagne to send, and a quiet box with a rose square to stop.
pub(super) fn draw_send(c: &Canvas, press: Press) {
    let k = kit();
    let face = c.full();
    if STOPS.get() {
        let fill = if press.pressed {
            k.well
        } else if press.hot {
            k.on
        } else {
            k.panel
        };
        c.boxed(face, fill, if press.hot { k.edge_hi } else { k.edge });
        let u = c.px(10);
        c.fill((c.w - u) / 2, (c.h - u) / 2, u, u, k.cut);
    } else {
        let fill = if press.pressed || press.disabled {
            k.champagne_shade
        } else if press.hot {
            paint::mix(k.champagne, k.close_ink, 25)
        } else {
            k.champagne
        };
        let edge = if paint::high() { k.edge } else { fill };
        c.boxed(face, fill, edge);
        const ARROW: [u16; 9] = [16, 8, 4, 2, 8191, 2, 4, 8, 16];
        c.glyph(&ARROW, 13, c.w / 2, c.h / 2, k.champagne_ink);
    }
    if press.focused {
        c.focus(face);
    }
}

/// The open list's own box, its find field's rule beneath.
pub(super) fn draw_box(c: &Canvas) {
    let k = kit();
    c.boxed(c.full(), k.raise, k.edge_hi);
    c.fill(c.px(1), c.px(35), c.w - 2 * c.px(1), c.px(1), k.rule);
}

/// `below` is how much of the list lies under this row's top, in device pixels.
pub(super) fn draw_row(c: &Canvas, mut row: paint::Row, below: i32) {
    CHOICES.with_borrow(|list| {
        let Some(choice) = list.rows.get(row.index) else {
            return;
        };
        // A heading stands only over a row that can be read under it.
        if heads(&list.rows, row.index) && below < c.px(HEADING + ONE_LINE) {
            return;
        }
        if choice.tells {
            row.at = false;
            row.hot = false;
        }
        let k = if row.at { paint::chosen_kit() } else { kit() };
        let mut y = 0;
        if heads(&list.rows, row.index) {
            c.write(
                [c.px(10), c.px(9), c.w - c.px(20), c.px(14)],
                &choice.group,
                SMALL,
                k.quiet,
                Align::Left,
            );
            y = c.px(HEADING);
        }
        let area = [c.px(4), y, c.w - c.px(8), c.h - y];
        if row.at || row.hot {
            let fill = if row.at { k.on } else { k.panel };
            c.boxed(area, fill, fill);
        }
        let left = c.px(10);
        let room = c.w - left - c.px(34);
        let ink = if row.at || choice.chosen {
            k.ink
        } else if choice.tells {
            k.quiet
        } else {
            k.glyph
        };
        let two = !choice.note.is_empty();
        let line = if two {
            [left, y + c.px(5), room, c.px(17)]
        } else {
            [left, y, room, c.h - y]
        };
        c.write(line, &choice.name, WORK, ink, Align::Left);
        let after = c.width(&choice.name, WORK) + c.px(8);
        if !choice.tag.is_empty() && after < room {
            let tag = [left + after, line[1], room - after, line[3]];
            c.write(tag, &choice.tag, SMALL, k.quiet, Align::Left);
        }
        if two {
            c.write(
                [left, y + c.px(22), room, c.px(15)],
                &choice.note,
                SMALL,
                k.quiet,
                Align::Left,
            );
        }
        if choice.chosen {
            let middle = y + (c.h - y) / 2;
            c.state("delivered", c.w - c.px(26), middle - c.px(6), k.done);
        }
    });
}

impl App {
    /// The pickers the open job, or a new one, has.
    pub(super) fn show_controls(&mut self, controls: Vec<Control>) {
        const NAMES: [&str; 5] = ["Project", "Creature", "Agent and model", "Effort", "Mode"];
        let same = CONTROLS.with_borrow(|held| *held == controls);
        if same {
            return;
        }
        for control in &controls {
            let id = PICK + control.picker as i32;
            let quiet = if control.quiet.is_empty() {
                String::new()
            } else {
                format!(" {}", control.quiet)
            };
            let name = NAMES[control.picker];
            self.window
                .say(id, &format!("{name}: {}{quiet}", control.words));
            self.window.enable(id, control.free);
        }
        CONTROLS.set(controls);
        self.compose();
        layout(self.window.0);
        for id in PICK..=LAST_PICK {
            self.window.repaint(&[id]);
        }
    }

    /// Asks the reader for a picker's rows; its list opens when they come.
    pub(super) fn open_picker(&mut self, picker: usize) -> Outcome {
        let just_shut = self
            .picker
            .shut
            .take()
            .is_some_and(|(shut, at)| shut == picker && at.elapsed().as_millis() < 500);
        if self.picker.listed() == Some(picker) || just_shut {
            self.close_picker();
            return Ok(());
        }
        let free = CONTROLS.with_borrow(|controls| {
            controls
                .iter()
                .any(|control| control.picker == picker && control.free)
        });
        if !free || !self.connected {
            return Ok(());
        }
        self.close_picker();
        self.close_plan();
        if self.pane != room::Pane::Talk {
            self.show_pane(room::Pane::Talk)?;
        }
        self.picker.asked = Some(picker);
        self.ask_choices(picker, "")
    }
    fn ask_choices(&self, picker: usize, typed: &str) -> Outcome {
        let typed = hex(typed.trim()).filter(|hex| !hex.is_empty());
        self.reader.send(format!(
            "choose {} {} open {}",
            self.chat.turn(),
            crate::model::PICKERS[picker],
            typed.as_deref().unwrap_or("-")
        ))
    }
    pub(super) fn type_to_find(&mut self) -> Outcome {
        let Some(picker) = self.picker.listed() else {
            return Ok(());
        };
        let typed = self.window.value(POP_FIND);
        self.ask_choices(picker, &typed)
    }

    /// A picker's rows came: its list opens on them, or holds what he typed to find.
    pub(super) fn show_choices(&mut self, choices: Choices) {
        if self.picker.asked != Some(choices.picker) {
            return;
        }
        let first = !self.picker.shown;
        let dpi = unsafe { GetDpiForWindow(self.window.0) }.max(96) as i32;
        let chosen = choices.rows.iter().position(|row| row.chosen);
        let words: Vec<String> = choices
            .rows
            .iter()
            .map(|row| {
                let mut words = row.name.clone();
                for more in [&row.tag, &row.note, &row.group] {
                    if !more.is_empty() {
                        words.push_str(", ");
                        words.push_str(more);
                    }
                }
                if row.chosen {
                    words.push_str(", chosen");
                }
                words
            })
            .collect();
        CHOICES.with_borrow_mut(|list| {
            list.rows = choices.rows;
            list.empty = choices.empty;
            if first {
                let rows: i32 = (0..list.rows.len()).map(|i| height_of(&list.rows, i)).sum();
                let widest = paint::with_canvas(self.window.0, dpi, |c| {
                    list.rows
                        .iter()
                        .map(|row| {
                            let tag = if row.tag.is_empty() {
                                0
                            } else {
                                c.px(8) + c.width(&row.tag, SMALL)
                            };
                            (c.width(&row.name, WORK) + tag).max(c.width(&row.note, SMALL))
                        })
                        .max()
                        .unwrap_or(0)
                })
                .unwrap_or(0);
                // A long list keeps a scroll bar beside its rows.
                let bar = if rows > SHORT { 18 } else { 0 };
                let wide = (widest * 96 + dpi - 1) / dpi + 10 + 34 + 2 + bar;
                let tall = rows_within(&list.rows, MOST).clamp(ONE_LINE, MOST);
                list.size = [wide.clamp(248, 420), tall];
            }
        });
        // What he types keeps the first row found under Enter; the list opens on what is chosen.
        let top = CHOICES.with_borrow(|list| list.rows.iter().position(|row| !row.tells));
        let at = if first { chosen.or(top) } else { top };
        rail::fill(&self.window, POP_LIST, &words, at, 0);
        if first {
            self.picker.shown = true;
            paint::hint(&self.window, POP_FIND, "Type to find");
            self.window.text(POP_FIND, "");
            motion::sheet(self.window.0);
            self.compose();
            if let Some(at) = chosen {
                self.window.send(POP_LIST, LB_SELECT, at, 0);
            }
            self.window.focus(POP_FIND);
        } else {
            self.window.repaint(&[POP_LIST]);
        }
    }

    pub(super) fn close_picker(&mut self) {
        if self.picker.asked.take().is_none() {
            return;
        }
        if !std::mem::take(&mut self.picker.shown) {
            return;
        }
        let held = matches!(self.focused(), POP_FIND | POP_LIST);
        self.compose();
        if held {
            self.window.focus(chat::DRAFT);
        }
    }

    pub(super) fn take_choice(&mut self, row: usize) -> Outcome {
        let Some(picker) = self.picker.listed() else {
            return Ok(());
        };
        let id = CHOICES.with_borrow(|list| {
            let row = list.rows.get(row).filter(|row| !row.tells);
            row.map(|row| row.id)
        });
        let Some(id) = id else {
            return Ok(());
        };
        self.close_picker();
        self.window.focus(chat::DRAFT);
        self.reader.send(format!(
            "choose {} {} take {id}",
            self.chat.turn(),
            crate::model::PICKERS[picker]
        ))
    }

    /// Keys while a list is open: the arrows move in it wherever the words he types go.
    pub(super) fn picker_key(&mut self, key: usize, ctrl: bool) -> Outcome<bool> {
        let count = self.window.send(POP_LIST, LB_COUNT, 0, 0);
        let at = self.window.send(POP_LIST, LB_CURRENT, 0, 0).max(0);
        let step = match key {
            0x1b | 0x09 => {
                self.close_picker();
                return Ok(true);
            }
            0x0d => {
                if count > 0 {
                    self.take_choice(at as usize)?;
                }
                return Ok(true);
            }
            0x26 => -1,
            0x28 => 1,
            0x21 => -6,
            0x22 => 6,
            0x24 if ctrl => -count,
            0x23 if ctrl => count,
            _ => return Ok(false),
        };
        if count > 0 {
            let next = CHOICES.with_borrow(|list| step_to(&list.rows, at as usize, step));
            self.window.send(POP_LIST, LB_SELECT, next, 0);
        }
        Ok(true)
    }

    /// A press anywhere else shuts the list; on its own picker it only shuts it.
    pub(super) fn pressed_outside(&mut self, hwnd: Handle) {
        let Some(picker) = self.picker.listed() else {
            return;
        };
        let id = unsafe { GetDlgCtrlID(hwnd) };
        if hwnd != self.window.0 && matches!(id, POP | POP_FIND | POP_LIST) {
            return;
        }
        if id == PICK + picker as i32 {
            self.picker.shut = Some((picker, Instant::now()));
        }
        self.close_picker();
    }

    /// What the message box's key does now: with work under way and nothing written, it stops it.
    pub(super) fn show_stop(&self, stops: bool) {
        if STOPS.replace(stops) != stops {
            self.window
                .say(chat::SEND, if stops { "Stop" } else { "Send" });
            self.window.repaint(&[chat::SEND]);
        }
    }
}
pub(super) fn stops() -> bool {
    STOPS.get()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_chevron_follows_the_whole_words_and_the_quiet_ones_give_way_first() {
        for dpi in [96, 144, 192] {
            let px = |n: i32| n * dpi / 96;
            for own in [25, 60, 120] {
                // With room for both, the mark stands a gap after the last of them.
                assert_eq!(spread(px(300), px(6), [px(own), px(70)]), [px(own), px(70)]);
                assert_eq!(spread(px(300), px(6), [px(own), 0]), [px(own), 0]);
                // Less room cuts the model's name, and then drops it, before the agent's.
                assert_eq!(
                    spread(px(own + 26), px(6), [px(own), px(70)]),
                    [px(own), px(20)]
                );
                assert_eq!(spread(px(own + 4), px(6), [px(own), px(70)]), [px(own), 0]);
                assert_eq!(
                    spread(px(own - 9), px(6), [px(own), px(70)]),
                    [px(own - 9), 0]
                );
            }
        }
    }

    #[test]
    fn the_arrows_step_over_a_row_that_only_tells() {
        let row = |tells| Choice {
            tells,
            ..Choice::default()
        };
        let rows = [true, false, true, true, false, true].map(row);
        assert_eq!(step_to(&rows, 1, 1), 4);
        assert_eq!(step_to(&rows, 4, -1), 1);
        // With nothing to take further on he stays where he is.
        assert_eq!([step_to(&rows, 4, 1), step_to(&rows, 1, -1)], [4, 1]);
        assert_eq!([step_to(&rows, 1, 6), step_to(&rows, 4, -6)], [4, 1]);
        assert_eq!(step_to(&[row(true)], 0, 1), 0);
        assert_eq!(step_to(&[], 0, 1), 0);
    }

    #[test]
    fn a_list_ends_on_a_whole_row_and_never_on_a_heading() {
        let row = |group: &str| Choice {
            group: group.into(),
            ..Choice::default()
        };
        let rows = ["Claude", "Claude", "Codex", "Codex"].map(row);
        let [one, headed] = [ONE_LINE, HEADING + ONE_LINE];
        assert_eq!(rows_within(&rows, 1000), 2 * (one + headed));
        for room in [headed + one, headed + one + HEADING, 2 * headed + one - 1] {
            assert_eq!(rows_within(&rows, room), headed + one, "{room}");
        }
        assert_eq!(rows_within(&rows, 2 * headed + one), 2 * headed + one);
        // A room too low for one row, and a list with none, keep the room they have.
        assert_eq!([rows_within(&rows, 20), rows_within(&[], 90)], [20, 90]);
    }

    #[test]
    fn a_choices_height_is_its_lines_and_its_groups_heading() {
        let row = |group: &str, note: &str| Choice {
            group: group.into(),
            name: "Opus 5.6".into(),
            note: note.into(),
            ..Choice::default()
        };
        let rows = [
            row("Claude", "The one it has now"),
            row("Claude", ""),
            row("Codex", ""),
            row("", ""),
        ];
        let heights: Vec<i32> = (0..rows.len()).map(|i| height_of(&rows, i)).collect();
        assert_eq!(
            heights,
            [HEADING + TWO_LINES, ONE_LINE, HEADING + ONE_LINE, ONE_LINE]
        );
    }
}
