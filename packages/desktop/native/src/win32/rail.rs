//! The jobs: at the left by project, and in home's three lists. A row is one listbox item, with
//! its group's heading over the first of a group, so the list keeps its keys and its names.

use super::*;
use crate::model::Job;
use paint::{
    Align, Canvas, PICK_WORDS, Press, ROW_TITLE, Role, SMALL, SMALL_NAME, kit, kit_button,
};
use room::{FOLDED_ROW, GROUP, ROW};

#[derive(Default)]
struct Shown {
    rows: Vec<Job>,
    /// The rows that begin a group, and so carry its heading.
    heads: Vec<bool>,
    empty: String,
    open: Option<String>,
    /// Home's lists: which rows each holds.
    home: [Vec<usize>; 3],
    lists: [HomeList; 3],
}
thread_local! {
    static SHOWN: RefCell<Shown> = RefCell::default();
    static FOLDED: Cell<bool> = const { Cell::new(false) };
    /// The list a press began in.
    static PRESSED: Cell<Handle> = const { Cell::new(0) };
}

#[repr(C)]
struct Measure {
    kind: u32,
    id: u32,
    index: u32,
    width: u32,
    height: u32,
    data: usize,
}

/// A row's height in logical pixels.
fn row_height(shown: &Shown, i: usize, folded: bool) -> i32 {
    let head = shown.heads.get(i).copied().unwrap_or(false);
    match (folded, head) {
        (true, true) if i > 0 => FOLDED_ROW + FOLDED_GAP,
        (true, _) => FOLDED_ROW,
        (false, true) => ROW + GROUP,
        (false, false) => ROW,
    }
}
const FOLDED_GAP: i32 = 9;

fn height(id: i32, i: usize) -> i32 {
    match id {
        LIST => SHOWN.with_borrow(|shown| row_height(shown, i, FOLDED.get())),
        HOME..=LAST_HOME => ROW,
        POP_LIST => picker::row_height(i),
        ANSWERS => cards::choice_height(),
        LOG => panel::log_height(i),
        _ => panel::row_height(id),
    }
}

/// Windows asks how tall a list's row is.
pub(super) fn measure(w: Handle, data: isize) {
    let item = unsafe { &mut *(data as *mut Measure) };
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    let tall = height(item.id as i32, item.index as usize);
    item.height = in_pixels(tall, dpi) as u32;
}
/// A row's height in device pixels, rounded down, so as many rows as a list was made for never
/// outgrow it by a pixel and bring up its bar.
pub(super) fn in_pixels(tall: i32, dpi: i32) -> i32 {
    tall * dpi / 96
}

/// Gives every list's rows their heights again: another density, or a folded rail.
pub(super) fn heights(w: Handle) {
    for id in [
        LIST,
        POP_LIST,
        HOME,
        HOME + 1,
        LAST_HOME,
        FILES,
        DIFF,
        LOG,
        ANSWERS,
    ] {
        set_heights(w, id);
    }
}
pub(super) fn set_heights(w: Handle, id: i32) {
    const LB_SETITEMHEIGHT: u32 = 0x1a0;
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    let list = unsafe { GetDlgItem(w, id) };
    let varies = matches!(id, LIST | POP_LIST | LOG);
    let count = if varies {
        unsafe { SendMessageW(list, LB_COUNT, 0, 0) }.max(0) as usize
    } else {
        1
    };
    for i in 0..count {
        let tall = in_pixels(height(id, i), dpi);
        unsafe {
            SendMessageW(list, LB_SETITEMHEIGHT, i, tall as isize);
        }
    }
}

/// The rail folds to its marks beside an open panel, and unfolds again.
pub(super) fn folded(w: Handle, folded: bool) {
    if FOLDED.replace(folded) != folded {
        set_heights(w, LIST);
        unsafe {
            InvalidateRect(GetDlgItem(w, LIST), std::ptr::null(), 0);
            InvalidateRect(GetDlgItem(w, NEW), std::ptr::null(), 0);
        }
    }
}

