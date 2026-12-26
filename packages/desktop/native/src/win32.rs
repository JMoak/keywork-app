mod access;
mod at;
mod cards;
mod chat;
mod check;
use chat::Chat;
mod camera;
mod cover;
mod folder;
mod frame;
mod gate;
mod motion;
mod notice;
mod out;
mod paint;
mod panel;
mod picker;
mod pictures;
mod placement;
mod plans;
mod prose;
mod rail;
mod room;
mod seam;
mod signs;
use room::dpi as GetDpiForWindow;
mod scene;
mod text_menu;
mod tips;
mod town;
mod transcript;
mod typefaces;
use crate::model::{HomeList, Jobs, Plan, Reply, Sign, read_reply};
use room::layout;
use std::cell::{Cell, RefCell};
use std::ffi::OsStr;
use std::io::{BufReader, Write};
use std::os::windows::process::CommandExt;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{self, Receiver, SyncSender};
use std::thread;
use std::time::{Duration, Instant};
use town::{SKY, Town};

type Handle = isize;
type Outcome<T = ()> = Result<T, &'static str>;
type DialogProc = unsafe extern "system" fn(Handle, u32, usize, isize) -> isize;

#[repr(C)]
#[derive(Default)]
struct Message {
    hwnd: Handle,
    kind: u32,
    w: usize,
    l: isize,
    time: u32,
    x: i32,
    y: i32,
    private: u32,
}
#[repr(C)]
#[derive(Default, Clone, Copy, PartialEq, Debug)]
struct Rect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}
#[repr(C)]
#[derive(Default)]
struct Monitor {
    size: u32,
    screen: Rect,
    work: Rect,
    flags: u32,
}
#[repr(C)]
struct Sizing {
    reserved: [i32; 2],
    max_size: [i32; 2],
    max_pos: [i32; 2],
    min_track: [i32; 2],
    max_track: [i32; 2],
}

#[link(name = "user32")]
unsafe extern "system" {
    fn CreateDialogIndirectParamW(
        instance: Handle,
        template: *const u32,
        parent: Handle,
        callback: DialogProc,
        param: isize,
    ) -> Handle;
    fn SetProcessDpiAwarenessContext(ctx: isize) -> i32;
    #[link_name = "GetDpiForWindow"]
    fn system_dpi(w: Handle) -> u32;
    fn GetClientRect(w: Handle, r: *mut Rect) -> i32;
    fn GetWindowRect(w: Handle, r: *mut Rect) -> i32;
    fn MonitorFromWindow(w: Handle, flags: u32) -> Handle;
    fn GetMonitorInfoW(monitor: Handle, info: *mut Monitor) -> i32;
    fn SetWindowPos(
        w: Handle,
        after: Handle,
        x: i32,
        y: i32,
        width: i32,
        height: i32,
        flags: u32,
    ) -> i32;
    fn GetDlgCtrlID(w: Handle) -> i32;
    fn GetDlgItem(dialog: Handle, id: i32) -> Handle;
    fn SetWindowTextW(w: Handle, s: *const u16) -> i32;
    fn GetWindowTextW(w: Handle, s: *mut u16, n: i32) -> i32;
    fn EnableWindow(w: Handle, enable: i32) -> i32;
    fn IsWindowEnabled(w: Handle) -> i32;
    fn IsWindowVisible(w: Handle) -> i32;
    fn SetFocus(w: Handle) -> Handle;
    fn GetFocus() -> Handle;
    fn ShowWindow(w: Handle, show: i32) -> i32;
    fn DestroyWindow(w: Handle) -> i32;
    fn SendMessageW(w: Handle, msg: u32, a: usize, b: isize) -> isize;
    fn PostMessageW(w: Handle, msg: u32, a: usize, b: isize) -> i32;
    fn GetMessageW(msg: *mut Message, w: Handle, min: u32, max: u32) -> i32;
    fn TranslateMessage(msg: *const Message) -> i32;
    fn DispatchMessageW(msg: *const Message) -> isize;
    fn IsDialogMessageW(w: Handle, msg: *mut Message) -> i32;
    fn GetKeyState(key: i32) -> i16;
    fn MessageBoxW(w: Handle, s: *const u16, title: *const u16, flags: u32) -> i32;
    #[cfg_attr(target_pointer_width = "32", link_name = "SetWindowLongW")]
    fn SetWindowLongPtrW(w: Handle, index: i32, value: isize) -> isize;
    fn GetWindowLongW(w: Handle, index: i32) -> i32;
    fn GetForegroundWindow() -> Handle;
    fn GetActiveWindow() -> Handle;
    fn GetWindowTextLengthW(w: Handle) -> i32;
    fn KillTimer(w: Handle, id: usize) -> i32;
    fn SetTimer(w: Handle, id: usize, timeout: u32, callback: usize) -> usize;
    fn InvalidateRect(w: Handle, area: *const Rect, erase: i32) -> i32;
}
#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetModuleHandleW(module: *const u16) -> Handle;
}

const REPLY_CAPACITY: usize = 4;
const MOVE_TIMER: usize = 5;
const MOVE_FRAME_MS: u32 = 83;
const MOVE_FRAME: u32 = 0x8011;
const COMMAND: u32 = 0x0111;
const ACTION: u32 = 0x8001;
const UPDATE: u32 = 0x8002;
const ACTIVATED: u32 = 0x8003;
const SYSTEM_LIGHT: u32 = 0x8004;
const VIEW_CHANGED: u32 = 0x8005;
const SAVE_PLACEMENT: u32 = 0x8010;
const KEY_DOWN: u32 = 0x0100;
const ALT_KEY_DOWN: u32 = 0x0104;
/// A command's code for a press on a list's row; the row is the message's other parameter.
const PRESSED_ROW: usize = 0x7f01;
const REFRESH: i32 = 100;
/// The find field over the jobs, and the jobs.
const SEARCH: i32 = 101;
const LIST: i32 = 102;
const CLOSE: i32 = 106;
/// The controls the window opened after its first ones, in the order they stand.
const HOME_MARK: i32 = 160;
const GAUGE: i32 = 161;
const LAST_GAUGE: i32 = 163;
const MINIMISE: i32 = 164;
const MAXIMISE: i32 = 165;
const SHUT: i32 = 166;
const SEAM: i32 = 167;
const NEW: i32 = 168;
const SIGN: i32 = 170;
const LAST_SIGN: i32 = 175;
const HEAD: i32 = 176;
const CHANGES: i32 = 177;
/// One button for each picker, in the order of `PICKERS`.
const PICK: i32 = 180;
const LAST_PICK: i32 = 184;
const FIGURE: i32 = 185;
const POP: i32 = 186;
const POP_FIND: i32 = 187;
const POP_LIST: i32 = 188;
const TAB_CHANGES: i32 = 189;
const TAB_LOG: i32 = 190;
const PANEL_SHUT: i32 = 191;
const FILES: i32 = 192;
const DIFF: i32 = 193;
const LOG: i32 = 194;
const EDGE: i32 = 195;
/// Home's three lists, and the heading over each.
const HOME: i32 = 196;
const LAST_HOME: i32 = 198;
const HOME_HEAD: i32 = 199;
const LAST_HOME_HEAD: i32 = 201;
const QUESTION: i32 = 202;
const ANSWERS: i32 = 203;
const REPLY: i32 = 205;
/// A narrow window's switch row.
const PANE_JOBS: i32 = 206;
const PANE_TALK: i32 = 207;
const PANE_SIDE: i32 = 208;
/// What draws the work under the town in one pass while it moves.
const COVER: i32 = 209;
/// A card of the first minute: its words, the name to write, and one button for each answer.
const GATE: i32 = 210;
const GATE_NAME: i32 = 211;
const GATE_ANSWER: i32 = 212;
const LAST_GATE_ANSWER: i32 = 215;
/// Every limit of the plan whose gauge or stall was pressed.
const PLAN_CARD: i32 = 216;
/// The pictures attached to the message box, and the press that adds one.
const PICTURES: i32 = 217;
const ADD: i32 = 218;
/// The other way to send, beside Send while the open job works.
const LATER: i32 = 219;
/// Where the open job is, in its head: its project and branch, and behind them the menu that
/// opens its folder outside the window.
const PLACE: i32 = 220;
/// Opens the chosen changed file in his editor.
const OPEN: i32 = 221;
const LAST_CONTROL: i32 = OPEN;
/// Not controls: he pasted more than text into the message box; and, in a sample only, the
/// next of the sample's own pictures is attached, so stills can be made without a clipboard.
const PASTED: i32 = 0x3a0;
/// Not a control either: the caret may have moved in the message box, by a key or the pointer,
/// so the list of the files an `@` names looks again at where it stands.
const AT_CARET: i32 = 0x3a2;
const ATTACH_SAMPLE: i32 = 0x3a1;
const LB_GETTOPINDEX: u32 = 0x18e;
const LB_SETTOPINDEX: u32 = 0x197;
const LB_SELECT: u32 = 0x186;
const LB_CURRENT: u32 = 0x188;
const LB_COUNT: u32 = 0x18b;

