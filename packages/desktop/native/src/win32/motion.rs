//! The interface's own motion: the conversation rising as a message lands, a card or a picker's
//! list opening, rows of the rail sliding to their new places, the seam between home and a job
//! (seam.rs), and the strip of town going to another job's street (scene.rs). Four durations
//! only, each ease-out, nothing bouncing or passing its end; with the system's animation off, all
//! of it cuts.

use super::*;
use std::cell::{Cell, RefCell};
use std::time::Instant;

/// The interface's durations: a nudge, a small move, a rise or reveal, and a long travel.
pub(super) const QUICK: u32 = 90;
pub(super) const SHORT: u32 = 160;
pub(super) const RISE: u32 = 260;
pub(super) const LONG: u32 = 420;
pub(super) const DURATIONS: [u32; 4] = [QUICK, SHORT, RISE, LONG];

pub(super) const TIMER: usize = 7;
/// A frame of the interface's motion, about sixty a second.
const FRAME: u32 = 15;

/// Quick at first and settling, never past its end.
pub(super) fn ease(share: f32) -> f32 {
    1. - (1. - share.clamp(0., 1.)).powi(3)
}

#[derive(Clone, Copy)]
pub(super) struct Tween {
    start: Instant,
    ms: u32,
}
impl Tween {
    pub(super) fn new(ms: u32) -> Self {
        debug_assert!(DURATIONS.contains(&ms));
        Self {
            start: Instant::now(),
            ms,
        }
    }
    pub(super) fn share(self) -> f32 {
        self.start.elapsed().as_millis() as f32 / self.ms as f32
    }
    pub(super) fn eased(self) -> f32 {
        ease(self.share())
    }
    pub(super) fn done(self) -> bool {
        self.share() >= 1.
    }
}

/// A card's or a list's reveal: whether it is wanted open, and how far it had come when that last changed.
#[derive(Clone, Copy)]
struct Reveal {
    open: bool,
    from: f32,
    tween: Option<Tween>,
}
impl Reveal {
    /// How far open the card stands, 0 to 1.
    fn shown(self) -> f32 {
        let target = if self.open { 1. } else { 0. };
        match self.tween {
            Some(tween) if !tween.done() => self.from + (target - self.from) * tween.eased(),
            _ => target,
        }
    }
}

/// What rises: a short conversation hangs from the composer, its text's top coming up; a long one
/// scrolls.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(super) enum Rise {
    Hang,
    Scroll,
}

thread_local! {
    static RISING: Cell<Option<(Tween, Rise, i32, i32)>> = const { Cell::new(None) };
    static CARD: Cell<Reveal> = const { Cell::new(Reveal { open: false, from: 0., tween: None }) };
    static SHEET: Cell<Option<Tween>> = const { Cell::new(None) };
    static ROWS: RefCell<Option<(Tween, Vec<i32>)>> = const { RefCell::new(None) };
}

pub(super) fn running(w: Handle) {
    unsafe {
        SetTimer(w, TIMER, FRAME, 0);
    }
}

/// How much of the card over the message box shows, in thousandths. It opens and closes over the
/// rise's 260 ms.
pub(super) fn card(w: Handle, wanted: bool) -> i32 {
    let mut card = CARD.get();
    if card.open != wanted {
        card = Reveal {
            open: wanted,
            from: card.shown(),
            tween: paint::motion().then(|| Tween::new(RISE)),
        };
        CARD.set(card);
        if card.tween.is_some() {
            running(w);
        }
    }
    (card.shown() * 1000.).round() as i32
}

/// Whether the card over the message box, or a picker's list, is on its way.
pub(super) fn opening() -> bool {
    CARD.get().tween.is_some() || SHEET.get().is_some()
}

/// A picker's list opens as a sheet over a small move's time.
pub(super) fn sheet(w: Handle) {
    if paint::motion() {
        SHEET.set(Some(Tween::new(SHORT)));
        running(w);
    }
}
pub(super) fn sheet_shown() -> i32 {
    SHEET
        .get()
        .map_or(1000, |tween| (tween.eased() * 1000.).round() as i32)
}

