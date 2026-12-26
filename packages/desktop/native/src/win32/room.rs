//! Where everything stands: the town across the top, the jobs at the left, the conversation, the
//! side panel, and the home page; how each folds in a narrower window; and what the pointer is on.

use super::*;
use crate::conversation::{ADD_MENU, AT as AT_LIST, MOST_OFFERS, PLACE as PLACE_LIST};
use chat::{ASK, CANCEL, DRAFT, HISTORY, LAST_ASK, NOTE, REVIEW, SEND};
use panel::Tab;
use std::cell::{Cell, RefCell};
use town::{AFTER, BEFORE, FIRST, LAST};

/// Narrower than this, one pane shows at a time under a switch row.
pub(super) const NARROW: i32 = 900;
/// Narrower than this, an open side panel folds the jobs to their marks.
const WIDE: i32 = 1180;
/// From this width on there is room for the conversation and the side panel both, whole.
pub(super) const ROOMY: i32 = 2000;
pub(super) const RAIL: i32 = 236;
const FOLDED: i32 = 40;
pub(super) const HEAD_ROW: i32 = 48;
/// How far in the head's title begins, and the room round the words of the press after it.
pub(super) const HEAD_LEFT: i32 = 20;
pub(super) const PLACE_PAD: i32 = 6;
const SWITCH_ROW: i32 = 44;
/// How far a list of jobs reaches past its rows, so a scroll bar takes less from them.
pub(super) const BAR_IN: i32 = 8;
pub(super) const HOME_BAR: i32 = 14;
/// The conversation's margins, and the message box's place in its column.
const SIDE: i32 = 20;
const FOOT: i32 = 14;
const BOX: i32 = 76;
/// The message box grows with its words up to this many lines, and never wider than this, so
/// in a very wide window it stays beside the words above it.
pub(super) const MOST_LINES: i32 = 8;
const MOST_BOX: i32 = 1040;
const HOME_BOX: i32 = 840;
/// The large creature's box, and how far in from the message box's corner it stands.
pub(super) const FIGURE_SIZE: [i32; 2] = [160, 120];
const FIGURE_IN: i32 = 24;
const FIGURE_UP: i32 = 3;
/// A creature's plate over the town, a sign's and the place line's.
pub(super) const PLATE: i32 = 20;
/// The town's tools stand under the title bar, the place line under them.
const TOOLS_TOP: i32 = 36;
pub(super) const PLACE_TOP: i32 = 68;
/// A row of the rail and of home's lists, and a group's heading over its first row.
pub(super) const ROW: i32 = 42;
pub(super) const GROUP: i32 = 31;
pub(super) const FOLDED_ROW: i32 = 30;
const FILE_ROW: i32 = 22;
const MOST_FILES: i32 = 6;
/// The request card: its padding, its line, and the rows its box shows of what is asked: all of
/// it up to six, and three at least where it has them when the window is low. What does not fit
/// is behind the press that is then the box's last row.
pub(super) const CARD_PAD: i32 = 14;
pub(super) const CODE_LINE: i32 = 19;
pub(super) const MAX_CODE_LINES: i32 = 6;
pub(super) const LEAST_CODE_LINES: i32 = 3;
/// The lowest strip of town a request leaves: its creatures whole on their pavement, at two
/// screen pixels to one of theirs. Under that the town is the title bar alone.
pub(super) const LEAST_STRIP: i32 = 64;
/// The least of the conversation that shows over a request: a line of it, whole.
const LEAST_TALK: i32 = 26;
const BUTTON: i32 = paint::BUTTON_HEIGHT;
const LB_GETITEMRECT: u32 = 0x198;

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub(super) enum Pane {
    Jobs,
    #[default]
    Talk,
    Side,
}

/// A question as the room lays it out: its choices, and whether he may answer in his own words.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub(super) struct Asking {
    pub choices: i32,
    pub own: bool,
    pub several: bool,
}

