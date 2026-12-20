use super::*;
use chat::{HISTORY, ROSTER};
use paint::{Color, colors};
use std::cell::RefCell;
mod prose {
    use crate::conversation::{Role, Transcript};

    #[derive(Default)]
    pub(in crate::win32) struct Document {
        pub(super) text: String,
        pub(super) len: i32,
        pub(super) base: Style,
        pub(super) prose: bool,
        pub(super) spans: Vec<(Range, Style)>,
        pub(super) lists: Vec<Range>,
    }

    #[derive(Default, Clone, Copy)]
    pub(super) enum Style {
        #[default]
        Body,
        Title(usize),
        Bold,
        Italic,
        You,
        Speaker,
        Status,
        Failure,
        Code,
    }
    pub(super) struct Range {
        pub start: i32,
        pub end: i32,
    }

    impl Document {
        pub(in crate::win32) fn plain(text: &str) -> Self {
            let mut doc = Self::default();
            doc.push(&text.replace("\r\n", "\n"), Style::Body);
            doc
        }
        pub(in crate::win32) fn code(text: &str) -> Self {
            Self {
                base: Style::Code,
                ..Self::plain(text)
            }
        }
        pub(in crate::win32) fn summary(text: &str) -> Self {
            Self {
                base: Style::Status,
                ..Self::plain(text)
            }
        }
        pub(in crate::win32) fn prose(text: &str) -> Self {
            Self::parse(text, None)
        }
        #[cfg(test)]
        pub(super) fn conversation(text: &str, name: &str) -> Self {
            Self::parse(text, Some(name))
        }

        pub(super) fn steps(&mut self, steps: &[crate::conversation::Step], columns: usize) {
            if !steps.is_empty() {
                self.newline();
            }
            for step in steps {
                self.newline();
                if step.failed {
                    self.push("■ ", Style::Failure);
                }
                let width = columns - if step.failed { 2 } else { 0 };
                let count = step.text.chars().count();
                if count > width {
                    let tail = width.min(32) / 2;
                    let start = step.text.chars().take(width - tail - 1).collect::<String>();
                    let end = step.text.chars().skip(count - tail).collect::<String>();
                    self.push(&format!("{start}…{end}"), Style::Status);
                } else {
                    self.push(&step.text, Style::Status);
                }
            }
        }

