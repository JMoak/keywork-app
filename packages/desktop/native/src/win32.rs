mod chat;
mod check;
use chat::{Chat, TALK};
mod camera;
mod folder;
mod paint;
mod scene;
mod town;
use crate::model::{Feed, Reply, read_reply};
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
    fn GetDpiForWindow(w: Handle) -> u32;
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
    fn MoveWindow(w: Handle, x: i32, y: i32, width: i32, height: i32, paint: i32) -> i32;
    fn GetDlgItem(dialog: Handle, id: i32) -> Handle;
    fn SetWindowTextW(w: Handle, s: *const u16) -> i32;
    fn GetWindowTextW(w: Handle, s: *mut u16, n: i32) -> i32;
    fn EnableWindow(w: Handle, enable: i32) -> i32;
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
const COMMAND: u32 = 0x0111;
const ACTION: u32 = 0x8001;
const UPDATE: u32 = 0x8002;
const ACTIVATED: u32 = 0x8003;
const KEY_DOWN: u32 = 0x0100;
const REFRESH: i32 = 100;
const SEARCH: i32 = 101;
const LIST: i32 = 102;
const READ: i32 = 103;
const DETAIL: i32 = 104;
const STATUS: i32 = 105;
const CLOSE: i32 = 106;
const FIND_LABEL: i32 = 107;
const COUNT: i32 = 108;
const TITLE: i32 = 109;
const BACK: i32 = 110;
const WORKSPACE: i32 = 111;
const LB_GETTOPINDEX: u32 = 0x18e;
const LB_SETTOPINDEX: u32 = 0x197;
const LB_SELECT: u32 = 0x186;
const LB_CURRENT: u32 = 0x188;

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain([0]).collect()
}

pub fn error(message: &str) {
    unsafe {
        MessageBoxW(
            0,
            wide(message).as_ptr(),
            wide("Stead Native").as_ptr(),
            0x10,
        );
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
        self.number(style | 0x50000000);
        self.number(if edge && paint::contrast() { 0x200 } else { 0 });
        self.0.extend([0, 0, 1, 1, id as u16, 0xffff, class]);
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
        t.0.extend(wide(if sample {
            "Stead Native   ·   Offline sample"
        } else {
            "Stead Native   ·   Workspace feed"
        }));
        t.0.push(10);
        t.0.extend(wide("Segoe UI"));
        town::header(&mut t, sample);
        town::controls(&mut t);
        t.add(FIND_LABEL, LABEL, "&Search feed    Ctrl+F", 0, false);
        t.add(SEARCH, EDIT, "", TAB | 0x80, true);
        t.add(
            REFRESH,
            BUTTON,
            if sample { "Next &revision" } else { "&Refresh" },
            TAB,
            false,
        );
        t.add(COUNT, LABEL, "&Updates", 0, false);
        t.add(LIST, LISTBOX, "", TAB | 0x0020_0151, true);
        t.add(TITLE, LABEL, "&Details", 0, false);
        t.add(DETAIL, EDIT, "", TAB | 0x0020_0844, true);
        t.add(READ, BUTTON, "&Open result", TAB, false);
        t.add(BACK, BUTTON, "&Back", TAB, false);
        chat::add_controls(&mut t);
        t.add(CLOSE, BUTTON, "&Close", TAB, false);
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
    fn new(sample: bool) -> Outcome<Self> {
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
        window.visible(town::TOWN_ONLY, false);
        window.visible(camera::CONTROLS, false);
        paint::initialize(w);
        window.feed_controls(true);
        window.fit_work_area();
        window.send(SEARCH, 0x00c5, 256, 0);
        window.send(DETAIL, 0x00c5, 150000, 0);
        window.enable(READ, false);
        window.enable(TALK, false);
        window.enable(BACK, false);
        layout(w);
        Ok(window)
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
            let width = (r.right - r.left).min(area.right - area.left);
            let height = (r.bottom - r.top).min(area.bottom - area.top);
            let x = r.left.clamp(area.left, area.right - width);
            let y = r.top.clamp(area.top, area.bottom - height);
            SetWindowPos(self.0, 0, x, y, width, height, 0x14);
        }
    }
    fn caption(&self, path: &OsStr) {
        let text = format!("Stead Native   ·   {}", path.to_string_lossy());
        unsafe {
            SetWindowTextW(self.0, wide(&text).as_ptr());
        }
    }
    fn child(&self, id: i32) -> Handle {
        unsafe { GetDlgItem(self.0, id) }
    }
    fn send(&self, id: i32, kind: u32, a: usize, b: isize) -> isize {
        unsafe { SendMessageW(self.child(id), kind, a, b) }
    }
    fn text(&self, id: i32, value: &str) {
        unsafe {
            SetWindowTextW(self.child(id), wide(value).as_ptr());
        }
        chat::scroll_bar(self.0, id);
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
                GetDpiForWindow(self.0)
            )
        }
    }
}