/// How a conversation rises as a message lands, from its text's top and scroll before
/// (`before`) to after: a hanging conversation's top comes up, a long one scrolls.
pub(super) fn rising(before: [i32; 2], after: [i32; 2]) -> Option<(Rise, i32, i32)> {
    let [top, scrolled] = before;
    let [new_top, new_scrolled] = after;
    if new_top < top && new_scrolled == scrolled {
        Some((Rise::Hang, top, new_top))
    } else if new_scrolled > scrolled {
        Some((Rise::Scroll, scrolled, new_scrolled))
    } else {
        None
    }
}

/// The conversation rises over 260 ms as a message lands: `before` and `after` are its text's top
/// and its scroll, in pixels.
pub(super) fn rise(w: Handle, history: Handle, before: [i32; 2], after: [i32; 2]) {
    // A message landing mid-rise carries on from where the view stood (`before`).
    let Some((kind, from, to)) = rising(before, after).filter(|_| paint::motion()) else {
        if RISING.take().is_some() {
            bar(w, history, true);
        }
        return;
    };
    // Rising from its top, the conversation stands below its margin for a moment: the control
    // would offer a scroll bar for that moment, so it is kept from doing so until the rise ends.
    bar(w, history, kind == Rise::Scroll);
    RISING.set(Some((Tween::new(RISE), kind, from, to)));
    set_place(history, kind, from);
    running(w);
}

/// Whether the newest message is still on its way up: he stands at the foot all the while.
pub(super) fn lifting() -> bool {
    RISING.get().is_some()
}
/// The conversation took another shape: a message on its way up is there at once.
pub(super) fn landed(w: Handle, history: Handle) {
    if RISING.take().is_some() {
        bar(w, history, true);
    }
}

/// Lets the conversation's control show its scroll bar again, or keeps it from doing so.
fn bar(w: Handle, history: Handle, free: bool) {
    const EM_SHOWSCROLLBAR: u32 = 0x460;
    unsafe {
        SendMessageW(history, EM_SHOWSCROLLBAR, 1, isize::from(free));
    }
    if free {
        super::chat::scroll_bar(w, super::chat::HISTORY);
    }
}

/// Where the conversation's text stands: its top, and how far it is scrolled.
pub(super) fn standing(history: Handle) -> [i32; 2] {
    [place(history, Rise::Hang), place(history, Rise::Scroll)]
}
fn place(history: Handle, kind: Rise) -> i32 {
    match kind {
        Rise::Scroll => scroll(history),
        Rise::Hang => text_rect(history).top,
    }
}
fn set_place(history: Handle, kind: Rise, y: i32) {
    match kind {
        Rise::Scroll => set_scroll(history, y),
        Rise::Hang => {
            let mut rect = text_rect(history);
            rect.top = y;
            unsafe {
                SendMessageW(history, 0xb3, 0, &rect as *const Rect as isize);
            }
        }
    }
}
fn text_rect(history: Handle) -> Rect {
    let mut rect = Rect::default();
    unsafe {
        SendMessageW(history, 0xb2, 0, &mut rect as *mut Rect as isize);
    }
    rect
}

/// Where the conversation stands scrolled, in pixels from its top.
pub(super) fn scroll(history: Handle) -> i32 {
    let mut point = [0i32; 2];
    unsafe {
        SendMessageW(history, 0x4dd, 0, point.as_mut_ptr() as isize);
    }
    point[1]
}
fn set_scroll(history: Handle, y: i32) {
    let point = [0i32, y];
    unsafe {
        SendMessageW(history, 0x4de, 0, point.as_ptr() as isize);
    }
}

/// Rows that changed place: for each row as now listed, how far from there it stood before, in
/// logical pixels.
pub(super) fn rows(w: Handle, shifts: Vec<i32>) {
    if shifts.iter().all(|&shift| shift == 0) || !paint::motion() {
        ROWS.set(None);
        return;
    }
    ROWS.set(Some((Tween::new(RISE), shifts)));
    running(w);
}