/// The lists whose rows are pressed.
fn list(id: i32) -> bool {
    matches!(
        id,
        LIST | FILES | LOG | POP_LIST | ANSWERS | HOME..=LAST_HOME
    )
}

fn button(id: i32) -> bool {
    matches!(
        id,
        REFRESH
            | town::FIRST..=town::AFTER
            | chat::SEND
            | chat::REVIEW
            | chat::CANCEL
            | chat::ASK..=chat::LAST_ASK
            | HOME_MARK..=SHUT
            | NEW..=LAST_SIGN
            | CHANGES
            | PICK..=LAST_PICK
            | TAB_CHANGES..=PANEL_SHUT
            | REPLY
            | PICTURES
            | ADD
            | LATER
            | PLACE
            | OPEN
            | PANE_JOBS..=PANE_SIDE
            | GATE_ANSWER..=LAST_GATE_ANSWER
    ) || camera::CONTROLS.contains(&id)
}

/// The fields he writes in: letters there are his words and never a key.
fn field(id: i32) -> bool {
    matches!(id, SEARCH | chat::DRAFT | POP_FIND | GATE_NAME)
}

/// The parts of the card over the message box. While one of them has the keyboard the card's
/// keys answer bare; from anywhere else they answer with Alt, and a bare letter is never one.
fn on_card(id: i32) -> bool {
    matches!(
        id,
        chat::REVIEW | chat::ASK..=chat::LAST_ASK | QUESTION | ANSWERS | REPLY
    )
}
/// Whether a card's letter or digit answers: with Alt from wherever the keyboard is, bare only
/// while the card has it, and never with Ctrl. A letter he types in a field is his word.
fn card_key(alt: bool, ctrl: bool, on_card: bool) -> bool {
    !ctrl && (alt || on_card)
}

fn dialog_input(kind: u32, key: usize, id: i32) -> bool {
    field(id)
        || list(id)
        || matches!(id, chat::HISTORY | DIFF)
        || !(kind == 0x102 || kind == KEY_DOWN && matches!(key, 0x26 | 0x28))
}

fn enter_click(id: i32) -> bool {
    // The attached pictures take Enter themselves: it is for the one the ring is on.
    button(id) && id != PICTURES && !(town::FIRST..=town::LAST).contains(&id)
}

fn repeat_press(id: i32) -> bool {
    id == SKY
        || button(id)
            && !matches!(
                id,
                chat::ASK..=chat::LAST_ASK
                    | GATE_ANSWER..=LAST_GATE_ANSWER
                    | GAUGE..=LAST_GAUGE
            )
}

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain([0]).collect()
}

pub fn error(message: &str) {
    unsafe {
        MessageBoxW(0, wide(message).as_ptr(), wide("Stead").as_ptr(), 0x10);
    }
}

struct Template(Vec<u16>);

impl Template {
    fn align(&mut self) {
        if !self.0.len().is_multiple_of(2) {
            self.0.push(0);
        }
    }
    fn number(&mut self, value: u32) {
        self.0.extend([value as u16, (value >> 16) as u16]);
    }
    fn add(&mut self, id: i32, class: u16, caption: &str, style: u32, edge: bool) {
        const CLIP_SIBLINGS: u32 = 0x0400_0000;
        self.align();
        let style = if class == 0x80 { style | 11 } else { style };
        // Controls may lie over one another (a picker's list, the card): each keeps clear of
        // those above it. The town alone paints what stands over it, in one pass.
        let clip = if id == SKY { 0 } else { CLIP_SIBLINGS };
        self.number(style | 0x40000000 | clip);
        self.number(if edge && paint::contrast() { 0x200 } else { 0 });
        self.0.extend([0, 0, 1, 1, id as u16]);
        if id == chat::HISTORY {
            self.0.extend(wide("RichEdit50W"));
        } else {
            self.0.extend([0xffff, class]);
        }
        self.0.extend(wide(caption));
        self.0.push(0);
        self.0[4] += 1;
    }
    /// A label the window draws itself; `tab` lets it take the pointer and hold a tip.
    fn drawn(&mut self, id: i32, name: &str) {
        self.add(id, LABEL, name, 13 | 0x100, false);
    }
    fn press(&mut self, id: i32, name: &str, tab: bool) {
        self.add(id, BUTTON, name, if tab { TAB } else { 0 }, false);
    }
    /// A list whose rows the window draws: `rows` 0x10 for rows of one height, 0x20 for others.
    fn rows(&mut self, id: i32, rows: u32, wide: bool) {
        const SCROLLS_SIDEWAYS: u32 = 0x0010_0000;
        let sideways = if wide { SCROLLS_SIDEWAYS } else { 0 };
        self.add(id, LISTBOX, "", TAB | 0x0020_0141 | rows | sideways, false);
    }
    fn dialog(sample: bool) -> Vec<u32> {
        let mut t = Template(Vec::new());
        t.number(0x02cf0840);
        t.number(0);
        t.0.extend([0, 0, 0, 530, 266, 0, 0]);
        t.0.extend(wide(if sample { "Stead · sample" } else { "Stead" }));
        t.0.push(10);
        t.0.extend(wide(typefaces::MONO));
        // The first stands over the next wherever two meet.
        t.add(COVER, LABEL, "", 13, false);
        t.add(POP_FIND, EDIT, "", FIELD, false);
        t.rows(POP_LIST, 0x20, false);
        t.drawn(POP, "");
        t.drawn(PLAN_CARD, "");
        t.press(HOME_MARK, "Home", true);
        for id in GAUGE..=LAST_GAUGE {
            t.press(id, "", true);
        }
        t.press(MINIMISE, "Minimise", false);
        t.press(MAXIMISE, "Maximise", false);
        t.press(SHUT, "Close", false);
        t.drawn(SEAM, "Town height");
        town::controls(&mut t);
        t.add(SEARCH, EDIT, "", FIELD, false);
        t.press(NEW, "New", true);
        t.rows(LIST, 0x20, false);
        t.press(PANE_JOBS, "Jobs", true);
        t.press(PANE_TALK, "Conversation", true);
        t.press(PANE_SIDE, "Changes", true);
        t.drawn(HEAD, "");
        t.press(PLACE, "", true);
        t.press(CHANGES, "Changes", true);
        chat::add_controls(&mut t);
        for id in PICK..=LAST_PICK {
            t.press(id, "", true);
        }
        t.press(TAB_CHANGES, "Changes", true);
        t.press(TAB_LOG, "Log", true);
        t.press(OPEN, "Open in your editor", true);
        t.press(PANEL_SHUT, "Close panel", true);
        t.rows(FILES, 0x10, false);
        t.rows(DIFF, 0x10, true);
        t.rows(LOG, 0x20, false);
        t.drawn(EDGE, "Panel width");
        for i in 0..3 {
            t.drawn(HOME_HEAD + i, "");
            t.rows(HOME + i, 0x10, false);
        }
        t.press(REFRESH, "Try again", true);
        t.drawn(GATE, "");
        t.add(GATE_NAME, EDIT, "", FIELD, false);
        for id in GATE_ANSWER..=LAST_GATE_ANSWER {
            t.press(id, "", true);
        }
        t.align();
        t.0.as_chunks::<2>()
            .0
            .iter()
            .map(|pair| u32::from(pair[0]) | (u32::from(pair[1]) << 16))
            .collect()
    }
}

const LABEL: u16 = 0x82;
const BUTTON: u16 = 0x80;
const EDIT: u16 = 0x81;
const LISTBOX: u16 = 0x83;
const TAB: u32 = 0x10000;

struct Window(Handle);

impl Drop for Window {
    fn drop(&mut self) {
        unsafe {
            DestroyWindow(self.0);
        }
    }
}