fn layout(w: Handle) {
    let mut r = Rect::default();
    if unsafe { GetClientRect(w, &mut r) } == 0 || r.right <= 0 || r.bottom <= 0 {
        return;
    }
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    let width = r.right * 96 / dpi;
    let height = r.bottom * 96 / dpi;
    let place = |id, x: i32, y: i32, dx: i32, dy: i32| unsafe {
        MoveWindow(
            GetDlgItem(w, id),
            x * dpi / 96,
            y * dpi / 96,
            dx.max(1) * dpi / 96,
            dy.max(1) * dpi / 96,
            1,
        );
    };
    if town::shown(w, SKY) {
        town::layout_town(w, width, height, &place);
        paint::pad(w);
        return;
    }
    let bar = town::layout_header(width, &place);
    let section = |id, x, y, dx, dy| place(id, x, y + bar, dx, dy);
    if chat::layout_chat(w, width, height - bar, &section) {
        paint::pad(w);
        return;
    }
    let compact = width < 650;
    let top = bar + if compact { 77 } else { 94 };
    place(FIND_LABEL, 18, bar + 9, width - 36, 22);
    place(SEARCH, 18, bar + 35, width - 193, 36);
    place(REFRESH, width - 162, bar + 35, 144, 36);
    let footer = if compact { 102 } else { 92 };
    let end = height - footer;
    let (x, y, span, bottom) = if width >= 700 {
        let half = width * 44 / 100;
        (half + 9, top, width - half - 27, end)
    } else {
        (
            18,
            top + ((end - top) * 43 / 100).max(102),
            width - 36,
            top - 10 + ((end - top) * 43 / 100).max(102),
        )
    };
    place(COUNT, 18, top, if x == 18 { span } else { x - 36 }, 24);
    place(
        LIST,
        18,
        top + 26,
        if x == 18 { span } else { x - 36 },
        bottom - top - 26,
    );
    if compact {
        unsafe {
            let list = GetDlgItem(w, LIST);
            let selected = SendMessageW(list, LB_CURRENT, 0, 0);
            let current = SendMessageW(list, LB_GETTOPINDEX, 0, 0);
            if selected >= 0
                && (selected < current
                    || selected >= current + ((bottom - top - 26) / 64).max(1) as isize)
            {
                SendMessageW(list, LB_SETTOPINDEX, selected as usize, 0);
            }
        }
    }
    place(TITLE, x, y, span, 24);
    place(DETAIL, x, y + 26, span, end - y - 26);
    place(READ, 18, end + 13, 137, 35);
    place(BACK, 164, end + 13, 92, 35);
    place(CLOSE, width - 113, end + 13, 95, 35);
    place(STATUS, 18, end + 56, width - 36, footer - 57);
    paint::pad(w);
}

