mod access;
mod chat;
mod check;
use chat::{Chat, TALK};
mod camera;
mod folder;
mod paint;
mod placement;
mod result;
mod room;
use result::*;
use room::dpi as GetDpiForWindow;
mod scene;
mod text_menu;
mod tips;
mod town;
mod transcript;
mod typefaces;
use crate::model::{Feed, Reply, read_reply};
use room::layout;
use std::cell::{Cell, RefCell};
use std::ffi::OsStr;
use std::io::{BufReader, Write};
use std::os::windows::process::CommandExt;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{self, Receiver, SyncSender};
use std::thread;
use std::time::{Duration, Instant};
use town::{HOME, LATEST, SKY, Town, UPDATES, VISIT};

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
#[derive(Default)]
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
    fn display_dpi(w: Handle) -> u32;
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
    fn GetWindowTextLengthW(w: Handle) -> i32;
    fn KillTimer(w: Handle, id: usize) -> i32;
    fn SetTimer(w: Handle, id: usize, timeout: u32, callback: usize) -> usize;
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
const REFRESH: i32 = 100;
const SEARCH: i32 = 101;
const LIST: i32 = 102;
const READ: i32 = 103;
const DETAIL: i32 = 104;
const STATUS: i32 = 105;
const CLOSE: i32 = 106;
const BACK: i32 = 110;
const WORKSPACE: i32 = 111;
const TOGGLE_DETAIL: i32 = 126;
const LAST_CONTROL: i32 = chat::ASK_NO;
const LB_GETTOPINDEX: u32 = 0x18e;
const LB_SETTOPINDEX: u32 = 0x197;
const LB_SELECT: u32 = 0x186;
const LB_CURRENT: u32 = 0x188;

fn button(id: i32) -> bool {
    matches!(id, REFRESH | READ | BACK | WORKSPACE | TOGGLE_DETAIL | PREV_FILE | PREV_REV | NEXT_REV
        | UPDATES | town::FIRST..=town::AFTER | LATEST | VISIT | chat::FEED | chat::SEND
        | chat::REVIEW | chat::CANCEL | chat::DENY | chat::ALLOW | chat::CHAT_RESULT | chat::ASK_YES..=chat::ASK_NO)
        || camera::CONTROLS.contains(&id)
}

fn dialog_input(kind: u32, key: usize, id: i32) -> bool {
    matches!(
        id,
        SEARCH | LIST | DETAIL | chat::DRAFT | chat::HISTORY | chat::ROSTER
    ) || !(kind == 0x102 || kind == KEY_DOWN && matches!(key, 0x26 | 0x28))
}

fn enter_click(id: i32) -> bool {
    button(id) && !(town::FIRST..=town::LAST).contains(&id)
}

