//! The open job's head, a narrow window's switch row, and the side panel: the files a job changed
//! with their changed lines, and the log of what the creature did.

use super::*;
use crate::conversation::{Change, Head, Hunk, LineKind, Role as Part, Step};
use paint::{Align, Canvas, HEAD_TITLE, KEY, PICK_WORDS, Press, SMALL, WHERE, WORK, kit};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Tab {
    Changes,
    Log,
}
#[derive(Default)]
pub(super) struct Side {
    pub(super) open: Option<Tab>,
    /// It opened by itself, in a window with room for it, and goes again by itself.
    itself: bool,
    /// He shut it: it stays shut until he opens it.
    shut: bool,
    /// A request of this job showed what it would change. The panel then stays for the changes that
    /// follow, so it does not come and go with each of them.
    pub(super) asked: bool,
}

/// What the panel does by itself: with `room` for it, it stands open while the job has changes,
/// unless he shut it; one that opened by itself goes when either is over. None is no change.
fn settled(side: &Side, room: bool, changes: bool) -> Option<Option<Tab>> {
    match side.open {
        None if room && changes && !side.shut => Some(Some(Tab::Changes)),
        Some(_) if side.itself && !(room && changes) => Some(None),
        _ => None,
    }
}

const FILE: i32 = 22;
const LINE: i32 = 20;
const STEP: i32 = 28;
const OUTPUT: i32 = 19;
/// The column of line numbers, and how far in the lines begin after it.
const NUMBERS: i32 = 38;
const PAD: i32 = 12;
/// Where a step's words begin, after its mark.
const WORDS: i32 = 33;

/// A row of the log: a step, or a line of an opened step's output.
#[derive(Clone, Copy, PartialEq, Debug)]
enum LogRow {
    Step(usize),
    Line(usize, usize),
}

#[derive(Default)]
struct Held {
    head: Head,
    /// Whether the job shows the files it changed yet, and which of the reader's lists this is.
    revision: u64,
    counts: [u32; 2],
    files: Vec<Change>,
    chosen: usize,
    lines: Vec<Hunk>,
    /// The file whose lines are shown, by the list it was in and its place there.
    lines_of: Option<(u64, usize)>,
    steps: BTreeMap<usize, Step>,
    opened: BTreeSet<usize>,
    outputs: BTreeMap<usize, Vec<String>>,
    /// The step that was pressed in the conversation: it stands at the head of the list once
    /// its output is there too.
    sought: Option<usize>,
    log: Vec<LogRow>,
    tab: Option<Tab>,
    jobs: usize,
    pane: room::Pane,
    home: bool,
}
thread_local! {
    static HELD: RefCell<Held> = RefCell::default();
}

pub(super) fn row_height(id: i32) -> i32 {
    match id {
        FILES => FILE,
        DIFF => LINE,
        _ => STEP,
    }
}
pub(super) fn log_height(i: usize) -> i32 {
    HELD.with_borrow(|held| match held.log.get(i) {
        Some(LogRow::Line(..)) => OUTPUT,
        _ => STEP,
    })
}
/// The step a row of the log is; none for a line of output, where a press does nothing.
pub(super) fn step_at(row: usize) -> Option<usize> {
    HELD.with_borrow(|held| match held.log.get(row) {
        Some(&LogRow::Step(step)) => Some(step),
        _ => None,
    })
}
pub(super) fn empty_words(id: i32) -> String {
    HELD.with_borrow(|held| {
        let words = match id {
            LOG => "Nothing done yet.",
            _ if held.files.is_empty() => "No changes yet.",
            _ if held.lines_of.is_none() => "",
            _ => "No changed lines.",
        };
        words.to_owned()
    })
}

/// The mark of a branch: a trunk with a twig.
const BRANCH: [u16; 11] = [
    0b011000000,
    0b011000000,
    0b011000000,
    0b011000000,
    0b011000110,
    0b011000110,
    0b011001100,
    0b011111000,
    0b011110000,
    0b011000000,
    0b011000000,
];
/// The mark of what opens outside the window: an arrow up and out.
const OUT: [u16; 9] = [63, 3, 5, 9, 17, 33, 64, 128, 256];
/// What the press says that opens the chosen changed file in his editor.
const OPEN_WORDS: &str = "Open";