/// A card of the first minute as the room lays it out: how many answers it has, none where it
/// only tells, and whether he writes a name on it.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub(super) struct Gated {
    pub answers: i32,
    pub field: bool,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub(super) struct State {
    pub tools: bool,
    /// The name over the creatures' heads is the one he is giving: it stands without the tools.
    pub named: bool,
    pub people: i32,
    pub paging: bool,
    pub signs: i32,
    pub gauges: i32,
    /// The one gauge a narrow window may show: the open job's agent's, where it clears the town.
    pub own_gauge: Option<i32>,
    pub home: bool,
    pub pane: Pane,
    pub panel: Option<Tab>,
    pub files: i32,
    pub picks: [bool; 5],
    /// The picker whose list is open, and how much of it has come, in thousandths.
    pub pop: Option<usize>,
    pub pop_shown: i32,
    pub note: bool,
    /// A failure is shown: Try again stands beside it.
    pub retry: bool,
    pub lines: i32,
    /// How many pictures are attached to the message box that shows.
    pub pictures: i32,
    /// The open job works and the box holds something to send: the other way to send stands
    /// beside Send.
    pub later: bool,
    /// A picture is open large over the conversation: nothing of the room stands on it.
    pub viewing: bool,
    pub reviewing: bool,
    /// How many choices the open job's request offers; 0 with no request.
    pub ask: i32,
    pub question: Option<Asking>,
    /// How much of the card has opened, in thousandths; and the height of the one now closing.
    pub card_shown: i32,
    pub closing: i32,
    /// How many rows each of home's lists has.
    pub lists: [i32; 3],
    /// The plan whose card hangs under its gauge or its stall.
    pub plan: Option<plans::Hang>,
    /// A card of the first minute, at home where the message box stands.
    pub gate: Option<Gated>,
    /// The first minute, before there is any job: the town has most of the window.
    pub first: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Place {
    pub id: i32,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

/// What the window paints under its controls.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Part {
    Rule,
    Panel,
    /// The box round a field, by the field's control: its edge follows the focus.
    Well(i32),
    Composer,
    Card,
    /// A card that only tells.
    Told,
}

#[derive(Default, Clone, PartialEq, Debug)]
pub(super) struct Room {
    places: Vec<Place>,
    parts: Vec<(Part, [i32; 4])>,
}

/// How wide each control's words make it, in logical pixels.
#[derive(Clone, Copy, Debug)]
pub(super) struct Measures {
    pub strip: [[i32; 6]; 2],
    pub gauges: [i32; 3],
    pub new: i32,
    pub changes: i32,
    pub tabs: [i32; 2],
    pub panes: [i32; 3],
    pub picks: [i32; 5],
    /// The request's choices, and whether each stands on a row of its own, and then how high
    /// each row is with its words wrapped; and Back.
    pub answers: [i32; MOST_OFFERS],
    pub stacked: bool,
    pub answer_rows: [i32; MOST_OFFERS],
    pub back: i32,
    pub retry: i32,
    pub reply: i32,
    /// A line of the message box, and the height of the note.
    pub line: i32,
    pub note: i32,
    /// The rows the request's box needs to show all that is asked, its press included; the lines
    /// of why it asks; the question's lines, and one choice's height.
    pub code_lines: i32,
    pub reason_lines: i32,
    pub question_lines: i32,
    pub choice: i32,
    pub pop: [i32; 2],
    pub plan: [i32; 2],
    pub panel: i32,
    pub gate: gate::Needs,
    /// What the open job's head needs: its title, its project with the mark that it opens a
    /// menu, and its branch with its own mark; all nothing while no job is open.
    pub head: [i32; 3],
    /// The press that opens the chosen changed file; nothing where there is none to open.
    pub open: i32,
}

impl Default for Measures {
    fn default() -> Self {
        Self {
            strip: DEFAULT_STRIP,
            gauges: [178, 185, 178],
            new: 44,
            changes: 118,
            tabs: [83, 40],
            panes: [62, 40, 122],
            picks: [114, 60, 142, 64, 98],
            answers: [116, 174, 72, 116, 116, 116],
            stacked: false,
            answer_rows: [BUTTON; MOST_OFFERS],
            back: 86,
            retry: 116,
            reply: 72,
            line: 21,
            note: 17,
            code_lines: 1,
            reason_lines: 0,
            question_lines: 1,
            choice: 26,
            pop: [300, 200],
            plan: [260, 126],
            panel: seam::PANEL,
            gate: gate::Needs {
                head: 75,
                answers: [86, 86, 86, 86],
                stacked: false,
            },
            head: [0; 3],
            open: 0,
        }
    }
}

thread_local! {
    static STATE: Cell<State> = Cell::default();
    static LEAVING: Cell<Option<Instant>> = const { Cell::new(None) };
    static HOVER_ROW: Cell<isize> = const { Cell::new(-1) };
    static READY: Cell<bool> = const { Cell::new(false) };
    static POINT: Cell<Option<(i32, i32)>> = const { Cell::new(None) };
    static HOVER: Cell<Handle> = const { Cell::new(0) };
    /// The room as last laid out, in logical pixels, and the parts under it in device pixels.
    static ORDER: RefCell<Room> = RefCell::default();
    static PARTS: RefCell<Vec<(Part, [i32; 4])>> = const { RefCell::new(Vec::new()) };
    static SETTING: Cell<u32> = const { Cell::new(100) };
    static LAYOUT: Cell<u32> = const { Cell::new(100) };
    static NAMES_DIRTY: Cell<bool> = const { Cell::new(false) };
    /// What stands in the room moved on though it holds the same: it is laid out again.
    static STALE: Cell<bool> = const { Cell::new(false) };
    /// The last whole card's height, for the card that closes after it.
    static CARD: Cell<i32> = const { Cell::new(0) };
}

const MIN_CLIENT: [i32; 2] = [400, 420];

#[link(name = "advapi32")]
unsafe extern "system" {
    fn RegGetValueW(
        key: Handle,
        path: *const u16,
        name: *const u16,
        flags: u32,
        kind: *mut u32,
        value: *mut u32,
        bytes: *mut u32,
    ) -> i32;
}

pub(super) fn refresh_scale() -> bool {
    const CURRENT_USER: Handle = 0x80000001u32 as i32 as Handle;
    let mut value = 100;
    let status = unsafe {
        RegGetValueW(
            CURRENT_USER,
            wide(r"Software\Microsoft\Accessibility").as_ptr(),
            wide("TextScaleFactor").as_ptr(),
            0x10,
            std::ptr::null_mut(),
            &mut value,
            &mut 4,
        )
    };
    let next = if status == 0 {
        value.clamp(100, 225)
    } else {
        100
    };
    SETTING.replace(next) < next
}

fn scaled_dpi(dpi: u32, percent: u32) -> u32 {
    (dpi.max(96) * percent + 50) / 100
}

pub(super) fn target_dpi(dpi: u32) -> i32 {
    scaled_dpi(dpi, SETTING.get()) as i32
}

pub(super) unsafe fn dpi(w: Handle) -> u32 {
    scaled_dpi(unsafe { display_dpi(w) }, LAYOUT.get())
}

fn fit_scale(dpi: u32, percent: u32, width: i32, height: i32) -> u32 {
    let available = (width * 96 / MIN_CLIENT[0]).min(height * 96 / MIN_CLIENT[1]);
    percent.min((available.max(0) as u32 * 100 / dpi.max(96)).max(100))
}

pub(super) fn resize_text(w: Handle) -> bool {
    let mut r = Rect::default();
    if unsafe { GetClientRect(w, &mut r) } == 0 || r.right <= 0 || r.bottom <= 0 {
        return false;
    }
    let factor = fit_scale(unsafe { display_dpi(w) }, SETTING.get(), r.right, r.bottom);
    LAYOUT.replace(factor) != factor
}

/// Lays the room out for what it now holds; nothing happens when it holds the same.
pub(super) fn arrange(w: &Window, state: State) {
    if STATE.replace(state) != state || STALE.take() || seam::moving() {
        let town_height = || ORDER.with_borrow(|room| room.places.first().map(|p| p.height));
        let before = town_height();
        layout(w.0);
        if town_height() != before {
            unsafe {
                PostMessageW(w.0, VIEW_CHANGED, 0, 0);
            }
        }
    }
}

/// A frame of the interface's motion: the room is laid out again when it is next composed.
pub(super) fn stale() {
    STALE.set(true);
}

fn logical_width(w: Handle) -> i32 {
    let mut r = Rect::default();
    unsafe { GetClientRect(w, &mut r) };
    r.right * 96 / unsafe { GetDpiForWindow(w) }.max(96) as i32
}
/// One pane shows at a time.
pub(super) fn narrow(w: Handle) -> bool {
    logical_width(w) < NARROW
}
/// There is room for the side panel beside a whole conversation.
pub(super) fn roomy(w: Handle) -> bool {
    logical_width(w) >= ROOMY
}
/// The jobs, the conversation and the side panel all have a place beside each other.
pub(super) fn side_by_side(w: Handle) -> bool {
    logical_width(w) >= WIDE
}
/// An open side panel folds the jobs to their marks.
pub(super) fn folds(w: Handle) -> bool {
    (NARROW..WIDE).contains(&logical_width(w))
}

/// The message box holds other words: as many lines of it show as they take.
pub(super) fn draft(w: Handle) {
    let mut state = STATE.get();
    let lines = draft_lines(w);
    if state.lines != lines {
        state.lines = lines;
        STATE.set(state);
        layout(w);
    }
}

/// How high the row of attached pictures stands in the message box; nothing with none.
pub(super) const ATTACHED: i32 = 68;
fn attached_row(s: &State) -> i32 {
    if s.pictures > 0 { ATTACHED } else { 0 }
}
/// A picture is open large over the conversation, or no longer.
pub(super) fn set_viewing(w: Handle, viewing: bool) {
    let mut state = STATE.get();
    if state.viewing != viewing {
        state.viewing = viewing;
        STATE.set(state);
        layout(w);
    }
}
/// The other way to send stands beside Send, or no longer.
pub(super) fn set_other_way(w: Handle, on: bool) {
    let mut state = STATE.get();
    if state.later != on {
        state.later = on;
        STATE.set(state);
        layout(w);
    }
}
/// How many pictures the message box that shows has attached.
pub(super) fn set_pictures(w: Handle, count: i32) {
    let mut state = STATE.get();
    if state.pictures != count {
        state.pictures = count;
        STATE.set(state);
        layout(w);
    }
}

/// Shows or hides Try again beside the note.
pub(super) fn retry(w: Handle, on: bool) {
    let mut state = STATE.get();
    if state.retry != on {
        state.retry = on;
        STATE.set(state);
        layout(w);
    }
}
pub(super) fn retrying() -> bool {
    STATE.get().retry
}

pub(super) fn note(w: Handle, show: bool) {
    let mut state = STATE.get();
    if state.note != show || show {
        state.note = show;
        STATE.set(state);
        layout(w);
    }
}

pub(super) fn draft_lines(w: Handle) -> i32 {
    let draft = unsafe { GetDlgItem(w, DRAFT) };
    if unsafe { GetWindowTextLengthW(draft) } == 0 {
        return 1;
    }
    unsafe { SendMessageW(draft, 0xba, 0, 0).clamp(1, MOST_LINES as isize) as i32 }
}

pub(super) fn layout(w: Handle) {
    arrange_controls(w);
    // A box of another width holds its words on other lines.
    let mut state = STATE.get();
    let lines = draft_lines(w);
    if state.lines != lines {
        state.lines = lines;
        STATE.set(state);
        arrange_controls(w);
    }
    // Lines cut to another width may have closed the picture that was open large; then the
    // room stands in its place again.
    let mut state = STATE.get();
    if state.viewing != transcript::viewing() {
        state.viewing = transcript::viewing();
        STATE.set(state);
        arrange_controls(w);
    }
    cover::settle(w);
}

#[link(name = "user32")]
unsafe extern "system" {
    fn BeginDeferWindowPos(count: i32) -> Handle;
    fn DeferWindowPos(
        batch: Handle,
        child: Handle,
        after: Handle,
        x: i32,
        y: i32,
        width: i32,
        height: i32,
        flags: u32,
    ) -> Handle;
    fn EndDeferWindowPos(batch: Handle) -> i32;
    fn UpdateWindow(w: Handle) -> i32;
}

/// Who draws a control where it goes.
#[derive(Clone, Copy)]
pub(super) enum Drawn {
    ByWindows,
    /// It stands over the town, which is painted right after.
    ByTheTown,
}
/// Places the children named, in device pixels; one with no width hides where it stands.
pub(super) fn position_children(w: Handle, places: &[Place], drawn: Drawn) {
    const KEEP_FOCUS_AND_ORDER: u32 = 0x14;
    const HIDE_IN_PLACE: u32 = 0x83;
    const SHOW: u32 = 0x40;
    const LEAVE_PICTURE: u32 = 0x8;
    // A control whose words follow its size, and the conversation, which hangs from its foot,
    // paint afresh rather than carry their old picture along.
    const PAINT_AFRESH: u32 = 0x100;
    let by = match drawn {
        Drawn::ByWindows => 0,
        Drawn::ByTheTown => LEAVE_PICTURE | PAINT_AFRESH,
    };
    let mut moves = Vec::with_capacity(places.len());
    for p in places {
        let child = unsafe { GetDlgItem(w, p.id) };
        if child == 0 {
            continue;
        }
        let shown = town::shown(w, p.id);
        if p.width <= 0 {
            if shown {
                // The cover leaves its last picture for the controls to draw over.
                let still = if p.id == COVER { LEAVE_PICTURE } else { 0 };
                moves.push((child, *p, KEEP_FOCUS_AND_ORDER | HIDE_IN_PLACE | still | by));
            }
            continue;
        }
        let now = frame::area_of(w, p.id);
        let sized = now.right - now.left != p.width || now.bottom - now.top != p.height;
        if shown && !sized && now.left == p.x && now.top == p.y {
            continue;
        }
        let afresh = p.id == HISTORY || sized && !field(p.id) && !list(p.id) && p.id != DIFF;
        moves.push((
            child,
            *p,
            KEEP_FOCUS_AND_ORDER
                | by
                | if afresh { PAINT_AFRESH } else { 0 }
                | if shown { 0 } else { SHOW },
        ));
    }
    if moves.is_empty() {
        return;
    }
    unsafe {
        let mut batch = BeginDeferWindowPos(moves.len() as i32);
        for (child, p, flags) in &moves {
            if batch == 0 {
                break;
            }
            batch = DeferWindowPos(batch, *child, 0, p.x, p.y, p.width, p.height, *flags);
        }
        if batch != 0 && EndDeferWindowPos(batch) != 0 {
            return;
        }
        for (child, p, flags) in moves {
            SetWindowPos(child, 0, p.x, p.y, p.width, p.height, flags);
        }
    }
}

/// The controls whose places follow the town's picture, not the window's size.
fn follows_picture(id: i32) -> bool {
    matches!(id, FIRST..=LAST | SIGN..=LAST_SIGN)
}

fn arrange_controls(w: Handle) {
    let mut r = Rect::default();
    if unsafe { GetClientRect(w, &mut r) } == 0 || r.right <= 0 || r.bottom <= 0 {
        return;
    }
    if unsafe { GetDlgItem(w, SKY) } == 0 {
        return;
    }
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    let width = r.right * 96 / dpi;
    let height = r.bottom * 96 / dpi;
    let mut state = STATE.get();
    let mut measures = paint::measures(w, dpi);
    measures.panel = seam::panel(width);
    state.closing = CARD.get();
    let column = Room::card_width(width, &state, &measures);
    paint::measure_cards(w, dpi, column, Room::gate_width(width), &mut measures);
    let give = |wish: i32| Room::town(wish, width, height, &state, &measures);
    let town = give(seam::height(
        w,
        height,
        seam::Over::of(state.home, state.first),
    ));
    // While the seam moves, the work under it moves whole, in the size it will rest in.
    let rest = give(seam::rest(town));
    let mut over = Room::default();
    over.over_town(width, town, &state, &measures);
    over.plan_card(width, height, &state, &measures);
    let mut room = Room::default();
    room.under_town(width, height, rest, &state, &measures);
    // A card that is answered closes from the height it stands at now.
    if (state.ask > 0 || state.question.is_some()) && state.card_shown >= 1000 {
        let card = room.parts.iter().find(|(part, _)| *part == Part::Card);
        if let Some((_, [_, _, _, high])) = card {
            CARD.set(*high);
        }
    }
    let px = |v: i32| (v * dpi + 48) / 96;
    // The last column and row of the window belong to whatever reaches its edge.
    let far = |v: i32, end: i32, client: i32| if v >= end { client } else { px(v) };
    let device = |[x, y, dx, dy]: [i32; 4]| {
        let (left, top) = (px(x), px(y));
        [
            left,
            top,
            (far(x + dx, width, r.right) - left).max(1),
            (far(y + dy, height, r.bottom) - top).max(1),
        ]
    };
    let resized = ORDER.with_borrow(|last| {
        let column = |room: &Room| room.find(HISTORY).map(|p| (p.x, p.width));
        column(last) != column(&room)
    });
    rail::folded(w, room.find(LIST).is_some_and(|p| p.width < RAIL / 2));
    let cover = cover::place(width, height, town);
    let mut places = Vec::with_capacity(LAST_CONTROL as usize);
    for id in REFRESH..=LAST_CONTROL {
        let laid = room.places.iter().chain(&over.places).any(|p| p.id == id);
        if !laid && (id != COVER || cover.is_none()) {
            places.push(Place {
                id,
                x: 0,
                y: 0,
                width: 0,
                height: 0,
            });
        }
    }
    let shift = px(town) - px(rest);
    let sheet = |area: [i32; 4]| {
        let [x, y, width, height] = device(area);
        [x, y + shift, width, height]
    };
    let mut stand = |id: i32, [x, y, width, height]: [i32; 4]| {
        places.push(Place {
            id,
            x,
            y,
            width,
            height,
        })
    };
    let area = |p: &Place| [p.x, p.y, p.width, p.height];
    for p in over.places.iter().filter(|p| !follows_picture(p.id)) {
        stand(p.id, device(area(p)));
    }
    for p in &room.places {
        stand(p.id, sheet(area(p)));
    }
    if let Some(area) = cover {
        stand(COVER, device(area));
    }
    // The town's picture stands on the seam, or is cut at a street: the names and signs over it
    // move as it does, and the signs fold away where the cut leaves them no room.
    let sky = frame::area_of(w, SKY);
    let tall = device([0, 0, width, town])[3];
    let lower = scene::picture_top(tall) - scene::picture_top(sky.bottom - sky.top);
    let folded = scene::cut_at_street(tall);
    for p in over.places.iter().filter(|p| follows_picture(p.id)) {
        let now = frame::area_of(w, p.id);
        if !town::shown(w, p.id) || now.right <= now.left {
            continue;
        }
        if folded && (SIGN..=LAST_SIGN).contains(&p.id) {
            stand(p.id, [now.left, now.top, 0, 0]);
        } else if lower != 0 {
            let size = [now.right - now.left, now.bottom - now.top];
            stand(p.id, [now.left, now.top + lower, size[0], size[1]]);
        }
    }
    let focus = unsafe { GetFocus() };
    position_children(w, &places, Drawn::ByWindows);
    let parts: Vec<_> = (over.parts.iter().map(|&(part, area)| (part, device(area))))
        .chain(room.parts.iter().map(|&(part, area)| (part, sheet(area))))
        .collect();
    let before = PARTS.replace(parts.clone());
    for (_, [x, y, dx, dy]) in before
        .iter()
        .filter(|part| !parts.contains(part))
        .chain(parts.iter().filter(|part| !before.contains(part)))
    {
        let area = Rect {
            left: *x,
            top: *y,
            right: x + dx,
            bottom: y + dy,
        };
        unsafe {
            InvalidateRect(w, &area, 1);
        }
    }
    room.places.splice(0..0, over.places);
    ORDER.replace(room);
    // A control that went away gives the keyboard to the message box, to the conversation where a
    // card has the box's place, or to the jobs.
    let id = if focus == 0 || focus == w {
        0
    } else {
        unsafe { GetDlgCtrlID(focus) }
    };
    // The message box is back: the keyboard it had when it went is given back to it, unless he
    // has moved the keyboard himself since.
    let (lent, back) = gives_back(LENT.get(), id, town::shown(w, DRAFT));
    LENT.set(lent);
    if back {
        unsafe {
            SetFocus(GetDlgItem(w, DRAFT));
        }
    }
    if id != 0
        && !back
        && focus == unsafe { GetDlgItem(w, id) }
        && !town::shown(w, id)
        && let Some(next) = [
            DRAFT,
            GATE_NAME,
            GATE_ANSWER,
            CANCEL,
            HISTORY,
            LIST,
            FILES,
            SKY,
        ]
        .into_iter()
        .find(|&next| town::shown(w, next))
    {
        if id == DRAFT {
            LENT.set(Some(next));
        }
        unsafe {
            SetFocus(GetDlgItem(w, next));
        }
    }
    track_names();
    if resized {
        if moving() {
            EVENTS.with(|events| events.retint.set(true));
        } else {
            EVENTS.with(|events| events.retint.set(false));
            transcript::refit(w);
        }
    }
    paint::pad(w);
}

impl Room {
    pub(super) fn find(&self, id: i32) -> Option<Place> {
        self.places.iter().find(|p| p.id == id).copied()
    }
    fn add(&mut self, id: i32, x: i32, y: i32, width: i32, height: i32) {
        self.places.push(Place {
            id,
            x,
            y,
            width: width.max(1),
            height: height.max(1),
        });
    }
    fn part(&mut self, part: Part, x: i32, y: i32, width: i32, height: i32) {
        if width > 0 && height > 0 {
            self.parts.push((part, [x, y, width, height]));
        }
    }

    /// How wide the jobs and the side panel stand in a window this wide.
    fn sides(width: i32, s: &State, m: &Measures) -> [i32; 2] {
        if width < NARROW || s.home {
            return [0, 0];
        }
        if s.panel.is_none() {
            return [RAIL, 0];
        }
        [if width < WIDE { FOLDED } else { RAIL }, m.panel]
    }
    /// A card's width in the conversation.
    fn card_width(width: i32, s: &State, m: &Measures) -> i32 {
        let [rail, side] = Self::sides(width, s, m);
        (width - rail - side - 2 * SIDE).clamp(1, paint::MEASURE)
    }
    fn card_height(s: &State, m: &Measures) -> i32 {
        if s.ask > 0 {
            Self::request_height(s, m, m.code_lines.clamp(1, MAX_CODE_LINES))
        } else if let Some(asking) = s.question {
            // Where several may be picked, Answer stands under the choices. His own words go in
            // the message box.
            let answer = if asking.several { 8 + BUTTON } else { 0 };
            question_top(m) + m.choice * asking.choices + 1 + answer + 13
        } else if s.card_shown > 0 {
            s.closing
        } else {
            0
        }
    }
    /// How high a request's card stands with `rows` rows in its box: who asks, the box, why it
    /// asks, and every choice.
    fn request_height(s: &State, m: &Measures, rows: i32) -> i32 {
        let reason = if m.reason_lines > 0 {
            cards::REASON_GAP - 3 + cards::REASON_LINE * m.reason_lines
        } else {
            0
        };
        78 + Self::answers_height(s, m) + CODE_LINE * rows + reason
    }
    /// How tall the request's choices stand: side by side, or each on a row of its own, as high
    /// as its words take.
    fn answers_height(s: &State, m: &Measures) -> i32 {
        if m.stacked {
            let count = s.ask.clamp(1, MOST_OFFERS as i32);
            let rows: i32 = m.answer_rows[..count as usize].iter().sum();
            rows + (count - 1) * cards::ROW_GAP
        } else {
            BUTTON
        }
    }
    /// How high the card over the message box stands, and whether it takes the message box's
    /// place. `beside` is the most it may take with the message box under it, `alone` without.
    /// A request never loses an answer and never what it asks: the conversation above gives way
    /// first (that is `beside`); then its box shows fewer rows, three at least where it has them;
    /// then the message box gives way; and only then does the box go under three rows.
    fn card_fit(s: &State, m: &Measures, [beside, alone]: [i32; 2], asked: bool) -> (i32, bool) {
        let need = Self::card_height(s, m);
        if s.ask == 0 || !asked {
            // A question he may answer in his own words keeps the message box, where he writes
            // them: its choices scroll in a window too low for all of them.
            let own = s.question.is_some_and(|asking| asking.own);
            let alone_now = need > beside && asked && !own;
            return (need.min(if alone_now { alone } else { beside }), alone_now);
        }
        let most = m.code_lines.clamp(1, MAX_CODE_LINES);
        let least = m.code_lines.clamp(1, LEAST_CODE_LINES);
        let high = |rows: i32| Self::request_height(s, m, rows);
        if let Some(rows) = (least..=most).rev().find(|&rows| high(rows) <= beside) {
            return (high(rows), false);
        }
        // The town has given way by now too (`town`): only a window lower than Windows lets
        // him make it comes here with less than three rows, and then a line and the press stay.
        let floor = least.min(2);
        let rows = (floor..=most).rev().find(|&rows| high(rows) <= alone);
        (high(rows.unwrap_or(floor)).min(alone), true)
    }
    /// What a request needs under the town when all else has given way: the job's head, its
    /// card with three rows of what is asked and every answer, and the window's foot.
    fn least_request(width: i32, s: &State, m: &Measures) -> Option<i32> {
        if s.ask == 0 || s.reviewing || s.home {
            return None;
        }
        let top = if width < NARROW { SWITCH_ROW } else { HEAD_ROW };
        let rows = m.code_lines.clamp(1, LEAST_CODE_LINES);
        Some(top + Self::request_height(s, m, rows) + FOOT + 10)
    }
    /// What the work under the town never goes below: its head, its message box, and the card;
    /// at home the message box and the first row of each list.
    fn least(width: i32, s: &State, m: &Measures) -> i32 {
        if s.reviewing {
            return 280;
        }
        if let Some(gate) = s.gate.filter(|_| s.home) {
            let top = if width < NARROW { SWITCH_ROW } else { 0 };
            return top + 20 + Self::gate_height(gate, m) + 26;
        }
        if s.home {
            let lists = if width < NARROW {
                SWITCH_ROW
                    + s.lists
                        .iter()
                        .map(|&n| 42 + list_need(n).min(ROW))
                        .sum::<i32>()
            } else {
                60 + 2 * ROW
            };
            return 20 + BOX + 26 + lists;
        }
        let card = Self::card_height(s, m);
        let top = if width < NARROW { SWITCH_ROW } else { HEAD_ROW };
        let field = BOX + FOOT + (s.lines - 1).clamp(0, 2) * m.line;
        top + field + 60 + if card > 0 { card + 14 } else { 0 }
    }

    /// How high the town may stand: in a low window it gives way to the work under it, the card
    /// above all, down to a strip.
    fn town(wish: i32, width: i32, height: i32, s: &State, m: &Measures) -> i32 {
        let town = wish.min(height - Self::least(width, s, m)).max(96);
        // A request that would still lose an answer, or a line of what it asks, with the
        // conversation and the message box gone, has the strip's room as well, down to the bar.
        match Self::least_request(width, s, m) {
            // A strip too low for its creatures to stand whole would show their feet: then the
            // bar alone is left, over its sky.
            Some(need) if town.min(height - need) < LEAST_STRIP => frame::BAR,
            Some(need) => town.min(height - need),
            None => town,
        }
    }

    #[cfg(test)]
    pub(super) fn fit(width: i32, height: i32, town: i32, s: &State, m: &Measures) -> Self {
        let mut room = Self::default();
        room.over_town(width, town, s, m);
        room.plan_card(width, height, s, m);
        room.under_town(width, height, town, s, m);
        room
    }

    /// The work under a seam that stands this far down. The seam is its first line.
    fn under_town(&mut self, width: i32, height: i32, top: i32, s: &State, m: &Measures) {
        let room = self;
        let narrow = width < NARROW;
        let [rail, side] = Self::sides(width, s, m);
        if narrow && !s.reviewing {
            room.switch_row(width, top, s, m);
        }
        if rail > 0 {
            room.jobs(rail, top, height, s, m);
            room.part(Part::Rule, rail - 1, top + 1, 1, height - top - 1);
        }
        let column = width - rail - side;
        if s.reviewing {
            room.review(rail, top, column, height, s, m);
        } else if narrow && s.pane == Pane::Jobs {
            room.jobs(width, top + SWITCH_ROW, height, s, m);
        } else if s.home {
            let top = if narrow { top + SWITCH_ROW } else { top };
            room.home(width, top, height, s, m);
        } else if narrow && s.pane == Pane::Side {
            room.panel(0, top + SWITCH_ROW, width, height, s, m);
        } else {
            let mut body = top + SWITCH_ROW;
            if !narrow {
                body = top + HEAD_ROW;
                room.head(rail, top, column, side > 0, m);
            }
            let middle = width >= ROOMY;
            room.talk(rail, body, column, height, [side > 0, middle], s, m);
            // The list behind the project's name hangs under it; where a narrow window shows
            // no head, at the conversation's top.
            if s.pop == Some(PLACE_LIST) {
                let (anchor, edge) = match room.find(PLACE) {
                    Some(place) => (place.x + 9, place.y + place.height + 4),
                    None => (rail + 14 + 9, body + 6),
                };
                room.popup(anchor, edge, rail + column, height - edge - 14, false, s, m);
            }
        }
        if side > 0 {
            room.panel(width - side, top, side, height, s, m);
            room.add(EDGE, width - side - 4, top, 5, height - top);
        }
    }

    /// The town, and what stands over it: the title bar, the town's tools and names, its signs
    /// and the seam at its foot.
    fn over_town(&mut self, width: i32, town: i32, s: &State, m: &Measures) {
        self.add(SKY, 0, 0, width, town);
        self.add(HOME_MARK, 4, 0, 72, frame::BAR);
        let narrow = width < NARROW;
        let mut right = width - if narrow { 126 } else { 150 };
        for i in (0..s.gauges).rev() {
            let wide = m.gauges[i as usize];
            if narrow && s.own_gauge != Some(i) || right - wide < 92 {
                continue;
            }
            self.add(GAUGE + i, right - wide, 0, wide, frame::BAR);
            right -= wide + 18;
        }
        let [step, last] = if narrow { [36, 41] } else { [46, 52] };
        for (i, id) in [MINIMISE, MAXIMISE, SHUT].into_iter().enumerate() {
            let wide = if id == SHUT { last } else { step };
            let left = width - last - step * (2 - i as i32);
            self.add(id, left, 0, wide, frame::BAR);
        }
        if s.tools && !s.reviewing {
            let strip = strip_of(width - if s.paging { 72 } else { 8 }, m.strip);
            // In the narrowest window the arrows stand under the row, at the town's two ends.
            let beside = width - strip.1.iter().sum::<i32>() >= 64;
            let arrows = TOOLS_TOP + if beside { 0 } else { camera::BAND + 2 };
            if s.paging {
                self.add(BEFORE, 4, arrows, 28, camera::BAND);
            }
            if s.paging {
                self.add(AFTER, width - 32, arrows, 28, camera::BAND);
            }
            self.strip(width, TOOLS_TOP, strip);
        }
        if (s.tools || s.named) && !s.reviewing {
            for i in 0..s.people {
                self.add(FIRST + i, 0, 0, 88, PLATE + 5);
            }
        }
        for i in 0..s.signs {
            self.add(SIGN + i, 0, 0, 100, PLATE);
        }
        self.add(SEAM, 0, town - 4, width, 9);
        self.part(Part::Rule, 0, town, width, 1);
    }

    /// A plan's card over all of it, where its gauge or its stall is; where a narrow window shows
    /// no gauge, in the corner one would stand in.
    fn plan_card(&mut self, width: i32, height: i32, s: &State, m: &Measures) {
        let Some(hang) = s.plan.filter(|_| !s.reviewing) else {
            return;
        };
        let end = width - if width < NARROW { 126 } else { 150 };
        let gauge = self.find(GAUGE + hang.plan);
        let gauge = gauge.map_or(end, |gauge| gauge.x + gauge.width);
        let [x, y, wide, tall] = plans::place([width, height], m.plan, gauge, hang.stall);
        self.add(PLAN_CARD, x, y, wide, tall);
    }

    fn switch_row(&mut self, width: i32, top: i32, s: &State, m: &Measures) {
        let mut x = 14;
        for (i, id) in [PANE_JOBS, PANE_TALK, PANE_SIDE].into_iter().enumerate() {
            if id == PANE_SIDE && s.home {
                break;
            }
            self.add(id, x, top + 7, m.panes[i].min(width - x - 8), 28);
            x += m.panes[i] + 4;
        }
        self.part(Part::Rule, 0, top + SWITCH_ROW - 1, width, 1);
    }

    /// The jobs: a find field and New over their list, or in a folded rail New over their marks.
    fn jobs(&mut self, width: i32, top: i32, height: i32, _s: &State, m: &Measures) {
        if width == FOLDED {
            self.add(NEW, 7, top + 11, 26, BUTTON);
            self.add(LIST, 4, top + 44, 34, height - top - 44);
            return;
        }
        let right = width - 9;
        let find = right - 12 - m.new - 8;
        self.part(Part::Well(SEARCH), 12, top + 11, find, BUTTON);
        self.add(SEARCH, 14, top + 13, find - 4, BUTTON - 4);
        self.add(NEW, right - m.new, top + 11, m.new, BUTTON);
        self.add(LIST, 12, top + 44, width - 21 + BAR_IN, height - top - 44);
    }

    /// The open job's head: its title, and Changes while the panel is shut.
    fn head(&mut self, x: i32, top: i32, width: i32, panel: bool, m: &Measures) {
        let end = x + width - if panel { 5 } else { SIDE };
        let changes = if panel { 0 } else { m.changes + 10 };
        let row = end - changes - x;
        // After the title stands where the job is, as a press of its own: its project, and its
        // branch where there is room. The title keeps its words first, then the project, then
        // the branch.
        let [title, project, branch] = m.head;
        let room = row - HEAD_LEFT - 10;
        let lead = 10 - PLACE_PAD;
        let alone = project + 2 * PLACE_PAD;
        let place = if project == 0 {
            0
        } else if branch > 0 && title + lead + alone + branch <= room {
            alone + branch
        } else if title.min(160) + lead + alone <= room {
            alone
        } else {
            0
        };
        if place == 0 {
            self.add(HEAD, x, top + 5, row, HEAD_ROW - 7);
        } else {
            let title = title.min(room - lead - place);
            self.add(HEAD, x, top + 5, HEAD_LEFT + title + 1, HEAD_ROW - 7);
            self.add(PLACE, x + HEAD_LEFT + title + lead, top + 11, place, BUTTON);
        }
        if !panel {
            self.add(CHANGES, end - m.changes, top + 11, m.changes, BUTTON);
        }
        self.part(Part::Rule, x, top + HEAD_ROW - 1, width, 1);
    }

    /// The conversation hanging from the message box, with the card and the note between them.
    #[allow(clippy::too_many_arguments)]
    fn talk(
        &mut self,
        x: i32,
        top: i32,
        width: i32,
        height: i32,
        [panel, middle]: [bool; 2],
        s: &State,
        m: &Measures,
    ) {
        // In a roomy window the conversation stands in the middle of what it has.
        let wide = (width - 2 * SIDE).min(MOST_BOX);
        let spare = if middle { width - 2 * SIDE - wide } else { 0 };
        let left = x + SIDE + spare / 2;
        // The card opens upward from the message box and brings its words once it is whole. In a
        // low window the message box gives way to a card that would be cut: what he is asked to
        // agree to is always in sight.
        let asked = s.card_shown > 0 && (s.ask > 0 || s.question.is_some());
        // A request may take all the conversation has; a question leaves it a line.
        let keeps = if s.ask > 0 && asked { 27 } else { 40 };
        // The message box grows for the pictures attached to it; the conversation gives way.
        let strip = attached_row(s);
        let rooms = [
            height - top - BOX - strip - FOOT - keeps,
            height - top - FOOT - 10,
        ];
        let (full, alone) = Self::card_fit(s, m, rooms, asked);
        let card = full * s.card_shown.clamp(0, 1000) / 1000;
        let gaps = 12 + if card > 0 { 14 } else { 0 } + if s.note { m.note + 9 } else { 0 };
        let spare = height - FOOT - BOX - strip - top - card - gaps - 40;
        let extra = (s.lines - 1)
            .clamp(0, MOST_LINES - 1)
            .min(spare.max(0) / m.line)
            * m.line
            + strip;
        let box_top = height - FOOT - BOX - extra;
        let mut end = if alone { height - FOOT } else { box_top - 12 };
        let measure = wide.min(paint::MEASURE);
        let mut later = Room::default();
        if s.note && !alone {
            let retry = if s.retry { m.retry + 8 } else { 0 };
            later.add(NOTE, left, end - m.note - 2, measure - retry, m.note + 2);
            if s.retry {
                later.add(REFRESH, left + measure - m.retry, end - 23, m.retry, BUTTON);
            }
            end -= m.note + 9;
        }
        if card > 0 {
            end -= card;
            if card < full || s.ask == 0 && s.question.is_none() {
                later.part(Part::Card, left, end, measure, card);
            } else if s.ask > 0 {
                later.request(left, end, measure, card, s, m);
            } else if let Some(asking) = s.question {
                later.question(left, end, measure, card, asking, m);
            }
            end -= 14;
        }
        // A request that has taken the conversation's room leaves no sliver of it: less than a
        // line of words would show as a line cut through.
        let talk = end - top - 1;
        let gone = asked && s.ask > 0 && talk < LEAST_TALK;
        self.add(
            HISTORY,
            left - SIDE,
            top + 1,
            x + width - left + SIDE - if panel { 4 } else { 0 },
            if gone { 0 } else { talk },
        );
        let [figure, tall] = FIGURE_SIZE;
        let stand = left + wide - FIGURE_IN - figure;
        if (!panel || middle)
            && !alone
            && !s.viewing
            && stand >= left + paint::MEASURE + 12
            && box_top - FIGURE_UP - tall > top
        {
            self.add(FIGURE, stand, box_top - FIGURE_UP - tall, figure, tall);
        }
        self.places.append(&mut later.places);
        self.parts.append(&mut later.parts);
        if alone {
            return;
        }
        self.composer(left, box_top, wide, BOX + extra, s, m);
        if let Some(picker) = s.pop.filter(|&picker| picker != PLACE_LIST) {
            let anchor = self.hangs_from(picker, left);
            let most = box_top - 6 - top - 8;
            self.popup(anchor, box_top - 6, width + x, most, true, s, m);
        }
    }

    /// Where a list by the message box hangs from: its own picker; the plus for the plus's
    /// own; and the box's own edge for the files an `@` names, which follow his words.
    fn hangs_from(&self, list: usize, edge: i32) -> i32 {
        let own = match list {
            AT_LIST => return edge + 9,
            ADD_MENU => ADD,
            picker => PICK + picker as i32,
        };
        self.find(own).map_or(edge, |place| place.x)
    }

    /// The message box: his words over a row of pickers, and Send at the right.
    fn composer(&mut self, x: i32, y: i32, width: i32, height: i32, s: &State, m: &Measures) {
        self.part(Part::Composer, x, y, width, height);
        // What is attached stands over his words, inside the box.
        let strip = attached_row(s);
        if strip > 0 {
            self.add(PICTURES, x + 9, y + 9, width - 18, strip - 8);
        }
        self.add(DRAFT, x + 3, y + 2 + strip, width - 6, height - 40 - strip);
        let foot = y + height;
        let shown = (0..5).filter(|&i| s.picks[i]);
        let mut widths = m.picks;
        let count = shown.clone().count() as i32;
        // Send at the row's end; before it, while the job works, the other way to send; and
        // before that the press that adds a picture.
        let other = if s.later { 34 } else { 0 };
        let room = width - 9 - 44 - 34 - other - 4 * (count - 1).max(0);
        // Pickers with long words give way to one another, the longest first.
        while shown.clone().map(|i| widths[i]).sum::<i32>() > room {
            let Some(longest) = shown.clone().max_by_key(|&i| widths[i]) else {
                break;
            };
            if widths[longest] <= 44 {
                break;
            }
            widths[longest] -= 1;
        }
        let mut at = x + 9;
        for i in shown {
            self.add(PICK + i as i32, at, foot - 32, widths[i], 24);
            at += widths[i] + 4;
        }
        self.add(ADD, x + width - 37 - 34 - other, foot - 33, 30, BUTTON);
        if s.later {
            self.add(LATER, x + width - 37 - 34, foot - 33, 30, BUTTON);
        }
        self.add(SEND, x + width - 37, foot - 33, 30, BUTTON);
    }

    /// The open picker's list: a find field over its rows, against the message box.
    #[allow(clippy::too_many_arguments)]
    fn popup(
        &mut self,
        anchor: i32,
        edge: i32,
        end: i32,
        most: i32,
        up: bool,
        s: &State,
        m: &Measures,
    ) {
        let [wide, rows] = m.pop;
        // The lists that are no picker's are all rows; a picker's has a find field over them.
        let plain = s.pop.is_some_and(|list| list >= PLACE_LIST);
        let above = if plain { 5 } else { 37 };
        let around = 1 + above + 5;
        let full = around + picker::whole_rows(rows.min(most.max(100) - around));
        let tall = (full * s.pop_shown.clamp(0, 1000) / 1000).max(1);
        let wide = wide.min(end - 16);
        // The first picker's list stands flush with the message box.
        let x = (anchor - 9).clamp(8, (end - wide - 8).max(8));
        let y = if up { edge - tall } else { edge };
        self.add(POP, x, y, wide, tall);
        let inner = |from: i32, height: i32| height.min(tall - from - 1);
        if !plain && inner(8, 24) > 0 {
            self.add(POP_FIND, x + 5, y + 8, wide - 10, inner(8, 24));
        }
        if inner(above, 1) > 0 {
            self.add(
                POP_LIST,
                x + 1,
                y + above,
                wide - 2,
                inner(above, full - above - 5),
            );
        }
    }

    /// The request card: who asks and what, the request itself, and the choices it came with.
    fn request(&mut self, x: i32, y: i32, width: i32, height: i32, s: &State, m: &Measures) {
        self.part(Part::Card, x, y, width, height);
        let answers = Self::answers_height(s, m);
        self.add(REVIEW, x + 1, y + 3, width - 3, height - 19 - answers);
        let left = x + 1 + CARD_PAD;
        let row = y + height - 13 - answers;
        self.answers(left, row, width - 2 * CARD_PAD - 2, s, m);
    }
    /// The request's choices, side by side or one under another, in the order they were offered.
    fn answers(&mut self, x: i32, y: i32, room: i32, s: &State, m: &Measures) {
        let count = s.ask.clamp(0, MOST_OFFERS as i32);
        let mut at = x;
        let mut top = y;
        for i in 0..count {
            // Two more each side than its box, so the focus brackets show.
            if m.stacked {
                let high = m.answer_rows[i as usize];
                self.add(ASK + i, x - 2, top - 2, room + 4, high + 4);
                top += high + cards::ROW_GAP;
            } else {
                let wide = m.answers[i as usize];
                self.add(ASK + i, at - 2, y - 2, wide + 4, BUTTON + 4);
                at += wide + 8;
            }
        }
    }

    /// A question: its words and its choices. An answer in his own words is written in the
    /// message box, which says so; where several choices may be picked, Answer sends them.
    fn question(&mut self, x: i32, y: i32, width: i32, height: i32, q: Asking, m: &Measures) {
        self.part(Part::Card, x, y, width, height);
        let head = question_top(m);
        self.add(QUESTION, x + 1, y + 3, width - 3, head - 5);
        let answer = if q.several { 8 + BUTTON } else { 0 };
        let rows = (height - head - answer - 13).max(1);
        if q.choices > 0 {
            self.add(ANSWERS, x + 7, y + head, width - 14, rows);
        }
        if q.several {
            let row = y + height - 13 - BUTTON;
            self.add(REPLY, x + 1 + CARD_PAD, row, m.reply, BUTTON);
        }
    }

    /// The side panel: its tabs, then the changed files over the chosen one, or the log.
    fn panel(&mut self, x: i32, top: i32, width: i32, height: i32, s: &State, m: &Measures) {
        let beside = x > 0;
        self.part(Part::Panel, x, top, width, height - top);
        let inner = if beside {
            self.part(Part::Rule, x, top, 1, height - top);
            x + 1
        } else {
            x
        };
        let right = x + width;
        let mut at = inner + 12;
        for (id, wide) in [(TAB_CHANGES, m.tabs[0]), (TAB_LOG, m.tabs[1])] {
            self.add(id, at, top + 9, wide, 28);
            at += wide + 4;
        }
        // The press that opens the chosen file in his editor, at the row's end, where the
        // changes show and there is room after their tabs. Tab reaches it before the close.
        let end = if beside { right - 36 - 8 } else { right - 12 };
        if m.open > 0 && s.files > 0 && s.panel != Some(Tab::Log) && end - m.open >= at + 4 {
            self.add(OPEN, end - m.open, top + 9, m.open, 28);
        }
        if beside {
            self.add(PANEL_SHUT, right - 36, top + 11, 24, 24);
        }
        self.part(Part::Rule, inner, top + HEAD_ROW - 1, right - inner, 1);
        let mut y = top + HEAD_ROW;
        if s.panel == Some(Tab::Log) {
            self.add(LOG, inner, y + 6, right - inner, height - y - 6);
            return;
        }
        let rows = s
            .files
            .min(MOST_FILES)
            .min((height - y - 90) / FILE_ROW)
            .max(1);
        if s.files > 0 {
            self.add(
                FILES,
                inner + 12,
                y + 8,
                right - inner - 24,
                rows * FILE_ROW + 1,
            );
            y += 8 + rows * FILE_ROW + 6;
            self.part(Part::Rule, inner, y, right - inner, 1);
            y += 1;
        }
        self.add(DIFF, inner, y + 6, right - inner, height - y - 6);
    }

    /// Home: what needs doing, then what needs him, what is being worked on and what came today.
    fn home(&mut self, width: i32, top: i32, height: i32, s: &State, m: &Measures) {
        let narrow = width < NARROW;
        let edge = if narrow { SIDE } else { 40 };
        let wide = (width - 2 * edge).min(HOME_BOX);
        let left = (width - wide) / 2;
        let box_top = top + 20;
        if let Some(gate) = s.gate {
            return self.gate(width, box_top, gate, s, m);
        }
        // In a low window the box takes fewer lines before the lists lose their first row.
        let note = if s.note { m.note + 9 } else { 0 };
        let spare = height - box_top - BOX - 26 - note - 30 - ROW;
        let extra = (s.lines - 1)
            .clamp(0, MOST_LINES - 1)
            .min(spare.max(0) / m.line)
            * m.line;
        let extra = extra + attached_row(s);
        let foot = box_top + BOX + extra;
        self.composer(left, box_top, wide, BOX + extra, s, m);
        let mut y = foot + 26;
        if s.note {
            let retry = if s.retry { m.retry + 8 } else { 0 };
            self.add(NOTE, left, foot + 8, wide - retry, m.note + 2);
            if s.retry {
                self.add(REFRESH, left + wide - m.retry, foot + 5, m.retry, BUTTON);
            }
            y = foot + 22 + m.note;
        }
        let span = (width - 2 * edge).min(1360);
        let from = (width - span) / 2;
        if narrow {
            let rows = s.lists.map(list_need);
            let mut left = height - y - 3 * (30 + 12);
            for (i, need) in rows.into_iter().enumerate() {
                // In a very low window the later lists wait in Jobs, where every job stands.
                if y + 30 + need.min(ROW) > height {
                    break;
                }
                // Each list may take what those after it do not need.
                let after: i32 = rows[i + 1..].iter().map(|n| (*n).min(ROW)).sum();
                let tall = need.min((left - after).max(ROW.min(need)));
                self.home_list(i as i32, from, y, span, tall);
                y += 30 + tall + 12;
                left -= tall;
            }
        } else {
            let gap = 28;
            let column = (span - 2 * gap) / 3;
            for i in 0..3 {
                let x = from + i * (column + gap);
                self.home_list(i, x, y, column, height - y - 30);
            }
        }
        if let Some(picker) = s.pop.filter(|&picker| picker != PLACE_LIST) {
            let anchor = self.hangs_from(picker, left);
            self.popup(anchor, foot + 6, width, height - foot - 14, false, s, m);
        }
    }
    /// How wide a card of the first minute stands: the request card's measure, in the middle.
    fn gate_width(width: i32) -> i32 {
        let edge = if width < NARROW { SIDE } else { 40 };
        (width - 2 * edge).clamp(1, paint::MEASURE)
    }
    fn gate_height(gate: Gated, m: &Measures) -> i32 {
        let answers = match gate.answers {
            0 => 0,
            n if m.gate.stacked => 14 + n * cards::OFFER_ROW - (cards::OFFER_ROW - BUTTON),
            _ => 14 + BUTTON,
        };
        3 + m.gate.head + answers + 14
    }
    /// A card of the first minute: its words, then the name to write and the answers. It opens
    /// from under the town and brings its words once it is whole.
    fn gate(&mut self, width: i32, y: i32, gate: Gated, s: &State, m: &Measures) {
        let wide = Self::gate_width(width);
        let x = (width - wide) / 2;
        let full = Self::gate_height(gate, m);
        let tall = full * s.card_shown.clamp(0, 1000) / 1000;
        let part = if gate.answers > 0 {
            Part::Card
        } else {
            Part::Told
        };
        self.part(part, x, y, wide, tall);
        if s.note {
            let retry = if s.retry { m.retry + 8 } else { 0 };
            self.add(NOTE, x, y + full + 8, wide - retry, m.note + 2);
            if s.retry {
                self.add(REFRESH, x + wide - m.retry, y + full + 5, m.retry, BUTTON);
            }
        }
        if tall < full {
            return;
        }
        self.add(GATE, x + 1, y + 3, wide - 3, m.gate.head);
        let left = x + 1 + CARD_PAD;
        let room = wide - 2 * CARD_PAD - 2;
        let row = y + 3 + m.gate.head + 14;
        let mut at = left;
        if gate.field {
            let answers = m.gate.answers.iter().take(gate.answers as usize);
            let field = room - answers.map(|wide| wide + 8).sum::<i32>();
            self.part(Part::Well(GATE_NAME), left, row, field, BUTTON);
            self.add(GATE_NAME, left + 2, row + 2, field - 4, BUTTON - 4);
            at += field + 8;
        }
        for i in 0..gate.answers.min(gate::MOST_ANSWERS as i32) {
            // Two more each side than its box, so the focus brackets show.
            if m.gate.stacked {
                let top = row + i * cards::OFFER_ROW;
                self.add(GATE_ANSWER + i, left - 2, top - 2, room + 4, BUTTON + 4);
            } else {
                let wide = m.gate.answers[i as usize];
                self.add(GATE_ANSWER + i, at - 2, row - 2, wide + 4, BUTTON + 4);
                at += wide + 8;
            }
        }
    }
    fn home_list(&mut self, i: i32, x: i32, y: i32, width: i32, height: i32) {
        self.add(HOME_HEAD + i, x, y, width, 23);
        self.part(Part::Rule, x, y + 23, width, 1);
        self.add(HOME + i, x, y + 30, width + HOME_BAR, height);
    }

    /// The whole request where the conversation stands, over the choices it came with; Back at the
    /// end of its head.
    fn review(&mut self, x: i32, top: i32, width: i32, height: i32, s: &State, m: &Measures) {
        let left = x + SIDE;
        let wide = width - 2 * SIDE;
        self.add(
            chat::TRANSCRIPT,
            left,
            top + 3,
            wide - m.back - 10,
            HEAD_ROW - 7,
        );
        self.add(CANCEL, left + wide - m.back, top + 10, m.back + 4, 28);
        self.part(Part::Rule, x, top + HEAD_ROW - 1, width, 1);
        let answers = Self::answers_height(s, m);
        let row = height - FOOT - answers;
        let body = top + HEAD_ROW;
        self.add(HISTORY, x, body + 1, width, row - 14 - body);
        // As wide as they stand on the card, so each keeps the lines it was measured in.
        let rows = wide.min(paint::MEASURE) - 2 * CARD_PAD - 2;
        self.answers(left, row, rows, s, m);
    }
}

/// How tall one of home's lists stands with all of its rows; an empty one is a line of words.
fn list_need(rows: i32) -> i32 {
    if rows == 0 { 26 } else { rows * ROW + 1 }
}

/// Where a question's choices begin, from its card's top.
fn question_top(m: &Measures) -> i32 {
    1 + 11 + 20 + 5 + 20 * m.question_lines.max(1) + 8
}

/// Paints the window's own part: its ground, rules and boxes, in device pixels.
pub(super) fn paint_surface(c: &paint::Canvas) {
    let k = paint::kit();
    c.fill(0, 0, c.w, c.h, k.ground);
    PARTS.with_borrow(|parts| {
        for &(part, area) in parts {
            let [x, y, w, h] = area;
            match part {
                Part::Rule => c.fill(x, y, w, h, k.rule),
                Part::Panel => c.fill(x, y, w, h, k.panel),
                Part::Well(id) => c.boxed(area, k.well, field_edge(id, k.rule, k.edge_hi)),
                Part::Composer => c.rounded(area, 4, Some(k.raise), k.edge_hi),
                Part::Card => c.boxed(area, k.amber_ground, k.amber),
                Part::Told => c.boxed(area, k.raise, k.edge),
            }
        }
    });
}
fn field_edge(id: i32, rest: paint::Color, focused: paint::Color) -> paint::Color {
    let focus = unsafe { GetFocus() };
    if focus != 0 && unsafe { GetDlgCtrlID(focus) } == id {
        focused
    } else {
        rest
    }
}
/// A field took or gave up the keyboard: the box round it is drawn again.
pub(super) fn repaint_box(w: Handle, id: i32) {
    PARTS.with_borrow(|parts| {
        for (_, [x, y, dx, dy]) in parts.iter().filter(|(part, _)| *part == Part::Well(id)) {
            let area = Rect {
                left: *x,
                top: *y,
                right: x + dx,
                bottom: y + dy,
            };
            unsafe {
                InvalidateRect(w, &area, 1);
            }
        }
    });
}

/// The controls the cover draws, the last over those before it.
pub(super) fn under_the_cover(w: Handle) -> Vec<i32> {
    const LAST: [i32; 5] = [SEAM, POP, POP_LIST, POP_FIND, PLAN_CARD];
    // The town draws all that stands over it, but the half of the seam's strip below its foot.
    let mut ids = vec![SKY];
    ORDER.with_borrow(|room| {
        let under = |id: &i32| *id != SKY && !paint::over_town(*id) && !LAST.contains(id);
        ids.extend(room.places.iter().map(|p| p.id).filter(under));
    });
    ids.extend(LAST);
    ids.retain(|&id| town::shown(w, id));
    ids
}

/// How wide a control was laid out, in logical pixels.
pub(super) fn width_of(id: i32) -> i32 {
    ORDER.with_borrow(|room| room.find(id).map_or(0, |place| place.width))
}

pub(super) fn track_names() {
    NAMES_DIRTY.set(true);
}

/// Stands the names over their creatures and the signs under their lots, as the town now shows
/// them. True when one moved, and the whole town was painted for it.
pub(super) fn fit_labels(app: &mut App) -> bool {
    let w = app.window.0;
    if !NAMES_DIRTY.replace(false) {
        return false;
    }
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    let pane = scene::size_of_stage(app.window.child(SKY));
    let figures = scene::figures([pane.w, pane.h]);
    let mut places = Vec::new();
    if app.town.tools || app.town.named.is_some() {
        for (i, figure) in figures.iter().enumerate() {
            let line = figure.as_ref().map_or("", |f| f.line.as_str());
            if app.town.lines[i] != line {
                if let Err(reason) = app.names.description(FIRST + i as i32, line) {
                    app.window.note(reason);
                }
                line.clone_into(&mut app.town.lines[i]);
            }
        }
        let anchors = figures.map(|figure| figure.map(|f| f.anchor));
        places = ORDER.with_borrow(|room| room.name_places(dpi, anchors));
    }
    // A strip cut at a street has no room under it for the signs: they fold away, and come back
    // with the picture's foot when the town is taller.
    let folded = scene::cut_at_street(pane.h);
    places.extend(signs::places(app, dpi).into_iter().map(|sign| Place {
        width: if folded { 0 } else { sign.width },
        ..sign
    }));
    let moved: Vec<Place> = places
        .into_iter()
        .filter(|p| {
            let now = frame::area_of(w, p.id);
            let shown = now.right > now.left;
            shown != (p.width > 0)
                || shown
                    && [
                        now.left,
                        now.top,
                        now.right - now.left,
                        now.bottom - now.top,
                    ] != [p.x, p.y, p.width, p.height]
        })
        .collect();
    if moved.is_empty() {
        return false;
    }
    // The town paints what stands over it: what moved leaves its old place and comes to its new
    // one in the same paint.
    position_children(w, &moved, Drawn::ByTheTown);
    unsafe {
        InvalidateRect(GetDlgItem(w, SKY), std::ptr::null(), 0);
        UpdateWindow(GetDlgItem(w, SKY));
    }
    true
}

impl Room {
    fn name_places(&self, dpi: i32, anchors: [Option<(i32, i32)>; 3]) -> Vec<Place> {
        let px = |n: i32| (n * dpi + 48) / 96;
        let Some(sky) = self.find(SKY) else {
            return Vec::new();
        };
        let sky = [px(sky.width), px(sky.height)];
        let mut names: Vec<Place> = self
            .places
            .iter()
            .filter(|p| (FIRST..=LAST).contains(&p.id))
            .map(|p| {
                let width = px(scene::label_width((p.id - FIRST) as usize)).min(sky[0] / 3);
                let mut name = Place {
                    id: p.id,
                    x: 0,
                    y: 0,
                    width,
                    height: px(p.height),
                };
                match anchors[(p.id - FIRST) as usize]
                    .filter(|&(x, y)| x >= 0 && y >= 0 && x < sky[0] && y < sky[1])
                {
                    Some((mid, top)) => {
                        name.x = (mid - width / 2).clamp(0, sky[0] - width);
                        name.y = top - name.height - 1;
                    }
                    None => name.width = 0,
                }
                name
            })
            .collect();
        // Names that meet step up over one another, and one with no room under the tools goes.
        let ceiling = px(PLACE_TOP);
        let mut used: Vec<Place> = Vec::new();
        for p in names.iter_mut().filter(|p| p.width > 0) {
            while let Some(other) = used.iter().find(|q| {
                p.x < q.x + q.width
                    && p.x + p.width > q.x
                    && p.y < q.y + q.height
                    && p.y + p.height > q.y
            }) {
                p.y = other.y - p.height;
            }
            if p.y < ceiling {
                p.width = 0;
            } else {
                used.push(*p);
            }
        }
        names
    }
}

const DEFAULT_STRIP: [[i32; 6]; 2] = [[5, 5, 58, 80, 36, 22], [5, 5, 53, 73, 33, 20]];
#[derive(Clone, Copy)]
pub(super) struct Strip {
    pub size: i32,
    pub gap: i32,
    pub chip: i32,
}

const REGULAR: Strip = Strip {
    size: 12,
    gap: 6,
    chip: 15,
};
thread_local! {
    pub(super) static STRIP: Cell<Strip> = const { Cell::new(REGULAR) };
}

/// The tools' one row in the space it has: its type and padding, and how wide each key stands.
fn strip_of(room: i32, words: [[i32; 6]; 2]) -> (Strip, [i32; 6]) {
    let compact = Strip {
        size: paint::MIN_FONT,
        gap: 4,
        chip: 15,
    };
    let least = Strip {
        gap: 2,
        chip: 13,
        ..compact
    };
    let widths = |style: Strip, pad: i32| {
        words[usize::from(style.size == paint::MIN_FONT)]
            .map(|w| w + style.chip + style.gap + 2 * pad + 6)
    };
    [
        (REGULAR, 8),
        (REGULAR, 5),
        (compact, 3),
        (least, 2),
        (least, 1),
    ]
    .into_iter()
    .map(|(style, pad)| (style, widths(style, pad)))
    .find(|(_, widths)| widths.iter().sum::<i32>() <= room)
    .unwrap_or_else(|| (least, widths(least, 0)))
}

impl Room {
    fn strip(&mut self, width: i32, y: i32, (style, widths): (Strip, [i32; 6])) {
        STRIP.set(style);
        let mut x = (width - widths.iter().sum::<i32>()) / 2;
        for (&id, size) in camera::CONTROLS.iter().zip(widths) {
            self.add(id, x, y, size, camera::BAND);
            x += size;
        }
    }
    fn next(&self, id: i32, reverse: bool, enabled: impl Fn(i32) -> bool) -> Option<i32> {
        let count = self.places.len();
        let start = self
            .places
            .iter()
            .position(|p| p.id == id)
            .unwrap_or(if reverse { 0 } else { count.saturating_sub(1) });
        (1..=count)
            .map(|i| self.places[(start + if reverse { count - i } else { i }) % count].id)
            .find(|&id| enabled(id))
    }
}

pub(super) fn tab(w: &Window, reverse: bool) {
    let id = unsafe { GetDlgCtrlID(GetFocus()) };
    let next = ORDER.with_borrow(|r| {
        r.next(id, reverse, |candidate| {
            let style = unsafe { GetWindowLongW(w.child(candidate), -16) } as u32;
            style & 0x10000 != 0
                && town::shown(w.0, candidate)
                && w.enabled(candidate)
                && (!STATE.get().reviewing || review_stop(candidate))
        })
    });
    if let Some(next) = next {
        w.focus(next);
    }
}
/// While a request is reviewed, the keyboard stays with it.
fn review_stop(id: i32) -> bool {
    matches!(id, HISTORY | CANCEL | ASK..=LAST_ASK)
}

fn town_control(id: i32) -> bool {
    matches!(id, SKY | FIRST..=LAST | BEFORE | AFTER) || camera::CONTROLS.contains(&id)
}
pub(super) fn town_focus(w: Handle) -> bool {
    let focus = unsafe { GetFocus() };
    focus != 0 && focus != w && town_control(unsafe { GetDlgCtrlID(focus) })
}
/// The pointer is on the town's tools, or over the band of sky they stand in: they show. Over
/// the rest of the town it stays clear.
pub(super) fn pointing() -> bool {
    let child = HOVER.get();
    let id = if child == 0 {
        0
    } else {
        unsafe { GetDlgCtrlID(child) }
    };
    (child != 0 && town_control(id) && (id != SKY || by_the_tools(child)))
        || LEAVING
            .get()
            .is_some_and(|then| then.elapsed() < Duration::from_millis(110))
}
fn by_the_tools(sky: Handle) -> bool {
    let Some((_, y)) = POINT.get() else {
        return false;
    };
    let mut r = Rect::default();
    if unsafe { GetClientRect(sky, &mut r) } == 0 {
        return false;
    }
    let dpi = unsafe { GetDpiForWindow(sky) }.max(96) as i32;
    in_tools_band(y, r.bottom, dpi)
}
/// The upper 110 px of the town, or its upper two fifths where it is low; in a strip, as far down
/// as the tools themselves stand, so the pointer finds them there too.
fn in_tools_band(y: i32, height: i32, dpi: i32) -> bool {
    let row = (TOOLS_TOP + camera::BAND) * dpi / 96;
    (0..(110 * dpi / 96).min(height * 2 / 5).max(row.min(height))).contains(&y)
}
pub(super) fn tools() -> bool {
    STATE.get().tools
}
pub(super) fn hot(child: Handle) -> bool {
    HOVER.get() == child
}
pub(super) fn hot_row(child: Handle, row: u32) -> bool {
    HOVER.get() == child && HOVER_ROW.get() == row as isize
}
pub(super) const LEAVE_TIMER: usize = 4;
pub(super) fn keyboard() {
    POINT.set(None);
}

/// The key that goes between the jobs and the message box.
pub(super) const BETWEEN: i32 = 128;

const ARROW: usize = 32512;
const HAND: usize = 32649;
const SIZE_ACROSS: usize = 32644;
const SIZE_DOWN: usize = 32645;

fn cursor(id: i32, ready: bool, hit: Option<scene::Hit>) -> usize {
    match id {
        SKY if ready && hit.is_some() => HAND,
        FIRST..=LAST if ready => HAND,
        BEFORE | AFTER => HAND,
        SEAM => SIZE_DOWN,
        EDGE => SIZE_ACROSS,
        _ if camera::CONTROLS.contains(&id) => HAND,
        _ if !town_control(id) && pressable(id) => HAND,
        _ => ARROW,
    }
}

/// Everything outside the town that a press acts on: the buttons and the lists' rows.
fn pressable(id: i32) -> bool {
    super::button(id) || super::list(id)
}

#[derive(Default, Clone, Copy)]
#[repr(C)]
pub(super) struct Point {
    x: i32,
    y: i32,
}

#[link(name = "user32")]
unsafe extern "system" {
    fn GetCursorPos(point: *mut Point) -> i32;
    pub(super) fn ScreenToClient(child: Handle, point: *mut Point) -> i32;
    fn WindowFromPoint(point: Point) -> Handle;
    fn LoadCursorW(instance: Handle, name: usize) -> Handle;
    fn SetCursor(cursor: Handle) -> Handle;
}

pub(super) fn leave_town() {
    let child = HOVER.get();
    if child != 0 && town_control(unsafe { GetDlgCtrlID(child) }) {
        HOVER.set(0);
        unsafe { InvalidateRect(child, std::ptr::null(), 0) };
    }
    LEAVING.set(None);
}

thread_local! {
    /// Where the keyboard was put when the message box, which had it, gave way to a card.
    static LENT: Cell<Option<i32>> = const { Cell::new(None) };
}
/// Whether the keyboard goes back to the message box, and what is still lent: it goes back
/// when the box shows again and the keyboard is still where it was put; once he has moved it,
/// it is his.
fn gives_back(lent: Option<i32>, focus: i32, draft_shown: bool) -> (Option<i32>, bool) {
    match lent {
        Some(to) if focus != to => (None, false),
        Some(_) if draft_shown => (None, true),
        lent => (lent, false),
    }
}
/// He moved the keyboard himself, by a key or a press: nothing is given back after that.
pub(super) fn took_keyboard() {
    LENT.set(None);
}
/// Where the pointer is on the screen.
pub(super) fn pointer_now() -> [i32; 2] {
    let mut point = Point::default();
    unsafe { GetCursorPos(&mut point) };
    [point.x, point.y]
}
/// Where the pointer is in a control, in the control's own pixels.
pub(super) fn pointer_in(child: Handle) -> Option<[i32; 2]> {
    let mut point = Point::default();
    unsafe {
        (GetCursorPos(&mut point) != 0 && ScreenToClient(child, &mut point) != 0)
            .then_some([point.x, point.y])
    }
}
/// The pointer as a hand: what is under it can be pressed.
pub(super) fn hand() {
    unsafe {
        SetCursor(LoadCursorW(0, HAND));
    }
}

pub(super) fn cursor_over(child: Handle) -> bool {
    let id = unsafe { GetDlgCtrlID(child) };
    let taken = pressable(id) && unsafe { IsWindowEnabled(child) } != 0;
    if !town_control(id) && !matches!(id, SEAM | EDGE) && !taken {
        return false;
    }
    let mut point = Point::default();
    unsafe {
        if GetCursorPos(&mut point) == 0 || ScreenToClient(child, &mut point) == 0 {
            return false;
        }
        if super::list(id) && row_at(child, point.x, point.y).is_none() {
            return false;
        }
        let hit = if id == SKY {
            scene::hit(child, point.x, point.y)
        } else {
            None
        };
        let shape = cursor(id, READY.get(), hit);
        SetCursor(LoadCursorW(0, shape));
    }
    true
}

/// The row under a point of a list, where a press there acts.
pub(super) fn row_at(child: Handle, x: i32, y: i32) -> Option<usize> {
    const LB_ITEMFROMPOINT: u32 = 0x1a9;
    let at = (x & 0xffff) | (y << 16);
    if unsafe { SendMessageW(child, LB_COUNT, 0, 0) } <= 0 {
        return None;
    }
    let hit = unsafe { SendMessageW(child, LB_ITEMFROMPOINT, 0, at as isize) };
    if hit >> 16 != 0 {
        return None;
    }
    let row = hit as usize & 0xffff;
    let mut r = Rect::default();
    unsafe {
        SendMessageW(child, LB_GETITEMRECT, row, &mut r as *mut Rect as isize);
    }
    rail::acts(child, row, y - r.top).then_some(row)
}

pub(super) fn town_pointer(app: &mut App) {
    let ready = app.town_ready();
    let changed = READY.replace(ready) != ready;
    if (!ready || POINT.get().is_some() || unsafe { GetFocus() } != app.window.child(SKY))
        && app.town.place.take().is_some()
        && let Err(reason) = app.names.description(SKY, "")
    {
        app.window.note(reason);
    }
    if !app.town.tools && !changed {
        return;
    }
    let point = POINT.get();
    let child = if point.is_some() {
        HOVER.get()
    } else {
        unsafe { GetFocus() }
    };
    let id = if child == 0 {
        0
    } else {
        unsafe { GetDlgCtrlID(child) }
    };
    let name = (FIRST..=LAST)
        .contains(&id)
        .then(|| app.town.lines[(id - FIRST) as usize].as_str());
    let picture = point
        .filter(|_| id == SKY)
        .and_then(|xy| scene::point(child, xy));
    let line = app
        .town
        .place
        .as_ref()
        .map(|place| place.line.as_str())
        .or(name);
    let new_line = scene::place_line(picture, line);
    if new_line {
        app.window.repaint(&[SKY]);
    }
    if (new_line || changed) && !moving() && HOVER.get() != 0 {
        let mut pointer = Point::default();
        if unsafe { GetCursorPos(&mut pointer) != 0 && WindowFromPoint(pointer) == HOVER.get() } {
            cursor_over(HOVER.get());
        }
    }
}

pub(super) fn pointer(w: Handle, msg: &Message) {
    let old = HOVER.get();
    if msg.kind == 0x2a3 && old != msg.hwnd {
        return;
    }
    let child = if msg.kind == 0x2a3 { 0 } else { msg.hwnd };
    if child != 0 {
        POINT.set(Some((msg.l as i16 as i32, (msg.l >> 16) as i16 as i32)));
    }
    let row = if child != 0 && super::list(unsafe { GetDlgCtrlID(child) }) {
        row_at(child, msg.l as i16 as i32, (msg.l >> 16) as i16 as i32)
            .map_or(-1, |row| row as isize)
    } else {
        -1
    };
    if HOVER_ROW.replace(row) == row && old == child {
        return;
    }
    if child == 0 && old != 0 && town_control(unsafe { GetDlgCtrlID(old) }) {
        LEAVING.set(Some(Instant::now()));
        unsafe {
            SetTimer(w, LEAVE_TIMER, 115, 0);
        }
    } else {
        LEAVING.set(None);
    }
    HOVER.set(child);
    unsafe {
        if child != 0 {
            TrackMouseEvent(&mut Track {
                size: size_of::<Track>() as u32,
                flags: 2,
                child,
                time: 0,
            });
        }
        for target in [old, child] {
            // The words he reads and writes look the same under the pointer.
            if target != 0 && !matches!(GetDlgCtrlID(target), HISTORY | DRAFT | DIFF) {
                InvalidateRect(target, std::ptr::null(), 0);
            }
        }
    }
}
#[repr(C)]
struct Track {
    size: u32,
    flags: u32,
    child: Handle,
    time: u32,
}
#[link(name = "user32")]
unsafe extern "system" {
    fn GetDlgCtrlID(w: Handle) -> i32;
    fn TrackMouseEvent(event: *mut Track) -> i32;
}

/// The controls a room of this size lays out for a state, with nothing measured.
#[cfg(test)]
pub(super) fn laid_out(width: i32, height: i32, state: State) -> Vec<i32> {
    Room::fit(width, height, 260, &state, &Measures::default())
        .places
        .iter()
        .map(|p| p.id)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const TALK: State = State {
        tools: false,
        named: false,
        people: 3,
        paging: false,
        signs: 3,
        gauges: 2,
        own_gauge: None,
        home: false,
        pane: Pane::Talk,
        panel: None,
        files: 2,
        picks: [false, false, true, true, true],
        pop: None,
        pop_shown: 1000,
        note: false,
        retry: false,
        lines: 1,
        pictures: 0,
        later: false,
        viewing: false,
        reviewing: false,
        ask: 0,
        question: None,
        card_shown: 1000,
        closing: 0,
        lists: [1, 2, 3],
        plan: None,
        gate: None,
        first: false,
    };
    const PANEL: State = State {
        panel: Some(Tab::Changes),
        ..TALK
    };
    const HOMEWARD: State = State {
        home: true,
        picks: [true; 5],
        ..TALK
    };
    const ASKS: State = State { ask: 3, ..TALK };
    const QUESTIONS: State = State {
        question: Some(Asking {
            choices: 3,
            own: true,
            several: false,
        }),
        ..TALK
    };

    /// The room as the window lays it out: the town at the rule's height, less where the work
    /// under it needs the space.
    fn measured(width: i32, height: i32, s: State, m: Measures) -> Room {
        let m = Measures {
            panel: seam::panel(width),
            ..m
        };
        let town = Room::town(
            seam::rule(height, seam::Over::of(s.home, s.first)),
            width,
            height,
            &s,
            &m,
        );
        Room::fit(width, height, town, &s, &m)
    }
    fn fit(width: i32, height: i32, state: State) -> Room {
        measured(width, height, state, Measures::default())
    }
    /// The room with a town he made 260 high: its names have room over their heads.
    fn tall_town(width: i32, height: i32, state: State) -> Room {
        let m = Measures {
            panel: seam::panel(width),
            ..Measures::default()
        };
        Room::fit(width, height, 260, &state, &m)
    }

    impl Room {
        fn place(&self, id: i32) -> Place {
            self.find(id)
                .unwrap_or_else(|| panic!("{id} is not laid out"))
        }
        fn has(&self, id: i32) -> bool {
            self.find(id).is_some()
        }
        fn box_of(&self, part: Part) -> [i32; 4] {
            self.parts.iter().find(|(p, _)| *p == part).unwrap().1
        }
    }
    fn area(p: Place) -> [i32; 4] {
        [p.x, p.y, p.width, p.height]
    }
    fn right(p: Place) -> i32 {
        p.x + p.width
    }
    fn foot(p: Place) -> i32 {
        p.y + p.height
    }
    fn apart(a: &Place, b: &Place) -> bool {
        a.x + a.width <= b.x
            || b.x + b.width <= a.x
            || a.y + a.height <= b.y
            || b.y + b.height <= a.y
    }
    /// The controls that stand over another by design: what is over the town, the seam's strip
    /// and the panel's edge over the lines they move, and a picker's list over everything.
    fn lies_over(id: i32) -> bool {
        id == SKY
            || matches!(id, SEAM | EDGE | POP | POP_FIND | POP_LIST | PLAN_CARD)
            || follows_picture(id)
    }
    /// What a control shows of itself: home's lists reach past their rows by the room for a
    /// scroll bar, and the conversation's words end long before its edge, beside the creature.
    fn shown(p: &Place) -> Place {
        let width = match p.id {
            HISTORY => p.width.min(SIDE + paint::MEASURE),
            id if (HOME..HOME + 3).contains(&id) => p.width - HOME_BAR,
            _ => p.width,
        };
        Place { width, ..*p }
    }
    fn keeps_apart(room: &Room, width: i32, height: i32, what: &str) {
        for (i, a) in room.places.iter().enumerate() {
            let a = &shown(a);
            assert!(
                a.x >= 0 && a.y >= 0 && a.width > 0 && a.height > 0,
                "{what}: {a:?}"
            );
            assert!(
                a.x + a.width <= width && a.y + a.height <= height || a.id == SEAM,
                "{what}: {a:?}"
            );
            for b in room.places[..i].iter().filter(|_| !lies_over(a.id)) {
                assert!(
                    lies_over(b.id) || apart(a, &shown(b)),
                    "{what}: {a:?} and {b:?}"
                );
            }
        }
    }

    #[test]
    fn the_room_stands_where_the_drawings_put_it() {
        let work = fit(1280, 750, PANEL);
        assert_eq!(area(work.place(SKY)), [0, 0, 1280, 100]);
        assert_eq!(area(work.place(NEW)), [183, 111, 44, 26]);
        assert_eq!(work.box_of(Part::Well(SEARCH)), [12, 111, 163, 26]);
        assert_eq!(work.place(HISTORY).x, 236);
        assert_eq!(work.box_of(Part::Panel), [812, 100, 468, 650]);
        assert_eq!(work.box_of(Part::Composer), [256, 660, 536, 76]);
        let talk = fit(1280, 750, TALK);
        assert_eq!(talk.box_of(Part::Composer), [256, 660, 1004, 76]);
        assert_eq!(area(talk.place(SEND)), [1223, 703, 30, 26]);
        // The large creature stands on the message box, 44 in from the window's edge.
        assert_eq!(area(talk.place(FIGURE)), [1076, 537, 160, 120]);
        assert_eq!(right(talk.place(CHANGES)), 1260);
        let ask = fit(1280, 750, ASKS);
        let card = ask.box_of(Part::Card);
        assert_eq!([card[0], card[2], card[1] + card[3]], [256, 640, 648]);
        let home = fit(1280, 750, HOMEWARD);
        assert_eq!(home.box_of(Part::Composer), [220, 392, 840, 76]);
        for (i, x) in [(0, 40), (1, 449), (2, 858)] {
            let head = home.place(HOME_HEAD + i);
            assert_eq!([head.x, head.width], [x, 381]);
        }
        for (room, gauge) in [(&work, 1130), (&home, 1130)] {
            assert_eq!(right(room.place(GAUGE + 1)), gauge);
            assert_eq!(foot(room.place(GAUGE)), frame::BAR);
        }
        let narrow = fit(660, 900, TALK);
        assert_eq!(narrow.place(PANE_JOBS).x, 14);
        assert_eq!(narrow.place(HISTORY).y, narrow.place(SKY).height + 45);
    }

    #[test]
    fn the_town_reaches_both_edges_and_the_top_at_every_size() {
        for (width, height) in [
            (400, 420),
            (660, 900),
            (899, 600),
            (1280, 750),
            (3440, 1440),
        ] {
            for state in [TALK, PANEL, HOMEWARD, ASKS] {
                let room = fit(width, height, state);
                let sky = room.place(SKY);
                assert_eq!([sky.x, sky.y, sky.width], [0, 0, width]);
                // The seam's line is the first of the work under it, and its grip reaches over it.
                assert!(
                    room.parts
                        .contains(&(Part::Rule, [0, sky.height, width, 1]))
                );
                let seam = room.place(SEAM);
                assert!(seam.y < sky.height && foot(seam) > sky.height);
            }
        }
    }

    #[test]
    fn a_low_window_lets_the_town_give_way_to_the_card_and_never_the_words_he_answers() {
        for (width, height) in [(400, 420), (660, 480), (1000, 480), (1280, 520)] {
            for state in [ASKS, QUESTIONS] {
                let m = Measures {
                    stacked: width < 600 && state.ask > 0,
                    ..Measures::default()
                };
                let (quiet, room) = (fit(width, height, TALK), measured(width, height, state, m));
                assert!(room.place(SKY).height <= quiet.place(SKY).height);
                assert!(room.place(SKY).height >= 96);
                // The words he answers a question in are written in the message box now, so
                // that is what never gives way to its card (it was the card's own field).
                let last = if state.ask > 0 { ASK + 2 } else { DRAFT };
                assert!(room.has(last), "{width} by {height}");
                assert!(state.ask > 0 || room.has(ANSWERS), "{width} by {height}");
                keeps_apart(&room, width, height, "low");
            }
        }
        // With room for both, nothing gives way.
        assert_eq!(fit(1280, 750, ASKS).place(SKY).height, seam::STRIP);
    }

    #[test]
    fn an_open_job_has_two_thirds_of_the_opening_window_and_three_quarters_of_a_maximised_one() {
        // From under the job's head row to the top of the message box, with no card showing: at
        // the size the window opens in, and maximised on his screen.
        for (width, height, share) in [(1280, 750, 66), (1920, 1032, 76)] {
            for state in [TALK, PANEL] {
                let room = fit(width, height, state);
                let top = room.place(SKY).height + HEAD_ROW;
                let space = room.box_of(Part::Composer)[1] - top;
                assert!(space * 100 >= share * height, "{space} of {height}");
                // The conversation itself reaches from the one to the other.
                let talk = room.place(HISTORY);
                assert_eq!(talk.y, top + 1);
                assert_eq!(foot(talk) + 12, room.box_of(Part::Composer)[1]);
            }
        }
        // On his screen, at twice the density, a maximised window's strip steps up to hold its
        // creatures at three screen pixels to one of theirs: the conversation keeps 73 in the
        // hundred there, and the opening window its strip of 100 and its 66.
        seam::at_density(192);
        for (width, height, strip, share) in [(1280, 750, seam::STRIP, 66), (1920, 1032, 132, 73)] {
            for state in [TALK, PANEL] {
                let room = fit(width, height, state);
                assert_eq!(room.place(SKY).height, strip);
                assert!(strip * 100 <= 14 * height);
                let space = room.box_of(Part::Composer)[1] - strip - HEAD_ROW;
                assert!(space * 100 >= share * height, "{space} of {height}");
            }
        }
        seam::at_density(96);
    }

    #[test]
    fn the_tools_row_wakes_over_the_towns_upper_band_only() {
        // A tall town: its uppermost 110 px; at twice the density, 220.
        assert!(in_tools_band(0, 372, 96) && in_tools_band(109, 372, 96));
        assert!(!in_tools_band(110, 372, 96) && !in_tools_band(300, 372, 96));
        assert!(in_tools_band(219, 744, 192) && !in_tools_band(220, 744, 192));
        // A low one: its upper two fifths.
        assert!(in_tools_band(79, 200, 96) && !in_tools_band(80, 200, 96));
        assert!(!in_tools_band(-1, 200, 96));
        // The whole strip lies inside the band that wakes it.
        const { assert!(TOOLS_TOP + camera::BAND <= 200 * 2 / 5) };
        // A job's strip of town: as far down as the tools stand, at every density, so the pointer
        // reaches them under the title bar; and they stand inside the strip, the place line too.
        let strip = seam::STRIP;
        assert!(in_tools_band(65, strip, 96) && !in_tools_band(66, strip, 96));
        assert!(in_tools_band(131, 2 * strip, 192) && !in_tools_band(132, 2 * strip, 192));
        const { assert!(PLACE_TOP + PLATE <= seam::STRIP && frame::BAR < TOOLS_TOP) };
        // Never past the town's own foot.
        assert!(!in_tools_band(50, 50, 96) && in_tools_band(49, 50, 96));
    }

    #[test]
    fn the_whole_request_replaces_the_conversation_between_the_rail_and_the_panel() {
        for state in [ASKS, State { ask: 3, ..PANEL }] {
            let talk = fit(1440, 900, state);
            let read = fit(
                1440,
                900,
                State {
                    reviewing: true,
                    ..state
                },
            );
            assert_eq!(read.place(LIST).x, talk.place(LIST).x);
            assert_eq!(read.place(LIST).width, talk.place(LIST).width);
            assert_eq!(read.place(HISTORY).x, talk.place(HISTORY).x);
            for id in [DRAFT, SEND, PICK + 2, REVIEW, HEAD, FIGURE] {
                assert!(!read.has(id), "{id}");
            }
            // The same choices stand under it, in the same order.
            for i in 0..3 {
                assert_eq!(read.place(ASK + i).width, talk.place(ASK + i).width);
                assert!(read.place(ASK + i).y > foot(read.place(HISTORY)));
            }
            assert!(right(read.place(CANCEL)) <= right(read.place(HISTORY)));
            assert!(foot(read.place(CANCEL)) < read.place(HISTORY).y);
        }
    }

    #[test]
    fn pickers_get_their_measured_width_and_give_way_the_longest_first() {
        let words = [120, 70, 190, 64, 140];
        let m = Measures {
            picks: words,
            ..Measures::default()
        };
        let wide = measured(1280, 750, HOMEWARD, m);
        for (i, &word) in words.iter().enumerate() {
            assert_eq!(wide.place(PICK + i as i32).width, word);
        }
        let mut last = 0;
        for width in 400..NARROW {
            let room = measured(width, 750, HOMEWARD, m);
            let send = room.place(SEND);
            let now: Vec<i32> = (0..5).map(|i| room.place(PICK + i).width).collect();
            for i in 1..5 {
                let (a, b) = (room.place(PICK + i - 1), room.place(PICK + i));
                assert_eq!(right(a) + 4, b.x);
            }
            assert!(right(room.place(PICK + 4)) <= send.x);
            let longest = *now.iter().max().unwrap();
            for (&now, word) in now.iter().zip(words) {
                assert!(
                    now <= word && (now == word || now >= longest - 1),
                    "{now} of {word}"
                );
            }
            let total = now.iter().sum::<i32>();
            assert!(total >= last);
            last = total;
        }
    }

    #[test]
    fn a_narrow_window_shows_one_pane_under_the_switch_row() {
        for width in [400, 660, NARROW - 1] {
            for (pane, id) in [
                (Pane::Jobs, LIST),
                (Pane::Talk, HISTORY),
                (Pane::Side, DIFF),
            ] {
                for panel in [None, Some(Tab::Changes)] {
                    let room = fit(
                        width,
                        900,
                        State {
                            pane,
                            panel,
                            ..TALK
                        },
                    );
                    let sky = room.place(SKY);
                    assert_eq!(sky.width, width);
                    for other in [PANE_JOBS, PANE_TALK, PANE_SIDE] {
                        assert_eq!(room.place(other).y, sky.height + 7);
                    }
                    assert!(room.place(id).y >= sky.height + SWITCH_ROW);
                    for other in [LIST, HISTORY, DIFF]
                        .into_iter()
                        .filter(|&other| other != id)
                    {
                        assert!(!room.has(other), "{other} beside {id} at {width}");
                    }
                    assert!(!room.has(EDGE) && !room.has(HEAD));
                }
            }
            // At home there is no job, so nothing to read beside it.
            let home = fit(width, 900, HOMEWARD);
            assert!(home.has(PANE_JOBS) && home.has(PANE_TALK) && !home.has(PANE_SIDE));
        }
        let wide = fit(NARROW, 900, TALK);
        assert!(wide.has(LIST) && wide.has(HISTORY) && !wide.has(PANE_TALK));
    }

    #[test]
    fn three_columns_stand_where_each_keeps_its_least_width_and_the_rail_folds_first() {
        for width in NARROW..2600 {
            let (shut, open) = (fit(width, 750, TALK), fit(width, 750, PANEL));
            assert_eq!(shut.place(HEAD).x, RAIL);
            let rail = if width < WIDE { FOLDED } else { RAIL };
            assert_eq!(open.place(HEAD).x, rail, "{width}");
            if width < ROOMY {
                assert_eq!(shut.place(HISTORY).x, RAIL);
                assert_eq!(open.place(HISTORY).x, rail, "{width}");
            }
            assert_eq!(open.has(SEARCH), width >= WIDE);
            assert!(open.has(LIST) && open.has(NEW));
            let [left, _, panel, _] = open.box_of(Part::Panel);
            assert_eq!(left + panel, width);
            assert!(panel >= 360 && panel <= (width * 45 / 100).max(360));
            assert!(
                left - rail >= 440,
                "{} for the words at {width}",
                left - rail
            );
            // Its edge is on the line between them.
            let edge = open.place(EDGE);
            assert!(edge.x < left && right(edge) > left);
        }
    }

    #[test]
    fn the_side_panel_leaves_the_conversation_and_the_town_where_they_were() {
        for width in WIDE..2600 {
            let (shut, open) = (fit(width, 750, TALK), fit(width, 750, PANEL));
            assert_eq!(shut.place(SKY), open.place(SKY));
            assert_eq!(shut.place(LIST), open.place(LIST));
            let (before, after) = (shut.place(HISTORY), open.place(HISTORY));
            assert_eq!([before.y, foot(before)], [after.y, foot(after)]);
            // A roomy window sets the conversation in the middle of what is left.
            if width < ROOMY {
                assert_eq!(before.x, after.x);
                assert_eq!(shut.place(DRAFT).x, open.place(DRAFT).x);
            }
        }
        // Both tabs share one body, and neither moves the tabs themselves.
        let log = fit(
            1280,
            750,
            State {
                panel: Some(Tab::Log),
                ..TALK
            },
        );
        let changes = fit(1280, 750, PANEL);
        for id in [TAB_CHANGES, TAB_LOG, PANEL_SHUT] {
            assert_eq!(log.place(id), changes.place(id));
        }
        assert!(log.has(LOG) && !log.has(FILES) && !log.has(DIFF));
        assert!(changes.has(FILES) && changes.has(DIFF) && !changes.has(LOG));
        assert!(!fit(1280, 750, State { files: 0, ..PANEL }).has(FILES));
    }

    #[test]
    fn label_centres_stay_on_device_pixels_above_their_own_heads() {
        let room = tall_town(
            660,
            760,
            State {
                tools: true,
                ..TALK
            },
        );
        for dpi in [96, 120, 144, 192] {
            let heads = [(160, 182), (476, 176), (58, 165)]
                .map(|(x, y)| (x * dpi / 96 + 1, y * dpi / 96 + 1));
            let names = room.name_places(dpi, heads.map(Some));
            for (name, (x, y)) in names.iter().zip(heads) {
                assert!(name.width > 0);
                assert_eq!(name.x + name.width / 2, x);
                assert_eq!(foot(*name) + 1, y);
            }
        }
        // Two who stand together: the second name steps up over the first.
        let names = room.name_places(144, [Some((530, 242)), None, Some((522, 246))]);
        let [first, away, last] = [names[0], names[1], names[2]];
        assert_eq!(away.width, 0);
        assert_eq!(first.x + first.width / 2, 530);
        assert_eq!(last.x + last.width / 2, 522);
        assert!(foot(last) <= first.y);
        // One whose head is off the town has no name over the window's edge.
        let names = room.name_places(96, [Some((-3, 180)), Some((700, 180)), Some((300, 180))]);
        assert_eq!([names[0].width, names[1].width], [0, 0]);
        assert!(names[2].width > 0);
    }

    #[test]
    fn the_strip_and_name_buttons_follow_the_projected_creatures() {
        let state = State {
            tools: true,
            ..TALK
        };
        let room = tall_town(660, 760, state);
        let heads = [(70, 144), (310, 181), (480, 135)];
        let names = room.name_places(96, heads.map(Some));
        for (name, (mid, top)) in names.iter().zip(heads) {
            assert_eq!(name.x + name.width / 2, mid);
            assert_eq!(foot(*name) + 1, top);
        }
        // A name with no room under the tools' line goes rather than cover them.
        let high = room.name_places(96, [Some((330, PLACE_TOP + 10)), None, None]);
        assert_eq!(high[0].width, 0);
        // So in a job's strip of town, where every head stands that high, no name covers them:
        // the tools stand in the same places there.
        let strip = fit(660, 760, state);
        for (mid, top) in [(70, 36), (310, 44), (480, 60)] {
            assert_eq!(
                strip.name_places(96, [Some((mid, top)), None, None])[0].width,
                0
            );
        }
        for &id in camera::CONTROLS {
            assert_eq!(strip.place(id), room.place(id));
        }
        for pair in camera::CONTROLS.windows(2) {
            let (a, b) = (room.place(pair[0]), room.place(pair[1]));
            assert!(a.y == b.y && right(a) <= b.x);
            assert_eq!(room.next(a.id, false, |_| true), Some(b.id));
        }
        let [first, last] = [camera::CONTROLS[0], camera::CONTROLS[5]].map(|id| room.place(id));
        assert!((first.x - (660 - right(last))).abs() <= 1);
    }

    #[test]
    fn the_card_opens_from_the_message_box_and_brings_its_answers_once_whole() {
        for state in [ASKS, QUESTIONS] {
            for width in [600, 1000, 1920] {
                let at = |shown| {
                    let card_shown = shown;
                    fit(
                        width,
                        750,
                        State {
                            card_shown,
                            ..state
                        },
                    )
                };
                let (open, half, shut) = (at(1000), at(500), at(0));
                let quiet = fit(width, 750, TALK);
                let first = if state.ask > 0 { ASK } else { ANSWERS };
                let [_, _, _, whole] = open.box_of(Part::Card);
                let [_, _, _, part] = half.box_of(Part::Card);
                assert_eq!(part, whole / 2);
                assert!(open.has(first) && !half.has(first) && !shut.has(first));
                assert!(!shut.parts.iter().any(|(part, _)| *part == Part::Card));
                // Its foot holds still over the message box while its top rises, and the words
                // above end where it begins.
                let base = |room: &Room| {
                    let [_, y, _, height] = room.box_of(Part::Card);
                    y + height
                };
                assert_eq!(base(&half), base(&open));
                assert_eq!(base(&open) + 12, open.box_of(Part::Composer)[1]);
                let end = |room: &Room| foot(room.place(HISTORY));
                assert!(end(&open) < end(&half) && end(&half) < end(&quiet));
                assert_eq!(end(&shut), end(&quiet));
                assert_eq!(open.place(HISTORY).y, quiet.place(HISTORY).y);
                assert_eq!(open.places, at(1500).places);
            }
        }
    }

    #[test]
    fn a_card_that_was_answered_closes_from_the_height_it_had() {
        let closing = |card_shown| {
            fit(
                1280,
                750,
                State {
                    card_shown,
                    closing: 140,
                    ..TALK
                },
            )
        };
        assert_eq!(closing(1000).box_of(Part::Card)[3], 140);
        assert_eq!(closing(250).box_of(Part::Card)[3], 35);
        assert!((ASK..=LAST_ASK).all(|id| !closing(1000).has(id)));
        assert_eq!(closing(0), fit(1280, 750, TALK));
    }

    #[test]
    fn the_request_card_stands_in_the_conversation_and_moves_nothing_else() {
        for width in [660, NARROW - 1, NARROW, 1280, 1920, 2560] {
            for panel in [None, Some(Tab::Changes)] {
                let quiet = fit(width, 1000, State { panel, ..TALK });
                let room = fit(width, 1000, State { panel, ..ASKS });
                let [x, y, wide, tall] = room.box_of(Part::Card);
                let [left, top, across, _] = room.box_of(Part::Composer);
                assert_eq!([x, y + tall + 12], [left, top]);
                assert_eq!(wide, across.min(paint::MEASURE));
                for id in [SKY, LIST, NEW, DRAFT, SEND, HEAD, FIGURE, PICK + 2] {
                    assert_eq!(room.find(id), quiet.find(id), "{id} at {width}");
                }
                assert!(foot(room.place(HISTORY)) <= y);
                let words = room.place(REVIEW);
                assert!(words.x > x && words.y > y && right(words) < x + wide);
                for i in 0..3 {
                    let key = room.place(ASK + i);
                    assert_eq!([key.y, key.height], [room.place(ASK).y, BUTTON + 4]);
                    assert!(key.y >= foot(words) && foot(key) < y + tall);
                    assert!(key.x >= x && right(key) <= x + wide);
                }
            }
        }
    }

    #[test]
    fn a_requests_choices_keep_their_own_widths_or_each_take_a_row() {
        let answers = [90, 200, 64, 150, 70, 80];
        for count in 1..=6 {
            let state = State { ask: count, ..TALK };
            let beside = Measures {
                answers,
                ..Measures::default()
            };
            let room = measured(1280, 1000, state, beside);
            let card = room.box_of(Part::Card);
            let mut at = card[0] + 1 + CARD_PAD;
            for i in 0..count {
                let key = room.place(ASK + i);
                // Two more each side than the box, so the focus brackets show.
                assert_eq!([key.x + 2, key.width - 4], [at, answers[i as usize]]);
                at += answers[i as usize] + 8;
            }
            assert!(!room.has(ASK + count) || count == 6);
            let stacked = measured(
                1280,
                1000,
                state,
                Measures {
                    stacked: true,
                    ..beside
                },
            );
            let [x, y, wide, tall] = stacked.box_of(Part::Card);
            let rows: Vec<Place> = (0..count).map(|i| stacked.place(ASK + i)).collect();
            for pair in rows.windows(2) {
                assert_eq!(pair[1].y - pair[0].y, BUTTON + cards::ROW_GAP);
                assert!(foot(pair[0]) <= pair[1].y + 4);
            }
            for row in &rows {
                assert_eq!(
                    [row.x + 2, right(*row) - 2],
                    [x + 1 + CARD_PAD, x + wide - 1 - CARD_PAD]
                );
                assert!(foot(*row) <= y + tall);
            }
            assert!(rows[0].y >= foot(stacked.place(REVIEW)));
        }
    }

    #[test]
    fn the_card_grows_a_line_per_code_line_up_to_six_and_keeps_its_row_below() {
        let mut last = None;
        for code_lines in [1, 2, 6, 9] {
            let room = measured(
                1280,
                1000,
                ASKS,
                Measures {
                    code_lines,
                    ..Measures::default()
                },
            );
            let [_, y, _, tall] = room.box_of(Part::Card);
            let shown = code_lines.min(MAX_CODE_LINES);
            assert_eq!(tall, 78 + BUTTON + shown * CODE_LINE);
            let row = room.place(ASK).y;
            assert_eq!(*last.get_or_insert(row), row, "the choices hold still");
            assert!(foot(room.place(REVIEW)) <= row && row < y + tall);
        }
    }

    #[test]
    fn a_request_shows_what_it_asks_in_every_window_and_takes_the_message_boxs_place_if_it_must() {
        let least = 38 + 14 + CODE_LINE - 3;
        for width in [420, 750, 1100, 1600] {
            for height in (440..=1000).step_by(20) {
                for ask in 1..=6 {
                    let what = format!("{ask} choices in {width} by {height}");
                    let stacked = Measures {
                        stacked: true,
                        code_lines: 6,
                        ..Measures::default()
                    };
                    let room = measured(width, height, State { ask, ..TALK }, stacked);
                    let [_, y, _, high] = room.box_of(Part::Card);
                    assert!(room.place(REVIEW).height >= least, "{what}");
                    // Three rows of it now, in every one of these windows.
                    assert!(box_rows(&room, 0) >= 3, "{what}");
                    assert!(foot(room.place(REVIEW)) <= room.place(ASK).y, "{what}");
                    assert!(foot(room.place(ASK + ask - 1)) < y + high, "{what}");
                    assert!(
                        y + high < height && foot(room.place(HISTORY)) <= y,
                        "{what}"
                    );
                    if room.has(DRAFT) {
                        assert!(y + high < room.box_of(Part::Composer)[1], "{what}");
                    } else {
                        assert!(height < 700, "{what} has room for the message box");
                    }
                }
            }
        }
    }

    #[test]
    fn attached_pictures_stand_in_the_message_box_over_his_words_and_the_conversation_gives_way() {
        for [width, height] in [[1280, 750], [960, 600], [550, 458], [1920, 1032]] {
            for home in [false, true] {
                let state = |pictures| State {
                    pictures,
                    ..if home { HOMEWARD } else { TALK }
                };
                let none = fit(width, height, state(0));
                assert!(!none.has(PICTURES), "{width} by {height}");
                for count in [1, 8] {
                    let what = format!("{count} in {width} by {height}, home {home}");
                    let room = fit(width, height, state(count));
                    let [x, y, wide, tall] = room.box_of(Part::Composer);
                    let strip = room.place(PICTURES);
                    let words = room.place(DRAFT);
                    // Inside the box, over his words, and the row under them as it was.
                    assert!(strip.x > x && right(strip) < x + wide, "{what}");
                    assert!(strip.y > y && foot(strip) <= words.y, "{what}");
                    assert!(foot(words) < y + tall, "{what}");
                    assert_eq!(words.height, none.place(DRAFT).height, "{what}");
                    // The box is higher by the row of pictures, whatever their number.
                    assert_eq!(tall, none.box_of(Part::Composer)[3] + ATTACHED, "{what}");
                    assert_eq!(strip.height, ATTACHED - 8, "{what}");
                    // Eight squares fit the row at this width.
                    let squares = pictures::squares(8, strip.width, strip.height, 6);
                    assert!(
                        squares
                            .last()
                            .is_some_and(|last| last[0] + last[2] <= strip.width),
                        "{what}"
                    );
                    if !home {
                        // The conversation gives way, never the box: its foot rises by the row.
                        let [before, after] = [&none, &room].map(|room| foot(room.place(HISTORY)));
                        assert_eq!(after, before - ATTACHED, "{what}");
                        assert_eq!(
                            y + tall,
                            none.box_of(Part::Composer)[1] + none.box_of(Part::Composer)[3]
                        );
                    }
                }
                // The press that adds one stands before Send in the box's row, always.
                let (add, send) = (none.place(ADD), none.place(SEND));
                assert_eq!([add.y, add.height], [send.y, send.height]);
                assert!(right(add) <= send.x && add.x > none.box_of(Part::Composer)[0]);
                assert!(
                    none.places
                        .iter()
                        .filter(|p| (PICK..=LAST_PICK).contains(&p.id))
                        .all(|pick| right(*pick) <= add.x)
                );
            }
        }
    }

    #[test]
    fn while_the_job_works_the_other_way_to_send_stands_beside_send_in_the_boxs_row() {
        for [width, height] in [
            [1280, 750],
            [960, 600],
            [550, 458],
            [420, 465],
            [1920, 1032],
        ] {
            for pictures in [0, 3] {
                let state = |later| State {
                    later,
                    pictures,
                    ..TALK
                };
                let what = format!("{width} by {height}, {pictures} pictures");
                let one = fit(width, height, state(false));
                let two = fit(width, height, state(true));
                // With one way to send it is not there, and the row is as it always was.
                assert!(!one.has(LATER), "{what}");
                let [x, _, wide, _] = two.box_of(Part::Composer);
                let (add, other, send) = (two.place(ADD), two.place(LATER), two.place(SEND));
                // Send stays where it is; the other way has the place before it, of Send's own
                // size and on its line; and the press that adds a picture steps aside.
                assert_eq!(send, one.place(SEND), "{what}");
                assert_eq!(
                    [other.y, other.width, other.height],
                    [send.y, send.width, send.height],
                    "{what}"
                );
                assert_eq!([add.y, add.height], [send.y, send.height], "{what}");
                assert!(right(add) <= other.x && right(other) <= send.x, "{what}");
                assert_eq!(send.x - right(other), other.x - right(add), "{what}");
                assert!(add.x > x && right(send) < x + wide, "{what}");
                // The pickers give way to it, and none stands under it.
                let picks: Vec<Place> = (two.places.iter())
                    .filter(|p| (PICK..=LAST_PICK).contains(&p.id))
                    .copied()
                    .collect();
                assert!(picks.iter().all(|pick| right(*pick) <= add.x), "{what}");
                assert!(!picks.is_empty(), "{what}");
                // Nothing else moves: his words, the conversation, the box itself.
                for id in [DRAFT, HISTORY] {
                    assert_eq!(two.place(id), one.place(id), "{what}");
                }
                assert_eq!(
                    two.box_of(Part::Composer),
                    one.box_of(Part::Composer),
                    "{what}"
                );
            }
        }
        // The keyboard goes from the press that adds a picture to the other way, and then to
        // Send; and back the same way.
        let two = fit(
            1280,
            640,
            State {
                later: true,
                ..TALK
            },
        );
        assert_eq!(two.next(PICK + 4, false, |_| true), Some(ADD));
        assert_eq!(two.next(ADD, false, |_| true), Some(LATER));
        assert_eq!(two.next(LATER, false, |_| true), Some(SEND));
        assert_eq!(two.next(SEND, true, |_| true), Some(LATER));
        // At home there is one way to send.
        assert!(fit(1280, 750, HOMEWARD).has(SEND) && !fit(1280, 750, HOMEWARD).has(LATER));
    }

    #[test]
    fn the_keyboard_goes_back_to_the_message_box_when_it_returns_unless_he_moved_it() {
        // The box gave way to a card and the keyboard was put in the conversation.
        let lent = Some(HISTORY);
        // While the box is away nothing changes.
        assert_eq!(gives_back(lent, HISTORY, false), (lent, false));
        // The window is made large again and the box is back: so is the keyboard.
        assert_eq!(gives_back(lent, HISTORY, true), (None, true));
        // He moved it himself meanwhile, to the jobs: it is his, also once the box is back.
        assert_eq!(gives_back(lent, LIST, false), (None, false));
        assert_eq!(gives_back(None, LIST, true), (None, false));
        // Nothing was lent: a keyboard in the conversation by his own choice stays there.
        assert_eq!(gives_back(None, HISTORY, true), (None, false));
    }

    #[test]
    fn a_question_takes_a_row_a_choice_and_his_own_words_go_in_the_message_box() {
        // Restated when the card lost its second field: an answer in his own words is written
        // in the message box, which stands under the card and says so.
        let ask = |choices, own, several| {
            let question = Some(Asking {
                choices,
                own,
                several,
            });
            fit(1280, 1000, State { question, ..TALK })
        };
        let full = ask(3, true, false);
        let answers = full.place(ANSWERS);
        assert_eq!(answers.height, 3 * Measures::default().choice + 1);
        assert!(foot(full.place(QUESTION)) <= answers.y);
        // One choice of a few is given by its own press: no field, no button, no empty row,
        // whether or not his own words may answer it. One box takes words, and it is there.
        let plain = ask(3, false, false);
        assert!(!full.has(REPLY) && !plain.has(REPLY));
        assert_eq!(full.box_of(Part::Card), plain.box_of(Part::Card));
        let [_, top, _, high] = full.box_of(Part::Card);
        let on_card = |p: &&Place| p.y >= top && foot(**p) <= top + high;
        assert!(!full.places.iter().filter(on_card).any(|p| field(p.id)));
        assert!(top + high < full.place(DRAFT).y);
        // Where several may be picked, Answer sends them from under the choices.
        let several = ask(3, false, true);
        let send = several.place(REPLY);
        assert!(foot(several.place(ANSWERS)) <= send.y);
        assert!(right(send) < 256 + paint::MEASURE);
        assert_eq!(
            several.box_of(Part::Card)[3] - plain.box_of(Part::Card)[3],
            8 + BUTTON
        );
        assert!(!ask(0, true, false).has(ANSWERS));
    }

    /// The rows the box of what is asked has room for in a laid-out request.
    fn box_rows(room: &Room, reason_lines: i32) -> i32 {
        let reason = if reason_lines > 0 {
            cards::REASON_GAP - 3 + cards::REASON_LINE * reason_lines
        } else {
            0
        };
        (room.place(REVIEW).height - 59 - reason) / CODE_LINE
    }

    #[test]
    fn a_request_keeps_every_answer_and_three_lines_of_what_it_asks_at_every_size() {
        // The sizes he works at, in points, down to the smallest Windows lets him make; a card
        // like the real one, with answers that wrap to two and three lines.
        let sizes = [
            [1280, 750],
            [960, 600],
            [550, 458],
            [1920, 1032],
            [420, 458],
            [NARROW, 458],
        ];
        for [width, height] in sizes {
            for ask in 1..=6 {
                for code_lines in [1, 2, 3, 4, 7, 30] {
                    for reason_lines in [0, 2] {
                        let m = Measures {
                            stacked: true,
                            answer_rows: [26, 44, 62, 26, 26, 44],
                            code_lines,
                            reason_lines,
                            ..Measures::default()
                        };
                        let what =
                            format!("{ask} answers, {code_lines} lines, in {width} by {height}");
                        let room = measured(width, height, State { ask, ..TALK }, m);
                        let [x, y, wide, high] = room.box_of(Part::Card);
                        // The card is whole in the window, under the title bar.
                        assert!(y >= frame::BAR && y + high <= height, "{what}");
                        // What is asked stands first, over the answers.
                        let asked = room.place(REVIEW);
                        assert!(asked.y > y && foot(asked) <= room.place(ASK).y, "{what}");
                        // Every answer is there, whole, in its order, one clear of the next.
                        let mut under = foot(asked);
                        for i in 0..ask {
                            let row = room.place(ASK + i);
                            assert!(row.y + 2 >= under, "{what}");
                            assert_eq!(row.height, m.answer_rows[i as usize] + 4, "{what}");
                            assert!(row.x >= x && right(row) <= x + wide, "{what}");
                            under = foot(row) - 2;
                        }
                        assert!(under < y + high, "{what}");
                        assert!(!room.has(ASK + ask) || ask == 6, "{what}");
                        // Three rows of what is asked at least, where it has them: lines, or
                        // lines over the press that shows the rest. Only a card that leaves the
                        // town nothing but the title bar has fewer.
                        let rows = box_rows(&room, reason_lines);
                        let [least, most] = [code_lines.min(3), code_lines.min(6)];
                        let town = room.place(SKY).height;
                        assert!(rows <= most, "{what}: {rows} rows");
                        assert!(rows >= least || town == frame::BAR, "{what}: {rows} rows");
                        // The conversation gives way before a row of it does,
                        if rows < most {
                            assert!(room.place(HISTORY).height < CODE_LINE, "{what}");
                        }
                        // the message box only when three rows cannot stand over it,
                        let state = State { ask, ..TALK };
                        if !room.has(DRAFT) {
                            let over = height - room.place(HISTORY).y + 1 - BOX - FOOT - 27;
                            assert!(Room::request_height(&state, &m, least) > over, "{what}");
                        }
                        // and the town last of all, and no further than it must: down to
                        // the lowest strip its creatures stand whole in, and then to the bar.
                        if town < 96 {
                            assert!(!room.has(DRAFT), "{what}");
                            assert!(town >= LEAST_STRIP || town == frame::BAR, "{what}");
                            if town > frame::BAR {
                                assert_eq!(rows, least, "{what}");
                                assert!(room.place(HISTORY).height < CODE_LINE, "{what}");
                            }
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn the_sizes_he_works_at_show_a_five_answer_request_with_its_message_box() {
        // The request of the first real run: five answers of which two wrap, and a command.
        let m = Measures {
            stacked: true,
            answer_rows: [26, 44, 44, 26, 26, 26],
            code_lines: 2,
            ..Measures::default()
        };
        for [width, height] in [[1280, 750], [960, 600], [1920, 1032]] {
            let room = measured(width, height, State { ask: 5, ..TALK }, m);
            assert!(room.has(DRAFT) && room.has(SEND), "{width} by {height}");
            assert_eq!(box_rows(&room, 0), 2);
            assert!(room.place(SKY).height >= 96);
            assert!(room.place(HISTORY).height > 40, "{width} by {height}");
        }
        // A command of thirty lines shows six rows there, the last one the press.
        let long = Measures {
            code_lines: 30,
            ..m
        };
        for [width, height] in [[1280, 750], [1920, 1032]] {
            let room = measured(width, height, State { ask: 5, ..TALK }, long);
            assert!(
                room.has(DRAFT) && box_rows(&room, 0) == 6,
                "{width} by {height}"
            );
        }
    }

    #[test]
    fn compact_controls_fit_without_colliding() {
        let states = [
            TALK,
            PANEL,
            HOMEWARD,
            State {
                pane: Pane::Jobs,
                ..TALK
            },
            State {
                pane: Pane::Side,
                ..PANEL
            },
            State {
                panel: Some(Tab::Log),
                pane: Pane::Side,
                ..TALK
            },
            State {
                reviewing: true,
                ..ASKS
            },
            State {
                note: true,
                retry: true,
                lines: 3,
                ..ASKS
            },
            State {
                note: true,
                lines: 8,
                ..QUESTIONS
            },
            State {
                note: true,
                retry: true,
                lines: 8,
                ..HOMEWARD
            },
        ];
        for width in [400, 435, 760, 899, 900, 947, 1179, 1180, 1920, 3440] {
            for (i, state) in states.into_iter().enumerate() {
                for height in [520, 750, 1440] {
                    let state = State {
                        tools: true,
                        paging: true,
                        ..state
                    };
                    let m = Measures {
                        stacked: width < 600,
                        ..Measures::default()
                    };
                    let room = measured(width, height, state, m);
                    keeps_apart(&room, width, height, &format!("{i} at {width} by {height}"));
                }
            }
        }
    }

    #[test]
    fn tab_tracks_visible_regions_and_skips_disabled_actions_in_both_directions() {
        let wide = fit(1280, 640, TALK);
        assert_eq!(wide.next(LIST, false, |_| true), Some(HEAD));
        assert_eq!(wide.next(HISTORY, false, |id| id != FIGURE), Some(DRAFT));
        assert_eq!(wide.next(DRAFT, false, |_| true), Some(PICK + 2));
        // The press that adds a picture stands between the pickers and Send.
        assert_eq!(wide.next(PICK + 4, false, |_| true), Some(ADD));
        assert_eq!(wide.next(ADD, false, |_| true), Some(SEND));
        assert_eq!(wide.next(SEND, false, |_| true), Some(SKY));
        assert_eq!(wide.next(SEND, false, |id| id != SKY), Some(HOME_MARK));
        assert_eq!(
            wide.next(SKY, true, |id| id != SEND && id != ADD),
            Some(PICK + 4)
        );
        // The panel comes after the conversation it belongs to.
        let panel = fit(1280, 640, PANEL);
        assert_eq!(panel.next(SEND, false, |_| true), Some(TAB_CHANGES));
        assert_eq!(panel.next(TAB_LOG, false, |_| true), Some(PANEL_SHUT));
        assert_eq!(panel.next(PANEL_SHUT, false, |_| true), Some(FILES));
        assert_eq!(panel.next(FILES, false, |_| true), Some(DIFF));
        // In a narrow window the switch row stands before the pane it shows.
        let narrow = fit(450, 640, TALK);
        assert_eq!(narrow.next(PANE_SIDE, false, |_| true), Some(HISTORY));
        assert_eq!(narrow.next(HISTORY, true, |_| true), Some(PANE_SIDE));
    }

    #[test]
    fn a_reviewed_request_keeps_the_keyboard_on_back_its_words_and_its_choices() {
        for width in [450, 1120] {
            let room = fit(
                width,
                520,
                State {
                    reviewing: true,
                    ..ASKS
                },
            );
            let order = [CANCEL, HISTORY, ASK, ASK + 1, ASK + 2];
            for (i, &id) in order.iter().enumerate() {
                let next = order[(i + 1) % order.len()];
                assert_eq!(room.next(id, false, review_stop), Some(next));
                assert_eq!(room.next(next, true, review_stop), Some(id));
            }
            // While a choice may not be pressed yet, the keyboard passes it by.
            let quiet = |id| review_stop(id) && !(ASK..=LAST_ASK).contains(&id);
            assert_eq!(room.next(HISTORY, false, quiet), Some(CANCEL));
        }
    }

    #[test]
    fn tab_from_the_message_box_reaches_the_same_town_with_or_without_a_request() {
        for width in [477, 947, 1920] {
            for state in [TALK, ASKS, QUESTIONS] {
                let room = fit(width, 900, state);
                let mut path = Vec::new();
                let mut from = DRAFT;
                for _ in 0..room.places.len() {
                    let next = room.next(from, false, |_| true).unwrap();
                    assert_eq!(room.next(next, true, |_| true), Some(from));
                    path.push(next);
                    if next == SKY {
                        break;
                    }
                    from = next;
                }
                // The press that adds a picture stands before Send, and Tab reaches it there.
                assert_eq!(path, [PICK + 2, PICK + 3, PICK + 4, ADD, SEND, SKY]);
                // A card's choices come just before the message box it stands on.
                let before = room.next(DRAFT, true, |_| true).unwrap();
                match (state.ask, state.question) {
                    (3, _) => assert_eq!(before, ASK + 2),
                    // A question's choices: its card has no field and no button of its own
                    // since his own words go in the message box.
                    (_, Some(_)) => assert_eq!(before, ANSWERS),
                    _ => assert!(matches!(before, HISTORY | FIGURE)),
                }
                assert!(town_control(SKY) && !town_control(DRAFT) && !town_control(SEAM));
            }
        }
    }

    #[test]
    fn scaled_rooms_keep_content_and_actions_in_bounds() {
        for percent in [100, 150, 200] {
            for dpi in [96, 144, 168, 192] {
                let scaled = scaled_dpi(dpi, percent) as i32;
                let least = MIN_CLIENT.map(|n| (n * scaled + 95) / 96);
                for (width, height) in [
                    (least[0], least[1]),
                    (1200, 900),
                    (1920, 1080),
                    (2560, 1440),
                ] {
                    if width < 400 * dpi as i32 / 96 || height < 420 * dpi as i32 / 96 {
                        continue;
                    }
                    let factor = fit_scale(dpi, percent, width, height);
                    let unit = scaled_dpi(dpi, factor) as i32;
                    if width >= least[0] && height >= least[1] {
                        assert_eq!(factor, percent);
                    }
                    let (wide, high) = (width * 96 / unit, height * 96 / unit);
                    assert!(wide >= MIN_CLIENT[0] && high >= MIN_CLIENT[1]);
                    for state in [
                        TALK,
                        PANEL,
                        HOMEWARD,
                        State {
                            reviewing: true,
                            ..ASKS
                        },
                    ] {
                        let room = fit(wide, high, state);
                        keeps_apart(&room, wide, high, &format!("{wide} by {high}"));
                        for p in &room.places {
                            assert!((p.x + p.width) * unit <= width * 96, "{p:?}");
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn busy_day_keeps_page_keys_long_names_request_and_signs_apart() {
        for width in [400, 760, 900, 1200, 1920, 2560] {
            let state = State {
                tools: true,
                paging: true,
                signs: 6,
                ..ASKS
            };
            let m = Measures {
                stacked: width < 600,
                ..Measures::default()
            };
            let room = measured(width, 640, state, m);
            keeps_apart(&room, width, 640, "busy");
            let [before, after] = [BEFORE, AFTER].map(|id| room.place(id));
            assert!(before.x >= 0 && right(after) <= width);
            for &id in camera::CONTROLS {
                assert!(apart(&room.place(id), &before) && apart(&room.place(id), &after));
            }
            // In a town he made taller, three who stand at one spot: their names stack, and none
            // meets another.
            let town = Room::town(260, width, 640, &state, &m);
            let room = Room::fit(width, 640, town, &state, &m);
            keeps_apart(&room, width, 640, "busy and tall");
            let names = room.name_places(96, [Some((width / 2, 190)); 3]);
            let shown: Vec<&Place> = names.iter().filter(|p| p.width > 0).collect();
            assert!(!shown.is_empty());
            for (i, a) in shown.iter().enumerate() {
                assert!(a.y >= PLACE_TOP && a.x >= 0 && right(**a) <= width);
                assert!(shown[..i].iter().all(|b| apart(a, b)));
            }
        }
    }

    #[test]
    fn the_title_bar_and_the_rail_stay_put_whatever_the_conversation_shows() {
        for width in [400, 660, 899, 900, 1180, 1920] {
            let shows = [
                TALK,
                PANEL,
                ASKS,
                QUESTIONS,
                State {
                    note: true,
                    lines: 5,
                    ..TALK
                },
                State {
                    reviewing: true,
                    ..ASKS
                },
            ]
            .map(|state| fit(width, 900, state));
            for room in &shows {
                for id in [HOME_MARK, MINIMISE, MAXIMISE, SHUT, GAUGE, GAUGE + 1] {
                    assert_eq!(room.find(id), shows[0].find(id), "{id} at {width}");
                    if let Some(p) = room.find(id) {
                        assert_eq!([p.y, p.height], [0, frame::BAR]);
                    }
                }
                assert_eq!(right(room.place(SHUT)), width);
                if width >= WIDE {
                    assert_eq!(room.place(LIST), shows[0].place(LIST));
                }
            }
        }
    }

    #[test]
    fn a_narrow_title_bar_shows_only_the_open_jobs_gauge_and_only_where_it_fits() {
        let gauges = |width, own_gauge| {
            let room = fit(width, 750, State { own_gauge, ..TALK });
            [GAUGE, GAUGE + 1].map(|id| room.has(id))
        };
        assert_eq!(gauges(1280, None), [true, true]);
        assert_eq!(gauges(1280, Some(1)), [true, true]);
        assert_eq!(gauges(660, None), [false, false]);
        assert_eq!(gauges(660, Some(0)), [true, false]);
        assert_eq!(gauges(660, Some(1)), [false, true]);
        assert_eq!(gauges(390, Some(1)), [false, false]);
        let room = fit(
            660,
            750,
            State {
                own_gauge: Some(1),
                ..TALK
            },
        );
        assert_eq!(right(room.place(GAUGE + 1)), 660 - 126);
    }

    #[test]
    fn a_plans_card_hangs_under_its_gauge_or_its_stall_and_moves_nothing_beneath() {
        let hang = |plan, stall| Some(plans::Hang { plan, stall });
        for (width, height) in [(1280, 750), (3440, 1440), (660, 500), (420, 465)] {
            for base in [TALK, HOMEWARD, PANEL] {
                let without = fit(width, height, base);
                for plan in [
                    hang(0, None),
                    hang(1, None),
                    hang(0, Some([300, 90, 40, 60])),
                ] {
                    let room = fit(width, height, State { plan, ..base });
                    keeps_apart(&room, width, height, &format!("{width} {plan:?}"));
                    let others: Vec<_> = room.places.iter().filter(|p| p.id != PLAN_CARD).collect();
                    assert_eq!(others, without.places.iter().collect::<Vec<_>>());
                    assert_eq!(room.parts, without.parts);
                }
            }
        }
        let card = |state: State| fit(1280, 750, state).find(PLAN_CARD);
        let room = fit(
            1280,
            750,
            State {
                plan: hang(0, None),
                ..TALK
            },
        );
        // Its shares stand in line with the gauge's own.
        assert_eq!(right(room.place(PLAN_CARD)), right(room.place(GAUGE)) + 14);
        assert_eq!(card(TALK), None);
        let reviewing = State {
            plan: hang(0, None),
            reviewing: true,
            ..ASKS
        };
        assert_eq!(card(reviewing), None);
    }

    #[test]
    fn a_card_of_the_first_minute_stands_where_the_message_box_will_and_alone() {
        let gated = |answers, field| State {
            gate: Some(Gated { answers, field }),
            ..HOMEWARD
        };
        let work = [DRAFT, SEND, HOME, HOME + 1, HOME + 2, HOME_HEAD, PICK, LIST];
        for (width, height) in [(1280, 750), (3440, 1440), (660, 600), (420, 465)] {
            let ordinary = fit(width, height, HOMEWARD);
            let first = |state| State {
                first: true,
                ..state
            };
            for state in [
                gated(2, false),
                gated(1, true),
                gated(0, false),
                // Before there is any job, under a town that has more of the window.
                first(gated(2, false)),
                first(gated(1, true)),
            ] {
                for stacked in [false, true] {
                    if stacked && state.gate.is_some_and(|gate| gate.field) {
                        continue;
                    }
                    let mut m = Measures::default();
                    m.gate.stacked = stacked;
                    let room = measured(width, height, state, m);
                    let what = format!("{width}x{height} {:?}", state.gate);
                    keeps_apart(&room, width, height, &what);
                    let gate = state.gate.unwrap();
                    let part = if gate.answers > 0 {
                        Part::Card
                    } else {
                        Part::Told
                    };
                    let [x, y, w, h] = room.box_of(part);
                    let grown = foot(room.place(SKY)) - foot(ordinary.place(SKY));
                    assert!(!state.first || grown >= 0, "{what}");
                    assert!(!state.first || height != 750 || grown == 120, "{what}");
                    // In the middle, at the request card's measure, where the box will be.
                    assert_eq!([x + x + w, w], [width, w.min(paint::MEASURE)], "{what}");
                    let below = |room: &Room, y: i32| y - foot(room.place(SKY));
                    let composer = ordinary.box_of(Part::Composer)[1];
                    assert_eq!(below(&room, y), below(&ordinary, composer), "{what}");
                    assert!(y + h <= height, "{what}");
                    // Its words, its field and its answers are inside it, and no other work shows.
                    let answers = (0..gate.answers).map(|i| GATE_ANSWER + i);
                    let field = gate.field.then_some(GATE_NAME);
                    for id in answers.chain(field).chain([GATE]) {
                        let p = room.place(id);
                        assert!(p.x >= x && right(p) <= x + w, "{what}: {p:?}");
                        assert!(p.y >= y && foot(p) <= y + h, "{what}: {p:?}");
                    }
                    assert_eq!(room.has(GATE_NAME), gate.field);
                    assert!(!room.has(GATE_ANSWER + gate.answers), "{what}");
                    assert!(work.iter().all(|&id| !room.has(id)), "{what}");
                }
            }
        }
        // While it opens it is an empty card, and nothing on it can be pressed yet.
        let opening = State {
            card_shown: 400,
            ..gated(1, true)
        };
        let half = fit(1280, 750, opening);
        assert!(
            ![GATE, GATE_NAME, GATE_ANSWER]
                .iter()
                .any(|&id| half.has(id))
        );
        let whole = fit(1280, 750, gated(1, true)).box_of(Part::Card)[3];
        assert_eq!(half.box_of(Part::Card)[3], whole * 400 / 1000);
        // A job that is open keeps its own room: the card belongs to home.
        let job = State {
            home: false,
            ..gated(2, false)
        };
        assert!(!fit(1280, 750, job).has(GATE));
    }

    #[test]
    fn why_the_program_asks_makes_the_card_as_much_taller_as_its_lines() {
        let card = |reason_lines| {
            let m = Measures {
                reason_lines,
                ..Measures::default()
            };
            let room = measured(1280, 750, ASKS, m);
            keeps_apart(&room, 1280, 750, "a request with its reason");
            room.box_of(Part::Card)[3]
        };
        let [none, one, two] = [0, 1, 2].map(card);
        assert_eq!(
            [one - none, two - one],
            [
                cards::REASON_GAP - 3 + cards::REASON_LINE,
                cards::REASON_LINE
            ]
        );
    }

    #[test]
    fn the_hand_only_advertises_available_town_actions() {
        for target in [
            scene::Hit::Resident("moss".into()),
            scene::Hit::House,
            scene::Hit::Storehouse,
            scene::Hit::Plan(1),
        ] {
            assert_eq!(cursor(SKY, true, Some(target)), HAND);
        }
        assert_eq!(cursor(SKY, true, None), ARROW);
        assert_eq!(cursor(SKY, false, Some(scene::Hit::House)), ARROW);
        for id in (FIRST..=LAST)
            .chain([BEFORE, AFTER])
            .chain(camera::CONTROLS.iter().copied())
        {
            assert_eq!(cursor(id, true, None), HAND);
        }
        assert_eq!(cursor(FIRST, false, None), ARROW);
        for id in [
            ASK, LAST_ASK, REVIEW, SEND, CANCEL, LIST, NEW, CHANGES, HOME_MARK, SIGN, PICK, FILES,
            LOG, TAB_LOG, ANSWERS, REPLY, HOME, POP_LIST, PANE_SIDE, GAUGE, LAST_GAUGE,
        ] {
            assert_eq!(cursor(id, false, None), HAND, "{id}");
        }
        // What moves by dragging says so, and what only holds words says nothing.
        assert_eq!(
            [cursor(SEAM, true, None), cursor(EDGE, true, None)],
            [SIZE_DOWN, SIZE_ACROSS]
        );
        for id in [HISTORY, DRAFT, SEARCH, DIFF, FIGURE] {
            assert_eq!(cursor(id, true, None), ARROW, "{id}");
        }
    }

    #[test]
    fn the_place_line_has_its_own_band_below_the_controls_at_every_scale() {
        for width in [400, 550, 760, 1100, 1920] {
            let plain = fit(width, 640, TALK);
            let tools = fit(
                width,
                640,
                State {
                    tools: true,
                    ..TALK
                },
            );
            assert_eq!(tools.place(SKY), plain.place(SKY));
            assert_eq!(tools.place(DRAFT), plain.place(DRAFT));
            for dpi in [96, 110, 120, 132, 144, 168, 192] {
                let px = |v| (v * dpi + 48) / 96;
                for &id in camera::CONTROLS {
                    let control = tools.place(id);
                    assert!(px(control.y) >= px(frame::BAR));
                    assert!(px(foot(control)) <= px(PLACE_TOP));
                }
            }
        }
    }

    #[test]
    fn camera_gaps_are_even_and_the_row_stands_in_the_middle_of_the_town() {
        for width in [400, 550, 760, 947, 1200, 1920] {
            for strip in [
                [[5, 5, 58, 80, 36, 22], [5, 5, 53, 73, 33, 20]],
                [[6, 6, 72, 88, 96, 24], [6, 6, 63, 77, 84, 21]],
            ] {
                let state = State {
                    tools: true,
                    paging: true,
                    ..TALK
                };
                let room = measured(
                    width,
                    520,
                    state,
                    Measures {
                        strip,
                        ..Measures::default()
                    },
                );
                let row: Vec<Place> = camera::CONTROLS.iter().map(|&id| room.place(id)).collect();
                let gap = row[1].x - right(row[0]);
                assert!(gap >= 0 && row[0].x >= 0);
                for pair in row.windows(2) {
                    assert_eq!([pair[0].y, pair[1].x - right(pair[0])], [pair[1].y, gap]);
                }
                assert!((row[0].x - (width - right(row[5]))).abs() <= 1);
            }
        }
    }

    #[test]
    fn where_the_job_is_stands_after_its_title_as_a_press_and_gives_way_before_the_title() {
        // A title 300 wide, a project 90 with its mark, a branch 110 with its own.
        let m = Measures {
            head: [300, 90, 110],
            ..Measures::default()
        };
        let wide = measured(1280, 750, TALK, m);
        let (head, place, key) = (wide.place(HEAD), wide.place(PLACE), wide.place(CHANGES));
        // The title has what it needs and no more; the press begins its own pad before where
        // the project's words always began, ten after the title.
        assert_eq!([head.x, head.width], [RAIL, HEAD_LEFT + 300 + 1]);
        assert_eq!(place.x + PLACE_PAD, RAIL + HEAD_LEFT + 300 + 10);
        assert_eq!(place.width, 90 + 110 + 2 * PLACE_PAD);
        assert!(right(head) <= place.x + PLACE_PAD && right(place) <= key.x - 10);
        // It stands in the row's middle, as Changes does.
        assert_eq!([place.y, place.height], [key.y, key.height]);
        // In less room the branch goes first, then the press; the title is the last to be cut.
        let row = |title: i32| {
            let m = Measures {
                head: [title, 90, 110],
                ..m
            };
            let room = measured(1280, 750, TALK, m);
            let width = room.find(PLACE).map_or(0, |place| place.width);
            let end = room.find(PLACE).map_or(right(room.place(HEAD)), right);
            assert!(end <= room.place(CHANGES).x - 10, "{title}");
            (room.place(HEAD).width, width)
        };
        let whole = wide.place(CHANGES).x - 10 - RAIL - HEAD_LEFT - 10;
        let lead = 10 - PLACE_PAD;
        let alone = 90 + 2 * PLACE_PAD;
        assert_eq!(row(whole - lead - alone - 110).1, alone + 110);
        assert_eq!(row(whole - lead - alone - 109).1, alone);
        // A long title is cut to leave the project its room, down to 160 of its own.
        let (title, press) = row(2000);
        assert_eq!(press, alone);
        assert_eq!(title, HEAD_LEFT + whole - lead - alone + 1);
        // With no job's words measured the head is the whole row, as it always was.
        assert!(!fit(1280, 750, TALK).has(PLACE));
        // A project alone, with no branch, is the press whole.
        let bare = Measures {
            head: [300, 90, 0],
            ..m
        };
        assert_eq!(measured(1280, 750, TALK, bare).place(PLACE).width, alone);
        // With the panel open the head ends before it, and the press with it.
        let open = measured(1280, 750, PANEL, m);
        assert!(right(open.place(PLACE)) <= open.box_of(Part::Panel)[0]);
        // A narrow window shows no head, and so no press in it.
        assert!(!measured(NARROW - 1, 750, TALK, m).has(PLACE));
        assert!(!measured(1280, 750, HOMEWARD, m).has(PLACE));
    }

    #[test]
    fn the_list_behind_the_projects_name_hangs_under_it_and_is_all_rows() {
        let m = Measures {
            head: [300, 90, 110],
            pop: [190, 2 * 28],
            ..Measures::default()
        };
        let pop = Some(PLACE_LIST);
        let open = measured(1280, 750, State { pop, ..TALK }, m);
        let (place, list, rows) = (open.place(PLACE), open.place(POP), open.place(POP_LIST));
        assert_eq!([list.x, list.y], [place.x, foot(place) + 4]);
        assert_eq!(list.width, 190);
        // No find field stands over a list this short: its rows begin at its top.
        assert!(!open.has(POP_FIND));
        assert_eq!([rows.x, rows.y], [list.x + 1, list.y + 5]);
        assert_eq!(foot(rows) + 5, foot(list));
        // It is none of the message box's lists: nothing of it stands by the box.
        assert!(foot(list) < open.place(DRAFT).y);
        // A picker's own list keeps its find field, where it always stood.
        let picker = measured(
            1280,
            750,
            State {
                pop: Some(2),
                ..TALK
            },
            m,
        );
        assert!(picker.has(POP_FIND));
        assert_eq!(picker.place(POP_LIST).y, picker.place(POP).y + 37);
        // In a narrow window, which shows no head, it hangs at the conversation's top.
        let narrow = measured(700, 750, State { pop, ..TALK }, m);
        assert!(!narrow.has(PLACE) && narrow.has(POP_LIST) && !narrow.has(POP_FIND));
        assert!(narrow.place(POP).y < narrow.place(DRAFT).y);
        assert!(right(narrow.place(POP)) <= 700);
    }

    #[test]
    fn the_press_that_opens_a_changed_file_stands_at_the_end_of_the_panels_head() {
        let m = Measures {
            open: 62,
            ..Measures::default()
        };
        let open = measured(1280, 750, PANEL, m);
        let (press, shut, log) = (
            open.place(OPEN),
            open.place(PANEL_SHUT),
            open.place(TAB_LOG),
        );
        assert_eq!(press.width, 62);
        assert_eq!(right(press) + 8, shut.x);
        assert!(press.x >= right(log) + 4);
        assert_eq!([press.y, press.height], [log.y, log.height]);
        // With nothing to open, on the Log, and with the panel shut, it is not there.
        assert!(!fit(1280, 750, PANEL).has(OPEN));
        assert!(!measured(1280, 750, State { files: 0, ..PANEL }, m).has(OPEN));
        let log = State {
            panel: Some(Tab::Log),
            ..PANEL
        };
        assert!(!measured(1280, 750, log, m).has(OPEN));
        assert!(!measured(1280, 750, TALK, m).has(OPEN));
        // A narrow window's own pane has no close of its own: the press stands at its end.
        let side = State {
            pane: Pane::Side,
            ..PANEL
        };
        let narrow = measured(700, 750, side, m);
        assert_eq!(right(narrow.place(OPEN)), 700 - 12);
    }

    #[test]
    fn a_long_title_takes_the_head_up_to_changes_and_no_further() {
        for changes in [60, 118, 210] {
            let m = Measures {
                changes,
                ..Measures::default()
            };
            for width in [NARROW, 1280, 2560] {
                let shut = measured(width, 750, TALK, m);
                let (head, key) = (shut.place(HEAD), shut.place(CHANGES));
                assert_eq!([key.width, right(head)], [changes, key.x - 10]);
                assert_eq!(right(key), width - SIDE);
                assert_eq!(head.x, RAIL);
                assert!(width >= ROOMY || shut.place(HISTORY).x == head.x);
                // With the panel open its own tabs say the same, and the title has the row.
                let open = measured(width, 750, PANEL, m);
                assert!(!open.has(CHANGES));
                assert!(right(open.place(HEAD)) <= open.box_of(Part::Panel)[0]);
            }
        }
    }

    #[test]
    fn only_the_conversation_takes_what_a_wide_window_has_to_spare() {
        for width in WIDE..3841 {
            let (talk, panel) = (fit(width, 1000, TALK), fit(width, 1000, PANEL));
            assert_eq!(talk.box_of(Part::Well(SEARCH))[2], 163);
            assert_eq!(right(talk.place(HISTORY)), width);
            let side = width - panel.box_of(Part::Panel)[0];
            if width < ROOMY {
                assert_eq!(side, seam::PANEL.max(360));
            } else {
                // Both are whole and share the width: neither has an empty half.
                assert!(side >= width * 39 / 100 && side <= width * 45 / 100);
                for (room, end) in [(&talk, width), (&panel, width - side)] {
                    let [x, _, field, _] = room.box_of(Part::Composer);
                    assert!((x - RAIL - (end - x - field)).abs() <= 1, "{width}");
                    assert_eq!(room.place(HISTORY).x, x - SIDE);
                    assert!(field >= paint::MEASURE, "{width}");
                }
            }
            let [_, _, field, _] = talk.box_of(Part::Composer);
            assert_eq!(field, (width - RAIL - 2 * SIDE).min(MOST_BOX));
        }
        let wide = fit(3440, 1440, HOMEWARD);
        let [x, _, field, _] = wide.box_of(Part::Composer);
        assert_eq!([x * 2 + field, field], [3440, HOME_BOX]);
        let (first, last) = (wide.place(HOME_HEAD), wide.place(HOME_HEAD + 2));
        assert!((first.x - (3440 - right(last))).abs() <= 2);
    }

    #[test]
    fn the_large_creature_never_covers_words_and_goes_where_there_is_no_room() {
        for width in 400..2200 {
            for state in [TALK, ASKS, State { lines: 8, ..TALK }] {
                let room = fit(width, 750, state);
                let Some(figure) = room.find(FIGURE) else {
                    continue;
                };
                let words = room.place(HISTORY).x + SIDE + paint::MEASURE;
                assert!(figure.x >= words + 12, "{width}");
                assert!(figure.y > room.place(HISTORY).y);
                assert_eq!(foot(figure) + FIGURE_UP, room.box_of(Part::Composer)[1]);
            }
            let beside = fit(width, 750, PANEL).has(FIGURE);
            assert!(!(NARROW..ROOMY).contains(&width) || !beside);
        }
        assert!(fit(1280, 750, TALK).has(FIGURE));
        assert!(!fit(1000, 750, TALK).has(FIGURE) && !fit(660, 900, TALK).has(FIGURE));
    }

    #[test]
    fn the_message_box_grows_to_eight_lines_upward_and_then_scrolls() {
        let at = |lines| fit(1280, 1000, State { lines, ..TALK });
        let line = Measures::default().line;
        for lines in 1..=12 {
            let room = at(lines);
            let [_, y, _, tall] = room.box_of(Part::Composer);
            assert_eq!(tall, BOX + (lines.min(MOST_LINES) - 1) * line);
            assert_eq!(y + tall, 1000 - FOOT);
            assert_eq!(room.place(SEND), at(1).place(SEND));
            assert_eq!(room.place(PICK + 2), at(1).place(PICK + 2));
        }
        // Low windows give it fewer lines before they give up the words above it.
        let low = fit(1280, 480, State { lines: 8, ..TALK });
        assert!(low.place(HISTORY).height >= 40);
    }

    #[test]
    fn the_list_of_files_stands_over_the_box_at_its_own_edge_and_the_pluss_list_by_the_plus() {
        // Eight rows of files, 440 wide, as the window measures them.
        let m = Measures {
            pop: [440, 8 * 28],
            ..Measures::default()
        };
        for (width, height) in [(700, 750), (1280, 750), (1920, 1080)] {
            let pop = Some(AT_LIST);
            let talk = measured(width, height, State { pop, ..TALK }, m);
            let field = talk.box_of(Part::Composer);
            let (list, rows) = (talk.place(POP), talk.place(POP_LIST));
            // Just above the box, flush with its own left edge, all rows and no find field.
            assert_eq!(foot(list) + 6, field[1]);
            assert_eq!(list.x, field[0]);
            assert!(!talk.has(POP_FIND));
            assert_eq!([rows.x, rows.y], [list.x + 1, list.y + 5]);
            assert!(right(list) <= width - 8 + 1 && list.y > 0);
            // At home the box stands at the top: the list hangs under it.
            let home = measured(width, height, State { pop, ..HOMEWARD }, m);
            let field = home.box_of(Part::Composer);
            assert_eq!(home.place(POP).y, field[1] + field[3] + 6);
            assert_eq!(home.place(POP).x, field[0]);
        }
        // Fewer rows make it lower, and its foot stays against the box.
        let few = Measures {
            pop: [440, 2 * 28],
            ..m
        };
        let pop = Some(AT_LIST);
        let high = measured(1280, 750, State { pop, ..TALK }, m).place(POP);
        let low = measured(1280, 750, State { pop, ..TALK }, few).place(POP);
        assert_eq!(foot(high), foot(low));
        assert_eq!(high.height - low.height, 6 * 28);
        // The plus's own short list hangs from the plus, over the box, and stays in the window.
        let menu = Measures {
            pop: [220, 2 * 28],
            ..Measures::default()
        };
        let pop = Some(ADD_MENU);
        let talk = measured(1280, 750, State { pop, ..TALK }, menu);
        let (list, plus) = (talk.place(POP), talk.place(ADD));
        assert_eq!(foot(list) + 6, talk.box_of(Part::Composer)[1]);
        assert!(list.x <= plus.x && right(list) >= right(plus));
        assert!(right(list) <= 1280 - 8 + 1 && !talk.has(POP_FIND));
    }

    #[test]
    fn a_pickers_list_opens_upward_from_the_message_box_and_downward_at_home() {
        for picker in 0..5 {
            for (width, height) in [(400, 640), (1280, 750), (1920, 1080)] {
                let pop = Some(picker);
                let home = fit(width, height, State { pop, ..HOMEWARD });
                let field = home.box_of(Part::Composer);
                assert_eq!(home.place(POP).y, field[1] + field[3] + 6);
                let talk = fit(width, height, State { pop, ..TALK });
                let field = talk.box_of(Part::Composer);
                assert_eq!(foot(talk.place(POP)) + 6, field[1]);
                for room in [home, talk] {
                    let [list, find, rows] = [POP, POP_FIND, POP_LIST].map(|id| room.place(id));
                    assert!(list.x >= 8 && right(list) <= width - 8 + 1);
                    assert!(list.y > 0 && foot(list) <= height);
                    assert!(foot(find) < rows.y && foot(rows) < foot(list));
                }
            }
        }
        // Half come, its lower edge has not moved and nothing hangs out of it.
        let pop = Some(2);
        let whole = fit(1280, 750, State { pop, ..TALK });
        let half = fit(
            1280,
            750,
            State {
                pop,
                pop_shown: 500,
                ..TALK
            },
        );
        assert_eq!(foot(half.place(POP)), foot(whole.place(POP)));
        assert_eq!(half.place(POP).height, whole.place(POP).height / 2);
        assert!(foot(half.place(POP_LIST)) < foot(half.place(POP)));
    }

    #[test]
    fn a_list_made_for_its_rows_holds_them_at_every_scale() {
        let mut checked = 0;
        for dpi in (96..=480).step_by(4) {
            let px = |n: i32| (n * dpi + 48) / 96;
            let mut holds = |list: Place, rows: i32, row: i32| {
                let tall = px(foot(list)) - px(list.y);
                assert!(tall >= rows * rail::in_pixels(row, dpi), "{list:?} {dpi}");
                checked += 1;
            };
            for rows in 1..=MOST_FILES {
                let files = fit(
                    1280,
                    1000,
                    State {
                        files: rows,
                        ..PANEL
                    },
                );
                holds(files.place(FILES), rows, FILE_ROW);
                let question = Some(Asking {
                    choices: rows,
                    own: rows % 2 == 0,
                    several: false,
                });
                let talk = fit(1280, 1000, State { question, ..TALK });
                holds(talk.place(ANSWERS), rows, Measures::default().choice);
                let lists = [rows, 1, 2];
                let home = fit(660, 1400, State { lists, ..HOMEWARD });
                for (i, rows) in lists.into_iter().enumerate() {
                    holds(home.place(HOME + i as i32), rows, ROW);
                }
                let picker = State {
                    pop: Some(2),
                    ..TALK
                };
                let measures = Measures {
                    pop: [300, rows * 28],
                    ..Measures::default()
                };
                let open = Room::fit(1280, 1000, 260, &picker, &measures);
                holds(open.place(POP_LIST), rows, 28);
            }
        }
        assert_eq!(checked, 97 * 6 * 6);
    }

    #[test]
    fn home_gives_each_list_a_column_or_as_many_rows_as_the_window_has() {
        for width in [NARROW, 1280, 1920, 3440] {
            let room = fit(width, 750, HOMEWARD);
            let heads: Vec<Place> = (0..3).map(|i| room.place(HOME_HEAD + i)).collect();
            for (i, head) in heads.iter().enumerate() {
                let list = room.place(HOME + i as i32);
                assert_eq!([head.y, head.width], [heads[0].y, heads[0].width]);
                assert_eq!([list.x, list.width], [head.x, head.width + HOME_BAR]);
                assert!(foot(*head) < list.y);
            }
            assert_eq!(heads[1].x - right(heads[0]), 28);
        }
        for lists in [[0, 0, 0], [1, 2, 3], [9, 14, 40], [0, 30, 1]] {
            let room = fit(660, 900, State { lists, ..HOMEWARD });
            let mut y = foot(room.place(DRAFT));
            for i in 0..3 {
                let (head, list) = (room.place(HOME_HEAD + i), room.place(HOME + i));
                assert!(head.y >= y && list.y > foot(head));
                let need = if lists[i as usize] == 0 {
                    26
                } else {
                    lists[i as usize] * ROW + 1
                };
                assert!(
                    list.height <= need && list.height >= need.min(ROW),
                    "{lists:?} {i}"
                );
                y = foot(list);
            }
            assert!(y <= 900);
        }
    }
}