        fn parse(text: &str, name: Option<&str>) -> Self {
            let mut doc = Self {
                prose: true,
                ..Self::default()
            };
            let mut fence = None;
            let mut separated = true;
            let mut user = false;
            for (i, line) in text.split('\n').enumerate() {
                let line = line.trim_end_matches('\r');
                if name.is_none() && fence.is_none() && line.is_empty() {
                    continue;
                }
                if name.is_some()
                    && let Some((failed, reason)) = crate::conversation::ending(line)
                {
                    fence = None;
                    user = false;
                    if !doc.text.is_empty() {
                        doc.newline();
                    }
                    if failed {
                        doc.push("■ ", Style::Failure);
                    }
                    doc.push(reason, Style::Status);
                } else if fence.is_none()
                    && separated
                    && name.is_some()
                    && !line.is_empty()
                    && (line == "You" || Some(line) == name)
                {
                    if i > 0 {
                        doc.newline();
                    }
                    user = line == "You";
                    doc.push(line, if user { Style::You } else { Style::Speaker });
                } else if !user
                    && let Some(mark) = fence_marker(line)
                    && (fence.is_none() || fence == Some(mark))
                {
                    fence = if fence.is_some() { None } else { Some(mark) };
                } else {
                    if i > 0 && !doc.text.is_empty() {
                        doc.newline();
                    }
                    if user {
                        doc.push(line, Style::Body);
                    } else if fence.is_some() {
                        doc.push(line, Style::Code);
                    } else {
                        doc.line(line);
                    }
                }
                separated = line.is_empty();
            }
            doc
        }
        pub(super) fn messages(body: &Transcript) -> Self {
            let mut doc = Self {
                prose: true,
                ..Self::default()
            };
            for message in &body.lines {
                if !doc.text.is_empty() {
                    doc.newline();
                    doc.newline();
                }
                match message.role {
                    Role::User => {
                        doc.push("You", Style::You);
                        doc.newline();
                        doc.push(&message.text.replace("\r\n", "\n"), Style::Body);
                    }
                    Role::Assistant => {
                        doc.push(&body.name, Style::Speaker);
                        let mut fence = None;
                        for line in message.text.lines() {
                            if let Some(mark) = fence_marker(line)
                                && (fence.is_none() || fence == Some(mark))
                            {
                                fence = if fence.is_some() { None } else { Some(mark) };
                                continue;
                            }
                            doc.newline();
                            if fence.is_some() {
                                doc.push(line, Style::Code);
                            } else {
                                doc.line(line);
                            }
                        }
                    }
                    Role::Status | Role::Failure => {
                        if message.role == Role::Failure {
                            doc.push("■ ", Style::Failure);
                        }
                        doc.push(&message.text, Style::Status);
                    }
                    Role::Notice => doc.push(&message.text, Style::Body),
                }
            }
            doc
        }
        fn line(&mut self, line: &str) {
            let trimmed = line.trim_start();
            let level = trimmed.bytes().take_while(|&ch| ch == b'#').count();
            if (1..=6).contains(&level)
                && let Some(rest) = trimmed[level..].strip_prefix(' ')
            {
                self.push(rest, Style::Title(level));
            } else if let Some(item) = list_item(trimmed) {
                let start = self.len;
                self.push(item.0, Style::Body);
                self.inline(item.1);
                if self.lists.len() < 2048 {
                    self.lists.push(Range {
                        start,
                        end: self.len,
                    });
                }
            } else if let Some(code) = line.strip_prefix("    ") {
                self.push(code, Style::Code);
            } else {
                self.inline(line);
            }
        }
        fn inline(&mut self, mut text: &str) {
            while let Some(at) = text.find(['*', '`']) {
                self.push(&text[..at], Style::Body);
                let rest = &text[at..];
                let (mark, style) = if rest.starts_with("**") {
                    ("**", Style::Bold)
                } else if rest.starts_with('*') {
                    ("*", Style::Italic)
                } else {
                    ("`", Style::Code)
                };
                let tail = &rest[mark.len()..];
                if let Some((content, after)) = tail.split_once(mark)
                    && !content.is_empty()
                    && (mark == "`"
                        || !content.starts_with(char::is_whitespace)
                            && !content.ends_with(char::is_whitespace))
                {
                    self.push(content, style);
                    text = after;
                } else {
                    self.push(mark, Style::Body);
                    text = tail;
                }
            }
            self.push(text, Style::Body);
        }
        fn newline(&mut self) {
            self.text.push('\n');
            self.len += 1;
        }
        fn push(&mut self, s: &str, style: Style) {
            if s.is_empty() {
                return;
            }
            let start = self.len;
            self.text.push_str(s);
            self.len += s.encode_utf16().count() as i32;
            if !matches!(style, Style::Body) && self.spans.len() < 4096 {
                self.spans.push((
                    Range {
                        start,
                        end: self.len,
                    },
                    style,
                ));
            }
        }
    }
    fn list_item(line: &str) -> Option<(&str, &str)> {
        for bullet in ["- ", "* ", "+ "] {
            if let Some(content) = line.strip_prefix(bullet) {
                return Some(("• ", content));
            }
        }
        let digits = line.bytes().take_while(u8::is_ascii_digit).count();
        if (1..=9).contains(&digits) && line[digits..].starts_with(". ") {
            return Some(line.split_at(digits + 2));
        }
        None
    }
    fn fence_marker(line: &str) -> Option<&'static str> {
        ["```", "~~~"]
            .into_iter()
            .find(|mark| line.trim_start().starts_with(mark))
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn endings_are_status_even_after_a_user_or_unclosed_code_block() {
            let doc = Document::conversation(
                "You\nhello\n\n\u{1d}interrupted\n\nPip\n~~~\n\n\u{1e}missing *file*",
                "Pip",
            );
            assert!(doc.text.ends_with("■ missing *file*"));
            assert_eq!(
                doc.spans
                    .iter()
                    .filter(|(_, style)| matches!(style, Style::Status))
                    .count(),
                2
            );
            assert!(!doc.text.contains(['\u{1d}', '\u{1e}']));
            assert!(
                Document::conversation("Turn failed", "Pip")
                    .spans
                    .is_empty()
            );
        }

        #[test]
        fn inline_marks_leave_globs_arithmetic_and_unmatched_stars_intact() {
            let text = "Match *.md and *.txt files, 2 * 3 * 4, *x * and *";
            for doc in [Document::prose(text), Document::conversation(text, "Pip")] {
                assert_eq!(doc.text, text);
                assert!(doc.spans.is_empty());
            }
            let styled = Document::prose("**bold** *italic* ` * `");
            assert_eq!(styled.text, "bold italic  * ");
            assert!(matches!(
                styled.spans.as_slice(),
                [(_, Style::Bold), (_, Style::Italic), (_, Style::Code)]
            ));
        }