/// Whether a press this far down a row acts: a group's heading is not its first job.
pub(super) fn acts(child: Handle, row: usize, down: i32) -> bool {
    let id = unsafe { GetDlgCtrlID(child) };
    let dpi = unsafe { GetDpiForWindow(child) }.max(96) as i32;
    let head = match id {
        LIST => SHOWN.with_borrow(|shown| {
            row_height(shown, row, FOLDED.get()) - if FOLDED.get() { FOLDED_ROW } else { ROW }
        }),
        POP_LIST if picker::takes(row) => picker::heading_height(row),
        POP_LIST => return false,
        LOG => return panel::step_at(row).is_some(),
        _ => 0,
    };
    down >= (head * dpi + 48) / 96
}

pub(super) fn pressed(msg: &Message) {
    PRESSED.set(msg.hwnd);
}
/// A press let go on a list's row it began in takes that row.
pub(super) fn released(w: Handle, msg: &Message) {
    let child = msg.hwnd;
    let id = unsafe { GetDlgCtrlID(child) };
    if PRESSED.replace(0) != child || child == w || !list(id) {
        return;
    }
    let (x, y) = (msg.l as i16 as i32, (msg.l >> 16) as i16 as i32);
    if let Some(row) = room::row_at(child, x, y) {
        unsafe {
            PostMessageW(w, ACTION, PRESSED_ROW << 16 | id as usize, row as isize);
        }
    }
}

/// What a screen reader says of a row.
fn spoken(job: &Job, meta: &str) -> String {
    let state = match job.state.as_str() {
        "needs-you" => "needs you",
        "idle" => "not started",
        state => state,
    };
    let mut words = format!("{}, {}, {state}", job.title, job.short);
    if !meta.is_empty() {
        words.push_str(", ");
        words.push_str(&meta.replace(" · ", ", "));
    }
    if !meta.contains(&job.project) {
        words.push_str(", ");
        words.push_str(&job.project);
    }
    words
}

/// Fills a list with these rows' words when they differ from what it holds. The row chosen stays
/// chosen and the rows in view stay in view.
pub(super) fn fill(window: &Window, id: i32, words: &[String], chosen: Option<usize>, top: usize) {
    const LB_RESET: u32 = 0x184;
    const LB_ADD: u32 = 0x180;
    const LB_STORAGE: u32 = 0x1a8;
    window.send(id, 0xb, 0, 0);
    window.send(id, LB_RESET, 0, 0);
    let units: usize = words.iter().map(|row| row.len() * 2 + 2).sum();
    window.send(id, LB_STORAGE, words.len(), units as isize);
    for row in words {
        window.send(id, LB_ADD, 0, wide(row).as_ptr() as isize);
    }
    window.send(id, LB_SELECT, chosen.unwrap_or(usize::MAX), 0);
    window.send(id, LB_SETTOPINDEX, top, 0);
    window.send(id, 0xb, 1, 0);
    unsafe {
        InvalidateRect(window.child(id), std::ptr::null(), 1);
    }
}

/// How far down its list each row begins, in logical pixels.
fn tops(shown: &Shown, folded: bool) -> Vec<i32> {
    let mut y = 0;
    (0..shown.rows.len())
        .map(|i| {
            let top = y;
            y += row_height(shown, i, folded);
            top
        })
        .collect()
}

/// For each row now listed, how far from its new place it stood before, in logical pixels: 0 for
/// one that is new or stayed.
fn shifts(before: &[(String, i32)], now: &[(String, i32)]) -> Vec<i32> {
    now.iter()
        .map(|(key, top)| {
            before
                .iter()
                .find(|(old, _)| old == key)
                .map_or(0, |(_, old)| old - top)
        })
        .collect()
}