impl Window {
    fn new(sample: bool, check: bool) -> Outcome<(Self, bool)> {
        room::refresh_scale();
        let template = Template::dialog(sample);
        unsafe {
            SetProcessDpiAwarenessContext(-4);
        }
        let w = unsafe {
            CreateDialogIndirectParamW(
                GetModuleHandleW(std::ptr::null()),
                template.as_ptr(),
                0,
                dialog_proc,
                0,
            )
        };
        if w == 0 {
            return Err("Windows could not create the native workspace.");
        }
        let window = Self(w);
        room::resize_text(w);
        paint::initialize(w);
        window.init_chat();
        tips::install(&window);
        // Files let go over the window are taken in by the message box.
        unsafe { pictures::DragAcceptFiles(w, 1) };
        text_menu::install(&window);
        seam::load(check);
        frame::install(&window);
        let restored = if check { None } else { placement::restore(w) };
        if restored.is_none() {
            window.fit_work_area();
        }
        for id in [SEARCH, POP_FIND] {
            window.send(id, 0x00c5, 256, 0);
        }
        window.send(GATE_NAME, 0x00c5, 60, 0);
        layout(w);
        Ok((window, restored.unwrap_or(false)))
    }
    fn fit_work_area(&self) {
        let mut monitor = Monitor {
            size: size_of::<Monitor>() as u32,
            ..Default::default()
        };
        let mut r = Rect::default();
        unsafe {
            if GetMonitorInfoW(MonitorFromWindow(self.0, 2), &mut monitor) == 0
                || GetWindowRect(self.0, &mut r) == 0
            {
                return;
            }
            let area = monitor.work;
            let dpi = display_dpi(self.0).max(96) as i32;
            let text = room::target_dpi(dpi as u32);
            let width = (OPENING[0] * dpi / 96)
                .max(420 * text / 96)
                .min(area.right - area.left);
            let height = (OPENING[1] * dpi / 96)
                .max(465 * text / 96)
                .min(area.bottom - area.top);
            let x = r.left.clamp(area.left, area.right - width);
            let y = r.top.clamp(area.top, area.bottom - height);
            SetWindowPos(self.0, 0, x, y, width, height, 0x14);
        }
    }
    fn child(&self, id: i32) -> Handle {
        unsafe { GetDlgItem(self.0, id) }
    }
    fn send(&self, id: i32, kind: u32, a: usize, b: isize) -> isize {
        unsafe { SendMessageW(self.child(id), kind, a, b) }
    }
    fn text(&self, id: i32, value: &str) {
        if id == chat::HISTORY {
            self.review_text(value);
            return;
        }
        let changed = id == chat::NOTE && !value.is_empty() && self.value(id) != value;
        unsafe {
            SetWindowTextW(self.child(id), wide(value).as_ptr());
        }
        chat::scroll_bar(self.0, id);
        if changed {
            access::announce(self.0, value, false);
        }
    }
    /// The words of a control, set only when they change: a control that stays as it is does not
    /// paint again.
    fn say(&self, id: i32, value: &str) -> bool {
        if self.value(id) == value {
            return false;
        }
        unsafe {
            SetWindowTextW(self.child(id), wide(value).as_ptr());
        }
        true
    }
    fn value(&self, id: i32) -> String {
        let len = unsafe { GetWindowTextLengthW(self.child(id)) }.clamp(0, 150000);
        let mut text = vec![0u16; len as usize + 1];
        let n = unsafe { GetWindowTextW(self.child(id), text.as_mut_ptr(), text.len() as i32) };
        String::from_utf16_lossy(&text[..n.max(0) as usize])
    }
    fn focus(&self, id: i32) {
        let id = gate::instead_of(self.0, id);
        unsafe {
            SetFocus(self.child(id));
        }
    }
    fn enable(&self, id: i32, on: bool) {
        unsafe {
            EnableWindow(self.child(id), i32::from(on));
        }
    }
    fn enabled(&self, id: i32) -> bool {
        unsafe { IsWindowEnabled(self.child(id)) != 0 }
    }
}

// Windows dispatches messages itself between WM_ENTERSIZEMOVE and WM_EXITSIZEMOVE.
#[derive(Default)]
struct Events {
    app: RefCell<Option<App>>,
    only: Cell<Option<notice::Only>>,
    next_frame: Cell<Option<Instant>>,
    resize: Cell<bool>,
    retint: Cell<bool>,
    error: Cell<Option<&'static str>>,
    deferred: RefCell<Vec<(u32, usize, isize)>>,
}
thread_local! {
    static EVENTS: Events = Events::default();
}

fn moving() -> bool {
    EVENTS.with(|events| events.next_frame.get().is_some())
}

impl Events {
    fn begin_move(&self, w: Handle) {
        room::leave_town();
        self.next_frame.set(Some(Instant::now()));
        unsafe {
            KillTimer(w, town::CLOCK);
            SetTimer(w, MOVE_TIMER, MOVE_FRAME_MS.div_ceil(2), 0);
        }
    }

    fn queue_frame(&self, w: Handle) {
        self.queue_if_due(Instant::now(), || unsafe {
            PostMessageW(w, MOVE_FRAME, 0, 0) != 0
        });
    }

    fn queue_if_due(&self, now: Instant, post: impl FnOnce() -> bool) {
        if self.next_frame.get().is_some_and(|next| now >= next) && post() {
            self.next_frame
                .set(Some(now + Duration::from_millis(MOVE_FRAME_MS.into())));
        }
    }

    fn fit_pending(&self, w: Handle) {
        if self.resize.take() {
            if room::resize_text(w) {
                paint::fonts(w);
            }
            layout(w);
        }
    }

    fn pulse(&self, w: Handle, tick: bool) {
        if self.error.get().is_some() {
            return;
        }
        let Ok(mut slot) = self.app.try_borrow_mut() else {
            return;
        };
        let Some(app) = slot.as_mut().filter(|app| app.window.0 == w && !app.check) else {
            return;
        };
        if tick {
            self.fit_pending(w);
        }
        if let Err(reason) = app.move_update(tick) {
            self.error.set(Some(reason));
        }
    }

    fn end_move(&self, w: Handle) {
        self.next_frame.set(None);
        unsafe {
            KillTimer(w, MOVE_TIMER);
            for (kind, value, more) in self.deferred.take() {
                PostMessageW(w, kind, value, more);
            }
            PostMessageW(w, VIEW_CHANGED, 0, 0);
            PostMessageW(w, SAVE_PLACEMENT, 0, 0);
        }
    }
}

/// Whether this message is another window of the same home, asking this one to come forward.
fn called(kind: u32) -> bool {
    EVENTS.with(|events| {
        let only = events.only.take();
        let called = only.as_ref().is_some_and(|only| only.calls(kind));
        events.only.set(only);
        called
    })
}

unsafe extern "system" fn dialog_proc(w: Handle, kind: u32, a: usize, b: isize) -> isize {
    if let Some(result) = paint::message(w, kind, a, b) {
        return result;
    }
    // The window's own title bar answers with a value Windows reads from the dialog.
    if let Some(result) = frame::message(w, kind, a, b) {
        unsafe { SetWindowLongPtrW(w, 0, result) };
        return 1;
    }
    if called(kind) {
        notice::forward(w);
        return 1;
    }
    match kind {
        0x0110 => 1,
        notice::TOUCHED => {
            notice::touched(w, b);
            1
        }
        0x0231 => {
            EVENTS.with(|events| events.begin_move(w));
            1
        }
        0x0232 => {
            EVENTS.with(|events| events.end_move(w));
            1
        }
        0x0113 if a == MOVE_TIMER => {
            EVENTS.with(|events| events.queue_frame(w));
            1
        }
        0x0216 => {
            EVENTS.with(|events| events.queue_frame(w));
            0
        }
        MOVE_FRAME if moving() => {
            EVENTS.with(|events| events.pulse(w, true));
            1
        }
        UPDATE if moving() => {
            EVENTS.with(|events| events.pulse(w, false));
            1
        }
        ACTION | ACTIVATED | SYSTEM_LIGHT | notice::PRESSED if moving() => {
            EVENTS.with(|events| events.deferred.borrow_mut().push((kind, a, b)));
            1
        }
        0x0020 if b as u16 == 1 && a as Handle != w && room::cursor_over(a as Handle) => {
            unsafe { SetWindowLongPtrW(w, 0, 1) };
            1
        }
        0x002c if b != 0 => {
            rail::measure(w, b);
            1
        }
        0x004e if b != 0 && unsafe { tips::label(w, b) } => 1,
        0x1a | 0x15 => {
            if room::refresh_scale() {
                placement::fit_text(w);
            }
            room::resize_text(w);
            paint::fonts(w);
            layout(w);
            paint::system_colors(w);
            unsafe {
                PostMessageW(w, SYSTEM_LIGHT, 0, 0);
            }
            0
        }
        0x0006 => {
            // In front or behind: the town's ambient art runs quicker while the window is in front.
            camera::set_active(a & 0xffff != 0);
            unsafe {
                PostMessageW(w, ACTIVATED, 0, 0);
            }
            0
        }
        0x0005 => {
            EVENTS.with(|events| {
                events.resize.set(true);
                if moving() {
                    events.queue_frame(w);
                } else {
                    events.fit_pending(w);
                    unsafe { PostMessageW(w, VIEW_CHANGED, 0, 0) };
                }
            });
            1
        }
        0x001e | 0x0218 => {
            unsafe {
                PostMessageW(w, SYSTEM_LIGHT, 0, 0);
            }
            0
        }
        0x0024 if b != 0 => {
            let dpi = room::target_dpi(unsafe { display_dpi(w) });
            unsafe {
                let mut minimum = [420 * dpi / 96, 465 * dpi / 96];
                let mut monitor = Monitor {
                    size: size_of::<Monitor>() as u32,
                    ..Default::default()
                };
                if GetMonitorInfoW(MonitorFromWindow(w, 2), &mut monitor) != 0 {
                    minimum[0] = minimum[0].min(monitor.work.right - monitor.work.left);
                    minimum[1] = minimum[1].min(monitor.work.bottom - monitor.work.top);
                }
                (*(b as *mut Sizing)).min_track = minimum;
            }
            1
        }
        0x02e0 if b != 0 => {
            let r = unsafe { &*(b as *const Rect) };
            unsafe {
                SetWindowPos(
                    w,
                    0,
                    r.left,
                    r.top,
                    r.right - r.left,
                    r.bottom - r.top,
                    0x14,
                );
            }
            room::resize_text(w);
            paint::fonts(w);
            layout(w);
            unsafe {
                PostMessageW(w, VIEW_CHANGED, 0, 0);
            }
            1
        }
        0x0018 | 0x0212 => {
            unsafe {
                PostMessageW(w, VIEW_CHANGED, 0, 0);
            }
            0
        }
        0x0010 => {
            unsafe {
                PostMessageW(w, ACTION, CLOSE as usize, 0);
            }
            1
        }
        COMMAND => {
            let id = (a & 0xffff) as i32;
            let code = a >> 16;
            // (A sample's own way to attach one of its pictures is a command with no button.)
            if code == 0 && (button(id) || id == 2 || id == ATTACH_SAMPLE)
                || code == 0x300 && field(id)
            {
                unsafe {
                    PostMessageW(w, ACTION, a, 0);
                }
            }
            1
        }
        _ => 0,
    }
}