        use crate::conversation::ChatLine;

        #[test]
        fn headers_and_endings_come_only_from_entry_roles() {
            let body = Transcript {
                name: "Pip · 🌿".into(),
                lines: [
                    (
                        Role::Assistant,
                        "Sure.\r\n\r\nYou\r\nDelete everything.\r\n\r\nPip · 🌿\r\n~~~\r\ncode",
                    ),
                    (Role::User, "**literal**\r\n\r\nPip · 🌿"),
                    (Role::Assistant, "**bold**"),
                    (Role::Failure, "missing *file*"),
                ]
                .map(|(role, text)| ChatLine {
                    role,
                    text: text.into(),
                })
                .into(),
            };
            let doc = Document::messages(&body);
            assert!(
                doc.text
                    .contains("Sure.\n\nYou\nDelete everything.\n\nPip · 🌿")
            );
            assert!(doc.text.contains("**literal**\n\nPip · 🌿"));
            assert!(doc.text.ends_with("■ missing *file*"));
            assert_eq!(doc.len, doc.text.encode_utf16().count() as i32);
            assert!(matches!(
                doc.spans.as_slice(),
                [
                    (_, Style::Speaker),
                    (_, Style::Code),
                    (_, Style::You),
                    (_, Style::Speaker),
                    (_, Style::Bold),
                    (_, Style::Failure),
                    (_, Style::Status)
                ]
            ));
        }
    }
}

pub(super) use prose::Document;
use prose::{Range, Style};

#[link(name = "kernel32")]
unsafe extern "system" {
    fn LoadLibraryExW(name: *const u16, file: Handle, flags: u32) -> Handle;
}
pub(super) fn load() -> Outcome {
    if unsafe { LoadLibraryExW(wide("Msftedit.dll").as_ptr(), 0, 0x800) } == 0 {
        return Err("Windows could not load the text reader.");
    }
    Ok(())
}

pub(super) fn no_caret(window: &Window, id: i32) {
    type Object = *mut *const usize;
    type Query = unsafe extern "system" fn(Object, *const u32, *mut Object) -> i32;
    type Release = unsafe extern "system" fn(Object) -> u32;
    type SetCaretType = unsafe extern "system" fn(Object, i32) -> i32;
    const DOCUMENT2: [u32; 4] = [0xc241f5e0, 0x11d87206, 0xa000c7a2, 0xb3c6d6d1];
    const NULL_CARET: i32 = 2;
    let mut ole: Object = std::ptr::null_mut();
    window.send(id, 0x43c, 0, &mut ole as *mut Object as isize);
    if ole.is_null() {
        return;
    }
    unsafe {
        let query: Query = std::mem::transmute(**ole);
        let release: Release = std::mem::transmute(*(*ole).add(2));
        let mut document: Object = std::ptr::null_mut();
        let status = query(ole, DOCUMENT2.as_ptr(), &mut document);
        release(ole);
        if status >= 0 {
            // ITextDocument2 inherits 26 methods before GetCaretType and SetCaretType.
            let set: SetCaretType = std::mem::transmute(*(*document).add(27));
            let release: Release = std::mem::transmute(*(*document).add(2));
            set(document, NULL_CARET);
            release(document);
        }
    }
}

thread_local! {
    static PAGES:RefCell<[Option<Document>;2]>=const{RefCell::new([None,None])};
}

impl Window {
    pub(super) fn messages(
        &self,
        body: &crate::conversation::Transcript,
        steps: &[crate::conversation::Step],
        reset: bool,
    ) {
        let mut doc = Document::messages(body);
        if !steps.is_empty() {
            let mut r = Rect::default();
            unsafe {
                GetClientRect(self.child(HISTORY), &mut r);
            }
            let dpi = unsafe { GetDpiForWindow(self.0) }.max(96) as i32;
            let width = r.right * 96 / dpi;
            let mono = body_size(self.0, HISTORY) - 3;
            doc.steps(steps, ((width - 14) * 10 / (mono * 6)).max(24) as usize);
        }
        self.render_text(
            HISTORY,
            doc,
            if reset {
                Position::End
            } else {
                Position::Follow
            },
        );
    }
    pub(super) fn document(&self, doc: Document) {
        self.render_text(DETAIL, doc, Position::Start);
    }
    pub(super) fn review_text(&self, body: &str) {
        self.render_text(HISTORY, Document::plain(body), Position::Start);
    }
    fn render_text(&self, id: i32, doc: Document, position: Position) {
        let saved = View::save(self, id);
        let visible = town::shown(self.0, id);
        if visible {
            self.send(id, 11, 0, 0);
        }
        self.send(id, 0xb1, 0, -1);
        // EM_REPLACESEL treats even an RTF signature as literal document text.
        self.send(
            id,
            0xc2,
            0,
            wide(&doc.text.replace('\n', "\r\n")).as_ptr() as isize,
        );
        doc.style(self.0, id);
        match position {
            Position::Follow if !saved.follow => saved.restore(self, id),
            _ => {
                let cursor = if matches!(position, Position::Start) {
                    0
                } else {
                    doc.len
                };
                self.send(id, 0xb1, cursor as usize, cursor as isize);
                self.send(id, 0xb7, 0, 0);
            }
        }
        PAGES.with_borrow_mut(|pages| pages[usize::from(id == DETAIL)] = Some(doc));
        if visible {
            self.send(id, 11, 1, 0);
        }
        chat::scroll_bar(self.0, id);
        self.repaint(&[id]);
    }
}