/// How far each listed row still stands from its place while the rows slide; None once they are
/// still.
pub(super) fn row_shifts() -> Option<Vec<f32>> {
    ROWS.with_borrow(|rows| {
        let (tween, shifts) = rows.as_ref()?;
        if tween.done() {
            return None;
        }
        let left = 1. - tween.eased();
        Some(shifts.iter().map(|&shift| shift as f32 * left).collect())
    })
}

/// A frame of the interface's motion. True while the room is laid out again with it: a card or a
/// list is opening, or the seam moves.
pub(super) fn tick(w: Handle, history: Handle) -> bool {
    if let Some((tween, kind, from, to)) = RISING.get() {
        let y = from + ((to - from) as f32 * tween.eased()).round() as i32;
        set_place(history, kind, if tween.done() { to } else { y });
        if tween.done() {
            RISING.set(None);
            if kind == Rise::Hang {
                bar(w, history, true);
            }
        }
    }
    if ROWS.with_borrow(|rows| rows.is_some()) {
        if row_shifts().is_none() {
            ROWS.set(None);
        }
        unsafe {
            InvalidateRect(GetDlgItem(w, LIST), std::ptr::null(), 0);
        }
    }
    let card = CARD.get();
    if card.tween.is_some_and(Tween::done) {
        CARD.set(Reveal {
            tween: None,
            ..card
        });
    }
    let sheet = SHEET.get();
    if sheet.is_some_and(Tween::done) {
        SHEET.set(None);
    }
    let seam = seam::tick(w);
    // The strip on its way to another street: the town is drawn where it now stands, and the
    // names over it follow.
    let pan = scene::pan_frame();
    if pan {
        room::track_names();
        unsafe {
            InvalidateRect(GetDlgItem(w, SKY), std::ptr::null(), 0);
        }
    }
    let more = RISING.get().is_some()
        || pan
        || ROWS.with_borrow(|rows| rows.is_some())
        || CARD.get().tween.is_some()
        || SHEET.get().is_some()
        || seam::moving()
        || cover::shown();
    if !more {
        unsafe {
            KillTimer(w, TIMER);
        }
    }
    card.tween.is_some() || sheet.is_some() || seam || cover::shown()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_interface_moves_in_four_durations_quick_at_first_and_never_past_its_end() {
        assert_eq!(DURATIONS, [90, 160, 260, 420]);
        let steps: Vec<f32> = (0..=26).map(|i| ease(i as f32 / 26.)).collect();
        assert_eq!(steps[0], 0.);
        assert_eq!(steps[26], 1.);
        for pair in steps.windows(2) {
            assert!(pair[1] >= pair[0] && pair[1] <= 1.);
        }
        // Quick at first: past half the way in the first fifth of the time.
        assert!(ease(0.2) > 0.48);
        assert_eq!(ease(1.4), 1.);
        assert_eq!(ease(-0.5), 0.);
    }

    #[test]
    fn a_short_conversation_rises_from_its_top_and_a_long_one_scrolls() {
        // Hanging from the composer, its text's top comes up by the new message.
        assert_eq!(rising([300, 0], [240, 0]), Some((Rise::Hang, 300, 240)));
        // Taller than its pane, it scrolls on by the new message.
        assert_eq!(rising([6, 900], [6, 980]), Some((Rise::Scroll, 900, 980)));
        // Nothing new below, or a view scrolled up away from the end: no rise.
        assert_eq!(rising([6, 900], [6, 900]), None);
        assert_eq!(rising([300, 0], [300, 0]), None);
    }

    #[test]
    fn a_card_closing_mid_reveal_turns_back_from_where_it_stands() {
        let start = Instant::now() - std::time::Duration::from_millis(130);
        let opening = Reveal {
            open: true,
            from: 0.,
            tween: Some(Tween { start, ms: RISE }),
        };
        let midway = opening.shown();
        assert!(midway > 0.5 && midway < 1.);
        let closing = Reveal {
            open: false,
            from: midway,
            tween: Some(Tween::new(RISE)),
        };
        assert!((closing.shown() - midway).abs() < 0.05);
        let done = Reveal {
            tween: None,
            ..closing
        };
        assert_eq!(done.shown(), 0.);
    }
}