const READER_OFFLINE: &str = "Not connected.";
/// The window's opening size in logical pixels: the size the drawings are made at.
const OPENING: [i32; 2] = [1280, 750];
const READER_GRACE: Duration = Duration::from_secs(5);

/// A field of one line. Windows places the words of a many-lined one alone, so it is one, with no
/// second line to go to.
const FIELD: u32 = TAB | 0x84;

thread_local! {
    /// The scale a sample stands in for a screen's own, so each can be seen on any screen.
    static SCALE: Cell<Option<u32>> = const { Cell::new(None) };
}
unsafe fn display_dpi(w: Handle) -> u32 {
    SCALE
        .get()
        .map_or_else(|| unsafe { system_dpi(w) }, |percent| percent * 96 / 100)
}

/// Which sample the reader plays.
#[derive(Clone, Copy, PartialEq, Eq, Default)]
pub enum Sample {
    #[default]
    Quiet,
    /// A creature comes with a question, and the open job asks before it runs a command.
    Request,
    Busy,
    /// One creature and no jobs: a new person's first window.
    Empty,
    /// The engine goes away once, a few seconds in, and comes back by itself.
    Away,
    /// The first minute, from this one of its cards on.
    First(&'static str),
}
/// Where the sample's first minute can begin. `hatch` answers the creature's card by itself, and
/// `update` the engine's.
pub const FIRST: [&str; 7] = [
    "engine", "consent", "creature", "project", "program", "hatch", "update",
];

struct Reader {
    sample: Sample,
    last: bool,
    folder: Option<std::ffi::OsString>,
    process: Child,
    input: Option<SyncSender<String>>,
    output: Receiver<Reply>,
}
impl Reader {
    fn start(window: &Window, folder: Option<&OsStr>, last: bool, sample: Sample) -> Outcome<Self> {
        let path = std::env::current_exe()
            .map_err(|_| "Cannot locate the workspace reader.")?
            .with_file_name("stead-reader.exe");
        let reader_lock = crate::verify::reader(&path)?;
        let mut command = Command::new(&path);
        command.current_dir(path.parent().ok_or("Cannot locate the reader directory.")?);
        for (name, kind) in [
            ("STEAD_NATIVE_BUSY", Sample::Busy),
            ("STEAD_NATIVE_REQUEST", Sample::Request),
            ("STEAD_NATIVE_EMPTY", Sample::Empty),
            ("STEAD_NATIVE_AWAY", Sample::Away),
        ] {
            let on = folder.is_none() && !last && sample == kind;
            command.env(name, if on { "1" } else { "0" });
        }
        let first = match sample {
            Sample::First(card) if folder.is_none() && !last => card,
            _ => "",
        };
        command.env("STEAD_NATIVE_FIRST", first);
        match folder {
            Some(path) => command.arg("--workspace").arg(path),
            None if last => command.arg("--last"),
            None => command.arg("--sample"),
        };
        let mut process = command
            .creation_flags(0x08000000)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| "Could not start stead-reader.exe. Keep the preview files together.")?;
        drop(reader_lock);
        let mut pipe = process.stdin.take().ok_or("No reader input.")?;
        let mut stream = BufReader::new(process.stdout.take().ok_or("No reader output.")?);
        let (input, commands) = mpsc::sync_channel::<String>(16);
        let (events, output) = mpsc::sync_channel(REPLY_CAPACITY);
        let address = window.0;
        let skins = scene::skin_count();
        thread::spawn(move || {
            while let Ok(command) = commands.recv() {
                if writeln!(pipe, "{command}").is_err() {
                    break;
                }
            }
        });
        thread::spawn(move || {
            loop {
                let reply = read_reply(&mut stream, skins).unwrap_or(Reply::Lost);
                let end = matches!(reply, Reply::Lost);
                if events.send(reply).is_err() {
                    break;
                }
                if unsafe { PostMessageW(address, UPDATE, 0, 0) } == 0 || end {
                    break;
                }
            }
        });
        Ok(Self {
            folder: folder.map(OsStr::to_owned),
            sample,
            last,
            process,
            input: Some(input),
            output,
        })
    }
    fn send(&self, s: impl Into<String>) -> Outcome {
        self.input
            .as_ref()
            .ok_or(READER_OFFLINE)?
            .try_send(s.into())
            .map_err(|_| READER_OFFLINE)
    }
    fn stop(&mut self) {
        if self.input.take().is_none() {
            return;
        }
        let end = Instant::now() + READER_GRACE;
        while Instant::now() < end {
            if matches!(self.process.try_wait(), Ok(Some(_))) {
                return;
            }
            thread::sleep(Duration::from_millis(10));
        }
        let _ = self.process.kill();
        let _ = self.process.wait();
    }
}

impl Drop for Reader {
    fn drop(&mut self) {
        self.stop();
    }
}

struct App {
    reader: Reader,
    names: access::Names,
    window: Window,
    jobs: Jobs,
    lists: [HomeList; 3],
    plans: Vec<Plan>,
    signs: (u64, Vec<Sign>),
    town: Town,
    chat: Chat,
    side: panel::Side,
    picker: picker::Picker,
    plan: plans::Card,
    gate: gate::Standing,
    /// The home page shows, rather than a job.
    home: bool,
    /// Which pane a narrow window shows.
    pane: room::Pane,
    connected: bool,
    /// The engine went away and the reader is looking for it: all that stands stays as it was.
    away: bool,
    loading: bool,
    notice: notice::Notice,
    check: bool,
    step: check::Step,
    sample: bool,
    /// The conversation has the keyboard: its ring and its key caps show.
    reads: bool,
    /// What an `@` in the message box names, and its list.
    at: at::At,
    /// The one place anything outside the window is started from.
    outside: out::Seam,
    /// The reader was told where Windows' record says his editors are.
    told_installed: bool,
}

pub fn run(
    folder: Option<&OsStr>,
    last: bool,
    check: bool,
    sample: Sample,
    scale: Option<u32>,
) -> Outcome {
    SCALE.set(scale);
    // A sample, the build's check and a window for one folder stand beside whatever is open.
    if last && !check {
        let Some(only) = notice::Only::claim() else {
            return Ok(());
        };
        EVENTS.with(|events| events.only.set(Some(only)));
    }
    let _fonts = typefaces::load()?;
    transcript::load()?;
    let (window, maximized) = Window::new(folder.is_none(), check)?;
    let names = access::Names::install(window.0)?;
    transcript::no_caret(&window, chat::HISTORY);
    let reader = Reader::start(&window, folder, last, sample)?;
    if check {
        if unsafe { SetTimer(window.0, 1, 15000, 0) } == 0 {
            return Err("Could not set a deadline.");
        }
    } else {
        unsafe {
            ShowWindow(window.0, if maximized { 3 } else { 1 });
        }
    }
    let mut app = App {
        reader,
        names,
        window,
        jobs: Jobs::default(),
        lists: Default::default(),
        plans: Vec::new(),
        signs: Default::default(),
        town: Town::default(),
        chat: Chat::default(),
        side: panel::Side::default(),
        picker: picker::Picker::default(),
        plan: plans::Card::default(),
        gate: gate::Standing::default(),
        home: true,
        pane: room::Pane::Talk,
        connected: false,
        away: false,
        loading: false,
        notice: notice::Notice::default(),
        check,
        step: check::Step::default(),
        sample: folder.is_none() && !last,
        reads: false,
        at: at::At::default(),
        // A sample and the build's check start nothing outside the window, for as long as
        // they run: they note what they would have started.
        outside: out::Seam::new(check || (folder.is_none() && !last)),
        told_installed: false,
    };
    app.refresh()?;
    if !check || app.sample {
        app.town_view();
    }
    EVENTS.with(|events| {
        events.app.replace(Some(app));
        let result = loop {
            match events.run() {
                Err(READER_OFFLINE) if !check => {
                    events.app.borrow_mut().as_mut().unwrap().reader_lost()
                }
                outcome => break outcome,
            }
        };
        if !check && let Some(app) = events.app.borrow_mut().as_mut() {
            app.drop_notice();
            unsafe {
                ShowWindow(app.window.0, 0);
            }
        }
        drop(events.app.take());
        result
    })
}