/// The open job's head: its title. Its project and its branch stand after it, as a press of
/// their own (`draw_place`).
pub(super) fn draw_head(c: &Canvas) {
    HELD.with_borrow(|held| {
        // The row's middle, above the rule at its foot.
        let tall = c.px(room::HEAD_ROW - 1 - 2 * 5);
        let left = c.px(room::HEAD_LEFT);
        c.write(
            [left, 0, c.w - left, tall],
            &held.head.title,
            HEAD_TITLE,
            kit().ink,
            Align::Left,
        );
    });
}
/// What the head's title needs, its project with the mark that it opens a menu, and its branch
/// with its own mark before it; nothing while no job is open.
pub(super) fn head_widths(c: &Canvas) -> [i32; 3] {
    HELD.with_borrow(|held| {
        let head = &held.head;
        if head.key.is_empty() {
            return [0; 3];
        }
        let chevron = if head.folder { c.px(6 + 9) } else { 0 };
        let branch = if head.branch.is_empty() {
            0
        } else {
            c.px(10 + 9 + 6) + c.width(&head.branch, WHERE)
        };
        [
            c.width(&head.title, HEAD_TITLE),
            c.width(&head.project, WHERE) + chevron,
            branch,
        ]
    })
}
/// Where the open job is: its project, its branch where there is room for it, and the mark
/// that a press opens the menu of its folder. A job with no folder to open has plain words.
pub(super) fn draw_place(c: &Canvas, press: Press) {
    HELD.with_borrow(|held| {
        let k = kit();
        let head = &held.head;
        let free = head.folder && !press.disabled;
        if free && (press.hot || press.pressed) {
            let fill = if press.pressed { k.well } else { k.raise };
            c.boxed(c.full(), fill, fill);
        }
        let lit = free && (press.hot || press.focused);
        let ink = if lit { k.ink } else { k.quiet };
        let pad = c.px(room::PLACE_PAD);
        let mut x = pad;
        let project = c.width(&head.project, WHERE);
        c.write(
            [x, 0, project + 1, c.h],
            &head.project,
            WHERE,
            ink,
            Align::Left,
        );
        x += project;
        let chevron = if head.folder { c.px(6 + 9) } else { 0 };
        let branch = c.width(&head.branch, WHERE);
        let with_branch = x + c.px(10 + 9 + 6) + branch + chevron + pad;
        if !head.branch.is_empty() && with_branch <= c.w + c.px(1) {
            x += c.px(10);
            c.glyph(&BRANCH, 9, x + c.px(9) / 2, c.h / 2, ink);
            x += c.px(9 + 6);
            c.write(
                [x, 0, branch + 1, c.h],
                &head.branch,
                WHERE,
                ink,
                Align::Left,
            );
            x += branch;
        }
        if head.folder {
            let mark = if lit { k.glyph } else { k.quiet };
            c.glyph(
                &picker::CHEVRON,
                9,
                x + c.px(6) + 9 * c.px(1) / 2,
                c.h / 2,
                mark,
            );
        }
        if press.focused && free {
            c.focus(c.full());
        }
    });
}
/// Whether the open job has a folder he can open from its head.
pub(super) fn has_folder() -> bool {
    HELD.with_borrow(|held| held.head.folder)
}

/// How wide the press is that opens the chosen changed file; nothing where there is none to
/// open, or no folder it lies in.
pub(super) fn open_width(c: &Canvas) -> i32 {
    HELD.with_borrow(|held| {
        if !held.head.folder || held.files.is_empty() {
            return 0;
        }
        c.width(OPEN_WORDS, PICK_WORDS) + 2 * c.px(9) + c.px(6 + 9)
    })
}
pub(super) fn draw_open(c: &Canvas, press: Press) {
    let ink = quiet_button(c, press, kit().panel);
    let words = c.width(OPEN_WORDS, PICK_WORDS);
    let left = c.px(9);
    c.write(
        [left, 0, words + 1, c.h],
        OPEN_WORDS,
        PICK_WORDS,
        ink,
        Align::Left,
    );
    c.glyph(
        &OUT,
        9,
        left + words + c.px(6) + 9 * c.px(1) / 2,
        c.h / 2,
        ink,
    );
    if press.focused {
        c.focus(c.full());
    }
}

/// How many lines came and went, as the head and the switch row say it.
fn counts(held: &Held) -> [String; 2] {
    if held.files.is_empty() {
        return Default::default();
    }
    [
        format!("+{}", held.counts[0]),
        format!("-{}", held.counts[1]),
    ]
}
fn words_width(c: &Canvas, words: &[&str], pad: i32) -> i32 {
    let shown = words.iter().filter(|w| !w.is_empty());
    let width: i32 = shown.map(|w| c.width(w, PICK_WORDS) + c.px(7)).sum();
    width - c.px(7) + 2 * c.px(pad) + c.px(1)
}
pub(super) fn changes_width(c: &Canvas) -> i32 {
    HELD.with_borrow(|held| {
        let [added, deleted] = counts(held);
        words_width(c, &["Changes", &added, &deleted], 6)
    })
}
fn quiet_button(c: &Canvas, press: Press, ground: paint::Color) -> paint::Color {
    let k = kit();
    if press.hot || press.pressed {
        let fill = if press.pressed { k.well } else { k.raise };
        c.boxed(c.full(), fill, fill);
    } else {
        c.fill(0, 0, c.w, c.h, ground);
    }
    if press.hot || press.focused {
        k.ink
    } else {
        k.label
    }
}
fn counted(c: &Canvas, pad: i32, label: &str, ink: paint::Color, held: &Held) {
    let k = kit();
    let [added, deleted] = counts(held);
    c.run(
        [c.px(pad), 0, c.w - c.px(pad), c.h],
        &[
            (label, PICK_WORDS, ink),
            (&added, PICK_WORDS, k.done),
            (&deleted, PICK_WORDS, k.cut),
        ],
        c.px(7),
    );
}
pub(super) fn draw_changes(c: &Canvas, press: Press) {
    let ink = quiet_button(c, press, kit().ground);
    HELD.with_borrow(|held| counted(c, 6, "Changes", ink, held));
    if press.focused {
        c.focus(c.full());
    }
}