/// The jobs as they now stand: the rail's rows and home's.
pub(super) fn show(app: &App) {
    let window = &app.window;
    let folded = FOLDED.get();
    let placed = |shown: &Shown| -> Vec<(String, i32)> {
        let keys = shown.rows.iter().map(|job| job.key.clone());
        keys.zip(tops(shown, folded)).collect()
    };
    let words =
        |rows: &[Job]| -> Vec<String> { rows.iter().map(|job| spoken(job, &job.meta)).collect() };
    let list = |shown: &Shown, i: usize| -> Vec<String> {
        shown.home[i]
            .iter()
            .map(|&at| spoken(&shown.rows[at], &shown.rows[at].home_meta))
            .collect()
    };
    let (before, old, old_heads, old_lists) = SHOWN.with_borrow(|shown| {
        (
            placed(shown),
            words(&shown.rows),
            shown.heads.clone(),
            [0, 1, 2].map(|i| list(shown, i)),
        )
    });
    let top = window.send(LIST, LB_GETTOPINDEX, 0, 0).max(0) as usize;
    let anchor = before.get(top).map(|(key, _)| key.clone());
    let picked = window.send(LIST, LB_CURRENT, 0, 0);
    let picked = usize::try_from(picked)
        .ok()
        .and_then(|i| before.get(i))
        .map(|(key, _)| key.clone());
    SHOWN.with_borrow_mut(|shown| {
        shown.heads = (0..app.jobs.rows.len())
            .map(|i| app.jobs.heads(i))
            .collect();
        shown.rows = app.jobs.rows.clone();
        shown.empty = app.jobs.empty.clone();
        shown.home = [1, 2, 3].map(|i| app.jobs.home(i));
        shown.open = app.open_key().map(str::to_owned);
    });
    let (now, new, heads, lists) = SHOWN.with_borrow(|shown| {
        (
            placed(shown),
            words(&shown.rows),
            shown.heads.clone(),
            [0, 1, 2].map(|i| list(shown, i)),
        )
    });
    // The keyboard's place in the rail stays on its job; it goes to the open one when he opens it.
    let in_rail = app.focused() == LIST;
    let keep = if in_rail { picked } else { None };
    let keep = keep.or_else(|| app.open_key().map(str::to_owned));
    let at = keep.and_then(|key| app.jobs.position(&key));
    if old != new || old_heads != heads {
        let top = anchor.and_then(|key| app.jobs.position(&key)).unwrap_or(0);
        // At its top the rail stays there, so what comes newest is seen.
        let top = if window.send(LIST, LB_GETTOPINDEX, 0, 0) <= 0 {
            0
        } else {
            top
        };
        fill(window, LIST, &new, at, top);
        if !before.is_empty() && !folded {
            motion::rows(window.0, shifts(&before, &now));
        }
    } else {
        window.send(LIST, LB_SELECT, at.unwrap_or(usize::MAX), 0);
        window.repaint(&[LIST]);
    }
    for (i, (old, new)) in old_lists.iter().zip(&lists).enumerate() {
        let id = HOME + i as i32;
        if old != new {
            let top = window.send(id, LB_GETTOPINDEX, 0, 0).max(0) as usize;
            fill(window, id, new, None, top);
        } else {
            window.repaint(&[id]);
        }
    }
    window.repaint(&[HOME_HEAD, HOME_HEAD + 1, LAST_HOME_HEAD]);
    panel::set_switch(window, app);
}

/// The headings of home's lists, and what each says with nothing in it.
pub(super) fn bind_lists(lists: &[HomeList; 3]) {
    SHOWN.with_borrow_mut(|shown| shown.lists = lists.clone());
}
pub(super) fn name_lists(names: &access::Names) -> Outcome {
    SHOWN.with_borrow(|shown| {
        for (i, list) in shown.lists.iter().enumerate() {
            if !list.heading.is_empty() {
                names.label(HOME + i as i32, &list.heading)?;
            }
        }
        Ok(())
    })
}