fn repeat_press(id: i32) -> bool {
    id == SKY || button(id) && !matches!(id, chat::ALLOW | chat::DENY)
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
        self.align();
        let style = if class == 0x80 { style | 11 } else { style };
        self.number(style | 0x40000000);
        self.number(if edge && paint::contrast() { 0x200 } else { 0 });
        self.0.extend([0, 0, 1, 1, id as u16]);
        if matches!(id, chat::HISTORY | DETAIL) {
            self.0.extend(wide("RichEdit50W"));
        } else {
            self.0.extend([0xffff, class]);
        }
        self.0.extend(wide(caption));
        self.0.push(0);
        self.0[4] += 1;
    }
    fn dialog(sample: bool) -> Vec<u32> {
        const LABEL: u16 = 0x82;
        const BUTTON: u16 = 0x80;
        const EDIT: u16 = 0x81;
        const LISTBOX: u16 = 0x83;
        const TAB: u32 = 0x10000;
        let mut t = Template(Vec::new());
        t.number(0x02cf0840);
        t.number(0);
        t.0.extend([0, 0, 0, 530, 266, 0, 0]);
        t.0.extend(wide(if sample { "Stead · sample" } else { "Stead" }));
        t.0.push(10);
        t.0.extend(wide(typefaces::MONO));
        town::controls(&mut t);
        chat::add_controls(&mut t);
        result::controls(&mut t);
        t.add(UPDATES, BUTTON, "Feed", TAB, false);
        t.add(WORKSPACE, BUTTON, "&Workspace…", TAB, false);
        t.add(SEARCH, EDIT, "", TAB | 0x44, true);
        t.add(
            REFRESH,
            BUTTON,
            if sample { "Next &revision" } else { "&Refresh" },
            TAB,
            false,
        );
        t.add(LIST, LISTBOX, "", TAB | 0x0020_0151, true);
        t.add(DETAIL, EDIT, "", TAB | 0x0020_0844, true);
        t.add(READ, BUTTON, "&Open result", TAB, false);
        t.add(BACK, BUTTON, "&Back", TAB, false);
        t.add(TOGGLE_DETAIL, BUTTON, "Details", TAB, false);
        t.add(STATUS, LABEL, "Loading feed…", 0x80, false);
        t.align();
        t.0.as_chunks::<2>()
            .0
            .iter()
            .map(|pair| u32::from(pair[0]) | (u32::from(pair[1]) << 16))
            .collect()
    }
}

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
        text_menu::install(&window);
        let restored = if check { None } else { placement::restore(w) };
        if restored.is_none() {
            window.fit_work_area();
        }
        window.send(SEARCH, 0x00c5, 256, 0);
        window.send(DETAIL, 0x435, 0, 150000);
        window.enable(READ, false);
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
            let width = (1200 * dpi / 96)
                .max(420 * text / 96)
                .min(area.right - area.left);
            let height = (710 * dpi / 96)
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
        let changed =
            matches!(id, STATUS | chat::NOTE) && !value.is_empty() && self.value(id) != value;
        unsafe {
            SetWindowTextW(self.child(id), wide(value).as_ptr());
        }
        chat::scroll_bar(self.0, id);
        if changed
            && !(id == STATUS && value.starts_with("Feed updated") && !value.contains("Back"))
        {
            access::announce(self.0, value, false);
        }
    }
    fn value(&self, id: i32) -> String {
        let len = unsafe { GetWindowTextLengthW(self.child(id)) }.clamp(0, 150000);
        let mut text = vec![0u16; len as usize + 1];
        let n = unsafe { GetWindowTextW(self.child(id), text.as_mut_ptr(), text.len() as i32) };
        String::from_utf16_lossy(&text[..n.max(0) as usize])
    }
    fn focus(&self, id: i32) {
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
    fn geometry(&self) -> String {
        let mut r = Rect::default();
        let mut m = Monitor {
            size: size_of::<Monitor>() as u32,
            ..Default::default()
        };
        unsafe {
            let monitor = MonitorFromWindow(self.0, 2);
            if GetWindowRect(self.0, &mut r) == 0 || GetMonitorInfoW(monitor, &mut m) == 0 {
                return String::new();
            }
            let a = m.work;
            format!(
                " {} {} {} {} {} {} {} {} {}",
                r.left,
                r.top,
                r.right - r.left,
                r.bottom - r.top,
                a.left,
                a.top,
                a.right - a.left,
                a.bottom - a.top,
                display_dpi(self.0)
            )
        }
    }
}

// Windows dispatches messages itself between WM_ENTERSIZEMOVE and WM_EXITSIZEMOVE.
#[derive(Default)]
struct Events {
    app: RefCell<Option<App>>,
    next_frame: Cell<Option<Instant>>,
    resize: Cell<bool>,
    retint: Cell<bool>,
    error: Cell<Option<&'static str>>,
    deferred: RefCell<Vec<(u32, usize)>>,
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
            for (kind, value) in self.deferred.take() {
                PostMessageW(w, kind, value, 0);
            }
            PostMessageW(w, VIEW_CHANGED, 0, 0);
            PostMessageW(w, SAVE_PLACEMENT, 0, 0);
        }
    }
}