fn tab_words(held: &Held, id: i32) -> String {
    match (id, held.files.len()) {
        (TAB_LOG, _) => "Log".into(),
        (_, 0) => "Changes".into(),
        (_, count) => format!("Changes {count}"),
    }
}
pub(super) fn tab_width(c: &Canvas, id: i32) -> i32 {
    HELD.with_borrow(|held| c.width(&tab_words(held, id), PICK_WORDS) + 2 * c.px(9))
}
fn draw_tab_box(c: &Canvas, on: bool, press: Press, ground: paint::Color) -> paint::Color {
    if on {
        let k = kit();
        c.boxed(c.full(), k.on, k.on);
        return k.ink;
    }
    quiet_button(c, press, ground)
}
pub(super) fn draw_tab(c: &Canvas, id: i32, press: Press) {
    HELD.with_borrow(|held| {
        let tab = if id == TAB_LOG {
            Tab::Log
        } else {
            Tab::Changes
        };
        let ink = draw_tab_box(c, held.tab == Some(tab), press, kit().panel);
        c.write(
            c.full(),
            &tab_words(held, id),
            PICK_WORDS,
            ink,
            Align::Centre,
        );
    });
    if press.focused {
        c.focus(c.full());
    }
}

pub(super) fn draw_shut(c: &Canvas, press: Press) {
    let ink = quiet_button(c, press, kit().panel);
    const CROSS: [u16; 9] = [257, 130, 68, 40, 16, 40, 68, 130, 257];
    c.glyph(&CROSS, 9, c.w / 2, c.h / 2, ink);
    if press.focused {
        c.focus(c.full());
    }
}

/// The panel's edge: what stands under it, and a brighter line while he may take hold of it.
pub(super) fn draw_edge(w: Handle, c: &Canvas, press: Press) {
    let at = frame::area_of(w, EDGE);
    c.moved([-at.left, -at.top], room::paint_surface);
    if press.hot {
        c.fill(c.px(4), 0, c.px(1), c.h, kit().edge_hi);
    }
}

/// What each of a narrow window's panes is called on its switch row.
fn pane_words(held: &Held, id: i32) -> String {
    match id {
        PANE_JOBS if held.jobs > 0 => format!("Jobs {}", held.jobs),
        PANE_JOBS => "Jobs".into(),
        PANE_TALK if held.home => "Home".into(),
        PANE_TALK => held.head.short.clone(),
        _ if held.tab == Some(Tab::Log) => "Log".into(),
        _ => "Changes".into(),
    }
}
pub(super) fn pane_width(c: &Canvas, id: i32) -> i32 {
    HELD.with_borrow(|held| {
        let words = pane_words(held, id);
        let [added, deleted] = if id == PANE_SIDE && held.tab != Some(Tab::Log) {
            counts(held)
        } else {
            Default::default()
        };
        words_width(c, &[&words, &added, &deleted], 9)
    })
}
pub(super) fn draw_switch(c: &Canvas, id: i32, press: Press) {
    HELD.with_borrow(|held| {
        let pane = match id {
            PANE_JOBS => room::Pane::Jobs,
            PANE_TALK => room::Pane::Talk,
            _ => room::Pane::Side,
        };
        let ink = draw_tab_box(c, held.pane == pane, press, kit().ground);
        let words = pane_words(held, id);
        if id == PANE_SIDE && held.tab != Some(Tab::Log) {
            counted(c, 9, &words, ink, held);
        } else {
            c.write(
                [c.px(9), 0, c.w - c.px(9), c.h],
                &words,
                PICK_WORDS,
                ink,
                Align::Left,
            );
        }
    });
    if press.focused {
        c.focus(c.full());
    }
}

/// A path cut from its front, so the file's own name stays.
fn cut_front(text: &str, cells: usize) -> String {
    let count = text.chars().count();
    if count <= cells {
        return text.to_owned();
    }
    let kept: String = text.chars().skip(count + 1 - cells.max(2)).collect();
    // From the next folder on, where one begins in what is kept.
    let from = kept.find('/').filter(|at| at + 1 < kept.len()).unwrap_or(0);
    format!("…{}", &kept[from..])
}