impl Events {
    fn run(&self) -> Outcome {
        let mut message = Message::default();
        loop {
            if let Some(reason) = self.error.take() {
                return Err(reason);
            }
            let window = {
                let mut slot = self.app.borrow_mut();
                let app = slot.as_mut().unwrap();
                self.fit_pending(app.window.0);
                if self.retint.take() {
                    transcript::retint(app.window.0);
                }
                app.update_tools();
                if app.drain_replies()? {
                    return Ok(());
                }
                app.update_places();
                app.window.0
            };
            let code = unsafe { GetMessageW(&mut message, 0, 0, 0) };
            if code < 0 {
                return Err("Windows could not deliver an event.");
            }
            if code == 0 {
                return Ok(());
            }
            let mut slot = self.app.borrow_mut();
            let app = slot.as_mut().unwrap();
            if message.hwnd == app.window.0 {
                match message.kind {
                    UPDATE => continue,
                    SAVE_PLACEMENT if !app.check => {
                        placement::save(app.window.0);
                        continue;
                    }
                    SYSTEM_LIGHT => {
                        app.refresh_motion();
                        app.town.camera.refresh_light(&app.window);
                        app.draw_blocks()?;
                        continue;
                    }
                    notice::PRESSED => {
                        app.open_noticed()?;
                        continue;
                    }
                    ACTIVATED => {
                        app.end_notice();
                        app.reset_review();
                        app.reset_gate();
                        // Brought forward: a town that slept under other windows draws again.
                        app.schedule_town();
                        app.draw_blocks()?;
                        continue;
                    }
                    VIEW_CHANGED => {
                        app.close_stall_plan();
                        app.settle_side()?;
                        app.schedule_town();
                        app.draw_blocks()?;
                        continue;
                    }
                    0x0113 if message.w == paint::PRESS_TIMER => {
                        unsafe {
                            KillTimer(app.window.0, paint::PRESS_TIMER);
                        }
                        app.window.repaint(&paint::lapsed_presses());
                        continue;
                    }
                    0x0113 if message.w == room::LEAVE_TIMER => {
                        unsafe {
                            KillTimer(app.window.0, room::LEAVE_TIMER);
                        }
                        continue;
                    }
                    0x0113 if message.w == town::CLOCK => {
                        app.town_tick()?;
                        continue;
                    }
                    0x0113 if message.w == motion::TIMER => {
                        let w = app.window.0;
                        if motion::tick(w, app.window.child(chat::HISTORY)) {
                            room::stale();
                            app.compose();
                            room::fit_labels(app);
                            app.focus_gate();
                            if app.check_step()? {
                                return Ok(());
                            }
                        }
                        continue;
                    }
                    0x0113 if message.w == chat::REVIEW_TIMER => {
                        app.arm_answers();
                        continue;
                    }
                    ACTION => {
                        let id = (message.w & 0xffff) as i32;
                        if id == CLOSE {
                            if app.can_leave() {
                                if !app.check {
                                    placement::save(app.window.0);
                                }
                                return Ok(());
                            }
                            continue;
                        }
                        if message.w >> 16 == PRESSED_ROW {
                            app.press_row(id, message.l as usize)?;
                        } else {
                            app.command(id, message.w >> 16)?;
                        }
                        continue;
                    }
                    0x0113 if app.check => return Err("Native check timed out."),
                    _ => {}
                }
            }
            if message.kind == 0x203 {
                let id = unsafe { GetDlgCtrlID(message.hwnd) };
                if repeat_press(id) && message.hwnd == app.window.child(id) {
                    message.kind = 0x201;
                }
            }
            if matches!(message.kind, KEY_DOWN | ALT_KEY_DOWN | 0x201) {
                paint::input(message.kind != 0x201);
            }
            if message.kind == 0x2a3 && scene::hover(None, false) {
                app.window.repaint(&[SKY]);
            }
            if message.kind == 0x201 {
                app.pressed_outside(message.hwnd);
                app.press_beside_plan(message.hwnd);
                rail::pressed(&message);
                let id = unsafe { GetDlgCtrlID(message.hwnd) };
                if button(id) && message.hwnd == app.window.child(id) {
                    paint::press(id);
                }
            }
            if matches!(message.kind, 0x200 | 0x2a3 | 0x201) {
                room::pointer(app.window.0, &message);
                app.update_tools();
            }
            // The gauges are part of the title bar: a right press on one brings its menu.
            frame::pass_on(app.window.0, &mut message);
            if app.drag_edge(&message) {
                continue;
            }
            if app.town.open
                && !app.reviewing()
                && matches!(message.kind, 0x200..=0x202)
                && app.scene_input(&message)?
            {
                continue;
            }
            if message.kind == 0x202 {
                rail::released(app.window.0, &message);
                // The pointer may have put the caret into the words after an `@`, or out.
                if message.hwnd == app.window.child(chat::DRAFT) && app.names_files() {
                    unsafe {
                        PostMessageW(app.window.0, ACTION, AT_CARET as usize, 0);
                    }
                }
            }
            // A press in the conversation opens a step, copies a block or says where a link
            // leads; the control still has the message, for its own selecting.
            if matches!(message.kind, 0x201 | 0x202)
                && message.hwnd == app.window.child(chat::HISTORY)
            {
                let point = [message.l as i16 as i32, (message.l >> 16) as i16 as i32];
                app.talk_pointer(message.kind, point)?;
            }
            // Files let go over the window: pictures are attached, other files' paths written.
            if message.kind == 0x233 && message.hwnd == app.window.0 {
                let files = pictures::dropped(message.w as Handle, true);
                app.take_in(pictures::Brought::Files(files))?;
                continue;
            }
            // The tip a press raised goes with the next press, key or turn of the wheel, and
            // when the pointer leaves where it was.
            match message.kind {
                0x201 | 0x204 | 0x20a | KEY_DOWN | ALT_KEY_DOWN => tips::hush(false),
                0x200 => tips::hush(true),
                _ => {}
            }
            // Where a link leads shows as soon as the pointer is on it, before any press.
            if matches!(message.kind, 0x200 | 0x2a3)
                && message.hwnd == app.window.child(chat::HISTORY)
            {
                // Not while he drags to select, nor once the pointer has left.
                let over = message.kind == 0x200 && message.w & 1 == 0;
                let point = [message.l as i16 as i32, (message.l >> 16) as i16 as i32];
                app.talk_hover(over.then_some(point));
            }
            if message.kind == 0x201 || message.kind == KEY_DOWN && matches!(message.w, 9 | 0x75) {
                room::took_keyboard();
            }
            if message.kind == 0x20e && panel::wheel(app.window.0, &message) {
                continue;
            }
            if matches!(message.kind, KEY_DOWN | ALT_KEY_DOWN) {
                room::keyboard();
                let alt = message.kind == ALT_KEY_DOWN;
                if app.keyboard(message.w, message.l & (1 << 30) != 0, alt)? {
                    continue;
                }
            }
            if matches!(message.kind, KEY_DOWN | 0x102)
                && !dialog_input(message.kind, message.w, unsafe { GetDlgCtrlID(GetFocus()) })
            {
                continue;
            }
            drop(slot);
            unsafe {
                if IsDialogMessageW(window, &mut message) == 0 {
                    TranslateMessage(&message);
                    DispatchMessageW(&message);
                }
            }
        }
    }
}

impl App {
    /// The window is in front of him, so a press or a key in it is his and meant for it. The
    /// offline sample, which answers nothing real, also counts a window that is its desktop's
    /// own active one: it is filmed on a desktop no screen shows, where none is ever in front.
    fn in_front(&self) -> bool {
        let w = self.window.0;
        unsafe { GetForegroundWindow() == w || self.sample && GetActiveWindow() == w }
    }
    fn update_places(&mut self) {
        room::fit_labels(self);
        room::town_pointer(self);
        self.show_keys();
        transcript::fit_owed(self.window.0);
    }
    /// Whether the card has the keyboard: one of its parts does, or the whole request shows.
    fn card_has_keys(&self, focus: i32) -> bool {
        self.reviewing() || on_card(focus)
    }
    /// The caps on the card show the keys that answer where the keyboard is at this moment.
    fn show_keys(&mut self) {
        // The conversation's ring and its key caps show only while it has the keyboard.
        let reads = self.focused() == chat::HISTORY;
        if reads != self.reads {
            self.reads = reads;
            if !reads {
                transcript::ring_off(self.window.0);
            }
            self.window.repaint(&[chat::HISTORY]);
        }
        if cards::keyboard_on_card(self.card_has_keys(self.focused())) {
            self.window.repaint(&[chat::REVIEW, ANSWERS]);
            for id in chat::ASK..=chat::LAST_ASK {
                self.window.repaint(&[id]);
            }
        }
    }