unsafe extern "system" fn dialog_proc(w: Handle, kind: u32, a: usize, b: isize) -> isize {
    if let Some(result) = paint::message(w, kind, a, b) {
        return result;
    }
    match kind {
        0x0110 => 1,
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
        ACTION | ACTIVATED | SYSTEM_LIGHT if moving() => {
            EVENTS.with(|events| events.deferred.borrow_mut().push((kind, a)));
            1
        }
        0x0020 if b as u16 == 1 && a as Handle != w && room::town_cursor(a as Handle) => {
            unsafe { SetWindowLongPtrW(w, 0, 1) };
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
            transcript::retint(w);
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
            if matches!(
                (id, code),
                (LIST, 1 | 2)
                    | (SEARCH, 0x300)
                    | (
                        WORKSPACE
                            | CLOSE
                            | BACK
                            | REFRESH
                            | READ
                            | TALK
                            | TOGGLE_DETAIL
                            | PREV_FILE
                            | PREV_REV
                            | NEXT_REV
                            | 2,
                        0
                    )
            ) || (((town::HOME..=VISIT).contains(&id)
                || (camera::FLAT..=camera::VIEW).contains(&id))
                && code == 0)
                || chat::notification(id, code)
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

const READER_OFFLINE: &str = "Not connected. Try again (F5).";
struct Reader {
    busy: bool,
    folder: Option<std::ffi::OsString>,
    process: Child,
    input: Option<SyncSender<String>>,
    output: Receiver<Reply>,
}
impl Reader {
    fn start(window: &Window, folder: Option<&OsStr>, busy: bool) -> Outcome<Self> {
        let path = std::env::current_exe()
            .map_err(|_| "Cannot locate the workspace reader.")?
            .with_file_name("stead-reader.exe");
        let reader_lock = crate::verify::reader(&path)?;
        let mut command = Command::new(&path);
        command.current_dir(path.parent().ok_or("Cannot locate the reader directory.")?);
        command.env(
            "STEAD_NATIVE_BUSY",
            if busy && folder.is_none() { "1" } else { "0" },
        );
        match folder {
            Some(path) => command.arg("--workspace").arg(path),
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
            busy,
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
        let end = Instant::now() + Duration::from_millis(350);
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
    feed: Feed,
    town: Town,
    chat: Chat,
    connected: bool,
    loading: bool,
    reading: bool,
    reader_list: bool,
    page: Page,
    sample_request: bool,
    expanded: bool,
    summary: bool,
    request: u64,
    check: bool,
    check_chat: bool,
    sample: bool,
}

pub fn run(folder: Option<&OsStr>, check: bool, sample_request: bool, busy: bool) -> Outcome {
    let _fonts = typefaces::load()?;
    transcript::load()?;
    let (window, maximized) = Window::new(folder.is_none(), check)?;
    let names = access::Names::install(window.0)?;
    for id in [chat::HISTORY, DETAIL] {
        transcript::no_caret(&window, id);
    }
    let reader = Reader::start(&window, folder, busy)?;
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
        feed: Feed::default(),
        town: Town::default(),
        chat: Chat::default(),
        connected: false,
        loading: false,
        reading: false,
        reader_list: false,
        page: Page::default(),
        sample_request,
        expanded: false,
        summary: false,
        request: 0,
        check,
        check_chat: false,
        sample: folder.is_none(),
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
                    ACTIVATED => {
                        app.reset_review();
                        continue;
                    }
                    VIEW_CHANGED => {
                        app.schedule_town();
                        app.draw_blocks()?;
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
                    0x0113 if message.w == chat::REVIEW_TIMER => {
                        app.arm_review();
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
                        app.command(id, message.w >> 16)?;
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
            if matches!(message.kind, KEY_DOWN | 0x201) {
                paint::input(message.kind == KEY_DOWN);
            }
            if matches!(message.kind, 0x200 | 0x2a3 | 0x201) {
                room::pointer(app.window.0, &message);
                app.update_tools();
            }
            if app.town.open
                && !app.reviewing()
                && matches!(message.kind, 0x200..=0x202)
                && app.scene_input(&message)?
            {
                continue;
            }
            if message.kind == KEY_DOWN {
                room::keyboard();
            }
            if message.kind == KEY_DOWN && app.keyboard(message.w, message.l & (1 << 30) != 0)? {
                continue;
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
    fn update_places(&mut self) {
        if self.town.tools {
            room::fit_labels(self);
        }
        room::town_pointer(self);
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
        self.page = Page::default();
        self.reader.stop();
        self.connected = false;
        self.clear_town();
        self.loading = false;
        self.reading = false;
        let query = std::mem::take(&mut self.feed.query);
        self.feed = Feed {
            query,
            ..Feed::default()
        };
        self.chat_disconnected();
        self.window.text(READ, "&Open result");
        self.show(None, false);
        self.window.text(STATUS, READER_OFFLINE);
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
    fn result_command(&self, verb: &str) -> Outcome {
        self.reader.send(format!("{verb} {}", self.request))
    }
    fn keyboard(&mut self, key: usize, repeat: bool) -> Outcome<bool> {
        let ctrl = unsafe { GetKeyState(0x11) } < 0;
        if repeat
            && (matches!(key, 0x1b | 0x0d | 0x74 | 0x75)
                || (ctrl && matches!(key, 0x21 | 0x22 | 0x4f | 0x54 | 0x57)))
        {
            return Ok(true);
        }
        let focus = unsafe { GetFocus() };
        if ctrl && key == 0x57 {
            unsafe {
                PostMessageW(self.window.0, ACTION, CLOSE as usize, 0);
            }
            return Ok(true);
        }
        if key == 0x0d && !ctrl && focus != 0 {
            let id = unsafe { GetDlgCtrlID(focus) };
            if enter_click(id) && self.window.child(id) == focus {
                if self.reviewing() {
                    self.chat_key(key, ctrl, focus)?;
                }
                if self.window.enabled(id) && town::shown(self.window.0, id) {
                    self.window.send(id, 0xf5, 0, 0);
                }
                return Ok(true);
            }
        }
        if key == 9 {
            if self.reviewing() {
                self.chat_key(key, ctrl, focus)?;
            }
            room::tab(&self.window, unsafe { GetKeyState(0x10) } < 0);
            return Ok(true);
        }
        if self.reviewing() {
            return self.chat_key(key, ctrl, focus);
        }
        if ctrl && matches!(key, 0x31..=0x33) {
            if !repeat {
                self.navigate([HOME, UPDATES, TALK][key - 0x31])?;
            }
            return Ok(true);
        }
        if !ctrl && let Some(id) = self.request_key(key, focus) {
            if !repeat {
                self.chat_command(id)?;
            }
            return Ok(true);
        }
        let list = focus == self.window.child(LIST);
        let search = focus == self.window.child(SEARCH);
        let detail = focus == self.window.child(DETAIL);
        match key {
            0x4f if ctrl => self.navigate(WORKSPACE)?,
            0x46 if ctrl => {
                self.expand_feed()?;
                self.window.focus(SEARCH);
                self.window.send(SEARCH, 0xb1, 0, -1);
            }
            0x54 if ctrl => {
                if self.in_conversation(focus) {
                    self.navigate(UPDATES)?;
                } else {
                    self.navigate(TALK)?;
                }
            }
            0x74 => self.refresh()?,
            0x1b if self.town.camera.mapped() && room::town_focus(self.window.0) => {
                self.move_camera(camera::MAP)?
            }
            0x1b if self.reading || self.expanded || list || search => self.escape()?,
            0x75 if list || detail || self.expanded || self.reading => {
                if list && !self.reading && !self.expanded {
                    self.expand_feed()?;
                }
                self.focus_feed(list);
            }
            0x0d | 0x28 if search => self.focus_feed(false),
            0x0d if list => self.open()?,
            0x21 | 0x22 if ctrl && self.reading => {
                self.result_command(if key == 0x21 { "previous" } else { "next" })?
            }
            0x25 | 0x27 if ctrl && self.reading && list => {
                self.result_command(if key == 0x25 { "previous" } else { "next" })?
            }
            _ if self.in_conversation(focus) => return self.chat_key(key, ctrl, focus),
            _ if room::town_focus(self.window.0) || focus == self.window.0 || focus == 0 => {
                if repeat
                    && matches!(
                        key,
                        0x56 | 0x4d | 0x49 | 0x43 | 0x45 | 0x54 | 0x4c | 0xdb | 0xdd
                    )
                {
                    return Ok(true);
                }
                return self.town_key(key, ctrl, focus);
            }
            _ => return Ok(false),
        }
        Ok(true)
    }
    fn command(&mut self, id: i32, code: usize) -> Outcome {
        if self.reviewing() {
            return self.chat_command(id);
        }
        if matches!(id, HOME | WORKSPACE | TALK | VISIT | LATEST) {
            return self.navigate(id);
        }
        if chat::notification(id, code) {
            return self.chat_command(id);
        }
        match id {
            UPDATES => self.expand_feed()?,
            TOGGLE_DETAIL => self.focus_feed(if self.reading {
                self.reader_list
            } else {
                !self.summary
            }),
            REFRESH => self.refresh()?,
            PREV_FILE if self.reading => self.result_command("previous")?,
            PREV_REV | NEXT_REV if self.reading => self.change_revision(id == NEXT_REV)?,
            READ if self.reading => self.result_command("cycle")?,
            READ => self.open()?,
            BACK if self.reading => self.back()?,
            2 if self.reading || self.expanded => self.escape()?,
            SEARCH => {
                let text = self.window.value(SEARCH);
                if self.feed.query != text {
                    self.back()?;
                    if self.expanded && self.summary {
                        self.summary = false;
                        self.compose();
                    }
                    self.feed.filter(text);
                    self.show(None, false);
                }
            }
            LIST => {
                let index = self.window.send(LIST, LB_CURRENT, 0, 0);
                if index >= 0 {
                    let changed = self.feed.position() != Some(index as usize);
                    if changed && self.reading {
                        self.back()?;
                        if town::shown(self.window.0, LIST) {
                            self.window.focus(LIST);
                        } else {
                            self.expand_feed()?;
                        }
                    }
                    self.feed.select(index as usize);
                    if !self.reading {
                        self.details();
                        self.pick_feed()?;
                    }
                }
                if code == 2 {
                    self.open()?;
                }
            }
            _ => self.town_press(id)?,
        }
        Ok(())
    }
    fn focus_feed(&mut self, detail: bool) {
        if self.reading {
            self.reader_list = !detail;
        } else {
            self.summary = detail;
        }
        self.compose();
        self.window.focus(if detail { DETAIL } else { LIST });
    }
    fn expand_feed(&mut self) -> Outcome {
        self.back()?;
        self.expanded = true;
        self.summary = false;
        self.compose();
        self.window.focus(LIST);
        Ok(())
    }
    fn back(&mut self) -> Outcome {
        if self.reading {
            self.result_command("close")?;
            self.reading = false;
            self.page = Page::default();
            if let Err(reason) = self.names.label(DETAIL, "Result details") {
                self.window.note(reason);
            }
            self.window.text(READ, "&Open result");
            self.details();
            self.window.text(STATUS, "");
            self.compose();
            if self.expanded {
                self.focus_feed(self.summary);
            } else {
                self.window.focus(chat::HISTORY);
            }
        }
        Ok(())
    }
    fn escape(&mut self) -> Outcome {
        if self.reading {
            if self.reader_list && !town::shown(self.window.0, DETAIL) {
                self.focus_feed(true);
                return Ok(());
            }
            return self.back();
        }
        if self.expanded && self.summary && !town::shown(self.window.0, LIST) {
            self.focus_feed(false);
        } else if !self.feed.query.is_empty() {
            self.window.text(SEARCH, "");
            self.command(SEARCH, 0)?;
            self.window.focus(if self.expanded { SEARCH } else { LIST });
        } else {
            self.navigate(TALK)?;
        }
        Ok(())
    }
    pub(super) fn choose(&mut self) -> Outcome {
        let path = match folder::choose(self.window.0) {
            Ok(Some(path)) => path,
            Ok(None) => return Ok(()),
            Err(reason) => {
                self.window.text(STATUS, reason);
                self.window.note(reason);
                return Ok(());
            }
        };
        if !self.can_leave() {
            return Ok(());
        }
        let reader = match Reader::start(&self.window, Some(&path), false) {
            Ok(reader) => reader,
            Err(reason) => {
                self.window.text(STATUS, reason);
                self.window.note(reason);
                return Ok(());
            }
        };
        self.reader = reader;
        self.feed = Feed::default();
        self.chat = Chat::default();
        self.clear_chat_controls();
        self.connected = false;
        self.sample = false;
        self.sample_request = false;
        self.page = Page::default();
        self.clear_town();
        self.expanded = false;
        self.reading = false;
        self.loading = false;
        unsafe {
            SetWindowTextW(self.window.0, wide("Stead").as_ptr());
        }
        self.window.text(REFRESH, "&Refresh");
        self.window.text(SEARCH, "");
        self.window.text(READ, "&Open result");
        self.show(None, false);
        self.refresh()?;
        self.town_view();
        Ok(())
    }
    fn refresh(&mut self) -> Outcome {
        if self.loading {
            return Ok(());
        }
        if self.reader.input.is_none() {
            match Reader::start(
                &self.window,
                self.reader.folder.as_deref(),
                self.reader.busy,
            ) {
                Ok(reader) => self.reader = reader,
                Err(reason) => {
                    self.window.text(STATUS, reason);
                    self.window.note(reason);
                    return Ok(());
                }
            }
        }
        if self.chat.open && !self.chat.reconnecting {
            if !self.may_leave() {
                return Ok(());
            }
            self.chat_disconnected();
        }
        self.back()?;
        self.loading = true;
        self.draw_town();
        self.window.enable(READ, false);
        self.window.text(STATUS, "Loading feed…");
        self.reader.send("refresh")
    }
    fn open(&mut self) -> Outcome {
        if self.loading {
            return Ok(());
        }
        if self.reading {
            self.focus_feed(true);
            return Ok(());
        }
        if let Some(index) = self.feed.selected {
            self.reading = true;
            self.reader_list = false;
            self.request += 1;
            self.window.enable(READ, false);
            self.window.text(READ, "&Next file");
            self.page = Page::default();
            self.window.text(BYLINE, "");
            self.window.text(FILENAME, "");
            self.window.text(STATUS, "Reading result…");
            self.window
                .document(transcript::Document::plain("Reading result…"));
            self.compose();
            if !self.check {
                self.window.focus(DETAIL);
            }
            let geometry = if self.check {
                String::new()
            } else {
                self.window.geometry()
            };
            self.reader.send(format!(
                "open {} {index} {}{geometry}",
                self.feed.revision, self.request
            ))?;
        }
        Ok(())
    }
    fn show(&self, anchor: Option<String>, keep_detail: bool) {
        let visible = town::shown(self.window.0, LIST);
        if visible {
            self.window.send(LIST, 0xb, 0, 0);
        }
        self.window.send(LIST, 0x184, 0, 0);
        paint::bind_rows(&self.feed);
        for &i in &self.feed.shown {
            let row = &self.feed.entries[i];
            let index = self.window.send(
                LIST,
                0x180,
                0,
                wide(&self.feed.label(row)).as_ptr() as isize,
            );
            if index >= 0
                && let Some(skin) = self.feed.portrait(row)
            {
                const LB_SETITEMDATA: u32 = 0x19a;
                self.window
                    .send(LIST, LB_SETITEMDATA, index as usize, (skin + 1) as isize);
            }
        }
        if let Some(index) = self.feed.position() {
            self.window.send(LIST, LB_SELECT, index, 0);
        }
        if let Some(key) = anchor
            && let Some(index) = self
                .feed
                .shown
                .iter()
                .position(|&i| self.feed.entries[i].key == key)
        {
            self.window.send(LIST, LB_SETTOPINDEX, index, 0);
        }
        if visible {
            self.window.send(LIST, 0xb, 1, 0);
        }
        unsafe {
            InvalidateRect(self.window.child(LIST), std::ptr::null(), 1);
        }
        if !keep_detail {
            self.details();
        }
        room::feed_changed(self.window.0);
    }
    fn details(&self) {
        self.window
            .enable(READ, !self.loading && self.feed.selected.is_some());

        let text = match self.feed.selected {
            Some(i) => &self.feed.detail(&self.feed.entries[i]),
            None if self.feed.entries.is_empty() => "No updates to show.",
            None => "No matches. Press Esc to clear your search.",
        };
        self.window.document(transcript::Document::summary(text));
        if self.feed.selected.is_none() && self.expanded && !self.reading {
            self.window.repaint(&[LIST]);
        }
    }
    fn consume(&mut self, reply: Reply) -> Outcome<bool> {
        match reply {
            Reply::Blocks(revision, serial, frame) => return self.blocks(revision, serial, frame),
            Reply::Town(revision, people) => {
                self.residents(revision, people);
                self.draw_blocks()?;
                if self.town.revision == revision {
                    self.first_conversation()?;
                }
                if self.check
                    && self.sample
                    && revision == self.feed.revision
                    && revision > 1
                    && revision == self.town.revision
                {
                    return self.check_feed();
                }
            }
            Reply::Talk(event) => return self.handle_chat(event),
            Reply::Malformed(kind) => {
                if kind == "feed" {
                    self.loading = false;
                    self.window.enable(READ, self.feed.selected.is_some());
                } else if kind == "blocks" {
                    self.town.camera.discard_pending();
                    self.schedule_town();
                }
                let message = "Could not read an update. Try again (F5).";
                self.window.text(STATUS, message);
                if !self.reading && !self.reviewing() {
                    self.window.note(message);
                }
            }
            Reply::Lost => return Err(READER_OFFLINE),
            Reply::Dates(revision, times) => {
                if revision == self.feed.revision && times.len() == self.feed.entries.len() {
                    self.feed.dates = times;
                }
            }
            Reply::Status(text) => {
                if !self.reading || text.starts_with("Feed updated") {
                    self.window.text(STATUS, &text);
                }
            }
            Reply::Unavailable(revision) => {
                if self.check {
                    return Err("Could not read the requested workspace.");
                }
                if self.feed.replace(revision, vec![]) {
                    self.connected = false;
                    self.clear_town();
                    self.chat_disconnected();
                    self.back()?;
                    self.loading = false;
                    self.show(None, false);
                    self.page = Page::default();
                    self.window.document(transcript::Document::summary(
                        "This workspace is unavailable. Start its Stead server and try again (F5).",
                    ));
                    self.window.text(STATUS, READER_OFFLINE);
                }
            }
            Reply::Requests(revision, entries) => {
                if revision == self.feed.revision {
                    self.announce_updates(&entries);
                    self.feed.held_requests = Some(entries);
                }
            }
            Reply::Feed(revision, entries) => {
                let top = self.window.send(LIST, LB_GETTOPINDEX, 0, 0) as usize;
                let anchor = self
                    .feed
                    .shown
                    .get(top)
                    .map(|&i| self.feed.entries[i].key.clone());
                let previous = self.feed.selected.map(|i| self.feed.entries[i].clone());
                let reset_content = self.reading || self.loading;
                if revision > self.feed.revision {
                    self.announce_updates(&entries);
                }
                if !self.feed.replace(revision, entries) {
                    return Ok(false);
                }
                self.back()?;
                self.loading = false;
                if self.page.steps > 0 {
                    self.page.steps -= 1;
                    if self.page.steps > 0 {
                        self.loading = true;
                        self.reader.send("refresh")?;
                        return Ok(false);
                    }
                    let key = self.page.reopen.take();
                    if let Some(index) = self
                        .feed
                        .entries
                        .iter()
                        .position(|e| Some(&e.key) == key.as_ref())
                    {
                        if !self.feed.shown.contains(&index) {
                            self.window.text(SEARCH, "");
                            self.feed.filter(String::new());
                        }
                        self.feed.selected = Some(index);
                    }
                }
                let keep = !reset_content
                    && previous.is_some()
                    && previous.as_ref() == self.feed.selected.map(|i| &self.feed.entries[i]);
                self.show(anchor, keep);
                self.connected = true;
                if self.town.open {
                    self.draw_town();
                }

                if self.chat.open && self.chat.reconnecting {
                    self.load_chat()?;
                }
                if let Some(file) = self.page.restore_file.take() {
                    self.open()?;
                    self.page.restore_file = Some(file);
                }
                if self.check && !self.sample {
                    return self.check_feed();
                }
            }
            Reply::Hint(request, text) => {
                if self.reading
                    && request == self.request
                    && text.starts_with("Preview unavailable")
                {
                    self.window.text(STATUS, &text);
                }
            }
            Reply::Back(revision, index, request) => {
                if self.reading && request == self.request && self.feed.current(revision, index) {
                    self.back()?;
                }
            }
            Reply::Reading(revision, index, request, count, body) => {
                if self.reading && request == self.request && self.feed.current(revision, index) {
                    self.read_page(index, count, &body)?;
                    if self.check {
                        return self.check_reading(count);
                    }
                }
            }
        }
        Ok(false)
    }
}

#[link(name = "user32")]
unsafe extern "system" {
    fn InvalidateRect(w: Handle, area: *const Rect, erase: i32) -> i32;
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
        for id in [SKY, camera::LEFT, town::FIRST, WORKSPACE, chat::CANCEL] {
            assert!(!dialog_input(0x102, b's' as usize, id));
            assert!(!dialog_input(KEY_DOWN, 0x26, id));
            assert!(!dialog_input(KEY_DOWN, 0x28, id));
            assert!(dialog_input(0x106, b'w' as usize, id));
            assert!(dialog_input(KEY_DOWN, 0x20, id));
        }
        for id in [
            SEARCH,
            LIST,
            DETAIL,
            chat::DRAFT,
            chat::HISTORY,
            chat::ROSTER,
        ] {
            assert!(dialog_input(0x102, b's' as usize, id));
            assert!(dialog_input(KEY_DOWN, 0x28, id));
        }
    }

    #[test]
    fn enter_keeps_special_handling_for_creatures_and_fields() {
        for id in [
            WORKSPACE,
            camera::MAP,
            READ,
            chat::SEND,
            chat::CANCEL,
            chat::ALLOW,
            chat::DENY,
            chat::ASK_SHOW,
        ] {
            assert!(enter_click(id));
        }
        for id in [
            town::FIRST,
            town::LAST,
            SKY,
            LIST,
            SEARCH,
            chat::DRAFT,
            chat::ROSTER,
        ] {
            assert!(!enter_click(id));
        }
    }

    #[test]
    fn repeat_presses_keep_native_double_clicks_for_text_lists_and_decisions() {
        for id in [camera::STYLE, PREV_FILE, town::AFTER, SKY] {
            assert!(repeat_press(id));
        }
        for id in [
            LIST,
            DETAIL,
            chat::DRAFT,
            chat::ROSTER,
            chat::DENY,
            chat::ALLOW,
        ] {
            assert!(!repeat_press(id));
        }
    }
}