/// `slid` is how far the lines are scrolled sideways, in device pixels.
pub(super) fn draw_row(c: &Canvas, id: i32, row: paint::Row, slid: i32) {
    HELD.with_borrow(|held| match id {
        FILES => file_row(c, held, row),
        DIFF => line_row(c, held, row, slid),
        _ => log_row(c, held, row),
    });
}
fn file_row(c: &Canvas, held: &Held, row: paint::Row) {
    let Some(file) = held.files.get(row.index) else {
        return;
    };
    let k = kit();
    let on = held.chosen == row.index;
    if on || row.hot {
        let fill = if on { k.on } else { k.raise };
        c.boxed(c.full(), fill, fill);
    }
    let mut end = c.w - c.px(6);
    let tail = |words: &str, ink, end: &mut i32| {
        if !words.is_empty() {
            let wide = c.width(words, WORK);
            *end -= wide;
            c.write([*end, 0, wide + 1, c.h], words, WORK, ink, Align::Left);
            *end -= c.px(8);
        }
    };
    if file.added + file.deleted > 0 || file.note.is_empty() {
        tail(&format!("-{}", file.deleted), k.cut, &mut end);
        tail(&format!("+{}", file.added), k.done, &mut end);
    }
    tail(&file.note, k.quiet, &mut end);
    let left = c.px(6);
    let cells = ((end - left) / c.width("0", WORK).max(1)).max(4) as usize;
    let ink = if on || row.hot { k.ink } else { k.code };
    c.write(
        [left, 0, end - left + c.px(4), c.h],
        &cut_front(&file.path, cells),
        WORK,
        ink,
        Align::Left,
    );
    if row.focused {
        c.focus(c.full());
    }
}
fn line_row(c: &Canvas, held: &Held, row: paint::Row, slid: i32) {
    let Some(line) = held.lines.get(row.index) else {
        return;
    };
    let k = kit();
    let (ground, number, count) = match line.kind {
        LineKind::Added => (k.added, k.added_number, line.new),
        LineKind::Removed => (k.removed, k.removed_number, line.old),
        _ => (k.panel, k.number, line.new),
    };
    let numbers = c.px(NUMBERS);
    c.fill(0, 0, c.w, c.h, ground);
    match line.kind {
        LineKind::Gap => {
            c.fill(numbers, c.h / 2, c.w - numbers - c.px(PAD), c.px(1), k.rule);
            return;
        }
        LineKind::Words => {
            c.write(
                [c.px(18), 0, c.w - c.px(30), c.h],
                &line.text,
                WORK,
                k.label,
                Align::Left,
            );
            return;
        }
        _ => {}
    }
    c.clipped([numbers, 0, c.w - numbers, c.h], || {
        c.line(numbers - slid, &line.text, WORK, k.code);
    });
    c.write(
        [0, 0, numbers - c.px(PAD), c.h],
        &count.to_string(),
        WORK,
        number,
        Align::Right,
    );
    // Without colour the sign says which lines came and which went.
    if paint::high() {
        let sign = match line.kind {
            LineKind::Added => "+",
            LineKind::Removed => "−",
            _ => "",
        };
        c.write(
            [numbers - c.px(PAD), 0, c.px(PAD), c.h],
            sign,
            WORK,
            k.ink,
            Align::Centre,
        );
    }
}
fn log_row(c: &Canvas, held: &Held, row: paint::Row) {
    let k = kit();
    let words = c.px(WORDS);
    match held.log.get(row.index) {
        Some(&LogRow::Step(index)) => {
            let Some(step) = held.steps.get(&index) else {
                return;
            };
            let open = held.opened.contains(&index);
            if row.hot || open {
                let fill = if row.hot { k.raise } else { k.panel };
                c.boxed([c.px(6), 0, c.w - c.px(12), c.h], fill, fill);
            }
            let (mark, ink) = match step.role {
                Part::Doing => ("working", k.work),
                Part::Slip => ("stopped", k.cut),
                _ => ("delivered", k.done),
            };
            c.state(mark, c.px(PAD), (c.h - c.px(12)) / 2, ink);
            let end = c.w - c.px(PAD);
            let note = c.width(&step.note, SMALL).min((end - words) / 2);
            c.write(
                [end - note, 0, note + 1, c.h],
                &step.note,
                SMALL,
                k.quiet,
                Align::Left,
            );
            let ink = if row.hot || open { k.ink } else { k.code };
            c.write(
                [words, 0, end - note - c.px(10) - words, c.h],
                &step.title,
                WORK,
                ink,
                Align::Left,
            );
        }
        Some(&LogRow::Line(index, line)) => {
            let Some(text) = held.outputs.get(&index).and_then(|lines| lines.get(line)) else {
                return;
            };
            c.fill(c.px(18), 0, c.px(1), c.h, k.rule);
            c.write(
                [words, 0, c.w - words - c.px(PAD), c.h],
                text,
                KEY,
                k.label,
                Align::Left,
            );
        }
        None => {}
    }
    if row.focused {
        c.focus([c.px(6), 0, c.w - c.px(12), c.h]);
    }
}

/// Scrolls the changed lines sideways, a few characters at a time.
pub(super) fn sideways(child: Handle, right: bool) {
    const WM_HSCROLL: u32 = 0x114;
    for _ in 0..4 {
        unsafe {
            SendMessageW(child, WM_HSCROLL, usize::from(right), 0);
        }
    }
}
/// A tilted wheel over the changed lines scrolls them sideways, whoever has the keyboard.
pub(super) fn wheel(w: Handle, msg: &Message) -> bool {
    let child = unsafe { GetDlgItem(w, DIFF) };
    if !room::hot(child) || !town::shown(w, DIFF) {
        return false;
    }
    sideways(child, (msg.w >> 16) as i16 > 0);
    true
}
/// How wide the longest changed line is, so the list knows how far it scrolls.
pub(super) fn extent(w: Handle) {
    const LB_SETHORIZONTALEXTENT: u32 = 0x194;
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    let longest = HELD.with_borrow(|held| {
        held.lines
            .iter()
            .map(|line| line.text.chars().map(cell_width).sum::<usize>())
            .max()
            .unwrap_or(0)
    });
    let wide = paint::with_canvas(w, dpi, |c| {
        c.px(NUMBERS + PAD) + (longest as i32 * c.width("0000000000", WORK) + 9) / 10
    })
    .unwrap_or(0);
    unsafe {
        SendMessageW(
            GetDlgItem(w, DIFF),
            LB_SETHORIZONTALEXTENT,
            wide as usize,
            0,
        );
    }
}
/// Two cells for the wide characters of the east and for pictures, one for any other.
fn cell_width(c: char) -> usize {
    match c as u32 {
        0x1100..=0x115f
        | 0x2e80..=0xa4cf
        | 0xac00..=0xd7a3
        | 0xf900..=0xfaff
        | 0xfe30..=0xfe6f
        | 0xff00..=0xff60
        | 0xffe0..=0xffe6
        | 0x1f300..=0x1faff
        | 0x20000..=0x3fffd => 2,
        _ => 1,
    }
}