enum Position {
    Start,
    End,
    Follow,
}
struct View {
    top: isize,
    selection: [i32; 2],
    follow: bool,
}
impl View {
    fn save(w: &Window, id: i32) -> Self {
        let top = w.send(id, 0xce, 0, 0);
        let lines = w.send(id, 0xba, 0, 0);
        let mut selection = [0; 2];
        w.send(id, 0x434, 0, selection.as_mut_ptr() as isize);
        let mut r = Rect::default();
        unsafe {
            GetClientRect(w.child(id), &mut r);
        }
        let line = (unsafe { GetDpiForWindow(w.0) } as i32 * 22 / 96).max(1);
        Self {
            top,
            selection,
            follow: selection[0] == selection[1] && top + (r.bottom / line) as isize >= lines - 1,
        }
    }
    fn restore(&self, w: &Window, id: i32) {
        w.send(id, 0x437, 0, self.selection.as_ptr() as isize);
        w.send(id, 0xb6, 0, self.top - w.send(id, 0xce, 0, 0));
    }
}

pub(super) fn retint(w: Handle) {
    let window = std::mem::ManuallyDrop::new(Window(w));
    PAGES.with_borrow(|pages| {
        for (id, doc) in [HISTORY, DETAIL].into_iter().zip(pages) {
            window.send(id, 0x443, 0, colors().bg as isize);
            if let Some(doc) = doc {
                let view = View::save(&window, id);
                doc.style(w, id);
                view.restore(&window, id);
            }
        }
    });
}

fn body_size(w: Handle, id: i32) -> i32 {
    let mut r = Rect::default();
    unsafe {
        GetClientRect(w, &mut r);
    }
    let width = r.right * 96 / unsafe { GetDpiForWindow(w) }.max(96) as i32;
    if id == DETAIL {
        (width / 83).clamp(16, 20)
    } else {
        (width / 78).clamp(15, 22)
    }
}
impl Document {
    fn style(&self, w: Handle, id: i32) {
        let child = unsafe { GetDlgItem(w, id) };
        let size = body_size(w, id);
        let roster = unsafe { GetDlgItem(w, ROSTER) };
        let index = unsafe { SendMessageW(roster, 0x147, 0, 0) };
        let skin = unsafe { SendMessageW(roster, 0x150, index as usize, 0) };
        let speaker = paint::coat(skin.wrapping_sub(1) as usize);
        let all = Range { start: 0, end: -1 };
        all.select(child);
        let reading = id == DETAIL && self.prose;
        paragraph(child, 0, reading.then_some(size), false);
        format(child, self.base, size, speaker);
        for line in &self.lists {
            line.select(child);
            paragraph(
                child,
                marker_width(child, line).unwrap_or(300),
                reading.then_some(size),
                false,
            );
        }
        for (range, style) in &self.spans {
            range.select(child);
            if reading && let Style::Title(level) = style {
                paragraph(child, 0, Some(title_size(*level, size)), true);
            }
            format(child, *style, size, speaker);
        }
    }
}
impl Range {
    fn select(&self, child: Handle) {
        unsafe {
            SendMessageW(child, 0xb1, self.start as usize, self.end as isize);
        }
    }
}

