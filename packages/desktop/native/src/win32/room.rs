use super::*;
use chat::{
    ALLOW, CANCEL, CHAT_RESULT, DENY, DRAFT, HISTORY, NOTE, REVIEW, ROSTER, SEND, TRANSCRIPT,
};
use std::cell::Cell;
use town::{AFTER, BEFORE, FIRST, LAST};

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub(super) struct State {
    pub tools: bool,
    pub people: i32,
    pub paging: bool,
    pub reading: bool,
    pub reader_list: bool,
    pub next_file: bool,
    pub revisions: bool,
    pub sample: bool,
    pub feed: bool,
    pub chat: bool,
    pub reviewing: bool,
    pub review_choice: i32,
    pub ask: bool,
    pub waiting: bool,
    pub result: bool,
    pub note: bool,
    pub draft: bool,
    pub lines: i32,
    pub summary: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Place {
    id: i32,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}
#[derive(Default)]
struct Room(Vec<Place>);

thread_local! {
    static STATE: Cell<State> = Cell::default();
    static LEAVING:Cell<Option<Instant>>=const{Cell::new(None)};
    static HOVER_ROW:Cell<isize>=const{Cell::new(-1)};
    static READY: Cell<bool> = const { Cell::new(false) };
    static POINT: Cell<Option<(i32, i32)>> = const { Cell::new(None) };
    static HOVER: Cell<Handle> = const {Cell::new(0)};
    static ORDER: std::cell::RefCell<Room> = std::cell::RefCell::default();
}

pub(super) const PLACE_LINE: i32 = 20;
const MIN_CLIENT: [i32; 2] = [400, 420];

thread_local! {
    static SETTING: Cell<u32> = const { Cell::new(100) };
    static LAYOUT: Cell<u32> = const { Cell::new(100) };
}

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

pub(super) fn zoom_text(w: Handle) {
    const EM_SETZOOM: u32 = 0x4e1;
    for id in [chat::HISTORY, DETAIL] {
        unsafe {
            SendMessageW(GetDlgItem(w, id), EM_SETZOOM, SETTING.get() as usize, 100);
        }
    }
}

pub(super) fn arrange(w: &Window, state: State) {
    if STATE.replace(state) != state || state.reading {
        let town_height = || ORDER.with_borrow(|room| room.0.first().map(|p| p.height));
        let before = town_height();
        layout(w.0);
        if town_height() != before {
            unsafe {
                PostMessageW(w.0, VIEW_CHANGED, 0, 0);
            }
        }
    }
}

pub(super) fn draft(w: Handle, present: bool) {
    let mut state = STATE.get();
    let lines = draft_lines(w);
    if state.draft != present || state.lines != lines {
        state.lines = lines;
        state.draft = present;
        STATE.set(state);
        layout(w);
    }
}

pub(super) fn note(w: Handle, show: bool) {
    let mut state = STATE.get();
    if state.note != show {
        state.note = show;
        STATE.set(state);
        layout(w);
    }
}

pub(super) fn draft_lines(w: Handle) -> i32 {
    unsafe { SendMessageW(GetDlgItem(w, DRAFT), 0xba, 0, 0).clamp(1, 3) as i32 }
}

pub(super) fn layout(w: Handle) {
    arrange_controls(w);
    let mut state = STATE.get();
    if state.draft && town::shown(w, DRAFT) {
        let lines = draft_lines(w);
        if state.lines != lines {
            state.lines = lines;
            STATE.set(state);
            arrange_controls(w);
        }
    }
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
}

fn position_children(w: Handle, places: &[Place]) {
    if places.is_empty() {
        return;
    }
    const KEEP_FOCUS_AND_ORDER: u32 = 0x14;
    const HIDE_IN_PLACE: u32 = 0x83;
    const SHOW: u32 = 0x40;
    let flags = |p: &Place| {
        KEEP_FOCUS_AND_ORDER
            | if p.width <= 0 {
                HIDE_IN_PLACE
            } else if town::shown(w, p.id) {
                0
            } else {
                SHOW
            }
    };
    unsafe {
        let mut batch = BeginDeferWindowPos(places.len() as i32);
        for p in places {
            if batch == 0 {
                break;
            }
            batch = DeferWindowPos(
                batch,
                GetDlgItem(w, p.id),
                0,
                p.x,
                p.y,
                p.width,
                p.height,
                flags(p),
            );
        }
        if batch != 0 && EndDeferWindowPos(batch) != 0 {
            return;
        }
        for p in places {
            SetWindowPos(
                GetDlgItem(w, p.id),
                0,
                p.x,
                p.y,
                p.width,
                p.height,
                flags(p),
            );
        }
    }
}

fn arrange_controls(w: Handle) {
    let mut r = Rect::default();
    if unsafe { GetClientRect(w, &mut r) } == 0 || r.right <= 0 || r.bottom <= 0 {
        return;
    }
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    let width = r.right * 96 / dpi;
    let height = r.bottom * 96 / dpi;
    let state = STATE.get();
    let mut measures = paint::measurements(w, dpi, state);
    measures.feed = feed_measure(w, dpi, state.sample);
    let room = Room::fit(width, height, state, measures);
    let resized =
        ORDER.with_borrow(|last| last.0.first().is_none_or(|p| p.width != room.0[0].width));
    let px = |v: i32| (v * dpi + 48) / 96;
    let child = |id| unsafe { GetDlgItem(w, id) };
    if child(SKY) == 0 {
        return;
    }
    let row = if width < 760 { 41 } else { 53 };
    unsafe {
        SendMessageW(child(LIST), 0x1a0, 0, px(row) as isize);
    }
    let focus = unsafe { GetFocus() };
    let mut places = Vec::with_capacity(room.0.len());
    for id in REFRESH..=LAST_CONTROL {
        let handle = child(id);
        if handle != 0 && town::shown(w, id) && !room.0.iter().any(|p| p.id == id) {
            places.push(Place {
                id,
                x: 0,
                y: 0,
                width: 0,
                height: 0,
            });
        }
    }
    for p in &room.0 {
        if (FIRST..=LAST).contains(&p.id) {
            continue;
        }
        let (x, y) = (px(p.x), px(p.y));
        let dx = px(p.x + p.width) - x;
        let dy = if p.id == ROSTER {
            px(264)
        } else {
            px(p.y + p.height) - y
        };
        places.push(Place {
            id: p.id,
            x,
            y,
            width: dx.max(1),
            height: dy.max(1),
        });
    }
    position_children(w, &places);
    if resized
        && focus != 0
        && [LIST, DETAIL, TOGGLE_DETAIL]
            .into_iter()
            .any(|id| child(id) == focus && !town::shown(w, id))
        && let Some(id) = [LIST, DETAIL, UPDATES]
            .into_iter()
            .find(|&id| town::shown(w, id))
    {
        unsafe {
            SetFocus(child(id));
        }
    }
    ORDER.replace(room);
    if state.tools && !state.reviewing && state.people > 0 {
        track_names();
    }
    sync_list(w);
    if resized {
        if moving() {
            EVENTS.with(|events| events.retint.set(true));
        } else {
            EVENTS.with(|events| events.retint.set(false));
            transcript::retint(w);
        }
    }
    paint::pad(w);
}

pub(super) const MAX_RAIL: i32 = 352;
const MIN_READING_WIDTH: i32 = 360;

#[derive(Default, Clone, Copy, PartialEq, Eq)]
pub(super) struct FeedMeasure {
    pub width: i32,
    pub count: i32,
    pub bar: i32,
}

impl FeedMeasure {
    fn rail(self, full: i32, edge: i32, height: i32) -> i32 {
        let usual = (full * 36 / 100).clamp(137, 275);
        let scrollbar = if self.count * 53 > height {
            self.bar
        } else {
            0
        };
        let spare = full - edge - MIN_READING_WIDTH;
        usual.max((self.width + scrollbar).min(MAX_RAIL).min(spare))
    }
}

#[derive(Clone, Copy)]
pub(super) struct Measurements {
    pub strip: [[i32; 6]; 2],
    pub feed: FeedMeasure,
    pub byline: i32,
    pub counters: [i32; 2],
    pub open: i32,
    pub request_width: i32,
}

impl Default for Measurements {
    fn default() -> Self {
        Self {
            strip: DEFAULT_STRIP,
            feed: FeedMeasure::default(),
            byline: 0,
            counters: [114, 86],
            open: 102,
            request_width: 222,
        }
    }
}

thread_local! {
    static FEED_METRICS: Cell<Option<(i32, bool, FeedMeasure)>> = const { Cell::new(None) };
}

fn feed_measure(w: Handle, dpi: i32, sample: bool) -> FeedMeasure {
    if let Some((old, was_sample, measured)) = FEED_METRICS.get()
        && old == dpi
        && was_sample == sample
    {
        return measured;
    }
    let measured = paint::feed_measure(w, dpi, sample);
    FEED_METRICS.set(Some((dpi, sample, measured)));
    measured
}

pub(super) fn feed_changed(w: Handle) {
    let previous = FEED_METRICS.take();
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    let measured = feed_measure(w, dpi, sample());
    if previous.is_none_or(|(_, _, old)| old != measured) {
        layout(w);
    } else {
        sync_list(w);
    }
}

fn sync_list(w: Handle) {
    let Some(area) = ORDER.with_borrow(|room| room.0.iter().find(|p| p.id == LIST).copied()) else {
        return;
    };
    unsafe {
        let list = GetDlgItem(w, LIST);
        let row = SendMessageW(list, 0x1a1, 0, 0).max(1);
        let count = SendMessageW(list, 0x18b, 0, 0);
        let height = (area.height * GetDpiForWindow(w).max(96) as i32 / 96) as isize;
        chat::show_scroll(list, count * row > height);
        let top = SendMessageW(list, LB_GETTOPINDEX, 0, 0);
        let selected = SendMessageW(list, LB_CURRENT, 0, 0);
        if selected >= 0 && (selected < top || selected >= top + (height / row).max(1)) {
            SendMessageW(list, LB_SETTOPINDEX, selected as usize, 0);
        }
    }
}

thread_local! {
    static NAMES_DIRTY: Cell<bool> = const { Cell::new(false) };
}

pub(super) fn track_names() {
    NAMES_DIRTY.set(true);
}

pub(super) fn fit_labels(app: &mut App) {
    let w = app.window.0;
    if !NAMES_DIRTY.replace(false) {
        return;
    }
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    let pane = scene::size_of_stage(app.window.child(SKY));
    let figures = scene::figures([pane.w, pane.h]);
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
    let layout = ORDER.with_borrow(|room| room.name_places(dpi, anchors));
    let mut labels = layout.0;
    labels.retain(|p| (FIRST..=LAST).contains(&p.id));
    position_children(w, &labels);
}

impl Room {
    fn separate_labels(&mut self) -> Option<()> {
        let limit = self
            .0
            .iter()
            .find(|p| p.id == camera::LEFT)
            .map_or(i32::MAX, |p| p.y - 2);
        let mut used: Vec<_> = self
            .0
            .iter()
            .copied()
            .filter(|p| matches!(p.id, BEFORE | AFTER))
            .collect();
        let mut changed = false;
        for p in self
            .0
            .iter_mut()
            .filter(|p| (FIRST..=LAST).contains(&p.id) && p.width > 0)
        {
            let top = p.y;
            p.y = p.y.min(limit - p.height);
            while let Some(other) = used.iter().find(|q| {
                p.x < q.x + q.width
                    && p.x + p.width > q.x
                    && p.y < q.y + q.height
                    && p.y + p.height > q.y
            }) {
                p.y = other.y - p.height;
            }
            if p.y < 0 {
                *p = Place {
                    id: p.id,
                    x: 0,
                    y: 0,
                    width: 0,
                    height: 0,
                };
                changed = true;
            } else {
                changed |= p.y != top;
                used.push(*p);
            }
        }
        changed.then_some(())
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
    pub(super) static STRIP:Cell<Strip>=const{Cell::new(REGULAR)};
}

impl Room {
    fn strip(&mut self, width: i32, y: i32, words: [[i32; 6]; 2]) {
        let compact = Strip {
            size: paint::MIN_FONT,
            gap: 4,
            chip: 15,
        };
        for (style, pad) in [
            (REGULAR, 5),
            (REGULAR, 3),
            (compact, 2),
            (
                Strip {
                    gap: 2,
                    chip: 13,
                    ..compact
                },
                1,
            ),
        ] {
            let widths = words[usize::from(style.size == paint::MIN_FONT)]
                .map(|w| w + style.chip + style.gap + 2 * pad);
            let total = widths.iter().sum::<i32>();
            if total + 7 > width && pad > 1 {
                continue;
            }
            let gap = ((width - total) / 7).clamp(0, 14);
            let mut x = (width - total - 5 * gap) / 2;
            STRIP.set(style);
            for (&id, size) in camera::CONTROLS.iter().zip(widths) {
                self.add(id, x, y, size, camera::BAND);
                x += size + gap;
            }
            break;
        }
    }
}

const QUESTION_HEIGHT: i32 = 40;

struct RequestRow {
    width: i32,
    height: i32,
    stacked: bool,
}

impl RequestRow {
    fn fit(span: i32, label: i32) -> Self {
        let stacked = span / 3 < label;
        Self {
            width: if stacked { span } else { span / 3 },
            height: if stacked { 28 } else { 34 },
            stacked,
        }
    }

    fn total(&self) -> i32 {
        QUESTION_HEIGHT + self.height * if self.stacked { 3 } else { 1 }
    }
}

impl Room {
    fn name_places(&self, dpi: i32, anchors: [Option<(i32, i32)>; 3]) -> Self {
        let px = |n: i32| (n * dpi + 48) / 96;
        let mut layout = Self::default();
        for p in &self.0 {
            if matches!(p.id, SKY | BEFORE | AFTER | camera::LEFT | FIRST..=LAST) {
                let width = if (FIRST..=LAST).contains(&p.id) {
                    px(scene::label_width((p.id - FIRST) as usize)).min(px(self.0[0].width) / 3)
                } else {
                    px(p.x + p.width) - px(p.x)
                };
                layout.add(p.id, px(p.x), px(p.y), width, px(p.y + p.height) - px(p.y));
            }
        }
        layout.place_names(anchors);
        layout.separate_labels();
        layout
    }

    fn place_names(&mut self, anchors: [Option<(i32, i32)>; 3]) {
        let Some(&sky) = self.0.first() else {
            return;
        };
        for p in self.0.iter_mut().filter(|p| (FIRST..=LAST).contains(&p.id)) {
            let anchor = anchors[(p.id - FIRST) as usize];
            if let Some((mid, top)) =
                anchor.filter(|&(x, y)| x >= 0 && y >= 0 && x < sky.width && y < sky.height)
            {
                p.x = (mid - p.width / 2).clamp(0, sky.width - p.width);
                p.y = top - p.height - 1;
            } else {
                p.width = 0;
            }
        }
    }
    fn fit(width: i32, height: i32, s: State, measures: Measurements) -> Self {
        let mut room = Self::default();
        let stack = width < 760;
        let edge = (width / 65).clamp(12, 30);
        let top = if stack {
            0
        } else {
            (height / 19).clamp(12, 52)
        };
        let town_w = if stack {
            width
        } else {
            (width * 60 / 100).min(width - 393)
        };
        let reserve = if s.reading || s.reviewing {
            270
        } else if s.feed {
            220
        } else if s.ask || s.waiting {
            301
        } else {
            213
        };
        let town_h = if stack {
            (width * 5 / 11).min(height - reserve).max(100)
        } else {
            height
        };
        let x = if stack { edge } else { town_w + edge };
        let y = if stack { town_h + 4 } else { top };
        let foot_margin = edge.max(PLACE_LINE + 1);
        let end = height - if stack { edge } else { foot_margin };
        let full = width - x - edge;
        let request = (s.ask || s.waiting).then(|| RequestRow::fit(full, measures.request_width));
        let request_height = request.as_ref().map_or(0, RequestRow::total);
        let rail = if stack || s.reviewing {
            0
        } else {
            let reserve = if s.reading || s.feed {
                40
            } else {
                38 + request_height
            };
            measures.feed.rail(full, edge, end - y - reserve)
        };
        let column = if rail == 0 { full } else { full - rail - edge };
        let right = width - edge - rail;
        let row = if stack { 28 } else { 32 };
        let foot_y = end - row;
        let workspace = width - edge - 90;
        room.add(SKY, 0, 0, town_w, town_h);
        if s.tools && !s.reviewing {
            if s.paging {
                room.add(BEFORE, 2, 2, 24, 24);
            }
            for i in 0..s.people {
                room.add(FIRST + i, i * town_w / 3, 28, (town_w / 3).min(88), 25);
            }
            if s.paging {
                room.add(AFTER, town_w - 26, 2, 24, 24);
            }
            let strip_y = town_h
                - foot_margin
                - if stack {
                    camera::BAND
                } else {
                    (32 + camera::BAND) / 2
                };
            room.strip(town_w, strip_y, measures.strip);
        }
        if s.reviewing {
            room.add(TRANSCRIPT, x, y, full, 40);
            room.add(HISTORY, x, y + 42, full, end - y - 124);
            room.add(NOTE, x, end - 78, full, 40);
            let step = full / 3;
            let buttons = if s.review_choice == chat::ASK_YES {
                [CANCEL, ALLOW, DENY]
            } else {
                [CANCEL, DENY, ALLOW]
            };
            for (i, id) in buttons.into_iter().enumerate() {
                room.add(id, x + i as i32 * step, end - 36, step - 4, 36);
            }
            return room;
        }
        if s.reading {
            let close = x + column - 26;
            let byline = (column / 4)
                .clamp(66, 118)
                .max(measures.byline.min(column - 26 - 18));
            let fx = x + byline;
            room.add(BYLINE, x, y, byline, 32);
            room.add(FILENAME, fx, y, close - fx, 32);
            room.add(BACK, close, y, 26, 32);

            let [revision, file] = measures.counters;
            let arrow = 22;
            let both = s.revisions && s.next_file;
            let split = both && revision + file + 4 * arrow + 8 > column;
            let mut counter = |[previous, label, next]: [i32; 3], start, top, number| {
                room.add(previous, start, top, arrow, 26);
                room.add(label, start + arrow, top, number, 26);
                room.add(next, start + arrow + number, top, arrow, 26);
            };
            let mut line = y + 33;
            if s.revisions {
                counter([PREV_REV, REVISION, NEXT_REV], x, line, revision);
            }
            if split {
                line += 28;
            }
            if s.next_file {
                let start = if split {
                    x
                } else {
                    x + column - 2 * arrow - file
                };
                counter([PREV_FILE, FILE_INDEX, READ], start, line, file);
            }
            if s.revisions || s.next_file {
                line += 28;
            }
            room.add(RULE, x, line + 2, column, 1);
            let content = if stack && s.reader_list { LIST } else { DETAIL };
            let start = line + 14;
            room.add(content, x, start, column, end - start - 38);
            let limit = if stack { workspace - 74 } else { x + column };
            room.add(STATUS, x + 4, foot_y + (row - 16) / 2, limit - x - 8, 16);
            if stack {
                room.add(TOGGLE_DETAIL, workspace - 70, foot_y, 68, row);
            } else {
                room.add(LIST, right, y, rail, end - y - 40);
            }
            room.add(WORKSPACE, workspace, foot_y, 90, row);
        } else if s.feed {
            room.add(SEARCH, x, y, column - if s.sample { 0 } else { 72 }, 30);
            if !s.sample {
                room.add(REFRESH, x + column - 70, y, 70, 30);
            }
            if stack {
                room.add(TOGGLE_DETAIL, workspace - 70, foot_y, 68, row);
                room.add(WORKSPACE, workspace, foot_y, 90, row);
                room.add(
                    if s.summary { DETAIL } else { LIST },
                    x,
                    y + 38,
                    full,
                    end - y - 78,
                );
            } else {
                room.add(LIST, right, y, rail, end - y - 40);
                room.add(DETAIL, x, y + 40, column, end - y - 79);
                room.add(WORKSPACE, workspace, foot_y, 90, row);
            }
            room.add(chat::FEED, x, foot_y, 58, row);
            let open = if stack {
                workspace - 186
            } else {
                x + column - 110
            };
            room.add(READ, open, foot_y, 110, row);
        } else if s.chat {
            let mut header = y;
            if let Some(request) = request {
                room.add(REVIEW, x, y - 4, full, QUESTION_HEIGHT);
                for (i, (id, _)) in chat::REQUEST_BUTTONS.into_iter().enumerate() {
                    let (dx, dy) = if request.stacked {
                        (0, i as i32 * request.height)
                    } else {
                        (i as i32 * request.width, 0)
                    };
                    room.add(
                        id,
                        x + dx,
                        y - 4 + QUESTION_HEIGHT + dy,
                        request.width,
                        request.height,
                    );
                }
                header += request_height;
            }
            let result = if !stack && s.result { measures.open } else { 0 };
            room.add(ROSTER, x, header, column - result, 32);
            if result > 0 {
                room.add(CHAT_RESULT, x + column - result, header, result, 32);
            }
            let field = end - if stack { 62 } else { 32 };
            let foot = if s.note { 36 } else { 0 };
            let space = (field - header - 40 - foot - 45).max(0);
            let extra = if s.draft {
                (s.lines - 1).clamp(0, 2).min(space / 21) * 21
            } else {
                0
            };
            let bottom = field - extra;
            room.add(HISTORY, x, header + 34, column, bottom - header - 40 - foot);
            if s.note {
                room.add(NOTE, x, bottom - foot, column, foot - 2);
            }
            if !stack {
                room.add(LIST, right, header, rail, field - header - 6);
                room.add(UPDATES, right, field, rail - 90, 32);
                room.add(WORKSPACE, workspace, foot_y, 90, row);
            }
            room.add(
                DRAFT,
                x + 4,
                field - extra,
                column - 8 - if s.draft { 40 } else { 0 },
                32 + extra,
            );
            if s.draft {
                room.add(SEND, x + column - 40, field, 36, 32);
            }
            if stack {
                if s.result {
                    room.add(CHAT_RESULT, x, end - 28, 102, 28);
                }
                room.add(UPDATES, workspace - 58, foot_y, 54, row);
                room.add(WORKSPACE, workspace, foot_y, 90, row);
            }
        } else {
            room.add(town::HEADLINE, x, y, full, 34);
            room.add(VISIT, x, y + 39, full, 34);
            room.add(STATUS, x, y + 80, full, 50);
            if !s.sample {
                room.add(REFRESH, x, end - 34, 116, 34);
            }
            room.add(UPDATES, x + 120, end - 34, 52, 34);
            room.add(WORKSPACE, workspace, foot_y, 90, row);
        }
        room
    }
    fn add(&mut self, id: i32, x: i32, y: i32, width: i32, height: i32) {
        self.0.push(Place {
            id,
            x,
            y,
            width,
            height,
        });
    }
    fn next(&self, id: i32, reverse: bool, enabled: impl Fn(i32) -> bool) -> Option<i32> {
        let count = self.0.len();
        let start = self
            .0
            .iter()
            .position(|p| p.id == id)
            .unwrap_or(if reverse { 0 } else { count.saturating_sub(1) });
        (1..=count)
            .map(|i| self.0[(start + if reverse { count - i } else { i }) % count].id)
            .find(|&id| enabled(id))
    }
}

pub(super) fn tab(w: &Window, reverse: bool) {
    let id = unsafe { GetDlgCtrlID(GetFocus()) };
    let next = ORDER.with_borrow(|r| {
        r.next(id, reverse, |candidate| {
            let style = unsafe { GetWindowLongW(w.child(candidate), -16) } as u32;
            style & 0x10000 != 0
                && (!(FIRST..=LAST).contains(&candidate) || town::shown(w.0, candidate))
                && w.enabled(candidate)
                && !(STATE.get().reviewing && candidate == SKY)
        })
    });
    if let Some(next) = next {
        w.focus(next);
    }
}

fn town_control(id: i32) -> bool {
    matches!(id, SKY | FIRST..=LAST | BEFORE | AFTER) || camera::CONTROLS.contains(&id)
}
pub(super) fn town_focus(w: Handle) -> bool {
    let focus = unsafe { GetFocus() };
    focus != 0 && focus != w && town_control(unsafe { GetDlgCtrlID(focus) })
}
pub(super) fn pointing() -> bool {
    let child = HOVER.get();
    (child != 0 && town_control(unsafe { GetDlgCtrlID(child) }))
        || LEAVING
            .get()
            .is_some_and(|then| then.elapsed() < Duration::from_millis(110))
}
pub(super) fn sample() -> bool {
    STATE.get().sample
}
pub(super) fn tools() -> bool {
    STATE.get().tools
}
pub(super) fn hot(child: Handle) -> bool {
    HOVER.get() == child
}
pub(super) fn hot_row(row: u32) -> bool {
    HOVER_ROW.get() == row as isize
}
pub(super) const LEAVE_TIMER: usize = 4;
pub(super) fn keyboard() {
    POINT.set(None);
}

const ARROW: usize = 32512;
const HAND: usize = 32649;

fn cursor(id: i32, ready: bool, hit: Option<scene::Hit>) -> usize {
    match id {
        SKY if ready && hit.is_some() => HAND,
        FIRST..=LAST if ready => HAND,
        BEFORE | AFTER => HAND,
        _ if camera::CONTROLS.contains(&id) => HAND,
        _ => ARROW,
    }
}

#[derive(Default, Clone, Copy)]
#[repr(C)]
struct Point {
    x: i32,
    y: i32,
}

#[link(name = "user32")]
unsafe extern "system" {
    fn GetCursorPos(point: *mut Point) -> i32;
    fn ScreenToClient(child: Handle, point: *mut Point) -> i32;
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

pub(super) fn town_cursor(child: Handle) -> bool {
    let id = unsafe { GetDlgCtrlID(child) };
    if !town_control(id) {
        return false;
    }
    let mut point = Point::default();
    unsafe {
        if GetCursorPos(&mut point) == 0 || ScreenToClient(child, &mut point) == 0 {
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
            town_cursor(HOVER.get());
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
    let row = if child != 0 && unsafe { GetDlgCtrlID(child) } == LIST {
        let hit = unsafe { SendMessageW(child, 0x1a9, 0, msg.l) };
        if hit >> 16 == 0 { hit } else { -1 }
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
            if target != 0 {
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

#[cfg(test)]
mod tests {
    use super::*;

    fn fit(width: i32, height: i32, state: State) -> Room {
        Room::fit(width, height, state, Measurements::default())
    }
    const CHAT: State = State {
        chat: true,
        people: 3,
        paging: true,
        result: true,
        draft: true,
        lines: 1,
        tools: false,
        feed: false,
        reading: false,
        reader_list: false,
        next_file: false,
        revisions: false,
        sample: true,
        reviewing: false,
        review_choice: 0,
        ask: false,
        waiting: false,
        note: false,
        summary: false,
    };

    impl Room {
        fn place(&self, id: i32) -> Place {
            *self.0.iter().find(|p| p.id == id).unwrap()
        }
    }

    #[test]
    fn the_reader_replaces_the_conversation_between_town_and_feed() {
        let chat = fit(1920, 1080, CHAT);
        let read = fit(
            1920,
            1080,
            State {
                reading: true,
                ..CHAT
            },
        );
        let town = chat.place(SKY);
        let history = chat.place(HISTORY);
        let feed = chat.place(LIST);
        assert_eq!((town.width, town.height), (1152, 1080));
        assert!(town.width < history.x && history.x + history.width < feed.x);
        assert!(
            feed.width < history.width
                && chat.place(SEND).x + chat.place(SEND).width == history.x + history.width - 4
        );
        let result = read.place(DETAIL);
        assert_eq!(
            (result.x, result.width, read.place(LIST).x),
            (history.x, history.width, feed.x)
        );
        assert!(!read.0.iter().any(|p| p.id == HISTORY || p.id == DRAFT));
    }

    #[test]
    fn reader_counts_get_their_measured_width_before_sharing_a_line() {
        for width in [400, 760, 947, 1920] {
            let room = Room::fit(
                width,
                640,
                State {
                    reading: true,
                    revisions: true,
                    next_file: true,
                    ..CHAT
                },
                Measurements {
                    counters: [137, 106],
                    ..Default::default()
                },
            );
            let rev = room.place(REVISION);
            let file = room.place(FILE_INDEX);
            assert_eq!((rev.width, file.width), (137, 106));
            let body = room.place(DETAIL);
            assert!(room.place(READ).x + room.place(READ).width <= body.x + body.width);
            assert_eq!(file.y > rev.y, body.width < 137 + 106 + 4 * 22 + 8);
            assert!(file.y + file.height < body.y);
        }
    }

    #[test]
    fn narrow_windows_put_the_active_pane_below_the_town() {
        for (pane, state) in [
            (HISTORY, CHAT),
            (LIST, State { feed: true, ..CHAT }),
            (
                DETAIL,
                State {
                    reading: true,
                    ..CHAT
                },
            ),
        ] {
            let room = fit(759, 640, state);
            assert_eq!(room.place(SKY).width, 759);
            assert!(room.place(pane).y >= room.place(SKY).height);
        }
        assert!(fit(760, 640, CHAT).place(SKY).width < 760);
    }

    #[test]
    fn label_centres_stay_on_device_pixels_above_their_own_heads() {
        let room = fit(
            550,
            760,
            State {
                tools: true,
                ..CHAT
            },
        );
        for dpi in [96, 120, 144, 192] {
            let heads = [(160, 182), (476, 176), (58, 165)]
                .map(|(x, y)| (x * dpi / 96 + 1, y * dpi / 96 + 1));
            let names = room.name_places(dpi, heads.map(Some));
            for (id, (x, y)) in (FIRST..=LAST).zip(heads) {
                let name = names.place(id);
                assert!(name.width > 0);
                assert_eq!(name.x + name.width / 2, x);
                assert_eq!(name.y + name.height + 1, y);
            }
        }
        let names = room.name_places(144, [Some((530, 242)), None, Some((522, 246))]);
        let first = names.place(FIRST);
        let last = names.place(LAST);
        assert_eq!(names.place(FIRST + 1).width, 0);
        assert_eq!(first.x + first.width / 2, 530);
        assert_eq!(last.x + last.width / 2, 522);
        assert!(last.y + last.height <= first.y);
    }

    #[test]
    fn the_strip_and_name_buttons_follow_the_projected_creatures() {
        let room = fit(
            550,
            760,
            State {
                tools: true,
                paging: false,
                ..CHAT
            },
        );
        assert_eq!(room.place(SKY).height, 250);
        let names = room.name_places(96, [Some((70, 144)), Some((310, 181)), Some((480, 135))]);
        for (id, mid, top) in [(FIRST, 70, 144), (FIRST + 1, 310, 181), (LAST, 480, 135)] {
            let name = names.place(id);
            assert_eq!(name.x + name.width / 2, mid);
            assert_eq!(name.y + name.height + 1, top);
        }
        let strip = [
            camera::LEFT,
            camera::RIGHT,
            camera::VIEW,
            camera::STYLE,
            camera::LIGHT,
            camera::MAP,
        ];
        for pair in strip.windows(2) {
            let a = room.place(pair[0]);
            let b = room.place(pair[1]);
            assert!(a.y == b.y && a.x + a.width <= b.x);
            assert_eq!(room.next(a.id, false, |_| true), Some(b.id));
        }
        let last = room.place(camera::MAP);
        assert!((room.place(camera::LEFT).x - (550 - last.x - last.width)).abs() <= 1);
    }
    #[test]
    fn request_keys_stay_with_the_question_across_the_stack_breakpoint() {
        for width in [400, 759, 760, 1920, 2560] {
            for ask in [true, false] {
                let room = fit(
                    width,
                    640,
                    State {
                        ask,
                        waiting: !ask,
                        ..CHAT
                    },
                );
                let question = room.place(REVIEW);
                for id in [chat::ASK_YES, chat::ASK_SHOW, chat::ASK_NO] {
                    let key = room.place(id);
                    let row =
                        RequestRow::fit(question.width, Measurements::default().request_width);
                    let index = id - chat::ASK_YES;
                    assert_eq!(
                        key.y,
                        question.y
                            + question.height
                            + if row.stacked { index * key.height } else { 0 }
                    );
                    assert!(
                        key.x >= question.x && key.x + key.width <= question.x + question.width
                    );
                    assert!(key.width >= if id == chat::ASK_SHOW { 100 } else { 130 });
                    assert!(key.y + key.height <= room.place(ROSTER).y);
                }
            }
        }
    }

    #[test]
    fn compact_controls_fit_without_colliding() {
        for width in [400, 435, 759, 760, 947, 975, 1200, 1920] {
            for state in [
                CHAT,
                State { feed: true, ..CHAT },
                State {
                    reading: true,
                    ..CHAT
                },
                State {
                    reading: true,
                    reader_list: true,
                    next_file: true,
                    revisions: true,
                    ..CHAT
                },
                State {
                    reviewing: true,
                    ..CHAT
                },
                State {
                    note: true,
                    ask: true,
                    lines: 3,
                    ..CHAT
                },
            ] {
                let room = fit(
                    width,
                    420,
                    State {
                        tools: true,
                        ..state
                    },
                );
                if state.reading && state.next_file && state.revisions {
                    let row = room.place(REVISION);
                    let file = room.place(FILE_INDEX);
                    assert!(row.y > room.place(FILENAME).y);
                    assert_eq!((row.width, file.width), (114, 86));
                    if room.place(RULE).width < 114 + 86 + 4 * 22 + 8 {
                        assert_eq!((file.y, file.x), (row.y + 28, row.x));
                    } else {
                        assert_eq!(row.y, file.y);
                        assert!(row.x + row.width <= file.x);
                    }
                }
                for (i, a) in room.0.iter().enumerate() {
                    assert!(
                        a.x >= 0
                            && a.y >= 0
                            && a.width > 0
                            && a.height > 0
                            && a.x + a.width <= width
                            && a.y + a.height <= 420,
                        "{a:?} at {width}"
                    );
                    if a.id == SKY {
                        continue;
                    }
                    for b in &room.0[..i] {
                        if b.id != SKY {
                            assert!(
                                a.x + a.width <= b.x
                                    || b.x + b.width <= a.x
                                    || a.y + a.height <= b.y
                                    || b.y + b.height <= a.y,
                                "{a:?} and {b:?} at {width}"
                            );
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn tab_tracks_visible_regions_and_skips_disabled_actions_in_both_directions() {
        let wide = fit(1120, 640, CHAT);
        let narrow = fit(450, 520, CHAT);
        assert_eq!(wide.next(HISTORY, false, |_| true), Some(LIST));
        assert_eq!(narrow.next(HISTORY, false, |_| true), Some(DRAFT));
        assert_eq!(narrow.next(SEND, false, |_| true), Some(CHAT_RESULT));
        assert_eq!(wide.next(SKY, true, |id| id != SEND), Some(DRAFT));
        assert_eq!(wide.next(DRAFT, false, |id| id != SEND), Some(SKY));
        let review = fit(
            450,
            520,
            State {
                reviewing: true,
                ..CHAT
            },
        );
        assert_eq!(
            review.next(CANCEL, false, |id| matches!(
                id,
                CANCEL | DENY | ALLOW | HISTORY
            )),
            Some(DENY)
        );
    }

    #[test]
    fn armed_review_follows_the_named_choice_after_cancel() {
        for (review_choice, first, other) in [
            (chat::ASK_YES, ALLOW, DENY),
            (chat::ASK_NO, DENY, ALLOW),
            (chat::ASK_SHOW, DENY, ALLOW),
        ] {
            for width in [450, 1120] {
                let room = fit(
                    width,
                    520,
                    State {
                        reviewing: true,
                        review_choice,
                        ..CHAT
                    },
                );
                let enabled = |id| matches!(id, CANCEL | ALLOW | DENY | HISTORY);
                assert_eq!(room.next(CANCEL, false, enabled), Some(first));
                assert_eq!(room.next(first, false, enabled), Some(other));
                assert!(
                    room.place(CANCEL).x < room.place(first).x
                        && room.place(first).x < room.place(other).x
                );
                assert_eq!(
                    room.next(CANCEL, false, |id| matches!(id, CANCEL | HISTORY)),
                    Some(HISTORY)
                );
            }
        }
    }

    #[test]
    fn tab_from_the_message_box_reaches_the_same_town_with_or_without_a_request() {
        for width in [477, 947, 1920] {
            for busy in [false, true] {
                for draft in [false, true] {
                    let state = State {
                        paging: busy,
                        ask: busy,
                        draft,
                        ..CHAT
                    };
                    let room = fit(width, 505, state);
                    let mut path = Vec::new();
                    let mut from = DRAFT;
                    for _ in 0..room.0.len() {
                        let next = room.next(from, false, |_| true).unwrap();
                        assert_eq!(room.next(next, true, |_| true), Some(from));
                        path.push(next);
                        if next == SKY {
                            break;
                        }
                        from = next;
                    }
                    let mut expected = Vec::new();
                    if draft {
                        expected.push(SEND);
                    }
                    if width < 760 {
                        expected.extend([CHAT_RESULT, UPDATES, WORKSPACE]);
                    }
                    expected.push(SKY);
                    assert_eq!(path, expected);
                    assert!(town_control(SKY));
                    let tools = fit(
                        width,
                        505,
                        State {
                            tools: true,
                            ..state
                        },
                    );
                    assert_eq!(
                        tools.next(camera::LEFT, false, |_| true),
                        Some(camera::RIGHT)
                    );
                    if width >= 760 {
                        assert_eq!(tools.next(HISTORY, false, |_| true), Some(LIST));
                        assert_eq!(tools.next(DRAFT, false, |id| id != SEND), Some(SKY));
                    }
                }
            }
        }
    }

    #[test]
    fn scaled_rooms_keep_content_and_actions_in_bounds() {
        for percent in [100, 150, 200] {
            for dpi in [96, 144, 192] {
                let scaled = scaled_dpi(dpi, percent) as i32;
                for (width, height) in [
                    (400 * scaled / 96, 420 * scaled / 96),
                    (1200, 710),
                    (1920, 1080),
                    (2560, 1440),
                ] {
                    if width < 400 * dpi as i32 / 96 || height < 420 * dpi as i32 / 96 {
                        continue;
                    }
                    let factor = fit_scale(dpi, percent, width, height);
                    let unit = scaled_dpi(dpi, factor) as i32;
                    if width >= 400 * scaled / 96 && height >= 420 * scaled / 96 {
                        assert_eq!(factor, percent);
                    }
                    for mode in [
                        State {
                            chat: true,
                            ask: true,
                            note: true,
                            draft: true,
                            lines: 3,
                            ..Default::default()
                        },
                        State {
                            feed: true,
                            ..Default::default()
                        },
                        State {
                            reading: true,
                            revisions: true,
                            next_file: true,
                            ..Default::default()
                        },
                        State {
                            reviewing: true,
                            ..Default::default()
                        },
                    ] {
                        let room = fit(width * 96 / unit, height * 96 / unit, mode);
                        if mode.draft {
                            let at = |id| *room.0.iter().find(|p| p.id == id).unwrap();
                            let (body, draft, send) = (at(HISTORY), at(DRAFT), at(SEND));
                            assert_eq!(draft.x, body.x + 4);
                            assert_eq!(send.x + send.width, body.x + body.width - 4);
                            assert_eq!(draft.x + draft.width + 4, send.x);
                            assert_eq!(draft.y + draft.height, send.y + send.height);
                        }
                        for (i, a) in room.0.iter().enumerate() {
                            assert!(
                                a.width > 0
                                    && a.height > 0
                                    && a.x >= 0
                                    && a.y >= 0
                                    && (a.x + a.width) * unit <= width * 96
                                    && (a.y + a.height) * unit <= height * 96,
                                "{a:?}"
                            );
                            for b in &room.0[..i] {
                                assert!(
                                    a.x + a.width <= b.x
                                        || b.x + b.width <= a.x
                                        || a.y + a.height <= b.y
                                        || b.y + b.height <= a.y,
                                    "{a:?} and {b:?}"
                                );
                            }
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn busy_day_keeps_page_keys_long_names_request_and_feed_apart() {
        for width in [400, 759, 760, 1200, 1920, 2560] {
            for feed in [true, false] {
                let state = State {
                    chat: true,
                    tools: true,
                    people: 3,
                    paging: true,
                    ask: true,
                    sample: true,
                    result: true,
                    feed,
                    ..Default::default()
                };
                let mut room = fit(width, 420, state);
                for p in &mut room.0 {
                    if (FIRST..=LAST).contains(&p.id) {
                        p.width = 100;
                    }
                }
                room.place_names([Some((12, 18)); 3]);
                assert!(room.separate_labels().is_some());
                assert!(room.separate_labels().is_none());
                for (i, a) in room.0.iter().enumerate().skip(1) {
                    assert!(
                        a.x >= 0 && a.y >= 0 && a.x + a.width <= width && a.y + a.height <= 420
                    );
                    for b in &room.0[1..i] {
                        assert!(
                            a.x + a.width <= b.x
                                || b.x + b.width <= a.x
                                || a.y + a.height <= b.y
                                || b.y + b.height <= a.y,
                            "{a:?} and {b:?}"
                        );
                    }
                    match a.id {
                        REVIEW => assert!(a.width >= 305 && a.height >= 38),
                        LIST => assert!(a.height >= 2 * 53 && a.height < 145 * 41),
                        HISTORY => assert!(a.height >= 45),
                        _ => {}
                    }
                }
            }
        }
    }

    #[test]
    fn workspace_and_footer_words_stay_put_across_panes() {
        for width in [400, 477, 759, 760, 947, 1200, 1920] {
            let mut workspace = None;
            for mode in [
                State {
                    chat: true,
                    result: true,
                    ..Default::default()
                },
                State {
                    feed: true,
                    ..Default::default()
                },
                State {
                    reading: true,
                    ..Default::default()
                },
                State {
                    reading: true,
                    reader_list: true,
                    ..Default::default()
                },
            ] {
                let room = fit(width, 530, mode);
                assert_eq!(room.0, fit(width, 530, mode).0);
                let item = |id| *room.0.iter().find(|p| p.id == id).unwrap();
                let ws = item(WORKSPACE);
                let rect = (ws.x, ws.y, ws.width, ws.height);
                assert_eq!(workspace.get_or_insert(rect), &rect);
                let baseline = ws.y + ws.height / 2;
                for p in &room.0 {
                    if matches!(p.id, UPDATES | chat::FEED | TOGGLE_DETAIL | STATUS)
                        || mode.feed && p.id == READ
                    {
                        assert_eq!(p.y + p.height / 2, baseline, "{p:?}");
                    }
                }
                if mode.chat {
                    let body = item(HISTORY);
                    let draft = item(DRAFT);
                    assert_eq!(draft.x, body.x + 4);
                    assert_eq!(draft.x + draft.width, body.x + body.width - 4);
                }
            }
        }
    }

    #[test]
    fn the_hand_only_advertises_available_town_actions() {
        for target in [
            scene::Hit::Resident("moss".into()),
            scene::Hit::House,
            scene::Hit::Storehouse,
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
    }

    #[test]
    fn the_place_line_has_its_own_band_below_the_controls_at_every_scale() {
        for width in [400, 550, 759, 760, 1100, 1920] {
            let plain = fit(width, 640, CHAT);
            let tools = fit(
                width,
                640,
                State {
                    tools: true,
                    people: 3,
                    ..CHAT
                },
            );
            let sky = tools.place(SKY);
            assert_eq!(sky, plain.place(SKY));
            assert_eq!(tools.place(DRAFT), plain.place(DRAFT));
            for dpi in [96, 110, 120, 132, 144, 168, 192] {
                let px = |v| (v * dpi + 48) / 96;
                for &id in camera::CONTROLS {
                    let control = tools.place(id);
                    assert!(px(control.y + control.height) <= px(sky.height) - px(PLACE_LINE));
                }
            }
        }
    }

    #[test]
    fn camera_gaps_are_even_and_the_row_meets_the_field() {
        for width in [400, 550, 759, 760, 947, 1200, 1920] {
            for words in [
                [[5, 5, 58, 80, 36, 22], [5, 5, 53, 73, 33, 20]],
                [[6, 6, 72, 88, 96, 24], [6, 6, 63, 77, 84, 21]],
            ] {
                let state = State {
                    tools: true,
                    chat: true,
                    ask: true,
                    people: 3,
                    ..Default::default()
                };
                let room = Room::fit(
                    width,
                    420,
                    state,
                    Measurements {
                        strip: words,
                        ..Default::default()
                    },
                );
                let at = |id| *room.0.iter().find(|p| p.id == id).unwrap();
                let start = at(camera::LEFT);
                let gap = at(camera::RIGHT).x - start.x - start.width;
                assert!(gap >= 0 && start.x >= 0);
                for pair in camera::CONTROLS.windows(2) {
                    let (a, b) = (at(pair[0]), at(pair[1]));
                    assert_eq!(a.y, b.y);
                    assert_eq!(b.x - a.x - a.width, gap);
                }
                let end = at(camera::MAP);
                assert!((start.x - (at(SKY).width - end.x - end.width)).abs() <= 1);
                if width >= 760 {
                    assert_eq!(start.y + start.height / 2, at(DRAFT).y + 16);
                } else {
                    assert!(start.y + start.height < at(SKY).height);
                }
            }
        }
    }

    #[test]
    fn request_actions_share_the_conversation_edge_and_never_wrap() {
        for width in [
            400, 477, 560, 759, 760, 947, 1200, 1920, 2200, 2250, 2560, 3840,
        ] {
            for ask in [false, true] {
                let state = State {
                    chat: true,
                    ask,
                    waiting: !ask,
                    ..Default::default()
                };
                let room = fit(width, 640, state);
                let at = |id| *room.0.iter().find(|p| p.id == id).unwrap();
                let draft = at(DRAFT);
                let question = at(REVIEW);
                let [yes, show, no] = chat::REQUEST_BUTTONS.map(|(id, _)| at(id));
                assert_eq!(question.x + 4, draft.x);
                assert_eq!(question.x, yes.x);
                assert_eq!(question.y + question.height, yes.y);
                assert!((0..3).contains(&(width - (width / 65).clamp(12, 30) - no.x - no.width)));
                for (action, (_, label)) in [yes, show, no].into_iter().zip(chat::REQUEST_BUTTONS) {
                    assert_eq!((action.width, action.height), (yes.width, yes.height));
                    assert!(action.y + action.height <= at(ROSTER).y);
                    assert!((action.width - 16) * 10 >= label.len() as i32 * paint::MIN_FONT * 6);
                }
                if question.width >= 3 * Measurements::default().request_width {
                    assert_eq!((yes.y, yes.y), (show.y, no.y));
                    assert_eq!(yes.x + yes.width, show.x);
                    assert_eq!(show.x + show.width, no.x);
                } else {
                    assert_eq!((yes.x, yes.x), (show.x, no.x));
                    assert_eq!(yes.y + yes.height, show.y);
                    assert_eq!(show.y + show.height, no.y);
                }
            }
        }
    }

    #[test]
    fn busy_names_use_the_header_up_to_the_result_and_before_the_file_title() {
        for name in [
            "Wren of the Winter Garden",
            "Moss Under the Old Oak",
            "Rosemary from the Greenhouse",
        ] {
            let name_width = name.len() as i32 * 9;
            let measure = Measurements {
                open: 88,
                byline: name_width + 42,
                ..Default::default()
            };
            for width in [400, 947, 1920, 2560] {
                let chat = Room::fit(width, 760, CHAT, measure);
                let chooser = chat.place(ROSTER);
                let history = chat.place(HISTORY);
                let edge = if width < 760 {
                    history.x + history.width
                } else {
                    chat.place(CHAT_RESULT).x
                };
                assert_eq!(chooser.x + chooser.width, edge);
                if width != 947 {
                    assert!(chooser.width >= name_width + 58, "{name} at {width}");
                }
                let reader = Room::fit(
                    width,
                    760,
                    State {
                        reading: true,
                        ..CHAT
                    },
                    measure,
                );
                let author = reader.place(BYLINE);
                let file = reader.place(FILENAME);
                assert_eq!(author.x + author.width, file.x);
                assert!(file.width >= 18);
                assert!(author.width >= measure.byline || file.width == 18);
            }
        }
    }

    #[test]
    fn rail_only_borrows_spare_reading_width_when_content_needs_it() {
        let rosemary = "Rosemary from the Greenhouse".len() as i32 * 9 + 26;
        let busy = FeedMeasure {
            count: 145,
            width: rosemary,
            bar: 17,
        };
        let measure = |width, feed| {
            Room::fit(
                width,
                760,
                CHAT,
                Measurements {
                    feed,
                    ..Default::default()
                },
            )
        };
        for width in [947, 1200, 1750, 1920, 2560, 3840] {
            let usual = fit(width, 760, CHAT);
            let short = measure(width, FeedMeasure { width: 112, ..busy });
            assert_eq!(short.place(LIST), usual.place(LIST));
            let long = measure(width, busy);
            let titles = measure(width, FeedMeasure { width: 700, ..busy });
            assert_eq!(usual.place(SKY), titles.place(SKY));
            assert!(long.place(LIST).width <= titles.place(LIST).width);
            assert!(titles.place(LIST).width <= MAX_RAIL);
            if usual.place(HISTORY).width <= MIN_READING_WIDTH {
                assert_eq!(usual.place(LIST), titles.place(LIST));
            } else {
                assert!(titles.place(HISTORY).width >= MIN_READING_WIDTH);
            }
            if width >= 1920 {
                assert_eq!(long.place(LIST).width, rosemary + busy.bar);
                assert!(long.place(LIST).width > usual.place(LIST).width);
            }
            if width >= 2560 {
                assert_eq!(titles.place(LIST).width, MAX_RAIL);
            }
        }
    }

    #[test]
    fn request_row_stacks_below_three_times_the_longest_label() {
        for span in [
            393, 440, 504, 505, 506, 555, 556, 641, 642, 643, 768, 809, 810, 1024,
        ] {
            let row = RequestRow::fit(span, 214);
            assert_eq!(row.stacked, span < 642);
            assert!(row.width >= 214);
            assert_eq!(row.width, if row.stacked { span } else { span / 3 });
            assert_eq!(
                row.total(),
                QUESTION_HEIGHT + if row.stacked { 84 } else { 34 }
            );
        }
    }
}