/// A row of the rail or of one of home's lists.
pub(super) fn draw_row(c: &Canvas, id: i32, row: paint::Row) {
    SHOWN.with_borrow(|shown| {
        if id != LIST {
            let list = &shown.home[(id - HOME) as usize];
            if let Some(job) = list.get(row.index).and_then(|&at| shown.rows.get(at)) {
                let wide = c.w.min(c.px(room::width_of(id) - room::HOME_BAR));
                job_row(c, 0, wide, job, &job.home_meta, false, row);
            }
            return;
        }
        let folded = FOLDED.get();
        let Some(slide) = motion::row_shifts().filter(|s| s.len() == shown.rows.len()) else {
            rail_row(c, 0, shown, row.index, folded, row);
            return;
        };
        // While rows change places each is drawn wherever it now is: this one's area shows what
        // passes through it.
        let tops = tops(shown, folded);
        let here = c.px(tops[row.index]);
        for (i, top) in tops.iter().enumerate() {
            let y = c.px(*top) + (slide[i] * c.dpi as f32 / 96.).round() as i32 - here;
            if y < c.h && y + c.px(row_height(shown, i, folded)) > 0 {
                let still = paint::Row {
                    index: i,
                    at: false,
                    hot: false,
                    focused: false,
                };
                rail_row(c, y, shown, i, folded, still);
            }
        }
    });
}

fn rail_row(c: &Canvas, y: i32, shown: &Shown, i: usize, folded: bool, row: paint::Row) {
    let Some(job) = shown.rows.get(i) else {
        return;
    };
    let k = kit();
    let open = shown.open.as_deref() == Some(job.key.as_str());
    let head = shown.heads.get(i).copied().unwrap_or(false);
    if folded {
        let mut y = y;
        if head && i > 0 {
            c.fill(c.px(9), y + c.px(4), c.px(12), c.px(1), k.rule);
            y += c.px(FOLDED_GAP);
        }
        let tall = c.px(FOLDED_ROW);
        let area = [0, y, c.px(30).min(c.w), tall];
        fill_row(c, area, open, row);
        if open {
            c.fill(
                0,
                y + c.px(5),
                c.px(2),
                c.px(20),
                scene::coat_of(&job.creature),
            );
        }
        c.state(
            &job.state,
            c.px(9),
            y + c.px(9),
            paint::state_ink(&k, &job.state),
        );
        if row.focused {
            c.focus(area);
        }
        return;
    }
    // Its rows end where the field over them does, or at the scroll bar of a long list.
    let wide = c.w.min(c.px(room::width_of(LIST) - room::BAR_IN)).max(1);
    let mut y = y;
    if head {
        let ink = if job.needs { k.amber } else { k.quiet };
        c.write(
            [c.px(4), y + c.px(12), wide - c.px(8), c.px(14)],
            &job.group,
            SMALL,
            ink,
            Align::Left,
        );
        y += c.px(GROUP);
    }
    job_row(c, y, wide, job, &job.meta, open, row);
}

fn fill_row(c: &Canvas, area: [i32; 4], open: bool, row: paint::Row) {
    let k = kit();
    if open {
        c.boxed(area, k.on, k.on);
    } else if row.hot {
        c.boxed(area, k.raise, k.raise);
    }
}

fn job_row(c: &Canvas, y: i32, wide: i32, job: &Job, meta: &str, open: bool, row: paint::Row) {
    let k = kit();
    let area = [0, y, wide, c.px(ROW)];
    fill_row(c, area, open, row);
    let coat = scene::coat_of(&job.creature);
    if open {
        c.fill(0, y + c.px(5), c.px(2), c.px(32), coat);
    }
    c.state(
        &job.state,
        c.px(8),
        y + c.px(7),
        paint::state_ink(&k, &job.state),
    );
    let left = c.px(28);
    let room = wide - left - c.px(6);
    let title = if open { k.ink } else { k.prose };
    c.write(
        [left, y + c.px(4), room, c.px(18)],
        &job.title,
        ROW_TITLE,
        title,
        Align::Left,
    );
    let line = [left, y + c.px(22), room, c.px(15)];
    let age = c.width(meta, SMALL).min(room * 3 / 4);
    c.write(
        [line[0], line[1], room - age - c.px(8), line[3]],
        &job.short,
        SMALL_NAME,
        coat,
        Align::Left,
    );
    c.write(
        [left + room - age, line[1], age, line[3]],
        meta,
        SMALL,
        k.quiet,
        Align::Right,
    );
    if row.focused {
        c.focus(area);
    }
}