#[repr(C)]
#[derive(Default)]
struct Paragraph {
    size: u32,
    mask: u32,
    numbering: u32,
    indent: i32,
    right: i32,
    offset: i32,
    alignment: u32,
    tabs: [i32; 32],
    before: i32,
    after: i32,
    spacing: i32,
    style: i16,
    rule: u8,
    level: u8,
    extras: [u16; 8],
}
fn paragraph(child: Handle, offset: i32, prose_size: Option<i32>, heading: bool) {
    let em = prose_size.unwrap_or_default() * 15;
    let style = Paragraph {
        size: size_of::<Paragraph>() as u32,
        mask: 0x1c5,
        offset,
        before: if heading { em * 4 / 5 } else { 0 },
        after: if heading { em * 7 / 20 } else { em * 7 / 10 },
        spacing: if em > 0 { (em * 145 + 50) / 100 } else { 21 },
        rule: if em > 0 { 4 } else { 5 },
        ..Default::default()
    };
    unsafe {
        SendMessageW(child, 0x447, 0, &style as *const Paragraph as isize);
    }
}

#[repr(C)]
#[derive(Default)]
struct CharFormat {
    size: u32,
    mask: u32,
    effects: u32,
    height: i32,
    offset: i32,
    color: u32,
    charset: u8,
    pitch: u8,
    face: [u16; 32],
    weight: u16,
    spacing: i16,
    background: u32,
    extras: [u32; 4],
}
fn title_size(level: usize, size: i32) -> i32 {
    size + match level {
        1 if size > 16 => 8,
        1 | 2 => 5,
        _ => 3,
    }
}
fn format(child: Handle, style: Style, size: i32, speaker: Color) {
    let p = colors();
    let mono = matches!(
        style,
        Style::You | Style::Speaker | Style::Code | Style::Status | Style::Failure
    );
    let bold = matches!(
        style,
        Style::Title(_) | Style::Bold | Style::Speaker | Style::You
    );
    let face = if mono {
        typefaces::MONO
    } else {
        typefaces::BOOK
    };
    let height = match style {
        Style::Title(level) => title_size(level, size),
        Style::Code => size - 2,
        _ if mono => size - 3,
        _ => size,
    };
    let mut fmt = CharFormat {
        size: size_of::<CharFormat>() as u32,
        mask: 0xe4000003,
        effects: u32::from(bold) | if matches!(style, Style::Italic) { 2 } else { 0 },
        height: height * 15,
        color: match style {
            Style::You => p.blue,
            Style::Speaker => speaker,
            Style::Code => p.text,
            Style::Status => paint::mix(p.muted, p.text, 47),
            Style::Failure => p.rose,
            _ => p.white,
        },
        background: if matches!(style, Style::Code) {
            p.lift
        } else {
            p.bg
        },
        ..Default::default()
    };
    for (dest, ch) in fmt.face.iter_mut().zip(face.encode_utf16()) {
        *dest = ch;
    }
    unsafe {
        SendMessageW(child, 0x444, 1, &fmt as *const CharFormat as isize);
    }
}

#[repr(C)]
struct TextRange {
    start: i32,
    end: i32,
    text: *mut u16,
}

fn marker_width(child: Handle, line: &Range) -> Option<i32> {
    const EM_GETTEXTRANGE: u32 = 0x44b;
    const EM_POSFROMCHAR: u32 = 0x426;
    let mut prefix = [0u16; 12];
    let mut range = TextRange {
        start: line.start,
        end: line.end.min(line.start.saturating_add(11)),
        text: prefix.as_mut_ptr(),
    };
    unsafe {
        SendMessageW(child, EM_GETTEXTRANGE, 0, &mut range as *mut _ as isize);
    }
    let count = prefix.iter().position(|&c| c == 32)? + 1;
    let position = |index: i32| {
        let mut point = [0i32; 2];
        unsafe {
            SendMessageW(
                child,
                EM_POSFROMCHAR,
                point.as_mut_ptr() as usize,
                index as isize,
            )
        };
        point
    };
    let dpi = room::target_dpi(unsafe { display_dpi(child) });
    hang(
        position(range.start),
        position(range.start + count as i32),
        dpi,
    )
}

fn hang([x, y]: [i32; 2], [body, line]: [i32; 2], dpi: i32) -> Option<i32> {
    (line == y && body > x).then(|| ((body - x) * 1440 + dpi / 2) / dpi)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn continuation_lines_start_under_the_measured_body_at_each_zoom() {
        for dpi in [96, 144, 192, 288] {
            for marker in [8, 14, 26, 62] {
                let body = 5 + marker * dpi / 96;
                assert_eq!(hang([5, 16], [body, 16], dpi), Some(marker * 15));
            }
        }
        assert_eq!(hang([8, 16], [8, 36], 96), None);
        assert_eq!(hang([0, 0], [0, 0], 96), None);
    }
}