    fn move_update(&mut self, tick: bool) -> Outcome {
        self.update_tools();
        if let Ok(reply) = self.reader.output.try_recv() {
            self.consume(reply)?;
        }
        if tick {
            self.request_frame()?;
        }
        self.update_places();
        Ok(())
    }

    fn reader_lost(&mut self) {
        self.reader.stop();
        self.connected = false;
        self.away = false;
        self.clear_town();
        self.loading = false;
        self.jobs = Jobs::default();
        self.chat_disconnected();
        // Its question went with it.
        if let Err(reason) = self.set_gate(0, None) {
            self.window.note(reason);
        }
        self.show_jobs();
        self.window.failure(READER_OFFLINE);
    }
    fn drain_replies(&mut self) -> Outcome<bool> {
        if self.reader.input.is_none() {
            return Ok(false);
        }
        for _ in 0..REPLY_CAPACITY {
            let Ok(reply) = self.reader.output.try_recv() else {
                return Ok(false);
            };
            if self.consume(reply)? {
                return Ok(true);
            }
        }
        unsafe {
            PostMessageW(self.window.0, UPDATE, 0, 0);
        }
        Ok(false)
    }
    fn focused(&self) -> i32 {
        let focus = unsafe { GetFocus() };
        if focus == 0 || focus == self.window.0 {
            0
        } else {
            unsafe { GetDlgCtrlID(focus) }
        }
    }
    fn keyboard(&mut self, key: usize, repeat: bool, alt: bool) -> Outcome<bool> {
        let down = |key: i32| unsafe { GetKeyState(key) } < 0;
        let (ctrl, shift) = (down(0x11), down(0x10));
        let focus = self.focused();
        if alt {
            return self.alt_key(key, repeat);
        }
        // A picture open large takes every key: Left and Right go between the message's
        // pictures, and any other closes it.
        if transcript::viewing() {
            if !repeat || matches!(key, 0x25 | 0x27) {
                transcript::view_key(self.window.0, key);
            }
            return Ok(true);
        }
        if repeat && (matches!(key, 0x1b | 0x0d | 0x74 | 0x75) || ctrl && key >= 0x41) {
            return Ok(true);
        }
        if ctrl && key == 0x57 {
            unsafe {
                PostMessageW(self.window.0, ACTION, CLOSE as usize, 0);
            }
            return Ok(true);
        }
        if self.picker.open() && self.picker_key(key, ctrl)? {
            return Ok(true);
        }
        if key == 0x1b && self.plan.hangs().is_some() {
            self.close_plan();
            return Ok(true);
        }
        if self.gate_key(key, repeat, ctrl, focus)? {
            return Ok(true);
        }
        if !field(focus) {
            self.record_review_key();
        }
        if key == 0x0d && !ctrl && enter_click(focus) {
            if self.window.enabled(focus) && town::shown(self.window.0, focus) {
                self.window.send(focus, 0xf5, 0, 0);
            }
            return Ok(true);
        }
        if key == 9 && !ctrl {
            room::tab(&self.window, shift);
            return Ok(true);
        }
        // The card's own keys, while it has the keyboard: a letter answers, an arrow moves the
        // ring from one answer to the next. A held key answers once.
        let on_card = self.card_has_keys(focus);
        if card_key(false, ctrl, on_card) {
            if let Some(id) = self.request_key(key) {
                if !repeat {
                    self.chat_command(id)?;
                }
                return Ok(true);
            }
            if matches!(key, 0x25..=0x28)
                && let Some(next) = self.ring(focus, key)
            {
                self.window.focus(next);
                return Ok(true);
            }
        }
        if self.reviewing() {
            return Ok(self.review_key(key));
        }
        // The attached pictures' own keys, and the key that adds one.
        if focus == PICTURES && !ctrl && self.strip_key(key)? {
            return Ok(true);
        }
        if ctrl && shift && key == 0x49 {
            if !repeat {
                self.add_pictures()?;
            }
            return Ok(true);
        }
        // A key that moves the caret in the message box may take it into the words after an
        // `@`, or out of them: the list of files follows once the box has moved it.
        if focus == chat::DRAFT && matches!(key, 0x21..=0x28) && self.names_files() {
            unsafe {
                PostMessageW(self.window.0, ACTION, AT_CARET as usize, 0);
            }
        }
        // Up in the empty message box takes back the latest of his words that wait.
        if key == 0x26 && !ctrl && !shift && self.back_key(focus, repeat)? {
            return Ok(true);
        }
        // The conversation's own keys, while it has the keyboard.
        if focus == chat::HISTORY && !ctrl && self.talk_key(key, repeat)? {
            return Ok(true);
        }
        // A selection that runs over a table is copied row by row, cell by cell.
        if focus == chat::HISTORY
            && ctrl
            && matches!(key, 0x43 | 0x2d)
            && let Some(text) = transcript::selected(self.window.0)
        {
            if !repeat && !self.check {
                transcript::to_clipboard(self.window.0, &text);
            }
            return Ok(true);
        }
        // Ctrl+Enter sends what he picked where a question takes several, from its card or from
        // the message box.
        if key == 0x0d && ctrl && self.asks_question() && (on_card || focus == chat::DRAFT) {
            self.answer_question()?;
            return Ok(true);
        }
        if key == 0x0d && (ctrl || !shift) && self.send_key(focus)? {
            return Ok(true);
        }
        if ctrl && let Some(id) = shortcut(key, shift) {
            if !repeat {
                self.act(id)?;
            }
            return Ok(true);
        }
        if card_key(false, ctrl, on_card)
            && (repeat && (0x31..=0x39).contains(&key) || self.question_key(key)?)
        {
            return Ok(true);
        }
        match key {
            0x74 => self.refresh()?,
            // F6 goes round the open job: the message box, the card where one stands, the
            // conversation.
            0x75 => {
                let card = self.card_stop().filter(|_| focus == chat::DRAFT);
                self.window.focus(match card {
                    Some(stop) if !self.home => stop,
                    None if !self.home && (focus == chat::DRAFT || on_card) => chat::HISTORY,
                    _ => chat::DRAFT,
                })
            }
            // Esc on the card gives the keyboard back to the message box, and answers nothing.
            0x1b if on_card && town::shown(self.window.0, chat::DRAFT) => {
                self.window.focus(chat::DRAFT)
            }
            0x1b if self.town.camera.mapped() && room::town_focus(self.window.0) => {
                self.move_camera(camera::MAP)?
            }
            0x1b => self.escape(focus)?,
            0x0d | 0x28 if focus == SEARCH => self.window.focus(LIST),
            0x0d if list(focus) && !ctrl => {
                let row = self.window.send(focus, LB_CURRENT, 0, 0);
                if row >= 0 {
                    self.press_row(focus, row as usize)?;
                }
            }
            0x25 | 0x27 if focus == DIFF => panel::sideways(self.window.child(DIFF), key == 0x27),
            _ if room::town_focus(self.window.0) || focus == 0 => {
                // A held key turns the town once: the turn finishes before another begins.
                let turning =
                    matches!(key, 0x25 | 0x27) && !(town::FIRST..=town::LAST).contains(&focus);
                if repeat
                    && (turning
                        || matches!(
                            key,
                            0x56 | 0x4d | 0x49 | 0x43 | 0x45 | 0x54 | 0x4c | 0xdb | 0xdd
                        ))
                {
                    return Ok(true);
                }
                return self.town_key(key, ctrl, focus);
            }
            _ => return Ok(false),
        }
        Ok(true)
    }
    /// Alt with a card's letter or digit answers it from wherever the keyboard is, a field
    /// too; with an arrow it sizes the town and the panel, with a number it shows a project's
    /// jobs. A chord taken here never reaches Windows, which would beep or open a menu.
    fn alt_key(&mut self, key: usize, repeat: bool) -> Outcome<bool> {
        let ctrl = unsafe { GetKeyState(0x11) } < 0;
        if card_key(true, ctrl, false)
            && let Some(id) = self.request_key(key)
        {
            if !repeat {
                self.chat_command(id)?;
            }
            return Ok(true);
        }
        if self.reviewing() {
            return Ok(false);
        }
        // A question's digits are its own while it stands.
        if card_key(true, ctrl, false) && (0x31..=0x39).contains(&key) && self.asks_question() {
            if !repeat {
                self.question_key(key)?;
            }
            return Ok(true);
        }
        match key {
            // Alt+Enter sends the other way while the open job works.
            0x0d => {
                if !repeat && !self.other_way_key(self.focused())? {
                    return Ok(false);
                }
            }
            0x26 | 0x28 => self.size_town(if key == 0x28 { 1 } else { -1 })?,
            0x24 => self.usual_town()?,
            0x25 | 0x27 if self.side.open.is_some() => {
                self.size_panel(if key == 0x25 { 1 } else { -1 })
            }
            0x23 => self.usual_panel(),
            0x31..=0x36 if !repeat => self.press_sign(key - 0x31)?,
            _ => return Ok(false),
        }
        Ok(true)
    }
    /// Esc, when neither a picker nor a review takes it: it leaves what he is in, and last the job.
    fn escape(&mut self, focus: i32) -> Outcome {
        if focus == SEARCH && !self.window.value(SEARCH).is_empty() {
            self.window.text(SEARCH, "");
            return self.find();
        }
        if matches!(focus, SEARCH | LIST) && self.home && self.pane == room::Pane::Jobs {
            return self.show_pane(room::Pane::Talk);
        }
        if self.side.open.is_some() && matches!(focus, TAB_CHANGES..=LOG) {
            return self.close_panel();
        }
        if self.home {
            self.window.focus(chat::DRAFT);
            return Ok(());
        }
        self.go_home()
    }
    /// An act named by its button, whether or not that button shows at this width.
    fn act(&mut self, id: i32) -> Outcome {
        if self.reviewing() {
            return self.chat_command(id);
        }
        match id {
            NEW | HOME_MARK => self.go_home()?,
            SKY => {
                self.town.tools = true;
                self.compose();
                self.window.focus(camera::LEFT);
            }
            // Home has no rail in a wide window: its lists are the jobs there, and finding one
            // opens the job that came last, with the rail beside it.
            LIST if self.home && !room::narrow(self.window.0) => {
                if let Some(first) =
                    (HOME..=LAST_HOME).find(|&id| self.window.send(id, LB_COUNT, 0, 0) > 0)
                {
                    self.window.focus(first);
                }
            }
            SEARCH | LIST => {
                if self.home && !room::narrow(self.window.0) {
                    self.open_last()?;
                }
                self.show_jobs_pane()?;
                self.window.focus(id);
                if id == SEARCH {
                    self.window.send(SEARCH, 0xb1, 0, -1);
                }
            }
            chat::DRAFT => {
                self.show_pane(room::Pane::Talk)?;
                self.window.focus(chat::DRAFT);
            }
            room::BETWEEN => {
                let rail = matches!(self.focused(), LIST | SEARCH | HOME..=LAST_HOME);
                self.act(if rail { chat::DRAFT } else { LIST })?;
            }
            CHANGES | PANE_SIDE => self.toggle_panel(panel::Tab::Changes)?,
            TAB_CHANGES => self.open_panel(panel::Tab::Changes)?,
            TAB_LOG => self.toggle_panel(panel::Tab::Log)?,
            PANEL_SHUT => self.close_panel()?,
            PANE_JOBS => self.show_pane(room::Pane::Jobs)?,
            PANE_TALK => self.show_pane(room::Pane::Talk)?,
            // The pickers are the message box's own, and go away with it.
            PICK..=LAST_PICK if self.home && gate::answers().is_some() => {}
            PICK..=LAST_PICK => self.open_picker((id - PICK) as usize)?,
            WORKSPACE => self.reader.send("folder")?,
            PLACE => self.open_place()?,
            OPEN => self.open_change()?,
            GAUGE => self.step_plan(),
            chat::STOP => self.stop()?,
            _ => {}
        }
        Ok(())
    }
    fn command(&mut self, id: i32, code: usize) -> Outcome {
        if self.reviewing() {
            return self.chat_command(id);
        }
        match id {
            SEARCH if code == 0x300 => self.find()?,
            POP_FIND if code == 0x300 => self.type_to_find()?,
            chat::DRAFT if code == 0x300 => self.words_changed(id)?,
            PASTED => self.pasted()?,
            AT_CARET => self.at_follow()?,
            ATTACH_SAMPLE if self.sample => self.attach_sample()?,
            ADD => self.press_add()?,
            PICTURES => self.strip_pressed()?,
            REFRESH => self.refresh()?,
            GATE_NAME => {
                self.window.repaint(&[GATE_NAME]);
                if code == 0x300 {
                    self.name_candidate();
                }
            }
            GATE_ANSWER..=LAST_GATE_ANSWER => self.answer_gate((id - GATE_ANSWER) as usize)?,
            MINIMISE | MAXIMISE | SHUT => frame::act(self.window.0, id),
            SIGN..=LAST_SIGN => self.press_sign((id - SIGN) as usize)?,
            GAUGE..=LAST_GAUGE => self.press_plan((id - GAUGE) as usize, false),
            TAB_LOG => self.open_panel(panel::Tab::Log)?,
            PANE_SIDE => self.show_pane(room::Pane::Side)?,
            NEW..=PANE_SIDE | HOME_MARK | PLACE | OPEN if id != REPLY => self.act(id)?,
            2 => self.escape(self.focused())?,
            town::FIRST..=town::AFTER | camera::FLAT..=camera::VIEW => self.town_press(id)?,
            _ => self.chat_command(id)?,
        }
        Ok(())
    }
    /// A row of a list was pressed, or taken by key.
    fn press_row(&mut self, id: i32, row: usize) -> Outcome {
        if self.reviewing() {
            return Ok(());
        }
        match id {
            LIST => {
                if let Some(key) = self.jobs.rows.get(row).map(|job| job.key.clone()) {
                    self.open_job(&key)?;
                }
            }
            HOME..=LAST_HOME => {
                let list = self.jobs.home((id - HOME + 1) as usize);
                if let Some(key) = list.get(row).map(|&at| self.jobs.rows[at].key.clone()) {
                    self.open_job(&key)?;
                }
            }
            POP_LIST => self.take_choice(row)?,
            FILES => self.choose_file(row)?,
            LOG => self.press_step(row)?,
            ANSWERS => self.pick_answer(row)?,
            _ => {}
        }
        Ok(())
    }
    /// The words in the find field: the reader finds, the window shows what it found.
    fn find(&mut self) -> Outcome {
        let typed = self.window.value(SEARCH);
        let hex = crate::conversation::hex(typed.trim()).filter(|hex| !hex.is_empty());
        self.window.repaint(&[SEARCH]);
        self.reader
            .send(format!("job-find {}", hex.as_deref().unwrap_or("-")))
    }
    /// The jobs came, or were found: the rail and home's lists hold them.
    fn show_jobs(&mut self) {
        rail::show(self);
        self.compose();
    }
    /// The system's folder dialog, for the reader that asked: it hears which folder he took, or
    /// that he closed it.
    fn choose(&mut self, title: &str) -> Outcome {
        let taken = if self.check {
            Ok(None)
        } else {
            folder::choose(self.window.0, title)
        };
        let path = match taken {
            Ok(path) => path,
            Err(reason) => {
                self.window.note(reason);
                None
            }
        };
        let path = path.and_then(|path| crate::conversation::hex(path.to_str()?));
        self.reader
            .send(format!("folder {}", path.as_deref().unwrap_or("-")))
    }
    fn refresh(&mut self) -> Outcome {
        if self.loading || !self.may_leave() {
            return Ok(());
        }
        if self.reader.input.is_none() {
            match Reader::start(
                &self.window,
                self.reader.folder.as_deref(),
                self.reader.last,
                self.reader.sample,
            ) {
                Ok(reader) => self.reader = reader,
                Err(reason) => {
                    self.window.failure(reason);
                    return Ok(());
                }
            }
            // A new reader knows nothing of the turns of the one before it, nor of where
            // Windows says his editors are.
            self.chat.forget();
            self.told_installed = false;
            self.home = true;
        }
        self.close_picker();
        self.loading = true;
        self.draw_town();
        self.window.note("Opening your stead…");
        self.reader.send("refresh")?;
        // Where pictures he has not sent yet are saved; the reader says only when asked.
        self.reader.send("drafts")
    }
    fn consume(&mut self, reply: Reply) -> Outcome<bool> {
        match reply {
            Reply::Blocks(revision, serial, frame, point) => {
                return self.blocks(revision, serial, frame, point);
            }
            Reply::Ahead(revision, serial, k, at, point, picture) => {
                self.ahead(revision, serial, k, at, point, picture);
            }
            Reply::Town(revision, people) => {
                self.residents(revision, people);
                self.draw_blocks()?;
                return self.check_step();
            }
            Reply::Talk(event) => {
                self.handle_chat(event)?;
                return self.check_step();
            }
            Reply::Wake(revision) => {
                if revision == self.town.revision && !self.check {
                    self.town.camera.wake();
                    self.draw_blocks()?;
                }
            }
            Reply::Malformed(kind) => {
                // The build's own check fails on any line it cannot read, whatever the line is.
                if self.check {
                    return Err("Could not read an update.");
                }
                if kind == "jobs" {
                    self.loading = false;
                } else if kind == "blocks" {
                    self.town.camera.discard_pending();
                    self.schedule_town();
                }
                if !self.reviewing() {
                    self.window.failure("Could not read an update.");
                }
            }
            Reply::Lost => return Err(READER_OFFLINE),
            Reply::Status(text) => {
                if !self.reviewing() {
                    self.window.note(&text);
                }
            }
            Reply::Unavailable(revision, reason) => {
                if self.check && reason.is_some() {
                    return Err("Could not read the requested workspace.");
                }
                if revision < self.jobs.revision {
                    return Ok(false);
                }
                self.connected = false;
                self.loading = false;
                self.away = reason.is_none();
                let Some(reason) = reason else {
                    // It comes back by itself: the town, the jobs, the conversation and his words
                    // stay as they are, and only sending waits.
                    self.release_pointer();
                    self.chat_waits();
                    self.window.note(COMING_BACK);
                    return self.check_step();
                };
                self.jobs = Jobs {
                    revision,
                    ..Jobs::default()
                };
                self.clear_town();
                self.chat_disconnected();
                self.show_jobs();
                self.window.failure(&reason);
            }
            Reply::Drafts(folder, ready) => {
                self.chat.folder = folder;
                self.chat.sample_pictures = ready;
            }
            Reply::Workspace(title) => {
                self.sample = false;
                unsafe {
                    SetWindowTextW(self.window.0, wide(&title).as_ptr());
                }
            }
            Reply::Folder(title) => self.choose(&title)?,
            Reply::News(news) => self.tell(news),
            Reply::Gate(serial, gate) => {
                self.set_gate(serial, gate)?;
                return self.check_step();
            }
            Reply::Lists(lists) => {
                self.lists = lists;
                rail::bind_lists(&self.lists);
                if let Err(reason) = rail::name_lists(&self.names) {
                    self.window.note(reason);
                }
                self.compose();
            }
            Reply::Plans(plans) => {
                self.plans = plans;
                self.show_gauges();
            }
            Reply::Signs(revision, signs) => {
                self.signs = (revision, signs);
                self.show_signs();
            }
            Reply::Jobs(jobs) => {
                let fresh = jobs.revision > self.jobs.revision;
                if fresh {
                    self.announce_updates(&jobs);
                }
                if !self.jobs.replace(jobs) {
                    return Ok(false);
                }
                self.connected = true;
                let away = std::mem::take(&mut self.away);
                if self.loading || away {
                    self.loading = false;
                    self.window.note("");
                    self.draw_town();
                    self.sync_controls();
                }
                self.show_jobs();
                self.visit_wanted()?;
                return self.check_step();
            }
        }
        Ok(false)
    }
}