unsafe extern "system" fn dialog_proc(w: Handle, kind: u32, a: usize, b: isize) -> isize {
    if let Some(result) = paint::message(w, kind, a, b) {
        return result;
    }
    match kind {
        0x0110 => 1,
        0x0006 => {
            unsafe {
                PostMessageW(w, ACTIVATED, 0, 0);
            }
            0
        }
        0x0005 => {
            layout(w);
            1
        }
        0x0024 if b != 0 => {
            let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
            unsafe {
                (*(b as *mut Sizing)).min_track = [420 * dpi / 96, 465 * dpi / 96];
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
            paint::fonts(w);
            layout(w);
            1
        }
        0x0232 | 0x0212 => {
            unsafe {
                PostMessageW(w, UPDATE, 0, 0);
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
                    | (WORKSPACE | CLOSE | BACK | REFRESH | READ | TALK | 2, 0)
            ) || (((town::HOME..=VISIT).contains(&id) || camera::CONTROLS.contains(&id))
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

const READER_OFFLINE: &str = "Workspace reader unavailable. Press F5 to reconnect.";
struct Reader {
    folder: Option<std::ffi::OsString>,
    process: Child,
    input: Option<SyncSender<String>>,
    output: Receiver<Reply>,
}
impl Reader {
    fn start(window: &Window, folder: Option<&OsStr>) -> Outcome<Self> {
        let path = std::env::current_exe()
            .map_err(|_| "Cannot locate the workspace reader.")?
            .with_file_name("stead-reader.exe");
        let reader_lock = crate::verify::reader(&path)?;
        let mut command = Command::new(&path);
        command.current_dir(path.parent().ok_or("Cannot locate the reader directory.")?);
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
        thread::spawn(move || {
            while let Ok(command) = commands.recv() {
                if writeln!(pipe, "{command}").is_err() {
                    break;
                }
            }
        });
        thread::spawn(move || {
            loop {
                let reply = read_reply(&mut stream).unwrap_or(Reply::Lost);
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
    window: Window,
    feed: Feed,
    town: Town,
    chat: Chat,
    connected: bool,
    loading: bool,
    reading: bool,
    request: u64,
    check: bool,
    sample: bool,
}

pub fn run(folder: Option<&OsStr>, check: bool) -> Outcome {
    let window = Window::new(folder.is_none())?;
    let reader = Reader::start(&window, folder)?;
    if let Some(path) = folder {
        window.caption(path);
    }
    if check {
        if unsafe { SetTimer(window.0, 1, 15000, 0) } == 0 {
            return Err("Could not set a deadline.");
        }
    } else {
        unsafe {
            ShowWindow(window.0, 1);
        }
        window.focus(SEARCH);
    }
    let mut app = App {
        reader,
        window,
        feed: Feed::default(),
        town: Town::default(),
        chat: Chat::default(),
        connected: false,
        loading: false,
        reading: false,
        request: 0,
        check,
        sample: folder.is_none(),
    };
    app.refresh()?;
    if !check || app.sample {
        app.town_view();
    }
    loop {
        match app.run() {
            Err(READER_OFFLINE) if !app.check => app.reader_lost(),
            outcome => return outcome,
        }
    }
}

impl App {
    fn run(&mut self) -> Outcome {
        let mut message = Message::default();
        loop {
            if self.drain_replies()? {
                return Ok(());
            }
            let code = unsafe { GetMessageW(&mut message, 0, 0, 0) };
            if code < 0 {
                return Err("Windows could not deliver an event.");
            }
            if code == 0 {
                return Ok(());
            }
            if message.hwnd == self.window.0 {
                match message.kind {
                    UPDATE => continue,
                    ACTIVATED => {
                        self.reset_review();
                        continue;
                    }
                    0x0113 if message.w == town::CLOCK => {
                        self.draw_blocks()?;
                        continue;
                    }
                    0x0113 if message.w == chat::REVIEW_TIMER => {
                        self.arm_review();
                        continue;
                    }
                    ACTION => {
                        let id = (message.w & 0xffff) as i32;
                        if id == CLOSE {
                            if self.can_leave() {
                                return Ok(());
                            }
                            continue;
                        }
                        self.command(id, message.w >> 16)?;
                        continue;
                    }
                    0x0113 if self.check => return Err("Native check timed out."),
                    _ => {}
                }
            }
            if self.town.open
                && !self.reviewing()
                && matches!(message.kind, 0x200..=0x202)
                && self.scene_input(&message)?
            {
                continue;
            }
            if message.kind == KEY_DOWN && self.keyboard(message.w, message.l & (1 << 30) != 0)? {
                continue;
            }
            unsafe {
                if IsDialogMessageW(self.window.0, &mut message) == 0 {
                    TranslateMessage(&message);
                    DispatchMessageW(&message);
                }
            }
        }
    }
    fn reader_lost(&mut self) {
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
        self.window.enable(TALK, false);
        self.window.enable(BACK, false);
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
        if self.reviewing() {
            return self.chat_key(key, ctrl, focus, repeat);
        }
        if ctrl && matches!(key, 0x31..=0x33) {
            if !repeat {
                self.navigate([HOME, UPDATES, TALK][key - 0x31])?;
            }
            return Ok(true);
        }
        if self.chat.open && (self.in_conversation(focus) || matches!(key, 0x74 | 0x75)) {
            return self.chat_key(key, ctrl, focus, repeat);
        }
        if self.town.open {
            if repeat && matches!(key, 0x4d | 0x49 | 0x43 | 0x45 | 0x54 | 0x4c | 0xdb | 0xdd) {
                return Ok(true);
            }
            return self.town_key(key, ctrl, focus);
        }
        if self.chat.open {
            return self.chat_key(key, ctrl, focus, repeat);
        }
        let list = focus == self.window.child(LIST);
        let search = focus == self.window.child(SEARCH);
        match key {
            0x54 if ctrl && !repeat => self.open_chat()?,
            0x4f if ctrl => self.choose()?,
            0x46 if ctrl => {
                self.window.focus(SEARCH);
                self.window.send(SEARCH, 0xb1, 0, -1);
            }
            0x57 if ctrl => unsafe {
                PostMessageW(self.window.0, ACTION, CLOSE as usize, 0);
            },
            0x74 => self.refresh()?,
            0x75 => self.window.focus(if list { DETAIL } else { LIST }),
            0x0d | 0x28 if search => self.window.focus(LIST),
            0x0d if list => self.open()?,
            0x1b => self.escape()?,
            0x21 | 0x22 if ctrl && self.reading => {
                self.result_command(if key == 0x21 { "previous" } else { "next" })?
            }
            0x25 | 0x27 if ctrl && self.reading && list => {
                self.result_command(if key == 0x25 { "previous" } else { "next" })?
            }
            _ => return Ok(false),
        }
        Ok(true)
    }
    fn command(&mut self, id: i32, code: usize) -> Outcome {
        if self.chat.open && (self.reviewing() || chat::notification(id, code) || id == 2) {
            return self.chat_command(id);
        }
        if matches!(id, HOME | UPDATES | WORKSPACE | TALK | VISIT | LATEST) {
            return self.navigate(id);
        }
        if self.town.open {
            return self.town_press(id);
        }
        if self.chat.open {
            return self.chat_command(id);
        }
        match id {
            REFRESH => self.refresh()?,
            READ if self.reading => self.result_command("cycle")?,
            READ => self.open()?,
            BACK if self.reading => self.escape()?,
            2 => self.escape()?,
            SEARCH => {
                let text = self.window.value(SEARCH);
                if self.feed.query != text {
                    self.back()?;
                    self.feed.filter(text);
                    self.show(None, false);
                }
            }
            LIST => {
                let index = self.window.send(LIST, LB_CURRENT, 0, 0);
                if index >= 0 && self.feed.position() != Some(index as usize) {
                    self.back()?;
                    self.feed.select(index as usize);
                    self.details();
                }
                if code == 2 {
                    self.open()?;
                }
            }
            _ => {}
        }
        Ok(())
    }
    fn back(&mut self) -> Outcome {
        if self.reading {
            self.result_command("close")?;
            self.reading = false;
            self.window.text(READ, "&Open result");
            self.window.enable(BACK, false);
            self.details();
            self.hint();
        }
        Ok(())
    }
    fn escape(&mut self) -> Outcome {
        if self.reading {
            self.back()?;
            if self.town.return_to_chat {
                self.town.return_to_chat = false;
                if self.town.from_chat {
                    self.town_view();
                    self.navigate(VISIT)?;
                } else {
                    self.open_chat()?;
                }
            } else if self.town.from_result {
                self.town_view();
            } else {
                self.window.focus(LIST);
            }
        } else if !self.feed.query.is_empty() {
            self.window.text(SEARCH, "");
            self.window.focus(SEARCH);
        } else {
            unsafe {
                PostMessageW(self.window.0, ACTION, CLOSE as usize, 0);
            }
        }
        Ok(())
    }
    pub(super) fn choose(&mut self) -> Outcome {
        let path = match folder::choose(self.window.0) {
            Ok(Some(path)) => path,
            Ok(None) => return Ok(()),
            Err(reason) => {
                self.window.text(STATUS, reason);
                return Ok(());
            }
        };
        if !self.can_leave() {
            return Ok(());
        }
        let reader = match Reader::start(&self.window, Some(&path)) {
            Ok(reader) => reader,
            Err(reason) => {
                self.window.text(STATUS, reason);
                return Ok(());
            }
        };
        self.reader = reader;
        self.feed = Feed::default();
        self.chat = Chat::default();
        self.clear_chat_controls();
        self.connected = false;
        self.sample = false;
        self.clear_town();
        self.window.text(town::MODE, "Local workspace");
        self.reading = false;
        self.loading = false;
        self.window.caption(&path);
        self.window.text(REFRESH, "&Refresh");
        self.window.text(SEARCH, "");
        self.window.text(READ, "&Open result");
        self.window.enable(BACK, false);
        self.show(None, false);
        self.window.focus(SEARCH);
        self.refresh()?;
        self.town_view();
        Ok(())
    }
    fn refresh(&mut self) -> Outcome {
        if self.loading {
            return Ok(());
        }
        if self.reader.input.is_none() {
            match Reader::start(&self.window, self.reader.folder.as_deref()) {
                Ok(reader) => self.reader = reader,
                Err(reason) => {
                    self.window.text(STATUS, reason);
                    self.window.note(reason);
                    return Ok(());
                }
            }
        }
        self.back()?;
        self.loading = true;
        if self.town.open {
            self.draw_town();
        }
        self.window.enable(TALK, false);
        self.window.enable(READ, false);
        self.window.text(STATUS, "Loading feed…");
        self.reader.send("refresh")
    }
    fn open(&mut self) -> Outcome {
        if self.loading {
            return Ok(());
        }
        if self.reading {
            self.window.focus(DETAIL);
            return Ok(());
        }
        if let Some(index) = self.feed.selected {
            self.reading = true;
            self.request += 1;
            self.window.enable(READ, false);
            self.window.enable(BACK, true);
            self.window.text(STATUS, "Reading result…");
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
        self.window.send(LIST, 0xb, 0, 0);
        self.window.send(LIST, 0x184, 0, 0);
        for i in &self.feed.shown {
            self.window.send(
                LIST,
                0x180,
                0,
                wide(&self.feed.entries[*i].label).as_ptr() as isize,
            );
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
        self.window.send(LIST, 0xb, 1, 0);
        unsafe {
            InvalidateRect(self.window.child(LIST), std::ptr::null(), 1);
        }
        let total = self.feed.entries.len();
        self.window.text(
            COUNT,
            &format!("&Updates   ·   {} of {total}", self.feed.shown.len()),
        );
        if !keep_detail {
            self.details();
        }
    }
    fn details(&self) {
        self.window
            .enable(READ, !self.loading && self.feed.selected.is_some());
        self.window.text(TITLE, "&Details");
        let text = match self.feed.selected {
            Some(i) => &self.feed.entries[i].detail,
            None if self.feed.entries.is_empty() => "No updates to show.",
            None => "No matches. Press Esc to clear your search.",
        };
        self.window.text(DETAIL, text);
    }
    fn hint(&self) {
        self.window
            .text(STATUS, "Enter opens    F6 switches panes    Esc goes back");
    }
    fn consume(&mut self, reply: Reply) -> Outcome<bool> {
        match reply {
            Reply::Blocks(revision, serial, frame) => return self.blocks(revision, serial, frame),
            Reply::Town(revision, people) => {
                self.residents(revision, people);
                self.draw_blocks()?;
                if self.town.revision == revision {
                    self.sample_conversation()?;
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
            Reply::Lost => return Err(READER_OFFLINE),
            Reply::Status(text) => self.window.text(STATUS, &text),
            Reply::Unavailable(revision) => {
                if self.check {
                    return Err("Could not read the requested workspace.");
                }
                if self.feed.replace(revision, vec![]) {
                    self.connected = false;
                    self.clear_town();
                    self.window.enable(TALK, false);
                    self.chat_disconnected();
                    self.back()?;
                    self.loading = false;
                    self.show(None, false);
                    self.window.text(
                        DETAIL,
                        "This workspace is unavailable. Start its Keywork server and press F5 to reconnect.",
                    );
                    self.window.text(STATUS, "Disconnected   ·   No data shown");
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
                if !self.feed.replace(revision, entries) {
                    return Ok(false);
                }
                self.back()?;
                self.loading = false;
                let keep = !reset_content
                    && previous.is_some()
                    && previous.as_ref() == self.feed.selected.map(|i| &self.feed.entries[i]);
                self.show(anchor, keep);
                self.connected = true;
                if self.town.open {
                    self.draw_town();
                }
                self.window.enable(TALK, true);
                if self.chat.open && self.chat.reconnecting {
                    self.load_chat()?;
                }
                if self.check && !self.sample {
                    return self.check_feed();
                }
            }
            Reply::Hint(request, text) => {
                if self.reading && request == self.request {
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
                    if count > 1 {
                        self.window.text(READ, "&Next file");
                        self.window.enable(READ, true);
                    }
                    self.window.text(TITLE, "&Details   ·   Read only");
                    self.window.text(DETAIL, &body);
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