/// The rows of the log: every step in its place, an opened one with its output's lines under it.
fn rows_of(held: &Held) -> Vec<LogRow> {
    let mut rows = Vec::new();
    for &index in held.steps.keys() {
        rows.push(LogRow::Step(index));
        if held.opened.contains(&index)
            && let Some(lines) = held.outputs.get(&index)
        {
            rows.extend((0..lines.len()).map(|line| LogRow::Line(index, line)));
        }
    }
    rows
}
fn log_words(held: &Held, row: LogRow) -> String {
    match row {
        LogRow::Step(index) => held.steps.get(&index).map_or(String::new(), |step| {
            let slip = if step.role == Part::Slip {
                ", did not work"
            } else {
                ""
            };
            let note = if step.note.is_empty() {
                String::new()
            } else {
                format!(", {}", step.note)
            };
            format!("{}{slip}{note}", step.title)
        }),
        LogRow::Line(index, line) => held
            .outputs
            .get(&index)
            .and_then(|lines| lines.get(line))
            .cloned()
            .unwrap_or_default(),
    }
}

/// The switch row's words and which pane shows.
pub(super) fn set_switch(window: &Window, app: &App) {
    let changed = HELD.with_borrow_mut(|held| {
        let next = (app.jobs.total, app.pane, app.home, app.side.open);
        let before = (held.jobs, held.pane, held.home, held.tab);
        (held.jobs, held.pane, held.home, held.tab) = next;
        next != before
    });
    let [jobs, talk, side, tabs, log] = HELD.with_borrow(|held| {
        [PANE_JOBS, PANE_TALK, PANE_SIDE, TAB_CHANGES, TAB_LOG].map(|id| {
            let mut words = if matches!(id, TAB_CHANGES | TAB_LOG) {
                tab_words(held, id)
            } else {
                pane_words(held, id)
            };
            let shown = match id {
                PANE_JOBS => held.pane == room::Pane::Jobs,
                PANE_TALK => held.pane == room::Pane::Talk,
                PANE_SIDE => held.pane == room::Pane::Side,
                TAB_LOG => held.tab == Some(Tab::Log),
                _ => held.tab == Some(Tab::Changes),
            };
            if shown {
                words.push_str(", shown");
            }
            words
        })
    });
    for (id, words) in [
        (PANE_JOBS, jobs),
        (PANE_TALK, talk),
        (PANE_SIDE, side),
        (TAB_CHANGES, tabs),
        (TAB_LOG, log),
    ] {
        window.say(id, &words);
    }
    if changed {
        window.repaint(&[PANE_JOBS, PANE_TALK, PANE_SIDE, TAB_CHANGES, TAB_LOG]);
    }
}
pub(super) fn files() -> i32 {
    HELD.with_borrow(|held| held.files.len() as i32)
}

impl App {
    /// Another job, or none: the head names it and the panel holds nothing of the last one.
    pub(super) fn show_head(&mut self, head: Head) {
        let same = HELD.with_borrow(|held| held.head.key == head.key);
        if !same {
            HELD.with_borrow_mut(|held| {
                *held = Held {
                    tab: held.tab,
                    jobs: held.jobs,
                    pane: held.pane,
                    home: held.home,
                    ..Held::default()
                };
            });
            for id in [FILES, DIFF, LOG] {
                rail::fill(&self.window, id, &[], None, 0);
            }
        }
        let mut place = head.project.clone();
        if !head.branch.is_empty() {
            place.push_str(", branch ");
            place.push_str(&head.branch);
        }
        let words = format!("{}, {place}", head.title);
        let folder = head.folder;
        // Other words in the head take other room: the title, and the press after it.
        let fits = HELD.with_borrow(|held| {
            let now = &held.head;
            (&now.title, &now.project, &now.branch, now.folder)
                == (&head.title, &head.project, &head.branch, head.folder)
        });
        HELD.with_borrow_mut(|held| held.head = head);
        self.window.say(HEAD, &words);
        // What the press after the title is called: where the job is, and what a press does.
        if folder {
            place.push_str(": open this folder");
        }
        self.window.say(PLACE, &place);
        self.window.enable(PLACE, folder);
        self.name_changes();
        if !fits {
            if !folder && self.picker.listed() == Some(crate::conversation::PLACE) {
                self.close_picker();
            }
            layout(self.window.0);
        }
        self.window.repaint(&[HEAD, PLACE, CHANGES, OPEN]);
    }
    fn name_changes(&self) {
        let words = HELD.with_borrow(|held| match held.counts {
            _ if held.files.is_empty() => "Changes".to_owned(),
            [added, deleted] => format!("Changes, {added} lines added, {deleted} removed"),
        });
        self.window.say(CHANGES, &words);
        set_switch(&self.window, self);
    }