/// What stands under the message box while the engine is looked for again.
const COMING_BACK: &str = "Stead's engine is starting again…";

/// The folder chooser, reached by its key and from the project picker.
const WORKSPACE: i32 = 111;

/// What Ctrl and a key does, named by the control that does the same with the pointer.
fn shortcut(key: usize, shift: bool) -> Option<i32> {
    Some(match (key, shift) {
        (0x41, true) => PICK + 4,
        (0x44, true) => OPEN,
        (0x4f, true) => PLACE,
        (_, true) => return None,
        (0x31, _) => SKY,
        (0x32, _) => LIST,
        (0x33, _) => chat::DRAFT,
        (0x44, _) => CHANGES,
        (0x45, _) => PICK + 3,
        (0x46, _) => SEARCH,
        (0x48, _) => HOME_MARK,
        (0x4b, _) => PICK + 2,
        (0x4c, _) => TAB_LOG,
        (0x4e, _) => NEW,
        (0x4f, _) => WORKSPACE,
        (0x50, _) => PICK,
        (0x52, _) => PICK + 1,
        (0x54, _) => room::BETWEEN,
        (0x55, _) => GAUGE,
        (0xbe, _) => chat::STOP,
        _ => return None,
    })
}

#[cfg(test)]
mod input_tests {
    use super::*;