/// What a list says with nothing in it, on its own first line.
pub(super) fn words_when_empty(id: i32) -> String {
    SHOWN.with_borrow(|shown| match id {
        LIST if FOLDED.get() => String::new(),
        LIST => shown.empty.clone(),
        HOME..=LAST_HOME => shown.lists[(id - HOME) as usize].empty.clone(),
        POP_LIST => picker::empty_words(),
        DIFF | LOG => panel::empty_words(id),
        _ => String::new(),
    })
}

/// A heading over one of home's lists.
pub(super) fn draw_heading(c: &Canvas, i: usize) {
    SHOWN.with_borrow(|shown| {
        let k = kit();
        let ink = if i == 0 && !shown.home[0].is_empty() {
            k.amber
        } else {
            k.quiet
        };
        c.write(
            [0, 0, c.w, c.px(16)],
            &shown.lists[i].heading,
            PICK_WORDS,
            ink,
            Align::Left,
        );
    });
}

pub(super) fn draw_new(c: &Canvas, press: Press) {
    if FOLDED.get() {
        let k = kit();
        let face = c.full();
        let fill = if press.hot { k.on } else { k.raise };
        c.boxed(face, fill, if press.hot { k.edge_hi } else { k.edge });
        let ink = if press.hot { k.ink } else { k.glyph };
        const PLUS: [u16; 9] = [16, 16, 16, 16, 511, 16, 16, 16, 16];
        c.glyph(&PLUS, 9, c.w / 2, c.h / 2, ink);
        if press.focused {
            c.focus(face);
        }
        return;
    }
    kit_button(
        c,
        c.full(),
        "New",
        "",
        Role::Secondary,
        Align::Centre,
        press,
    );
}
pub(super) fn new_width(c: &Canvas) -> i32 {
    paint::button_width(c, "New", "", Role::Secondary)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn job(key: &str, group: &str) -> Job {
        Job {
            key: key.into(),
            group: group.into(),
            title: format!("Job {key}"),
            short: "Pip".into(),
            project: "garden-site".into(),
            state: "needs-you".into(),
            ..Job::default()
        }
    }

    #[test]
    fn a_job_that_changed_place_slides_from_where_it_stood() {
        let at = |rows: &[(&str, i32)]| -> Vec<(String, i32)> {
            rows.iter().map(|(key, y)| (key.to_string(), *y)).collect()
        };
        let before = at(&[("a", 0), ("b", 73), ("c", 115)]);
        // b rose to the top; d is new and stands where it is listed.
        let now = at(&[("b", 0), ("a", 73), ("d", 115), ("c", 157)]);
        assert_eq!(shifts(&before, &now), [73, -73, 0, -42]);
        assert_eq!(shifts(&before, &before), [0, 0, 0]);
    }

    #[test]
    fn a_groups_heading_stands_over_its_first_job_and_folds_to_a_line() {
        let shown = Shown {
            rows: vec![
                job("a", "Needs you"),
                job("b", "garden-site"),
                job("c", "garden-site"),
            ],
            heads: vec![true, true, false],
            ..Shown::default()
        };
        // 31 of heading over the first row of each group, 42 to a row.
        assert_eq!(tops(&shown, false), [0, 73, 146]);
        assert_eq!(tops(&shown, true), [0, 30, 69]);
    }

    #[test]
    fn a_row_says_its_title_creature_state_age_and_project() {
        let job = job("a", "garden-site");
        assert_eq!(
            spoken(&job, "2 min"),
            "Job a, Pip, needs you, 2 min, garden-site"
        );
        // Under Needs you the age already carries the project; it is said once.
        assert_eq!(
            spoken(&job, "garden-site · now"),
            "Job a, Pip, needs you, garden-site, now"
        );
    }
}