    /// The files the job has changed so far. The chosen one stays chosen while it is listed.
    pub(super) fn show_changes(
        &mut self,
        revision: u64,
        counts: [u32; 2],
        files: Vec<Change>,
    ) -> Outcome {
        let words: Vec<String> = files
            .iter()
            .map(|file| {
                let note = if file.note.is_empty() {
                    String::new()
                } else {
                    format!(", {}", file.note)
                };
                format!(
                    "{}, {} added, {} removed{note}",
                    file.path, file.added, file.deleted
                )
            })
            .collect();
        let (same, chosen) = HELD.with_borrow_mut(|held| {
            let path = held.files.get(held.chosen).map(|file| file.path.clone());
            let chosen = path
                .and_then(|path| files.iter().position(|file| file.path == path))
                .unwrap_or(0);
            let same = held.files == files;
            held.revision = revision;
            held.counts = counts;
            held.files = files;
            held.chosen = chosen;
            if held.files.is_empty() {
                held.lines.clear();
                held.lines_of = None;
            }
            (same, chosen)
        });
        if !same {
            let top = self.window.send(FILES, LB_GETTOPINDEX, 0, 0).max(0) as usize;
            rail::fill(&self.window, FILES, &words, Some(chosen), top);
            self.name_changes();
            self.compose();
            layout(self.window.0);
            self.window
                .repaint(&[CHANGES, PANE_SIDE, TAB_CHANGES, FILES, DIFF]);
        }
        self.settle_side()?;
        self.ask_lines()
    }
    /// Asks for the chosen file's lines while they show and are not those of this list yet.
    fn ask_lines(&self) -> Outcome {
        if self.side.open != Some(Tab::Changes) {
            return Ok(());
        }
        let ask = HELD.with_borrow(|held| {
            let wanted = (held.revision, held.chosen);
            (held.chosen < held.files.len() && held.lines_of != Some(wanted)).then_some(held.chosen)
        });
        match ask {
            Some(index) => self
                .reader
                .send(format!("change-open {} {index}", self.chat.turn())),
            None => Ok(()),
        }
    }
    /// Opens the chosen changed file outside the window: in his editor, at its first changed
    /// line. With Changes shut, they open first, so that he sees which file is the chosen one.
    pub(super) fn open_change(&mut self) -> Outcome {
        if !self.connected || self.home {
            return Ok(());
        }
        let narrow = room::narrow(self.window.0);
        let shows =
            self.side.open == Some(Tab::Changes) && (!narrow || self.pane == room::Pane::Side);
        if !shows {
            return self.open_panel(Tab::Changes);
        }
        let chosen = HELD.with_borrow(|held| {
            (held.head.folder && held.chosen < held.files.len())
                .then_some((held.revision, held.chosen))
        });
        let Some((revision, index)) = chosen else {
            return Ok(());
        };
        self.tell_installed()?;
        self.reader.send(format!(
            "out-change {} {revision} {index}",
            self.chat.turn()
        ))
    }
    pub(super) fn choose_file(&mut self, row: usize) -> Outcome {
        let changed = HELD.with_borrow_mut(|held| {
            row < held.files.len() && std::mem::replace(&mut held.chosen, row) != row
        });
        if changed {
            self.window.repaint(&[FILES]);
        }
        self.ask_lines()
    }
    /// A file's changed lines came. The same file read again keeps its place.
    pub(super) fn show_lines(&mut self, revision: u64, index: usize, lines: Vec<Hunk>) {
        let words: Vec<String> = lines
            .iter()
            .map(|line| match line.kind {
                LineKind::Added => format!("added {}: {}", line.new, line.text),
                LineKind::Removed => format!("removed {}: {}", line.old, line.text),
                LineKind::Same => format!("{}: {}", line.new, line.text),
                LineKind::Gap => "lines left out".into(),
                LineKind::Words => line.text.clone(),
            })
            .collect();
        let kept = HELD.with_borrow_mut(|held| {
            if revision != held.revision || index != held.chosen {
                return None;
            }
            let again = held.lines_of.map(|(_, file)| file) == Some(index);
            let same = held.lines == lines;
            held.lines_of = Some((revision, index));
            held.lines = lines;
            Some((again, same))
        });
        let Some((again, same)) = kept else {
            return;
        };
        if same && again {
            return;
        }
        let top = if again {
            self.window.send(DIFF, LB_GETTOPINDEX, 0, 0).max(0) as usize
        } else {
            0
        };
        rail::fill(&self.window, DIFF, &words, None, top);
        extent(self.window.0);
        chat::scroll_bar(self.window.0, DIFF);
    }