    #[test]
    fn move_and_timer_messages_share_a_deadline_and_stop_on_release() {
        let events = Events::default();
        let start = Instant::now();
        let interval = Duration::from_millis(MOVE_FRAME_MS.into());
        let posts = Cell::new(0);
        let post = || {
            posts.set(posts.get() + 1);
            true
        };
        events.next_frame.set(Some(start));
        events.queue_if_due(start, || false);
        events.queue_if_due(start, post);
        events.queue_if_due(start + interval / 2, post);
        assert_eq!(posts.get(), 1);
        events.queue_if_due(start + interval, post);
        events.next_frame.set(None);
        events.queue_if_due(start + interval * 2, post);
        assert_eq!(posts.get(), 2);
    }

    #[test]
    fn dialog_letters_and_vertical_arrows_stay_in_fields_and_lists() {
        for id in [SKY, camera::LEFT, town::FIRST, NEW, chat::CANCEL] {
            assert!(!dialog_input(0x102, b's' as usize, id));
            assert!(!dialog_input(KEY_DOWN, 0x26, id));
            assert!(!dialog_input(KEY_DOWN, 0x28, id));
            assert!(dialog_input(0x106, b'w' as usize, id));
            assert!(dialog_input(KEY_DOWN, 0x20, id));
        }
        for id in [
            SEARCH,
            LIST,
            HOME,
            LAST_HOME,
            FILES,
            DIFF,
            LOG,
            POP_FIND,
            POP_LIST,
            ANSWERS,
            chat::DRAFT,
            chat::HISTORY,
        ] {
            assert!(dialog_input(0x102, b's' as usize, id));
            assert!(dialog_input(KEY_DOWN, 0x28, id));
        }
    }

    #[test]
    fn a_cards_keys_answer_bare_on_the_card_and_with_alt_from_everywhere_else() {
        // The card has the keyboard on its box, its answers, a question's choices and Answer.
        let card = [
            chat::REVIEW,
            chat::ASK,
            chat::ASK + 3,
            chat::LAST_ASK,
            QUESTION,
            ANSWERS,
            REPLY,
        ];
        // Everywhere else: his fields, the lists, the conversation, the town, nothing at all.
        let away = [
            chat::DRAFT,
            SEARCH,
            POP_FIND,
            GATE_NAME,
            LIST,
            HOME,
            FILES,
            DIFF,
            LOG,
            chat::HISTORY,
            chat::SEND,
            chat::CANCEL,
            SKY,
            town::FIRST,
            NEW,
            0,
        ];
        for id in card {
            assert!(on_card(id), "{id}");
            // Bare and with Alt, a letter or a digit answers.
            assert!(card_key(false, false, on_card(id)));
            assert!(card_key(true, false, on_card(id)));
            // The card is no field: nothing there is typed.
            assert!(!field(id));
        }
        for id in away {
            assert!(!on_card(id), "{id}");
            // A bare letter is never an answer there: in a field it is his word, in the town
            // its own key. With Alt it answers.
            assert!(!card_key(false, false, on_card(id)), "{id}");
            assert!(card_key(true, false, on_card(id)), "{id}");
        }
        // With Ctrl held nothing answers: those are the window's own keys.
        for on in [false, true] {
            assert!(!card_key(false, true, on) && !card_key(true, true, on));
        }
        // Enter in the message box sends his words and never presses an answer; on an answer
        // that has the ring, Enter presses it.
        assert!(!enter_click(chat::DRAFT));
        assert!(enter_click(chat::ASK) && enter_click(chat::LAST_ASK) && enter_click(chat::REVIEW));
        // A held key answers once: an answer is never one of the buttons that repeat.
        assert!(!repeat_press(chat::ASK) && !repeat_press(chat::LAST_ASK));
    }

    #[test]
    fn enter_keeps_special_handling_for_creatures_and_fields() {
        for id in [
            NEW,
            HOME_MARK,
            SIGN,
            PICK,
            CHANGES,
            PANEL_SHUT,
            REPLY,
            camera::MAP,
            chat::SEND,
            chat::CANCEL,
            chat::ASK,
            chat::LAST_ASK,
        ] {
            assert!(enter_click(id));
        }
        for id in [
            town::FIRST,
            town::LAST,
            SKY,
            LIST,
            HOME,
            SEARCH,
            POP_FIND,
            chat::DRAFT,
        ] {
            assert!(!enter_click(id));
        }
    }

    #[test]
    fn repeat_presses_keep_native_double_clicks_for_text_lists_and_decisions() {
        for id in [camera::STYLE, NEW, TAB_LOG, town::AFTER, SKY] {
            assert!(repeat_press(id));
        }
        for id in [
            LIST,
            HOME,
            DIFF,
            chat::DRAFT,
            chat::HISTORY,
            chat::ASK,
            chat::ASK + 1,
            chat::LAST_ASK,
            GAUGE,
            LAST_GAUGE,
        ] {
            assert!(!repeat_press(id));
        }
    }

    #[test]
    fn every_act_with_a_key_has_a_control_the_pointer_reaches() {
        let mut named = Vec::new();
        for shift in [false, true] {
            for key in 0x30..=0xff {
                named.extend(shortcut(key, shift));
            }
        }
        for id in named {
            // The rest stand for a control of another kind: the town, the fields, the folder in
            // the project picker, and Send while it stops.
            assert!(
                button(id)
                    || field(id)
                    || list(id)
                    || matches!(id, SKY | WORKSPACE | room::BETWEEN | chat::STOP),
                "{id}"
            );
        }
    }
}