    /// A step of the log, or what became of one.
    pub(super) fn show_step(&mut self, index: usize, step: Step) {
        const LB_ADD: u32 = 0x180;
        const LB_DELETE: u32 = 0x182;
        const LB_INSERT: u32 = 0x181;
        let count = self.window.send(LOG, LB_COUNT, 0, 0).max(0);
        let at_end = self.log_at_end(count);
        let (rows, place, words) = HELD.with_borrow_mut(|held| {
            let fresh = held.steps.insert(index, step).is_none();
            if fresh {
                held.log = rows_of(held);
            }
            let place = held.log.iter().position(|&row| row == LogRow::Step(index));
            let words = log_words(held, LogRow::Step(index));
            (held.log.len() as isize, place.unwrap_or(0), words)
        });
        let words = wide(&words);
        if rows == count {
            let chosen = self.window.send(LOG, LB_CURRENT, 0, 0);
            self.window.send(LOG, 0xb, 0, 0);
            self.window.send(LOG, LB_DELETE, place, 0);
            self.window
                .send(LOG, LB_INSERT, place, words.as_ptr() as isize);
            if chosen >= 0 {
                self.window.send(LOG, LB_SELECT, chosen as usize, 0);
            }
            self.window.send(LOG, 0xb, 1, 0);
        } else if place as isize == count {
            self.window.send(LOG, LB_ADD, 0, words.as_ptr() as isize);
        } else {
            self.fill_log(None);
        }
        if at_end {
            self.window
                .send(LOG, LB_SETTOPINDEX, rows.max(1) as usize - 1, 0);
        }
        self.window.repaint(&[LOG]);
    }
    fn log_at_end(&self, count: isize) -> bool {
        const LB_GETITEMRECT: u32 = 0x198;
        if count == 0 {
            return true;
        }
        let (mut last, mut view) = (Rect::default(), Rect::default());
        unsafe { GetClientRect(self.window.child(LOG), &mut view) };
        self.window.send(
            LOG,
            LB_GETITEMRECT,
            count as usize - 1,
            &mut last as *mut Rect as isize,
        );
        last.top < view.bottom
    }
    fn fill_log(&self, chosen: Option<usize>) {
        let words: Vec<String> =
            HELD.with_borrow(|held| held.log.iter().map(|&row| log_words(held, row)).collect());
        let top = self.window.send(LOG, LB_GETTOPINDEX, 0, 0).max(0) as usize;
        rail::fill(&self.window, LOG, &words, chosen, top);
    }
    /// A press on a step opens its output under it, or folds it away again.
    pub(super) fn press_step(&mut self, row: usize) -> Outcome {
        let Some(index) = step_at(row) else {
            return Ok(());
        };
        let ask = HELD.with_borrow_mut(|held| {
            let opens = held.opened.insert(index);
            if !opens {
                held.opened.remove(&index);
            }
            held.log = rows_of(held);
            opens
        });
        self.fill_log(Some(row));
        if ask {
            self.reader
                .send(format!("run-open {} {index}", self.chat.turn()))?;
        }
        Ok(())
    }
    /// A step pressed in the conversation: the Log opens at it, with its output under it. In a
    /// narrow window that is the Log's own tab.
    pub(super) fn open_step(&mut self, index: usize) -> Outcome {
        if !HELD.with_borrow(|held| held.steps.contains_key(&index)) {
            return Ok(());
        }
        if self.side.open != Some(Tab::Log) || self.pane != room::Pane::Side {
            self.open_panel(Tab::Log)?;
        }
        let (row, ask) = HELD.with_borrow_mut(|held| {
            let opens = held.opened.insert(index);
            held.log = rows_of(held);
            held.sought = Some(index);
            let row = held.log.iter().position(|row| *row == LogRow::Step(index));
            (row, opens || !held.outputs.contains_key(&index))
        });
        self.fill_log(row);
        if let Some(row) = row {
            // The step stands at the head of the list, its output under it.
            self.window.send(LOG, LB_SETTOPINDEX, row, 0);
            self.window.send(LOG, LB_SELECT, row, 0);
        }
        self.window.repaint(&[LOG]);
        if ask {
            self.reader
                .send(format!("run-open {} {index}", self.chat.turn()))?;
        }
        Ok(())
    }
    pub(super) fn show_output(&mut self, index: usize, text: &str) {
        let chosen = self.window.send(LOG, LB_CURRENT, 0, 0);
        let (shown, head) = HELD.with_borrow_mut(|held| {
            held.outputs
                .insert(index, text.lines().map(str::to_owned).collect());
            held.log = rows_of(held);
            // The step he pressed in the conversation stands at the list's head, now that
            // the list is long enough for it to.
            let head = held
                .sought
                .take_if(|sought| *sought == index)
                .and_then(|_| held.log.iter().position(|row| *row == LogRow::Step(index)));
            (held.opened.contains(&index), head)
        });
        if shown {
            self.fill_log(head.or(usize::try_from(chosen).ok()));
        }
        if let Some(row) = head {
            self.window.send(LOG, LB_SETTOPINDEX, row, 0);
            self.window.repaint(&[LOG]);
        }
    }

    pub(super) fn open_panel(&mut self, tab: Tab) -> Outcome {
        if self.home || self.reviewing() {
            return Ok(());
        }
        self.side = Side {
            open: Some(tab),
            asked: self.side.asked,
            ..Side::default()
        };
        self.pane = room::Pane::Side;
        self.show_side();
        self.ask_lines()
    }
    pub(super) fn close_panel(&mut self) -> Outcome {
        let held = matches!(self.focused(), TAB_CHANGES..=LOG | OPEN);
        self.side = Side {
            shut: true,
            asked: self.side.asked,
            ..Side::default()
        };
        self.pane = room::Pane::Talk;
        self.show_side();
        if held {
            self.window.focus(chat::DRAFT);
        }
        Ok(())
    }
    /// The panel opens or goes by itself where there is room for it: the window changed its size, or
    /// the job its changes. The keyboard stays where it is.
    pub(super) fn settle_side(&mut self) -> Outcome {
        if self.home || self.reviewing() {
            return Ok(());
        }
        let changes = HELD.with_borrow(|held| !held.files.is_empty());
        // What he is asked to allow is worth less room for the conversation.
        let w = self.window.0;
        let room = room::roomy(w) || (self.side.asked && room::side_by_side(w));
        let Some(open) = settled(&self.side, room, changes) else {
            return Ok(());
        };
        self.side.open = open;
        self.side.itself = open.is_some();
        self.show_side();
        self.ask_lines()
    }
    /// The key of a tab opens the panel on it, and shuts the panel it already shows.
    pub(super) fn toggle_panel(&mut self, tab: Tab) -> Outcome {
        let narrow = room::narrow(self.window.0);
        let shows = self.side.open == Some(tab) && (!narrow || self.pane == room::Pane::Side);
        if !shows {
            return self.open_panel(tab);
        }
        if narrow {
            return self.show_pane(room::Pane::Talk);
        }
        self.close_panel()
    }
    fn show_side(&mut self) {
        set_switch(&self.window, self);
        self.compose();
        self.window.repaint(&[TAB_CHANGES, TAB_LOG]);
    }

    /// Which pane a narrow window shows; a wide one shows them all, so only the keyboard moves.
    pub(super) fn show_pane(&mut self, pane: room::Pane) -> Outcome {
        if self.reviewing() {
            return Ok(());
        }
        if pane == room::Pane::Side && self.side.open.is_none() {
            return self.open_panel(Tab::Changes);
        }
        if pane != room::Pane::Talk {
            self.close_picker();
        }
        self.pane = pane;
        self.show_side();
        if pane == room::Pane::Side {
            self.ask_lines()?;
        }
        Ok(())
    }
    /// The jobs come into view: their pane in a narrow window, the rail beside an open job, and
    /// from home the job last read with them.
    pub(super) fn show_jobs_pane(&mut self) -> Outcome {
        if room::narrow(self.window.0) {
            return self.show_pane(room::Pane::Jobs);
        }
        // The folded rail has no field to find in, and gives way to the jobs in full.
        if room::folds(self.window.0) && self.side.open.is_some() {
            self.close_panel()?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn in_a_roomy_window_the_panel_stands_open_while_there_are_changes_unless_he_shut_it() {
        let side = |open, itself, shut| Side {
            open,
            itself,
            shut,
            asked: false,
        };
        let (changes, log) = (Some(Tab::Changes), Some(Tab::Log));
        let shut = side(None, false, false);
        assert_eq!(settled(&shut, true, true), Some(changes));
        assert_eq!(settled(&shut, true, false), None);
        assert_eq!(settled(&shut, false, true), None);
        // His own word stands: shut stays shut, and one he opened stays open.
        assert_eq!(settled(&side(None, false, true), true, true), None);
        for (roomy, changes) in [(true, false), (false, true), (false, false)] {
            assert_eq!(settled(&side(log, false, false), roomy, changes), None);
            assert_eq!(settled(&side(log, true, false), roomy, changes), Some(None));
        }
        assert_eq!(settled(&side(changes, true, false), true, true), None);
    }

    #[test]
    fn a_long_path_keeps_the_files_own_name() {
        assert_eq!(cut_front("src/times.ts", 20), "src/times.ts");
        assert_eq!(
            cut_front("packages/desktop/native/src/win32/paint.rs", 19),
            "…/win32/paint.rs"
        );
        assert_eq!(cut_front("a-very-long-file-name.ts", 12), "…ile-name.ts");
    }

    #[test]
    fn an_opened_step_brings_its_output_under_it_and_a_press_there_does_nothing() {
        let step = |title: &str| Step {
            role: Part::Did,
            title: title.into(),
            note: String::new(),
        };
        HELD.with_borrow_mut(|held| {
            *held = Held::default();
            held.steps.insert(0, step("Read src/times.ts"));
            held.steps.insert(1, step("Ran bun test"));
            held.outputs.insert(0, vec!["one".into(), "two".into()]);
            held.log = rows_of(held);
        });
        assert_eq!(
            (step_at(0), step_at(1), step_at(2)),
            (Some(0), Some(1), None)
        );
        HELD.with_borrow_mut(|held| {
            held.opened.insert(0);
            held.log = rows_of(held);
        });
        assert_eq!(
            (0..5).map(step_at).collect::<Vec<_>>(),
            [Some(0), None, None, Some(1), None]
        );
        assert_eq!([0, 1, 3].map(log_height), [STEP, OUTPUT, STEP]);
        HELD.take();
    }
}
