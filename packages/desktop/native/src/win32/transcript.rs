//! The conversation: his words, the creature's, and what it did, in one text the keeper can read,
//! select and copy. Only what follows the first line that changed is written again.

use super::*;
use chat::HISTORY;
use paint::{Canvas, Color, kit};
use std::cell::RefCell;

mod prose {
    use crate::conversation::{ChatLine, Picture, Role, Tone, Transcript, Way};

    /// A line of the page: its words, how it stands, and the runs of them that are not plain.
    #[derive(Clone, PartialEq, Debug, Default)]
    pub(super) struct Line {
        pub text: String,
        pub stand: Stand,
        /// The space above it, and under it, in logical pixels.
        pub above: i32,
        pub below: i32,
        pub spans: Vec<(Range, Style)>,
        /// How deep a list's item stands, from nought.
        pub level: u8,
        /// How many characters its later rows stand in from its first: a line of code that
        /// wraps keeps its indentation and a little more.
        pub hang: u8,
        /// The runs of it that lead somewhere, and where: a web address, or a file.
        pub links: Vec<(Range, String)>,
        /// What it is a part of: a block of code, a table's row, words of his.
        pub group: Group,
        /// The step it stands for in the log.
        pub step: Option<u32>,
        /// What goes with it and is not in its words: on a block of code's first line its
        /// language, on a table row's first line its cells with a tab between them.
        pub note: String,
        /// A row of a message's pictures: each with where it begins and how wide it is, in
        /// logical pixels from the row's left.
        pub pictures: Vec<(Picture, i32, i32)>,
        /// Beside his name over words that wait: the run that takes them back when it is
        /// pressed, and the number the reader knows them by.
        pub back: Option<(Range, u32)>,
    }

    #[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
    pub(super) enum Stand {
        #[default]
        Prose,
        /// Who speaks.
        By,
        /// A list's item, its continuation lines under its first word.
        Item,
        Code,
        /// A row of a table, or one line of a row whose cells wrap: its cells in their columns.
        Table,
        /// A row of the pictures that went with words of his: no words, only room for them.
        Pictures,
        /// What the creature did, with a mark before it: at work, done, did not work, none.
        Deed(Mark),
    }
    #[derive(Clone, Copy, PartialEq, Eq, Debug)]
    pub(super) enum Mark {
        Doing,
        Did,
        Slip,
        None,
    }
    /// What a line belongs to, by its number on the page.
    #[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
    pub(super) enum Group {
        #[default]
        None,
        Code(u16),
        /// A table, the row in it (the head is row 0), and whether this is the row's first line.
        Table {
            table: u16,
            row: u16,
            first: bool,
        },
        /// One message of his.
        His(u16),
    }

    #[derive(Clone, Copy, PartialEq, Debug)]
    pub(super) enum Style {
        /// A heading of the first two levels, and one of the levels under them.
        Title,
        Sub,
        Bold,
        Italic,
        Code,
        /// Code inside bold words, and inside slanted ones: both looks at once.
        BoldCode,
        ItalicCode,
        /// Words that lead to a web address, and words that name a file.
        Link,
        File,
        /// A table's head.
        Head,
        You,
        Speaker,
        Quiet,
        Added,
        Removed,
        /// The running line, and a message on its way.
        Lit,
        Sending,
        /// Words that do something when they are pressed, where no button stands.
        Press,
    }
    /// From one character of a line to another, in UTF-16 units.
    #[derive(Clone, Copy, PartialEq, Debug)]
    pub(super) struct Range {
        pub start: i32,
        pub end: i32,
    }

    pub(super) fn units(text: &str) -> i32 {
        text.encode_utf16().count() as i32
    }

    /// Words with their marks read: what stands, which runs of it have a look, which lead where.
    #[derive(Default, Clone, PartialEq, Debug)]
    pub(super) struct Inline {
        pub text: String,
        pub spans: Vec<(Range, Style)>,
        pub links: Vec<(Range, String)>,
    }
    /// What the words around a run already are.
    #[derive(Clone, Copy, Default)]
    struct Look {
        bold: bool,
        italic: bool,
    }
    impl Inline {
        fn run(&mut self, text: &str, style: Option<Style>) -> Range {
            let start = units(&self.text);
            self.text.push_str(text);
            let range = Range {
                start,
                end: units(&self.text),
            };
            if let Some(style) = style.filter(|_| !text.is_empty()) {
                self.spans.push((range, style));
            }
            range
        }
        fn words(&mut self, text: &str, look: Look) {
            let style = match look {
                Look { bold: true, .. } => Some(Style::Bold),
                Look { italic: true, .. } => Some(Style::Italic),
                _ => None,
            };
            self.run(text, style);
        }
        /// Code keeps the look of the words it stands in, and is marked as a file where the
        /// reader found what it names in the job's own folder: `src/form.tsx`, or with its
        /// line, `src/form.tsx:42`. The window never takes words for a file by their shape:
        /// `localhost:3000` is written like one.
        fn code(&mut self, text: &str, look: Look) {
            let style = match look {
                _ if is_there(text) => Style::File,
                Look { bold: true, .. } => Style::BoldCode,
                Look { italic: true, .. } => Style::ItalicCode,
                _ => Style::Code,
            };
            let range = self.run(text, Some(style));
            if style == Style::File {
                self.links.push((range, text.to_owned()));
            }
        }
        fn link(&mut self, label: &str, target: &str) {
            let style = if web(target) {
                Style::Link
            } else {
                Style::File
            };
            let range = self.run(&label.replace('`', ""), Some(style));
            self.links.push((range, target.to_owned()));
        }
    }
    thread_local! {
        /// The words in backticks that name a file or a folder of the open job's own folder,
        /// as the reader found them there.
        static THERE: std::cell::RefCell<std::collections::HashSet<String>> =
            std::cell::RefCell::default();
    }
    /// Takes the names the reader found. True where they are others than before.
    pub(super) fn names_there(names: Vec<String>) -> bool {
        let names: std::collections::HashSet<String> = names.into_iter().collect();
        THERE.with_borrow_mut(|there| {
            let changed = *there != names;
            *there = names;
            changed
        })
    }
    fn is_there(text: &str) -> bool {
        THERE.with_borrow(|there| there.contains(text))
    }
    /// Whether a link leads to the web; anything else is taken for a file of the work.
    pub(super) fn web(target: &str) -> bool {
        ["http://", "https://", "mailto:"]
            .iter()
            .any(|scheme| target.starts_with(scheme))
    }
    /// `[words](where)` at the start of `text`: the words, where they lead, and what follows.
    fn link_at(text: &str) -> Option<(&str, &str, &str)> {
        let inside = text.strip_prefix('[')?;
        let (label, rest) = inside.split_once("](")?;
        let (target, after) = rest.split_once(')')?;
        let fine = !label.is_empty()
            && !label.contains(['[', ']'])
            && !target.is_empty()
            && !target.contains(char::is_whitespace);
        fine.then_some((label, target, after))
    }
    /// Reads the marks in a run of words: bold, slanted, code, links. A mark that opens nothing
    /// stands as it was written.
    pub(super) fn inline(text: &str) -> Inline {
        let mut out = Inline::default();
        inline_into(&mut out, text, Look::default());
        out
    }
    fn inline_into(out: &mut Inline, mut text: &str, look: Look) {
        while let Some(at) = text.find(['*', '`', '[']) {
            out.words(&text[..at], look);
            let rest = &text[at..];
            if let Some(tail) = rest.strip_prefix('`') {
                match tail.split_once('`') {
                    Some((code, after)) if !code.is_empty() => {
                        out.code(code, look);
                        text = after;
                    }
                    _ => {
                        out.words("`", look);
                        text = tail;
                    }
                }
                continue;
            }
            if let Some(after_mark) = rest.strip_prefix('[') {
                match link_at(rest) {
                    Some((label, target, after)) => {
                        out.link(label, target);
                        text = after;
                    }
                    None => {
                        out.words("[", look);
                        text = after_mark;
                    }
                }
                continue;
            }
            let (mark, inner, already) = if rest.starts_with("**") {
                ("**", Look { bold: true, ..look }, look.bold)
            } else {
                (
                    "*",
                    Look {
                        italic: true,
                        ..look
                    },
                    look.italic,
                )
            };
            let tail = &rest[mark.len()..];
            match tail.split_once(mark) {
                Some((content, after))
                    if !already
                        && !content.is_empty()
                        && !content.starts_with(char::is_whitespace)
                        && !content.ends_with(char::is_whitespace) =>
                {
                    inline_into(out, content, inner);
                    text = after;
                }
                _ => {
                    out.words(mark, look);
                    text = tail;
                }
            }
        }
        out.words(text, look);
    }

    impl Line {
        pub(super) fn new(stand: Stand, above: i32) -> Self {
            Self {
                stand,
                above,
                ..Self::default()
            }
        }
        fn push(&mut self, text: &str) {
            self.text.push_str(text);
        }
        fn styled(&mut self, text: &str, style: Style) {
            if text.is_empty() {
                return;
            }
            let start = units(&self.text);
            self.text.push_str(text);
            self.spans.push((
                Range {
                    start,
                    end: units(&self.text),
                },
                style,
            ));
        }
        /// Adds words whose marks were read, after what the line holds.
        fn add(&mut self, words: &Inline) {
            let at = units(&self.text);
            let moved = |range: &Range| Range {
                start: range.start + at,
                end: range.end + at,
            };
            self.text.push_str(&words.text);
            self.spans.extend(
                words
                    .spans
                    .iter()
                    .map(|(range, style)| (moved(range), *style)),
            );
            self.links.extend(
                words
                    .links
                    .iter()
                    .map(|(range, to)| (moved(range), to.clone())),
            );
        }
        fn inline(&mut self, text: &str) {
            self.add(&inline(text));
        }
    }

    /// The space above a new speaker, a paragraph, a list's next item and a run of deeds. Prose
    /// stands low in its line, so what comes after it stands `LOW` further off.
    const TURN: i32 = 18;
    const PARAGRAPH: i32 = 10;
    const ITEM: i32 = 2;
    const DEEDS: i32 = 8;
    const LOW: i32 = 2;
    /// The room over a block of code for its language and its Copy press.
    pub(super) const CODE_HEAD: i32 = 24;
    /// Between one row of a table and the next, where the rule between them is drawn.
    pub(super) const ROW: i32 = 9;
    /// Between a table's columns, in characters.
    const BETWEEN: usize = 3;
    /// Round his words inside their box: above and below, in logical pixels.
    pub(super) const HIS: i32 = 7;
    /// What stands beside his name while his words wait for the creature to be done with what
    /// it is at; and the press beside that, which takes them back.
    #[cfg(test)]
    pub(super) const WAITS: &str = Way::Later.held();
    pub(super) const TAKE_BACK: &str = "Take back";

    /// The whole of a request: its own words, and what it quotes in the work's face beside a rule.
    /// A bar begins each quoted line, so nothing quoted can pass for the request's own words.
    pub(super) fn plain(text: &str) -> Vec<Line> {
        let mut page: Vec<Line> = Vec::new();
        for line in text.replace("\r\n", "\n").split('\n') {
            let quoted = line.strip_prefix("│ ").or_else(|| line.strip_prefix('│'));
            let stand = if quoted.is_some() {
                Stand::Code
            } else {
                Stand::Prose
            };
            let above = match page.last() {
                Some(last) if last.stand != stand && !last.text.is_empty() => ITEM + LOW,
                _ => 0,
            };
            let mut row = Line::new(stand, above);
            row.push(quoted.unwrap_or(line));
            page.push(row);
        }
        page
    }

    /// The numbers the page's blocks of code, tables and messages of his are known by.
    #[derive(Default)]
    struct Count {
        code: u16,
        table: u16,
        his: u16,
    }

    /// The conversation's lines. `columns` is how many characters of the work face fit a line, so
    /// what the creature did keeps to one and a table to its width; `sending` his message on
    /// its way, and `taken` those the engine has taken that the conversation does not tell of
    /// yet, each with the way it was sent.
    pub(super) fn page(
        body: &Transcript,
        columns: usize,
        sending: Option<&str>,
        taken: &[(String, Way)],
    ) -> Vec<Line> {
        let mut page: Vec<Line> = Vec::new();
        let mut count = Count::default();
        // Who spoke last, whatever was done since.
        let mut speaker = None;
        let mut deeds = false;
        for line in &body.lines {
            let first = page.is_empty();
            let low = match page.last() {
                Some(line) if matches!(line.stand, Stand::Prose | Stand::Item) => LOW,
                _ => 0,
            };
            let above = |inside: i32| if first { 0 } else { inside };
            match line.role {
                Role::User | Role::Assistant => {
                    let again = speaker == Some(line.role) && line.role == Role::Assistant;
                    if !again {
                        let (name, style) = if line.role == Role::User {
                            ("You", Style::You)
                        } else {
                            (body.name.as_str(), Style::Speaker)
                        };
                        let mut by = Line::new(Stand::By, above(TURN + low));
                        by.styled(name, style);
                        tail(&mut by, line);
                        page.push(by);
                    }
                    let gap = if again { TURN - 4 } else { 0 };
                    let marked = line.role == Role::Assistant;
                    words(&mut page, &line.text, marked, gap, columns, &mut count);
                    if !line.pictures.is_empty() {
                        picture_rows(&mut page, &line.pictures, columns, count.his);
                    }
                    speaker = Some(line.role);
                    deeds = false;
                }
                Role::Doing | Role::Did | Role::Slip => {
                    let mark = match line.role {
                        Role::Doing => Mark::Doing,
                        Role::Did => Mark::Did,
                        _ => Mark::Slip,
                    };
                    let gap = if deeds { 0 } else { DEEDS + low };
                    page.push(deed(line, mark, above(gap), columns));
                    deeds = true;
                }
                Role::Status | Role::Failure => {
                    let mark = if line.role == Role::Failure {
                        Mark::Slip
                    } else {
                        Mark::None
                    };
                    for (i, text) in line.text.lines().enumerate() {
                        let above = if i == 0 { above(PARAGRAPH) } else { 0 };
                        let mark = if i == 0 { mark } else { Mark::None };
                        let mut row = Line::new(Stand::Deed(mark), above);
                        row.push(text);
                        page.push(row);
                    }
                    deeds = false;
                }
                Role::Notice => {
                    for text in line.text.lines() {
                        let mut row = Line::new(Stand::Prose, above(PARAGRAPH));
                        row.styled(text, Style::Sending);
                        page.push(row);
                    }
                    deeds = false;
                }
                // Words of his that the engine holds: in grey in their own box, with what
                // becomes of them beside his name and, where they can be, the press that
                // takes them back.
                Role::Waiting => {
                    let mut by = Line::new(Stand::By, above(TURN + low));
                    by.styled("You", Style::You);
                    tail(&mut by, line);
                    if let Some(number) = line.step {
                        by.push("  ");
                        let start = units(&by.text);
                        by.styled(TAKE_BACK, Style::Press);
                        let end = units(&by.text);
                        by.back = Some((Range { start, end }, number));
                    }
                    page.push(by);
                    let from = page.len();
                    words(&mut page, &line.text, false, 0, columns, &mut count);
                    grey(&mut page[from..]);
                    if !line.pictures.is_empty() {
                        picture_rows(&mut page, &line.pictures, columns, count.his);
                    }
                    speaker = None;
                    deeds = false;
                }
            }
        }
        // His words that are not in the conversation yet stand at its foot, in grey: those the
        // engine has taken say beside his name what becomes of them, as the reader will say
        // it once it tells of them; the one on its way says nothing.
        let held = taken.iter().map(|(text, way)| (text.as_str(), Some(*way)));
        for (text, way) in held.chain(sending.map(|text| (text, None))) {
            let mut by = Line::new(Stand::By, if page.is_empty() { 0 } else { TURN });
            by.styled("You", Style::You);
            if let Some(way) = way {
                by.push(" ");
                by.styled(way.held(), Style::Quiet);
            }
            page.push(by);
            let from = page.len();
            words(&mut page, text, false, 0, columns, &mut count);
            grey(&mut page[from..]);
        }
        page
    }

    /// Words of his that are not said yet are grey, whole.
    fn grey(lines: &mut [Line]) {
        for line in lines {
            let end = units(&line.text);
            line.spans = vec![(Range { start: 0, end }, Style::Sending)];
        }
    }

    fn tail(line: &mut Line, from: &ChatLine) {
        for (tone, text) in &from.tail {
            line.push(" ");
            let style = match tone {
                Tone::Quiet => Style::Quiet,
                Tone::Added => Style::Added,
                Tone::Removed => Style::Removed,
            };
            line.styled(text, style);
        }
    }

    /// One line of what was done. Its own words give way so the line and its tail stay on one.
    fn deed(from: &ChatLine, mark: Mark, above: i32, columns: usize) -> Line {
        let after: usize = from
            .tail
            .iter()
            .map(|(_, text)| text.chars().count() + 1)
            .sum();
        let words = from.text.replace("\r\n", " ");
        let count = words.chars().count();
        let room = columns.saturating_sub(after).max(12);
        let mut line = Line::new(Stand::Deed(mark), above);
        line.step = from.step;
        let shown = if count > room {
            let kept: String = words.chars().take(room - 1).collect();
            format!("{}…", kept.trim_end())
        } else {
            words
        };
        if mark == Mark::Doing {
            line.styled(&shown, Style::Lit);
        } else {
            line.push(&shown);
        }
        tail(&mut line, from);
        line
    }

    /// Someone's words, a line of the page to each of their lines. Only the creature's are marked
    /// up: what he wrote stands as he wrote it, in a box of its own.
    fn words(
        page: &mut Vec<Line>,
        text: &str,
        marked: bool,
        first: i32,
        columns: usize,
        count: &mut Count,
    ) {
        let text = text.replace("\r\n", "\n");
        let lines: Vec<&str> = text.split('\n').collect();
        if !marked {
            his(page, &lines, first, count);
            return;
        }
        let mut fence: Option<(&str, u16)> = None;
        // The language of a block that has begun, until its first line takes it.
        let mut lang: Option<String> = None;
        let mut gap = first;
        let mut item = false;
        // How far in each open level of a list begins.
        let mut levels: Vec<usize> = Vec::new();
        let mut at = 0;
        while at < lines.len() {
            let line = lines[at];
            at += 1;
            if let Some(mark) = fence_marker(line)
                && fence.is_none_or(|(open, _)| open == mark)
            {
                fence = match fence {
                    Some(_) => None,
                    None => {
                        count.code += 1;
                        Some((mark, count.code))
                    }
                };
                gap = PARAGRAPH;
                lang = fence.map(|_| line.trim_start().trim_start_matches(mark).trim().to_owned());
                continue;
            }
            if let Some((_, block)) = fence {
                let mut row = Line::new(Stand::Code, std::mem::take(&mut gap));
                // The block's first line has its language, and room over it for its head.
                if let Some(lang) = lang.take() {
                    row.note = lang;
                    row.above += CODE_HEAD;
                }
                row.group = Group::Code(block);
                row.hang = hang_of(line);
                row.push(line);
                page.push(row);
                item = false;
                continue;
            }
            if line.trim().is_empty() {
                gap = gap.max(PARAGRAPH);
                continue;
            }
            let above = std::mem::take(&mut gap);
            let trimmed = line.trim_start();
            if is_row(trimmed) && lines.get(at).is_some_and(|next| is_rule(next.trim())) {
                let aligns = aligns_of(lines[at].trim());
                let mut rows = vec![cells(trimmed)];
                at += 1;
                while let Some(next) = lines.get(at).map(|next| next.trim()).filter(|n| is_row(n)) {
                    rows.push(cells(next));
                    at += 1;
                }
                count.table += 1;
                page.extend(table(
                    &rows,
                    &aligns,
                    columns,
                    count.table,
                    above.max(PARAGRAPH),
                ));
                gap = PARAGRAPH;
                item = false;
                levels.clear();
                continue;
            }
            let level = trimmed.bytes().take_while(|&ch| ch == b'#').count();
            let row = if (1..=6).contains(&level)
                && let Some(rest) = trimmed[level..].strip_prefix(' ')
            {
                gap = 4;
                // A heading stands off from what came before it, the larger the further.
                let off = if level <= 2 {
                    PARAGRAPH + 8
                } else {
                    PARAGRAPH + 2
                };
                let mut row = Line::new(Stand::Prose, if above == 0 { 0 } else { above.max(off) });
                let style = if level <= 2 { Style::Title } else { Style::Sub };
                row.styled(&inline(rest).text, style);
                row
            } else if let Some((bullet, content)) = list_item(trimmed) {
                let indent = line.len() - trimmed.len();
                while levels.last().is_some_and(|&last| last > indent) {
                    levels.pop();
                }
                if levels.last().is_none_or(|&last| indent > last) {
                    levels.push(indent);
                }
                let depth = (levels.len() - 1).min(2) as u8;
                let mut row = Line::new(Stand::Item, if item { ITEM } else { above.max(ITEM) });
                row.level = depth;
                row.push(&bullet_at(bullet, depth));
                row.inline(content);
                item = true;
                page.push(row);
                continue;
            } else {
                let mut row = Line::new(Stand::Prose, above);
                row.inline(line);
                row
            };
            item = false;
            levels.clear();
            page.push(row);
        }
    }

    /// His words as he wrote them, in one box: every line of his is a line of it.
    fn his(page: &mut Vec<Line>, lines: &[&str], first: i32, count: &mut Count) {
        count.his += 1;
        let from = page.len();
        let mut gap = first;
        for line in lines {
            if line.trim().is_empty() {
                gap = gap.max(PARAGRAPH);
                continue;
            }
            let mut row = Line::new(Stand::Prose, std::mem::take(&mut gap));
            row.group = Group::His(count.his);
            row.push(line);
            page.push(row);
        }
        // Room for the box round them, above its first line and under its last.
        if let Some(top) = page.get_mut(from) {
            top.above += HIS;
        }
        if page.len() > from
            && let Some(foot) = page.last_mut()
        {
            foot.below = HIS + 1;
        }
    }

    /// How high a picture of a message stands in the conversation, and the room between two.
    pub(super) const THUMB: i32 = 96;
    pub(super) const BETWEEN_PICTURES: i32 = 8;
    /// The pictures that went with a message of his, under its words and in its box: rows of
    /// thumbnails that wrap at the column's width.
    pub(super) fn picture_rows(
        page: &mut Vec<Line>,
        pictures: &[Picture],
        columns: usize,
        his: u16,
    ) {
        // The column in logical pixels, as the work's face counts it, less the box's own room.
        let wide = (columns as i32 + 1) * 75 / 10 - 40;
        let sizes: Vec<[u32; 2]> = pictures.iter().map(|one| one.size).collect();
        // With words above them the rows go on in his box; alone they are the box.
        let lone = page.last().is_none_or(|last| last.group != Group::His(his));
        if let Some(last) = page.last_mut().filter(|_| !lone) {
            last.below = 0;
        }
        let rows = crate::win32::pictures::rows(&sizes, wide, THUMB, BETWEEN_PICTURES);
        for (at, row) in rows.iter().enumerate() {
            let above = if at == 0 && lone {
                HIS
            } else {
                BETWEEN_PICTURES
            };
            let mut line = Line::new(Stand::Pictures, above);
            line.group = Group::His(his);
            line.pictures = row
                .iter()
                .map(|&(which, x, across)| (pictures[which].clone(), x, across))
                .collect();
            page.push(line);
        }
        if let Some(foot) = page.last_mut() {
            foot.below = HIS + 1;
        }
    }

    /// The mark before an item at this depth: a number as it was written, a bullet by its level.
    fn bullet_at(bullet: &str, depth: u8) -> String {
        if bullet != "• " {
            return bullet.to_owned();
        }
        ["• ", "◦ ", "▪ "][usize::from(depth.min(2))].to_owned()
    }
    /// How far a line of code's later rows stand in: under its own first letter, and two more.
    fn hang_of(line: &str) -> u8 {
        let indent = line.chars().take_while(|ch| *ch == ' ').count();
        (indent + 2).min(40) as u8
    }

    fn is_row(line: &str) -> bool {
        line.starts_with('|') && line.matches('|').count() >= 2
    }
    /// The line under a table's head: dashes in every cell, with a colon where a column is set
    /// to one side.
    fn is_rule(line: &str) -> bool {
        is_row(line)
            && cells(line).iter().all(|cell| {
                let dashes = cell.trim_matches(':');
                !dashes.is_empty() && dashes.bytes().all(|b| b == b'-')
            })
    }
    fn cells(line: &str) -> Vec<String> {
        let inner = line.trim().trim_start_matches('|');
        let inner = inner.strip_suffix('|').unwrap_or(inner);
        inner
            .split('|')
            .map(|cell| cell.trim().to_owned())
            .collect()
    }
    #[derive(Clone, Copy, PartialEq, Eq, Debug)]
    pub(super) enum Side {
        Left,
        Right,
        Middle,
    }
    fn aligns_of(rule: &str) -> Vec<Side> {
        cells(rule)
            .iter()
            .map(|cell| match (cell.starts_with(':'), cell.ends_with(':')) {
                (true, true) => Side::Middle,
                (false, true) => Side::Right,
                _ => Side::Left,
            })
            .collect()
    }

    /// How wide each column is, in characters, so that the table fits `columns`: as wide as its
    /// longest cell where there is room. Where there is not, the widest gives way first, and
    /// none goes below its longest word (`words`) while another can still give: a path or a
    /// number is broken only when nothing else is left, and no column goes below eight.
    pub(super) fn widths(natural: &[usize], words: &[usize], columns: usize) -> Vec<usize> {
        let mut widths: Vec<usize> = natural.iter().map(|&wide| wide.max(1)).collect();
        let room = columns.saturating_sub(BETWEEN * widths.len().saturating_sub(1));
        for whole in [true, false] {
            let floor = |i: usize| {
                let word = if whole {
                    words.get(i).copied().unwrap_or(0).min(28)
                } else {
                    0
                };
                word.max(8).min(natural[i].max(1))
            };
            while widths.iter().sum::<usize>() > room {
                let widest = (0..widths.len())
                    .filter(|&i| widths[i] > floor(i))
                    .max_by_key(|&i| (widths[i], usize::MAX - i));
                let Some(widest) = widest else {
                    break;
                };
                widths[widest] -= 1;
            }
        }
        widths
    }
    /// The pieces of a cell's words that each fit `wide` characters: broken between words, and
    /// inside a word only where it is longer than the column. Each piece is a range of the
    /// words' characters.
    pub(super) fn wrapped(text: &str, wide: usize) -> Vec<std::ops::Range<usize>> {
        let letters: Vec<char> = text.chars().collect();
        let mut pieces = Vec::new();
        let (mut from, mut at) = (0, 0);
        let mut space = None;
        while at < letters.len() {
            if letters[at] == ' ' {
                space = Some(at);
            }
            if at - from == wide {
                // Between words where there is a space; else after a path's last separator in
                // the piece; else where the column ends.
                let slash = (from + 1..at).rev().find(|&i| letters[i - 1] == '/');
                let (end, next) = match space.filter(|&space| space > from) {
                    Some(space) => (space, space + 1),
                    None if letters[at] == ' ' => (at, at + 1),
                    None => match slash {
                        Some(after) => (after, after),
                        None => (at, at),
                    },
                };
                pieces.push(from..end);
                from = next;
                at = at.max(next);
                space = None;
                continue;
            }
            at += 1;
        }
        if from < letters.len() || pieces.is_empty() {
            pieces.push(from..letters.len());
        }
        pieces
    }

    /// A table as lines: each row a line, or as many as its longest cell takes, with every cell
    /// in its column. The head is set apart by its look and by the rule drawn under it.
    pub(super) fn table(
        rows: &[Vec<String>],
        aligns: &[Side],
        columns: usize,
        id: u16,
        above: i32,
    ) -> Vec<Line> {
        let count = rows.iter().map(Vec::len).max().unwrap_or(0);
        let read: Vec<Vec<Inline>> = rows
            .iter()
            .map(|row| {
                (0..count)
                    .map(|i| inline(row.get(i).map_or("", String::as_str)))
                    .collect()
            })
            .collect();
        let natural: Vec<usize> = (0..count)
            .map(|i| {
                read.iter()
                    .map(|row| row[i].text.chars().count())
                    .max()
                    .unwrap_or(0)
            })
            .collect();
        // What a column cannot be narrower than without breaking inside a word: its longest
        // word, or of a path its longest part, since a path may go on after a separator.
        let longest_word = |text: &str| {
            text.split(' ')
                .flat_map(|word| word.split_inclusive('/'))
                .map(|part| part.chars().count())
                .max()
        };
        let words: Vec<usize> = (0..count)
            .map(|i| {
                read.iter()
                    .filter_map(|row| longest_word(&row[i].text))
                    .max()
                    .unwrap_or(0)
            })
            .collect();
        let widths = widths(&natural, &words, columns);
        let mut lines = Vec::new();
        for (at, row) in read.iter().enumerate() {
            let pieces: Vec<Vec<std::ops::Range<usize>>> = row
                .iter()
                .zip(&widths)
                .map(|(cell, &wide)| wrapped(&cell.text, wide))
                .collect();
            let tall = pieces.iter().map(Vec::len).max().unwrap_or(1);
            for part in 0..tall {
                let first = part == 0;
                let mut line = Line::new(
                    Stand::Table,
                    match (at, first) {
                        (0, true) => above,
                        (_, true) => ROW,
                        _ => 0,
                    },
                );
                line.group = Group::Table {
                    table: id,
                    row: at as u16,
                    first,
                };
                if first {
                    let texts: Vec<&str> = row.iter().map(|cell| cell.text.as_str()).collect();
                    line.note = texts.join("\t");
                }
                for (i, cell) in row.iter().enumerate() {
                    let piece = pieces[i].get(part).cloned().unwrap_or(0..0);
                    let side = aligns.get(i).copied().unwrap_or(Side::Left);
                    place(&mut line, cell, piece, widths[i], side, at == 0);
                    if i + 1 < count {
                        line.push(&" ".repeat(BETWEEN));
                    }
                }
                let kept = line.text.trim_end().len();
                line.text.truncate(kept);
                lines.push(line);
            }
        }
        if let Some(last) = lines.last_mut() {
            last.below = ROW / 2;
        }
        lines
    }
    /// One piece of a cell in its column: its characters, padded to the column's width on the
    /// side it is set to, with the looks and links of the cell's words that fall in the piece.
    fn place(
        line: &mut Line,
        cell: &Inline,
        piece: std::ops::Range<usize>,
        wide: usize,
        side: Side,
        head: bool,
    ) {
        let letters: Vec<char> = cell.text.chars().collect();
        // A minus sign stands as the minus sign it is. Windows draws it wider than a letter;
        // `level_minus` takes that much out of the space beside it, so the columns stay in line.
        let text: String = letters[piece.clone()].iter().collect();
        let spare = wide.saturating_sub(piece.len());
        let before = match side {
            Side::Left => 0,
            Side::Right => spare,
            Side::Middle => spare / 2,
        };
        line.push(&" ".repeat(before));
        let at = units(&line.text);
        // Where the piece's characters stand in the cell, in the units its runs are counted in.
        let unit = |upto: usize| {
            letters[..upto]
                .iter()
                .map(|ch| ch.len_utf16() as i32)
                .sum::<i32>()
        };
        let (from, to) = (unit(piece.start), unit(piece.end));
        line.push(&text);
        if head && !text.is_empty() {
            line.spans.push((
                Range {
                    start: at,
                    end: at + to - from,
                },
                Style::Head,
            ));
        }
        let cut = |range: &Range| {
            let (start, end) = (range.start.max(from), range.end.min(to));
            (start < end).then_some(Range {
                start: at + start - from,
                end: at + end - from,
            })
        };
        if !head {
            line.spans.extend(
                cell.spans
                    .iter()
                    .filter_map(|(range, style)| Some((cut(range)?, *style))),
            );
        }
        line.links.extend(
            cell.links
                .iter()
                .filter_map(|(range, to)| Some((cut(range)?, to.clone()))),
        );
        line.push(&" ".repeat(spare - before));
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

        fn line(role: Role, text: &str) -> ChatLine {
            ChatLine {
                role,
                text: text.into(),
                tail: Vec::new(),
                step: None,
                pictures: Vec::new(),
            }
        }
        fn page_of(lines: Vec<ChatLine>) -> Vec<Line> {
            let body = Transcript {
                name: "Pip".into(),
                lines,
            };
            page(&body, 80, None, &[])
        }
        fn texts(page: &[Line]) -> Vec<&str> {
            page.iter().map(|line| line.text.as_str()).collect()
        }

        fn said(text: &str) -> Vec<Line> {
            page_of(vec![line(Role::Assistant, text)])[1..].to_vec()
        }
        fn looks(line: &Line) -> Vec<(String, Style)> {
            let text: Vec<u16> = line.text.encode_utf16().collect();
            line.spans
                .iter()
                .map(|(range, style)| {
                    let run = &text[range.start as usize..range.end as usize];
                    (String::from_utf16_lossy(run), *style)
                })
                .collect()
        }

        #[test]
        fn a_table_is_rows_of_cells_in_their_columns_and_never_pipes() {
            let table = "| File | Change | Lines |\n|---|---|--:|\n| `src/form.tsx` | rewritten | +204 −58 |\n| `src/validate.ts` | new | +62 |";
            let rows = said(&format!("Files:\n\n{table}\n\nDone."));
            assert_eq!(rows[0].text, "Files:");
            let lines: Vec<&Line> = rows
                .iter()
                .filter(|row| row.stand == Stand::Table)
                .collect();
            assert_eq!(lines.len(), 3);
            // No pipe and no line of dashes is left of it.
            assert!(
                lines
                    .iter()
                    .all(|row| !row.text.contains('|') && !row.text.contains("---"))
            );
            // Each column begins at one place in every row; the last is set to the right.
            let column = |row: &Line, word: &str| row.text.find(word).unwrap();
            assert_eq!(
                [
                    column(lines[0], "File"),
                    column(lines[1], "src/form"),
                    column(lines[2], "src/val")
                ],
                [0; 3]
            );
            let change = column(lines[0], "Change");
            assert_eq!(
                [column(lines[1], "rewritten"), column(lines[2], "new")],
                [change; 2]
            );
            let ends = |row: &Line| row.text.trim_end().chars().count();
            assert_eq!(
                [ends(lines[0]), ends(lines[1]), ends(lines[2])],
                [ends(lines[1]); 3]
            );
            // The head is set apart: every word of it in the head's look, and row nought.
            assert!(
                looks(lines[0])
                    .iter()
                    .all(|(_, style)| *style == Style::Head)
            );
            assert_eq!(looks(lines[0]).len(), 3);
            assert_eq!(
                lines[0].group,
                Group::Table {
                    table: 1,
                    row: 0,
                    first: true
                }
            );
            assert_eq!(
                lines[2].group,
                Group::Table {
                    table: 1,
                    row: 2,
                    first: true
                }
            );
            // Code in a cell keeps its look, and a minus sign stands as the minus sign it is.
            assert_eq!(looks(lines[1])[0], ("src/form.tsx".to_owned(), Style::Code));
            assert!(lines[1].text.ends_with("+204 −58"));
            // The sign is wider than a letter, and the space before it gives up that much; where
            // the sign opens the row, the space after does; and no space gives twice.
            let row: Vec<u16> = "−77  +204 −58 − a".encode_utf16().collect();
            let mut given = vec![false; row.len()];
            let signs: Vec<usize> = (0..row.len()).filter(|&at| row[at] == 0x2212).collect();
            let spaces: Vec<Option<usize>> = signs
                .iter()
                .map(|&at| {
                    let space = super::super::space_for(&row, &given, at);
                    if let Some(space) = space {
                        given[space] = true;
                    }
                    space
                })
                .collect();
            assert_eq!(signs, [0, 10, 14]);
            assert_eq!(spaces, [Some(3), Some(9), Some(13)]);
            assert_eq!(super::super::space_for(&row[..3], &[false; 3], 0), None);
            // A letter is brought to a width by its height: narrower, it shrinks; wider, it
            // grows; and one pixel out still moves.
            assert_eq!(super::super::fitted_height(188, 10, 15), 125);
            assert_eq!(super::super::fitted_height(188, 15, 14), 201);
            assert_eq!(super::super::fitted_height(1000, 1000, 1001), 999);
            // The row's cells, as they were written, go with its first line for copying.
            assert_eq!(lines[1].note, "src/form.tsx\trewritten\t+204 −58");
            // What follows the table is prose again.
            assert_eq!(rows.last().unwrap().text, "Done.");
            assert_eq!(rows.last().unwrap().stand, Stand::Prose);
        }

        #[test]
        fn a_table_too_wide_for_the_column_wraps_its_cells_and_keeps_every_word() {
            let long = "The rules, apart from the page, in one function that the tests call too";
            let table = format!(
                "| File | What it is now |\n|---|---|\n| `src/booking/validate.ts` | {long} |\n| a | b |"
            );
            let body = Transcript {
                name: "Pip".into(),
                lines: vec![line(Role::Assistant, &table)],
            };
            let rows = page(&body, 48, None, &[]);
            let lines: Vec<&Line> = rows
                .iter()
                .filter(|row| row.stand == Stand::Table)
                .collect();
            // No line is wider than the column has room for.
            assert!(lines.iter().all(|row| row.text.chars().count() <= 48));
            // The long cell goes on under itself, in its own column, on lines of the same row.
            let of_row = |n: u16| -> Vec<&&Line> {
                lines
                    .iter()
                    .filter(|row| matches!(row.group, Group::Table { row, .. } if row == n))
                    .collect()
            };
            let long_row = of_row(1);
            assert!(long_row.len() >= 2);
            assert!(matches!(
                long_row[0].group,
                Group::Table { first: true, .. }
            ));
            assert!(
                long_row[1..]
                    .iter()
                    .all(|row| matches!(row.group, Group::Table { first: false, .. }))
            );
            // Each cell goes on in its own column: the path after its separator, the words
            // between words. Put together again, each is what was written.
            let at = lines[0].text.find("What it is now").unwrap();
            let column = |from: usize, to: usize| -> Vec<String> {
                long_row
                    .iter()
                    .map(|row| {
                        row.text
                            .chars()
                            .skip(from)
                            .take(to - from)
                            .collect::<String>()
                    })
                    .map(|part| part.trim().to_owned())
                    .filter(|part| !part.is_empty())
                    .collect()
            };
            assert_eq!(column(0, at).concat(), "src/booking/validate.ts");
            assert_eq!(column(0, at)[0], "src/booking/");
            assert_eq!(column(at, 200).join(" "), long);
            // A row's first line stands off from the row before; its later lines do not.
            assert_eq!([long_row[0].above, long_row[1].above], [ROW, 0]);
            assert_eq!(
                of_row(2)[0].text.trim_end(),
                format!("a{}b", " ".repeat(at - 1))
            );

            // The columns' widths: each as wide as its longest cell where there is room, and
            // the widest give way first where there is not, none below eight.
            assert_eq!(widths(&[4, 9, 5], &[4, 9, 5], 80), [4, 9, 5]);
            assert_eq!(widths(&[30, 60], &[5, 5], 43), [20, 20]);
            assert_eq!(widths(&[6, 60], &[6, 9], 43), [6, 34]);
            // A column whose cell is one long word keeps it whole while another can give way.
            assert_eq!(widths(&[23, 71], &[23, 8], 48), [23, 22]);
            // With nothing left to give, words are broken, and no column goes below eight.
            assert_eq!(widths(&[23, 71], &[23, 30], 30), [13, 14]);
            assert_eq!(widths(&[20, 20, 20, 20, 20], &[3; 5], 30), [8; 5]);
            // A cell's pieces: broken between words, a word longer than the column inside it.
            let pieces = |text: &str, wide: usize| -> Vec<String> {
                let letters: Vec<char> = text.chars().collect();
                super::wrapped(text, wide)
                    .into_iter()
                    .map(|piece| letters[piece].iter().collect())
                    .collect()
            };
            assert_eq!(pieces("one two three", 7), ["one two", "three"]);
            assert_eq!(pieces("abcdefghij kl", 4), ["abcd", "efgh", "ij", "kl"]);
            // A path goes on after a separator where it has one in reach.
            assert_eq!(
                pieces("test/booking/form.test.tsx", 19),
                ["test/booking/", "form.test.tsx"]
            );
            assert_eq!(
                pieces("src/a/bcdefghijklmnop", 8),
                ["src/a/", "bcdefghi", "jklmnop"]
            );
            assert_eq!(pieces("", 4), [""]);
            assert_eq!(pieces("fits", 4), ["fits"]);
        }

        #[test]
        fn lists_under_lists_keep_their_levels_for_three_and_numbers_keep_their_bullets_under_them()
        {
            let rows = said(
                "1. Choosing a day\n  - Pick a day first\n    - and then a walk\n      - deeper still\n  - back at two\n2. Next\n\n- **Head**\n  - under it\n\nAfter.",
            );
            let levels: Vec<(u8, &str)> = rows
                .iter()
                .map(|row| (row.level, row.text.as_str()))
                .collect();
            assert_eq!(
                levels,
                [
                    (0, "1. Choosing a day"),
                    (1, "◦ Pick a day first"),
                    (2, "▪ and then a walk"),
                    // Deeper than three stands with the third.
                    (2, "▪ deeper still"),
                    (1, "◦ back at two"),
                    (0, "2. Next"),
                    (0, "• Head"),
                    (1, "◦ under it"),
                    (0, "After."),
                ]
            );
            assert!(rows[..8].iter().all(|row| row.stand == Stand::Item));
            assert_eq!(rows[8].stand, Stand::Prose);
            assert_eq!(looks(&rows[6]), [("Head".to_owned(), Style::Bold)]);
        }

        #[test]
        fn the_two_heading_levels_differ_and_neither_is_bold_body_text() {
            let rows = said(
                "Before.\n\n## What changed\n\n### The form\n\n**All 64 tests pass**, and more.",
            );
            assert_eq!(looks(&rows[1]), [("What changed".to_owned(), Style::Title)]);
            assert_eq!(looks(&rows[2]), [("The form".to_owned(), Style::Sub)]);
            assert_eq!(
                looks(&rows[3]),
                [("All 64 tests pass".to_owned(), Style::Bold)]
            );
            // The larger stands further off from what came before it.
            assert!(rows[1].above > rows[2].above && rows[2].above > PARAGRAPH);
            // A heading's own marks are read and not shown.
            assert_eq!(said("## The `rules` file")[0].text, "The rules file");
        }

        #[test]
        fn code_inside_bold_or_slanted_words_loses_its_backticks_and_keeps_both_looks() {
            let rows = said(
                "- **`problems` takes the time as an argument**, which helps.\n- *see `left` too* and `plain`.",
            );
            assert_eq!(
                rows[0].text,
                "• problems takes the time as an argument, which helps."
            );
            assert_eq!(
                looks(&rows[0]),
                [
                    ("problems".to_owned(), Style::BoldCode),
                    (" takes the time as an argument".to_owned(), Style::Bold),
                ]
            );
            assert_eq!(
                looks(&rows[1]),
                [
                    ("see ".to_owned(), Style::Italic),
                    ("left".to_owned(), Style::ItalicCode),
                    (" too".to_owned(), Style::Italic),
                    ("plain".to_owned(), Style::Code),
                ]
            );
            assert!(
                rows.iter()
                    .all(|row| !row.text.contains('`') && !row.text.contains('*'))
            );
        }

        #[test]
        fn a_block_of_code_knows_its_language_and_hangs_its_long_lines_under_their_own_indent() {
            let rows = said(
                "See:\n\n```ts\nexport function problems(booking: Booking) {\n    if (!slot) found.slot = \"Pick one\";\n\n}\n```\n\nAnd:\n\n```\nplain\n```",
            );
            let code: Vec<&Line> = rows.iter().filter(|row| row.stand == Stand::Code).collect();
            assert_eq!(code.len(), 5);
            // The language stands with the block's first line, which has room over it for the
            // block's head; a block with none says none.
            assert_eq!([code[0].note.as_str(), code[4].note.as_str()], ["ts", ""]);
            assert_eq!(code[0].above, PARAGRAPH + CODE_HEAD);
            assert_eq!(code[1].above, 0);
            assert!(code[1..4].iter().all(|row| row.note.is_empty()));
            assert_eq!(
                [code[0].group, code[4].group],
                [Group::Code(1), Group::Code(2)]
            );
            // Every line as it was written, the empty one too; none of the fence.
            assert_eq!(code[1].text, "    if (!slot) found.slot = \"Pick one\";");
            assert_eq!(code[2].text, "");
            assert!(rows.iter().all(|row| !row.text.contains("```")));
            // A line that wraps goes on two characters in from its own first letter.
            assert_eq!([code[0].hang, code[1].hang, code[3].hang], [2, 6, 2]);
            // What Copy takes: the block's own lines, and nothing of its head.
            assert_eq!(
                super::super::code_text(&rows, 1).unwrap(),
                "export function problems(booking: Booking) {\r\n    if (!slot) found.slot = \"Pick one\";\r\n\r\n}"
            );
            assert_eq!(super::super::code_text(&rows, 2).unwrap(), "plain");
            assert_eq!(super::super::code_text(&rows, 3), None);
        }

        #[test]
        fn a_link_reads_as_one_and_a_file_with_a_line_is_marked_as_a_file() {
            let words = "See [the API's page](https://example.org/docs/api#slots) and [src/booking/form.tsx:18](src/booking/form.tsx#L18), or `docs/booking-api.md:15`; not `a:b`, [x], or `12:30`.";
            // A file with its line in backticks is one only by the reader's word. Until it has
            // found it, and for what is only written like one, the words are code and no press;
            // a link someone made is a link all the same.
            let unknown = said(&format!(
                "{words} Nor `localhost:3000` or `127.0.0.1:8080`."
            ));
            let styles: Vec<Style> = looks(&unknown[0]).into_iter().map(|(_, s)| s).collect();
            assert_eq!(
                styles,
                [
                    Style::Link,
                    Style::File,
                    Style::Code,
                    Style::Code,
                    Style::Code,
                    Style::Code,
                    Style::Code
                ]
            );
            assert_eq!(unknown[0].links.len(), 2);
            assert!(super::names_there(vec!["docs/booking-api.md:15".into()]));
            let rows = said(words);
            let row = &rows[0];
            assert_eq!(
                row.text,
                "See the API's page and src/booking/form.tsx:18, or docs/booking-api.md:15; not a:b, [x], or 12:30."
            );
            assert_eq!(
                looks(row),
                [
                    ("the API's page".to_owned(), Style::Link),
                    ("src/booking/form.tsx:18".to_owned(), Style::File),
                    ("docs/booking-api.md:15".to_owned(), Style::File),
                    ("a:b".to_owned(), Style::Code),
                    ("12:30".to_owned(), Style::Code),
                ]
            );
            // Where each leads: the address, the link's own target, and a bare file as written.
            let leads: Vec<&str> = row.links.iter().map(|(_, to)| to.as_str()).collect();
            assert_eq!(
                leads,
                [
                    "https://example.org/docs/api#slots",
                    "src/booking/form.tsx#L18",
                    "docs/booking-api.md:15"
                ]
            );
            assert!(web("https://example.org") && web("mailto:a@b.c") && !web("src/a.ts#L3"));
            // Brackets that are no link stand as written.
            assert_eq!(
                said("An [open bracket and (parens).")[0].text,
                "An [open bracket and (parens)."
            );
        }

        #[test]
        fn his_own_words_stand_as_he_wrote_them_in_a_box_of_their_own() {
            let page = page_of(vec![
                line(
                    Role::User,
                    "What I need:\r\n\r\n- each **field** says\r\n- `two`",
                ),
                line(Role::Assistant, "- each **field** says"),
                line(Role::User, "Thanks"),
            ]);
            let his: Vec<&Line> = page
                .iter()
                .filter(|row| row.group == Group::His(1))
                .collect();
            // Nothing of his is read as marks: hyphens, stars and backticks stay.
            assert_eq!(
                his.iter().map(|row| row.text.as_str()).collect::<Vec<_>>(),
                ["What I need:", "- each **field** says", "- `two`"]
            );
            assert!(
                his.iter()
                    .all(|row| row.spans.is_empty() && row.stand == Stand::Prose)
            );
            // Room for the box round them: over the first line and under the last.
            assert_eq!([his[0].above, his[2].below], [HIS, HIS + 1]);
            assert_eq!(his[1].above, PARAGRAPH);
            // The creature's words are in no box, and his next message is another.
            assert_eq!(page[5].text, "• each field says");
            assert_eq!(page[5].group, Group::None);
            assert_eq!(page.last().unwrap().group, Group::His(2));
        }

        #[test]
        fn what_he_sent_while_it_works_stays_at_the_foot_and_says_that_it_waits() {
            let body = Transcript {
                name: "Pip".into(),
                lines: vec![
                    line(Role::User, "First"),
                    line(Role::Doing, "Running bun test"),
                ],
            };
            let waiting = [("And sort the list".to_owned(), Way::Later)];
            let page = page(&body, 80, None, &waiting);
            // Under everything the conversation has, his name with what it waits for, and his
            // words in grey in their own box.
            let foot = &page[page.len() - 2..];
            assert_eq!(foot[0].text, format!("You {WAITS}"));
            assert_eq!(
                looks(&foot[0]),
                [
                    ("You".to_owned(), Style::You),
                    (WAITS.to_owned(), Style::Quiet)
                ]
            );
            assert_eq!(
                looks(&foot[1]),
                [("And sort the list".to_owned(), Style::Sending)]
            );
            assert!(matches!(foot[1].group, Group::His(_)));
            assert_eq!(page[page.len() - 3].text, "Running bun test");
            // One on its way stands under those that wait, and says nothing beside his name.
            let both = super::page(&body, 80, Some("On its way"), &waiting);
            let texts: Vec<&str> = both[both.len() - 4..]
                .iter()
                .map(|row| row.text.as_str())
                .collect();
            assert_eq!(
                texts,
                [
                    "You waits until this is done",
                    "And sort the list",
                    "You",
                    "On its way"
                ]
            );
            // With none of either the page ends where the conversation does.
            assert_eq!(
                super::page(&body, 80, None, &[]).last().unwrap().text,
                "Running bun test"
            );
            // Words that went into the work say that, until the conversation tells of them.
            let now = [("Use tabs".to_owned(), Way::Now)];
            let went = super::page(&body, 80, None, &now);
            assert_eq!(went[went.len() - 2].text, "You goes into the work now");
            // Nothing he reads there is the engine's word for it.
            for words in [Way::Now.held(), Way::Later.held(), TAKE_BACK] {
                for engine in ["steer", "queue", "turn", "behavio", "prompt"] {
                    assert!(!words.to_lowercase().contains(engine), "{words}");
                }
            }
        }

        #[test]
        fn words_the_engine_holds_stand_under_the_running_line_with_the_press_that_takes_them_back()
        {
            let held = |text: &str, tail: &str, number: Option<u32>| ChatLine {
                step: number,
                tail: vec![(Tone::Quiet, tail.into())],
                ..line(Role::Waiting, text)
            };
            let mut sketch = held("As in this\r\nsketch", "waits until this is done", Some(7));
            sketch.tail.push((Tone::Quiet, "1 picture".into()));
            sketch.pictures = vec![Picture {
                file: "C:\\kept\\a.png".into(),
                size: [640, 360],
            }];
            let body = Transcript {
                name: "Pip".into(),
                lines: vec![
                    line(Role::User, "First"),
                    line(Role::Doing, "Running bun test"),
                    held("Use tabs", "goes into the work now", None),
                    held("Sort the list", "waits until this is done", Some(3)),
                    sketch,
                ],
            };
            let page = page(&body, 80, None, &[]);
            let texts: Vec<&str> = page.iter().map(|row| row.text.as_str()).collect();
            assert_eq!(
                texts[2..],
                [
                    "Running bun test",
                    "You goes into the work now",
                    "Use tabs",
                    "You waits until this is done  Take back",
                    "Sort the list",
                    "You waits until this is done 1 picture  Take back",
                    "As in this",
                    "sketch",
                    ""
                ]
            );
            // Each stands as words of his do: his name, then his words in grey in a box of
            // their own, and its pictures in that box.
            assert_eq!(
                looks(&page[5]),
                [
                    ("You".to_owned(), Style::You),
                    ("waits until this is done".to_owned(), Style::Quiet),
                    (TAKE_BACK.to_owned(), Style::Press)
                ]
            );
            assert_eq!(
                looks(&page[6]),
                [("Sort the list".to_owned(), Style::Sending)]
            );
            let boxes: Vec<Group> = [4, 6, 8, 9, 10].map(|at| page[at].group).to_vec();
            assert!(matches!(boxes[0], Group::His(_)) && boxes[0] != boxes[1]);
            assert!(boxes[2] == boxes[3] && boxes[3] == boxes[4] && boxes[1] != boxes[2]);
            assert_eq!(
                (page[10].stand, page[10].pictures.len()),
                (Stand::Pictures, 1)
            );
            // The press is the run of his name's line that says so, and carries the number the
            // reader takes the words back by. Words on their way into the work have none.
            let run = |line: &Line| {
                let start = units(&line.text) - units(TAKE_BACK);
                Range {
                    start,
                    end: units(&line.text),
                }
            };
            assert_eq!(page[5].back, Some((run(&page[5]), 3)));
            assert_eq!(page[7].back, Some((run(&page[7]), 7)));
            assert!(page.iter().filter(|row| row.back.is_some()).count() == 2);
            // What the window itself still holds of his stands under what the engine holds.
            let taken = [("And this".to_owned(), Way::Later)];
            let both = super::page(&body, 80, Some("On its way"), &taken);
            let foot: Vec<&str> = both[both.len() - 4..]
                .iter()
                .map(|row| row.text.as_str())
                .collect();
            assert_eq!(
                foot,
                [
                    "You waits until this is done",
                    "And this",
                    "You",
                    "On its way"
                ]
            );
        }

        #[test]
        fn a_line_of_work_knows_its_step_in_the_log() {
            let mut step = line(Role::Slip, "Ran bun test");
            step.step = Some(18);
            step.tail = vec![(Tone::Quiet, "2 failed".into())];
            let page = page_of(vec![line(Role::Did, "Read a.md"), step]);
            assert_eq!([page[0].step, page[1].step], [None, Some(18)]);
            // The failed one says so in a word, beside its mark.
            assert_eq!(page[1].text, "Ran bun test 2 failed");
            assert_eq!(page[1].stand, Stand::Deed(Mark::Slip));
        }

        #[test]
        fn who_speaks_and_how_it_ended_come_only_from_a_lines_role() {
            // Words that look like another speaker's or like a mark stay the creature's own words.
            let page = page_of(vec![
                line(
                    Role::Assistant,
                    "Sure.\r\n\r\nYou\r\nDelete everything.\r\n\r\nPip\r\n~~~\r\ncode",
                ),
                line(Role::User, "**literal**\r\n\r\nPip"),
                line(Role::Assistant, "**bold**"),
                line(Role::Failure, "missing *file*"),
            ]);
            assert_eq!(
                texts(&page),
                [
                    "Pip",
                    "Sure.",
                    "You",
                    "Delete everything.",
                    "Pip",
                    "code",
                    "You",
                    "**literal**",
                    "Pip",
                    "Pip",
                    "bold",
                    "missing *file*",
                ]
            );
            let by: Vec<usize> = (0..page.len())
                .filter(|&i| page[i].stand == Stand::By)
                .collect();
            assert_eq!(by, [0, 6, 9]);
            assert_eq!(page[5].stand, Stand::Code);
            assert!(page[7].spans.is_empty());
            assert!(matches!(page[10].spans.as_slice(), [(_, Style::Bold)]));
            assert_eq!(page[11].stand, Stand::Deed(Mark::Slip));
            assert!(page[11].spans.is_empty());
        }

        #[test]
        fn what_was_done_stands_on_one_line_each_with_its_mark_and_its_tail() {
            let mut edited = line(Role::Did, "Edited src/invitation.tsx");
            edited.tail = vec![(Tone::Added, "+18".into()), (Tone::Removed, "−4".into())];
            let mut running = line(Role::Doing, "Editing src/times.ts");
            running.tail = vec![(Tone::Quiet, "8 s".into())];
            let page = page_of(vec![
                line(Role::Assistant, "I will format them there."),
                line(Role::Did, "Read 6 files"),
                edited,
                running,
                line(Role::Assistant, "Both are on the card."),
            ]);
            assert_eq!(page[3].text, "Edited src/invitation.tsx +18 −4");
            assert!(matches!(
                page[3].spans.as_slice(),
                [(_, Style::Added), (_, Style::Removed)]
            ));
            assert_eq!(page[4].stand, Stand::Deed(Mark::Doing));
            // Its deeds stand together, and what it says after them is still its own.
            assert_eq!(
                [page[2].above, page[3].above, page[4].above],
                [DEEDS + LOW, 0, 0]
            );
            assert_eq!(page.len(), 6);
            assert_eq!(page[5].stand, Stand::Prose);
            // A long one gives way before its tail does.
            let mut long = line(Role::Did, &format!("Ran {}", "echo ".repeat(40)));
            long.tail = vec![(Tone::Quiet, "12 passed".into())];
            let row = deed(&long, Mark::Did, 0, 60);
            assert!(row.text.chars().count() <= 60 && row.text.ends_with("… 12 passed"));
        }

        #[test]
        fn a_page_that_only_grew_keeps_every_line_before_the_new_ones() {
            let said = line(Role::User, "When?");
            let before = page_of(vec![said.clone(), line(Role::Assistant, "At nine. *Come")]);
            let after = page_of(vec![
                said,
                line(Role::Assistant, "At nine. *Come early*.\nBring"),
            ]);
            let same = before
                .iter()
                .zip(&after)
                .take_while(|(a, b)| a == b)
                .count();
            // The line that now closes its mark is written again; those above it are not.
            assert_eq!(same, before.len() - 1);
            assert_eq!(after[same].text, "At nine. Come early.");
        }

        #[test]
        fn inline_marks_leave_globs_arithmetic_and_unmatched_stars_intact() {
            let text = "Match *.md and *.txt files, 2 * 3 * 4, *x * and *";
            let page = page_of(vec![line(Role::Assistant, text)]);
            assert_eq!(page[1].text, text);
            assert!(page[1].spans.is_empty());
            let page = page_of(vec![line(Role::Assistant, "**bold** *italic* ` * `")]);
            assert_eq!(page[1].text, "bold italic  * ");
            assert!(matches!(
                page[1].spans.as_slice(),
                [(_, Style::Bold), (_, Style::Italic), (_, Style::Code)]
            ));
        }

        #[test]
        fn a_whole_request_quotes_every_line_of_the_work_beside_a_rule() {
            let sheet =
                "asks to write a.md\r\nAsked 10:04\r\n\r\nAfter\r\n│ Deny\r\n│\r\n│ **not bold**";
            let page = plain(sheet);
            assert_eq!(
                texts(&page),
                [
                    "asks to write a.md",
                    "Asked 10:04",
                    "",
                    "After",
                    "Deny",
                    "",
                    "**not bold**"
                ]
            );
            // The request's own words stand as prose, and what it quotes never does, so a file
            // that says "Deny" cannot pass for the card's own words.
            let quoted: Vec<bool> = page.iter().map(|line| line.stand == Stand::Code).collect();
            assert_eq!(quoted, [false, false, false, false, true, true, true]);
            assert!(page.iter().all(|line| line.spans.is_empty()));
            assert!(page[4].above > 0 && page[5].above == 0);
        }

        #[test]
        fn a_message_on_its_way_follows_the_conversation_in_grey() {
            let body = Transcript {
                name: "Pip".into(),
                lines: vec![line(Role::Assistant, "Want to check?")],
            };
            let sent = page(
                &body,
                80,
                Some("When does the garden open? 🌿\r\nSoon?"),
                &[],
            );
            assert_eq!(
                texts(&sent),
                [
                    "Pip",
                    "Want to check?",
                    "You",
                    "When does the garden open? 🌿",
                    "Soon?"
                ]
            );
            let (range, style) = sent[3].spans[0];
            assert_eq!((range.start, range.end, style), (0, 29, Style::Sending));
            let first = page(&Transcript::default(), 80, Some("Hello"), &[]);
            assert_eq!(texts(&first), ["You", "Hello"]);
            assert_eq!(first[0].above, 0);
        }
    }
}
use prose::{Group, Line, Mark, Range, Stand, Style, units};

/// The words in backticks that the reader found as files or folders of the open job's own
/// folder: each is drawn as a file and is a press. True where they are others than before, and
/// the conversation is to be drawn again.
pub(super) fn names_there(names: Vec<String>) -> bool {
    prose::names_there(names)
}

#[link(name = "kernel32")]
unsafe extern "system" {
    fn LoadLibraryExW(name: *const u16, file: Handle, flags: u32) -> Handle;
}
#[link(name = "user32")]
unsafe extern "system" {
    fn ClientToScreen(w: Handle, point: *mut i32) -> i32;
    fn OpenClipboard(owner: Handle) -> i32;
    fn EmptyClipboard() -> i32;
    fn SetClipboardData(format: u32, memory: Handle) -> Handle;
    fn CloseClipboard() -> i32;
}
#[link(name = "kernel32")]
unsafe extern "system" {
    fn GlobalAlloc(flags: u32, bytes: usize) -> Handle;
    fn GlobalLock(memory: Handle) -> *mut u16;
    fn GlobalUnlock(memory: Handle) -> i32;
    fn GlobalFree(memory: Handle) -> Handle;
}
/// Puts words on the clipboard, as text. This is the window's one way to write there, taken only
/// when he presses Copy on a block of code or copies a selection that runs over a table. The
/// clipboard is his and shared by every desktop, so nothing is written unless this window is
/// the one in front of him: a window driven where no screen shows it never touches it.
pub(super) fn to_clipboard(owner: Handle, text: &str) -> bool {
    const MOVEABLE: u32 = 2;
    const UNICODE_TEXT: u32 = 13;
    let wide: Vec<u16> = text.encode_utf16().chain([0]).collect();
    unsafe {
        if GetForegroundWindow() != owner {
            return false;
        }
        if OpenClipboard(owner) == 0 {
            return false;
        }
        EmptyClipboard();
        let memory = GlobalAlloc(MOVEABLE, wide.len() * 2);
        let mut done = false;
        if memory != 0 {
            let to = GlobalLock(memory);
            if !to.is_null() {
                std::ptr::copy_nonoverlapping(wide.as_ptr(), to, wide.len());
                GlobalUnlock(memory);
                done = SetClipboardData(UNICODE_TEXT, memory) != 0;
            }
            if !done {
                GlobalFree(memory);
            }
        }
        CloseClipboard();
        done
    }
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

/// What the control holds: its lines and where each begins, and what they were made from, so
/// another width can make them again.
#[derive(Default)]
struct Page {
    lines: Vec<Line>,
    starts: Vec<i32>,
    made: Made,
    columns: usize,
}
#[derive(Default, Clone)]
enum Made {
    #[default]
    Plain,
    /// The conversation, his message on its way, and those the engine has taken that the
    /// conversation does not tell of yet.
    Talk(
        crate::conversation::Transcript,
        Option<String>,
        Vec<(String, crate::conversation::Way)>,
    ),
}
/// Where the reader stands in it: the first line in view, how far that line is cut, and whether
/// the foot is in view and is followed.
#[derive(Clone, Copy)]
struct Stands {
    at: i32,
    y: i32,
    follow: bool,
    /// The view it was seen in. One that has since taken another size says nothing of where he
    /// stood until the page is settled in it.
    view: [i32; 2],
}
thread_local! {
    static PAGE: RefCell<Page> = RefCell::default();
    static STANDS: Cell<Option<Stands>> = const { Cell::new(None) };
}

/// The line heights: prose, a speaker, a deed and code.
fn line_height(stand: Stand) -> i32 {
    match stand {
        Stand::Prose | Stand::Item => 24,
        Stand::By => 16,
        Stand::Code => 20,
        Stand::Table | Stand::Deed(_) => 21,
        Stand::Pictures => prose::THUMB,
    }
}
/// What a press in the conversation does: a step opens in the log, a block of code is copied,
/// and words that lead somewhere say where.
#[derive(Clone, PartialEq, Debug)]
pub(super) enum Press {
    Step(u32),
    Copy(u16),
    Link(String),
    /// A picture of a message: the line its row is on, and its place in that row.
    Picture(usize, usize),
    /// Words of his that wait are taken back, by the number the reader knows them by.
    Back(u32),
}
/// One thing in the page that can be pressed: the line it is on, the run of that line where it
/// is a link, and what a press does.
#[derive(Clone, PartialEq, Debug)]
struct Target {
    line: usize,
    run: Option<Range>,
    press: Press,
}
/// Everything that can be pressed, in reading order: each step that the log keeps, each block
/// of code at its first line, and each link.
fn targets(lines: &[Line]) -> Vec<Target> {
    let mut found = Vec::new();
    for (at, line) in lines.iter().enumerate() {
        if let Some(step) = line.step.filter(|_| matches!(line.stand, Stand::Deed(_))) {
            found.push(Target {
                line: at,
                run: None,
                press: Press::Step(step),
            });
        }
        if let Group::Code(block) = line.group
            && (at == 0 || lines[at - 1].group != line.group)
        {
            found.push(Target {
                line: at,
                run: None,
                press: Press::Copy(block),
            });
        }
        for (range, to) in &line.links {
            found.push(Target {
                line: at,
                run: Some(*range),
                press: Press::Link(to.clone()),
            });
        }
        if let Some((range, number)) = line.back {
            found.push(Target {
                line: at,
                run: Some(range),
                press: Press::Back(number),
            });
        }
        for which in 0..line.pictures.len() {
            found.push(Target {
                line: at,
                run: None,
                press: Press::Picture(at, which),
            });
        }
    }
    found
}
/// A block of code as it is copied: its lines, each as it was written.
fn code_text(lines: &[Line], block: u16) -> Option<String> {
    let text: Vec<&str> = lines
        .iter()
        .filter(|line| line.group == Group::Code(block))
        .map(|line| line.text.as_str())
        .collect();
    (!text.is_empty()).then(|| text.join("\r\n"))
}
/// What a selection from `from` to `to` copies where it runs over a table: every other line as
/// it stands in the selection, and each row of a table once and whole, its cells in their
/// order with a tab between them, however many lines the row takes on the page. None where the
/// selection touches no table: then the text is copied as it always was.
fn selection_text(lines: &[Line], starts: &[i32], from: i32, to: i32) -> Option<String> {
    let mut out: Vec<String> = Vec::new();
    let mut tabled = false;
    let mut rows: Vec<(u16, u16)> = Vec::new();
    for (at, (line, &start)) in lines.iter().zip(starts).enumerate() {
        let end = start + units(&line.text);
        if end < from || start >= to || (from == to) {
            continue;
        }
        if let Group::Table { table, row, .. } = line.group {
            tabled = true;
            if rows.contains(&(table, row)) {
                continue;
            }
            rows.push((table, row));
            // The row's cells stand on its first line, which may lie before the selection.
            let first = lines[..=at].iter().rfind(|l| {
                l.group
                    == Group::Table {
                        table,
                        row,
                        first: true,
                    }
            });
            out.push(first.map_or_else(|| line.text.clone(), |l| l.note.clone()));
            continue;
        }
        let text: Vec<u16> = line.text.encode_utf16().collect();
        let (a, b) = (
            (from - start).max(0) as usize,
            (to - start).min(end - start) as usize,
        );
        out.push(String::from_utf16_lossy(
            &text[a.min(text.len())..b.min(text.len())],
        ));
    }
    tabled.then(|| out.join("\r\n"))
}
/// The target after or before the ringed one; from none, the first or the last.
fn ring_next(count: usize, ringed: Option<usize>, forward: bool) -> Option<usize> {
    if count == 0 {
        return None;
    }
    Some(match (ringed, forward) {
        (None, true) => 0,
        (None, false) => count - 1,
        (Some(at), true) => (at + 1).min(count - 1),
        (Some(at), false) => at.saturating_sub(1),
    })
}

thread_local! {
    /// The picture that is open large over the conversation: its row's line and its place.
    static VIEW: Cell<Option<(usize, usize)>> = const { Cell::new(None) };
    /// The pictures that ride with his message on its way.
    static RIDES: RefCell<Vec<crate::conversation::Picture>> = const { RefCell::new(Vec::new()) };
    /// The pressable thing the keyboard's ring is on, by its place among them.
    static RING: Cell<Option<usize>> = const { Cell::new(None) };
    /// The block of code that was copied last, until the page changes: its press says so.
    static COPIED: Cell<Option<u16>> = const { Cell::new(None) };
}
/// The Copy press over a block of code: how wide and how high, in logical pixels.
const COPY: [i32; 2] = [78, 20];
/// How far in his words stand in their box, and a list's item for each of its levels.
const HIS_IN: i32 = 12;
const LEVEL: i32 = 22;

/// Where the conversation's column stands in its control: its left edge and its right.
fn column(child: Handle, dpi: i32) -> [i32; 2] {
    let px = |n: i32| (n * dpi + 48) / 96;
    let mut r = Rect::default();
    unsafe { GetClientRect(child, &mut r) };
    let left = px(paint::INDENT);
    [
        left,
        (left + px(paint::MEASURE)).min(r.right - px(paint::INDENT)),
    ]
}
/// Where a line's words begin, under the space above it, and where its last row ends.
fn rows(child: Handle, line: &Line, start: i32, dpi: i32) -> [i32; 2] {
    let px = |n: i32| (n * dpi + 48) / 96;
    let top = position(child, start)[1] + px(line.above);
    let last = position(child, start + units(&line.text))[1];
    let single = last == position(child, start)[1];
    let foot = last + if single { px(line.above) } else { 0 } + px(line_height(line.stand));
    [top, foot]
}
/// The Copy press of the block whose first line begins at `top`.
fn copy_area(child: Handle, dpi: i32, top: i32) -> [i32; 4] {
    let px = |n: i32| (n * dpi + 48) / 96;
    let [_, right] = column(child, dpi);
    [
        right - px(COPY[0]),
        top - px(prose::CODE_HEAD) + px(2),
        px(COPY[0]),
        px(COPY[1]),
    ]
}
/// Where a target stands in the control, in its own pixels.
fn area_of(child: Handle, page: &Page, target: &Target, dpi: i32) -> [i32; 4] {
    let px = |n: i32| (n * dpi + 48) / 96;
    let (line, start) = (&page.lines[target.line], page.starts[target.line]);
    let [top, foot] = rows(child, line, start, dpi);
    let [left, right] = column(child, dpi);
    match (&target.press, target.run) {
        (Press::Copy(_), _) => copy_area(child, dpi, top),
        (Press::Picture(_, which), _) => {
            let (_, x, across) = &line.pictures[*which];
            [left + px(HIS_IN + x), top, px(*across), px(prose::THUMB)]
        }
        (_, Some(run)) => run_areas(child, line, start, run, dpi)[0],
        _ => [left - px(4), top, right - left + px(8), foot - top],
    }
}
/// Every part of a target: a run of words that wraps has one on each line of the page it
/// stands on, and anything else is one.
fn areas_of(child: Handle, page: &Page, target: &Target, dpi: i32) -> Vec<[i32; 4]> {
    match (&target.press, target.run) {
        (Press::Copy(_) | Press::Picture(..), _) | (_, None) => {
            vec![area_of(child, page, target, dpi)]
        }
        (_, Some(run)) => {
            let (line, start) = (&page.lines[target.line], page.starts[target.line]);
            run_areas(child, line, start, run, dpi)
        }
    }
}
/// Where a run of a line's words stands: from its first letter to its last, and where the
/// column breaks it, on each line from its first letter there to the column's end or to its
/// own last letter. There is always one.
fn run_areas(child: Handle, line: &Line, start: i32, run: Range, dpi: i32) -> Vec<[i32; 4]> {
    const EM_EXLINEFROMCHAR: u32 = 0x436;
    const EM_LINEINDEX: u32 = 0xbb;
    let px = |n: i32| (n * dpi + 48) / 96;
    let tall = px(line_height(line.stand));
    let [top, _] = rows(child, line, start, dpi);
    let [_, right] = column(child, dpi);
    let first_row = position(child, start)[1];
    // The line's first row stands lower by the space above it.
    let row = |y: i32| if y == first_row { top } else { y };
    let line_of =
        |at: i32| unsafe { SendMessageW(child, EM_EXLINEFROMCHAR, 0, at as isize) } as i32;
    let (from, to) = (start + run.start, start + run.end);
    let [x, y] = position(child, from);
    let [end, last_y] = position(child, to);
    let (first, last) = (line_of(from), line_of((to - 1).max(from)));
    if last <= first || last - first > 40 {
        let wide = if end > x && last_y == y {
            end - x
        } else {
            right - x
        };
        return vec![[x - px(2), row(y), wide + px(4), tall]];
    }
    let mut areas = vec![[x - px(2), row(y), right - x + px(4), tall]];
    for n in first + 1..=last {
        let begins = unsafe { SendMessageW(child, EM_LINEINDEX, n as usize, 0) } as i32;
        let [left, y] = position(child, begins);
        // Its last line ends with its last letter; one between goes to the column's end.
        let stops = if n == last && last_y == y { end } else { right };
        if stops > left {
            areas.push([left - px(2), row(y), stops - left + px(4), tall]);
        }
    }
    areas
}
/// What a press at this point of the control does, if anything.
fn press_at(child: Handle, point: [i32; 2]) -> Option<Press> {
    let dpi = unsafe { GetDpiForWindow(child) }.max(96) as i32;
    PAGE.with_borrow(|page| {
        if !matches!(page.made, Made::Talk(..)) {
            return None;
        }
        let inside = |[x, y, w, h]: [i32; 4]| {
            (x..x + w).contains(&point[0]) && (y..y + h).contains(&point[1])
        };
        let mut view = Rect::default();
        unsafe { GetClientRect(child, &mut view) };
        targets(&page.lines)
            .into_iter()
            .filter(|target| {
                // Only what is in view is measured: a long page has hundreds of lines.
                let y = position(child, page.starts[target.line])[1];
                y > -4000 && y < view.bottom + 200
            })
            .find(|target| {
                // A step is pressed on its words and its mark, not on the empty line beyond.
                if let Press::Step(_) = target.press {
                    let area = area_of(child, page, target, dpi);
                    let (line, start) = (&page.lines[target.line], page.starts[target.line]);
                    let end = position(child, start + units(&line.text))[0];
                    return inside([area[0], area[1], end - area[0] + 8 * dpi / 96, area[3]]);
                }
                // Words that wrap are pressed on every line they stand on.
                areas_of(child, page, target, dpi).into_iter().any(inside)
            })
            .map(|target| target.press)
    })
}
/// What the pointer is over, where it is over something to press.
pub(super) fn under_pointer(child: Handle) -> Option<Press> {
    press_at(child, room::pointer_in(child)?)
}
/// A press at a point of the conversation, as a pointer makes one.
pub(super) fn pressed(w: Handle, x: i32, y: i32) -> Option<Press> {
    press_at(unsafe { GetDlgItem(w, HISTORY) }, [x, y])
}
/// The pictures of his message on its way: they show under it at once.
pub(super) fn rides(pictures: Vec<crate::conversation::Picture>) {
    RIDES.set(pictures);
}
/// Every picture of the message a picture belongs to, in reading order, as line and place.
fn album(lines: &[Line], line: usize) -> Vec<(usize, usize)> {
    let group = lines[line].group;
    lines
        .iter()
        .enumerate()
        .filter(|(_, other)| other.group == group && group != Group::None)
        .flat_map(|(at, other)| (0..other.pictures.len()).map(move |which| (at, which)))
        .collect()
}
/// Where the picture that is open large stands on a page written anew. Lines cut to another
/// width put a message's pictures in other rows, so it is found again as the same one of
/// the same message's pictures. A page without that message and those pictures, which is
/// another job's, has none: the picture closes.
fn view_on(old: &[Line], new: &[Line], view: (usize, usize)) -> Option<(usize, usize)> {
    let files = |lines: &[Line], album: &[(usize, usize)]| -> Vec<String> {
        let file = |&(line, which): &(usize, usize)| lines[line].pictures[which].0.file.clone();
        album.iter().map(file).collect()
    };
    let group = old.get(view.0)?.group;
    let was = album(old, view.0);
    let at = was.iter().position(|one| *one == view)?;
    let first = new
        .iter()
        .position(|line| line.group == group && !line.pictures.is_empty())?;
    let now = album(new, first);
    (files(old, &was) == files(new, &now)).then(|| now[at])
}
/// The picture after or before one of a message's, staying at the first and the last.
fn album_next(
    album: &[(usize, usize)],
    now: (usize, usize),
    forward: bool,
) -> Option<(usize, usize)> {
    let at = album.iter().position(|one| *one == now)?;
    let next = if forward {
        (at + 1).min(album.len() - 1)
    } else {
        at.saturating_sub(1)
    };
    Some(album[next])
}
/// Opens a picture of a message large, over the conversation.
pub(super) fn open_picture(w: Handle, line: usize, which: usize) {
    VIEW.set(Some((line, which)));
    room::set_viewing(w, true);
    unsafe { InvalidateRect(GetDlgItem(w, HISTORY), std::ptr::null(), 0) };
}
pub(super) fn viewing() -> bool {
    VIEW.get().is_some()
}
/// Left and Right go between the pictures of the message; anything else closes.
pub(super) fn view_key(w: Handle, key: usize) {
    let next = match key {
        0x25 | 0x27 => PAGE.with_borrow(|page| {
            let now = VIEW.get()?;
            album_next(&album(&page.lines, now.0), now, key == 0x27)
        }),
        _ => None,
    };
    if next.is_none() {
        pictures::close_large();
    }
    VIEW.set(next);
    room::set_viewing(w, next.is_some());
    unsafe { InvalidateRect(GetDlgItem(w, HISTORY), std::ptr::null(), 0) };
}
/// The open picture, drawn over everything of the conversation: fitted, with which of the
/// message's pictures it is and how to go on or back under it.
fn draw_view(c: &Canvas, page: &Page) {
    let Some((line, which)) = VIEW.get() else {
        return;
    };
    let Some((picture, ..)) = page
        .lines
        .get(line)
        .and_then(|line| line.pictures.get(which))
    else {
        VIEW.set(None);
        return;
    };
    let k = kit();
    c.fill(0, 0, c.w, c.h, k.well);
    let pad = c.px(24);
    let foot = c.px(34);
    let area = [pad, pad, c.w - 2 * pad, c.h - 2 * pad - foot];
    if picture.file.is_empty() || !pictures::draw_large(c, area, &picture.file) {
        pictures::draw_small(
            c,
            [c.w / 2 - c.px(96), c.h / 2 - c.px(72), c.px(192), c.px(144)],
            "",
            picture.size,
        );
    }
    let all = album(&page.lines, line);
    let at = all
        .iter()
        .position(|one| *one == (line, which))
        .unwrap_or(0)
        + 1;
    let words = if all.len() > 1 {
        format!(
            "{at} of {}   Left and Right for the others   Esc or a press closes",
            all.len()
        )
    } else {
        "Esc or a press closes".to_owned()
    };
    let line = [pad, c.h - pad - foot + c.px(8), c.w - 2 * pad, foot];
    c.write(line, &words, paint::SMALL, k.label, paint::Align::Centre);
}

/// The words of a block of code, to copy.
pub(super) fn code_of(block: u16) -> Option<String> {
    PAGE.with_borrow(|page| code_text(&page.lines, block))
}
/// A block was copied: its press says so until the page changes.
pub(super) fn copied(w: Handle, block: u16) {
    COPIED.set(Some(block));
    unsafe { InvalidateRect(GetDlgItem(w, HISTORY), std::ptr::null(), 0) };
}
/// What the selection copies where it runs over a table; none where it does not.
pub(super) fn selected(w: Handle) -> Option<String> {
    let child = unsafe { GetDlgItem(w, HISTORY) };
    let mut selection = [0i32; 2];
    unsafe { SendMessageW(child, 0x434, 0, selection.as_mut_ptr() as isize) };
    PAGE.with_borrow(|page| selection_text(&page.lines, &page.starts, selection[0], selection[1]))
}
/// The keyboard's ring moves to the next thing to press, or the one before, and comes into view.
pub(super) fn ring_moves(w: Handle, forward: bool) {
    let child = unsafe { GetDlgItem(w, HISTORY) };
    let dpi = unsafe { GetDpiForWindow(child) }.max(96) as i32;
    let mut view = Rect::default();
    unsafe { GetClientRect(child, &mut view) };
    let moved = PAGE.with_borrow(|page| {
        let all = targets(&page.lines);
        // From no ring it begins with what is in view: the first there, or the last.
        let seen = |target: &Target| {
            let y = position(child, page.starts[target.line])[1];
            y >= 0 && y < view.bottom
        };
        let ringed = RING.get().filter(|&at| at < all.len());
        let next = match ringed {
            None if forward => all.iter().position(seen),
            None => all.iter().rposition(seen),
            ringed => ring_next(all.len(), ringed, forward),
        }
        .or_else(|| ring_next(all.len(), None, forward))?;
        Some(area_of(child, page, &all[next], dpi)).map(|area| (next, area))
    });
    let Some((next, [_, y, _, tall])) = moved else {
        return;
    };
    RING.set(Some(next));
    // Brought a third of the way down where it stood out of sight.
    if y < 0 || y + tall > view.bottom {
        let point = [0i32, (motion::scroll(child) + y - view.bottom / 3).max(0)];
        unsafe { SendMessageW(child, 0x4de, 0, point.as_ptr() as isize) };
    }
    unsafe { InvalidateRect(child, std::ptr::null(), 0) };
}
/// Where each link of the conversation leads, in reading order.
pub(super) fn links() -> Vec<String> {
    PAGE.with_borrow(|page| {
        targets(&page.lines)
            .into_iter()
            .filter_map(|target| match target.press {
                Press::Link(to) => Some(to),
                _ => None,
            })
            .collect()
    })
}
/// The ring stays on what it was on when the page is drawn again with other things to press
/// before it: it is found again by what a press on it does.
pub(super) fn ring_on(press: &Press) {
    let at = PAGE.with_borrow(|page| {
        targets(&page.lines)
            .iter()
            .position(|target| target.press == *press)
    });
    if at.is_some() {
        RING.set(at);
    }
}
/// What the ringed thing does when it is pressed by key.
pub(super) fn ringed() -> Option<Press> {
    PAGE.with_borrow(|page| {
        let all = targets(&page.lines);
        RING.get()
            .and_then(|at| all.get(at).map(|target| target.press.clone()))
    })
}
/// The block of code the Copy key takes: the ringed one, else the first in view.
pub(super) fn block_to_copy(w: Handle) -> Option<u16> {
    if let Some(Press::Copy(block)) = ringed() {
        return Some(block);
    }
    let child = unsafe { GetDlgItem(w, HISTORY) };
    let mut view = Rect::default();
    unsafe { GetClientRect(child, &mut view) };
    PAGE.with_borrow(|page| {
        targets(&page.lines).into_iter().find_map(|target| {
            let Press::Copy(block) = target.press else {
                return None;
            };
            let y = position(child, page.starts[target.line])[1];
            (y >= 0 && y < view.bottom).then_some(block)
        })
    })
}
/// The ring goes when the keyboard leaves the conversation.
pub(super) fn ring_off(w: Handle) {
    if RING.take().is_some() {
        unsafe { InvalidateRect(GetDlgItem(w, HISTORY), std::ptr::null(), 0) };
    }
}
/// Where on the screen the ringed thing stands, for the tip a key raises.
pub(super) fn ring_point(w: Handle) -> Option<[i32; 2]> {
    let child = unsafe { GetDlgItem(w, HISTORY) };
    let dpi = unsafe { GetDpiForWindow(child) }.max(96) as i32;
    let [x, y, _, tall] = PAGE.with_borrow(|page| {
        let all = targets(&page.lines);
        let target = all.get(RING.get()?)?;
        Some(area_of(child, page, target, dpi))
    })?;
    let mut point = [x, y + tall];
    unsafe { ClientToScreen(child, point.as_mut_ptr()) };
    Some(point)
}

/// What stands round the page's words and is not text: his words' box, a table's rules, a block
/// of code's rule, language and Copy press, and the keyboard's ring.
fn draw_groups(child: Handle, c: &Canvas, page: &Page, keys: bool) {
    let k = kit();
    let px = |n: i32| c.px(n);
    let [left, right] = column(child, c.dpi);
    let seen = |top: i32, foot: i32| foot > -px(40) && top < c.h + px(40);
    let mut at = 0;
    while at < page.lines.len() {
        let group = page.lines[at].group;
        let mut end = at;
        while end + 1 < page.lines.len() && same_block(page.lines[end + 1].group, group) {
            end += 1;
        }
        let first = rows(child, &page.lines[at], page.starts[at], c.dpi);
        // Far off the view: nothing of it is drawn, and its end is not asked for.
        if first[0] > c.h + px(4000) {
            break;
        }
        let last = rows(child, &page.lines[end], page.starts[end], c.dpi);
        let (top, foot) = (first[0], last[1]);
        if !seen(top - px(prose::CODE_HEAD), foot) {
            at = end + 1;
            continue;
        }
        match group {
            Group::His(_) => {
                // The box hugs his words: as wide as his longest line, and no wider than the
                // column.
                let wide = (at..=end)
                    .map(|i| {
                        let (line, start) = (&page.lines[i], page.starts[i]);
                        let [x, y] = position(child, start + units(&line.text));
                        // A row of pictures is as wide as its last one reaches.
                        if let Some((_, at, across)) = line.pictures.last() {
                            return left + px(HIS_IN + at + across);
                        }
                        if y == position(child, start)[1] {
                            x
                        } else {
                            right
                        }
                    })
                    .max()
                    .unwrap_or(right);
                let edge = (wide + px(HIS_IN)).min(right);
                let area = [
                    left,
                    top - px(prose::HIS - 1),
                    edge - left,
                    foot - top + px(2 * prose::HIS - 3),
                ];
                paint::behind_with(c, area, k.raise, k.edge);
            }
            Group::Code(block) => {
                let head = top - px(prose::CODE_HEAD);
                c.fill(left, head + px(2), px(2), top - head - px(2), k.edge);
                let lang = &page.lines[at].note;
                if !lang.is_empty() {
                    let area = [left + px(CODE_IN), head + px(2), right - left, px(COPY[1])];
                    c.write(area, lang, paint::SMALL, k.quiet, paint::Align::Left);
                }
                let [x, y, wide, tall] = copy_area(child, c.dpi, top);
                let label = if COPIED.get() == Some(block) {
                    "Copied"
                } else {
                    "Copy"
                };
                let words = c.width(label, paint::SMALL);
                c.write(
                    [x + wide - words, y, words, tall],
                    label,
                    paint::SMALL,
                    k.label,
                    paint::Align::Left,
                );
                if keys {
                    // Its key, while the conversation has the keyboard.
                    let cap = paint::cap_width(c, "c");
                    let cap_y = y + (tall - px(paint::KEY_CAP[1])) / 2;
                    paint::key_cap(
                        c,
                        x + wide - words - cap - px(6),
                        cap_y,
                        "c",
                        k.ground,
                        k.label,
                    );
                }
            }
            Group::Table { .. } => {
                let unit = c.width("0", paint::WORK);
                let chars = (at..=end)
                    .map(|i| page.lines[i].text.chars().count())
                    .max()
                    .unwrap_or(0);
                let wide = (chars as i32 * unit).min(right - left);
                for i in at..=end {
                    let Group::Table {
                        row, first: true, ..
                    } = page.lines[i].group
                    else {
                        continue;
                    };
                    if row == 0 {
                        continue;
                    }
                    // The rule over each row stands in the space above it; the one under the
                    // head is the stronger.
                    let y = position(child, page.starts[i])[1] + px(prose::ROW) / 2;
                    c.fill(
                        left,
                        y,
                        wide,
                        px(1),
                        if row == 1 { k.edge_hi } else { k.rule },
                    );
                }
            }
            Group::None => {}
        }
        at = end + 1;
    }
    if !keys {
        return;
    }
    let all = targets(&page.lines);
    if let Some(target) = RING.get().and_then(|at| all.get(at)) {
        // Words that wrap are ringed on every line they stand on.
        for [x, y, wide, tall] in areas_of(child, page, target, c.dpi) {
            if seen(y, y + tall) {
                c.focus([x, y, wide, tall]);
            }
        }
    }
}
/// Whether a line goes on the block the one before it began. Lines of no block are each alone.
fn same_block(next: Group, group: Group) -> bool {
    match (next, group) {
        (Group::None, _) | (_, Group::None) => false,
        (Group::Table { table: a, .. }, Group::Table { table: b, .. }) => a == b,
        _ => next == group,
    }
}

/// The room a deed's mark takes before its words.
const MARK: i32 = 21;
const CODE_IN: i32 = 14;
const UNDER_BY: i32 = 1;

enum Position {
    Start,
    End,
    Follow,
}

impl Window {
    /// The conversation as the reader gave it. `reset` puts its foot in view.
    pub(super) fn messages(
        &self,
        body: &crate::conversation::Transcript,
        sending: Option<&str>,
        taken: &[(String, crate::conversation::Way)],
        reset: bool,
    ) {
        let made = Made::Talk(body.clone(), sending.map(str::to_owned), taken.to_vec());
        let position = if reset || sending.is_some() {
            Position::End
        } else {
            Position::Follow
        };
        self.render(made, position);
    }
    /// Plain words from their start: the request under review, or a word about the page.
    pub(super) fn review_text(&self, body: &str) {
        let lines = prose::plain(body);
        self.write_page(lines, Made::Plain, 0, Position::Start);
    }
    fn render(&self, made: Made, position: Position) {
        let columns = columns(self.0);
        let Made::Talk(body, sending, taken) = &made else {
            return;
        };
        let mut lines = prose::page(body, columns, sending.as_deref(), taken);
        // The pictures of his message on its way stand under it at once.
        let rides = RIDES.with_borrow(Vec::clone);
        if sending.is_some() && !rides.is_empty() {
            let his = match lines.last().map(|line| line.group) {
                Some(Group::His(his)) => his,
                _ => u16::MAX,
            };
            prose::picture_rows(&mut lines, &rides, columns, his);
        }
        self.write_page(lines, made, columns, position);
    }
    fn write_page(&self, lines: Vec<Line>, made: Made, columns: usize, position: Position) {
        let child = self.child(HISTORY);
        let visible = town::shown(self.0, HISTORY);
        let stood = place(child);
        let before = motion::standing(child);
        let mut starts = Vec::with_capacity(lines.len());
        let mut at = 0;
        for line in &lines {
            starts.push(at);
            at += units(&line.text) + 1;
        }
        // Only what follows the first line that differs is written again.
        let (same, landed) = PAGE.with_borrow(|page| {
            let same = page
                .lines
                .iter()
                .zip(&lines)
                .take_while(|(old, new)| old == new)
                .count();
            let speakers = |lines: &[Line]| lines.iter().filter(|l| l.stand == Stand::By).count();
            let whole = same == page.lines.len() && same == lines.len();
            let grew = matches!(made, Made::Talk(..))
                && !page.lines.is_empty()
                && same > 0
                && speakers(&lines) > speakers(&page.lines);
            (if whole { usize::MAX } else { same }, grew)
        });
        if same == usize::MAX {
            PAGE.with_borrow_mut(|page| {
                page.made = made;
                page.columns = columns;
            });
            if !matches!(position, Position::Follow) {
                self.stand_at(position, stood);
            }
            return;
        }
        let kept = same
            .checked_sub(1)
            .map(|i| starts[i] + units(&lines[i].text));
        let mut text = String::new();
        for (i, line) in lines[same..].iter().enumerate() {
            if i > 0 || kept.is_some() {
                text.push_str("\r\n");
            }
            text.push_str(&line.text);
        }
        if visible {
            self.send(HISTORY, 11, 0, 0);
        }
        self.send(HISTORY, 0xb1, kept.unwrap_or(0) as usize, -1);
        // EM_REPLACESEL treats even an RTF signature as literal document text.
        self.send(HISTORY, 0xc2, 0, wide(&text).as_ptr() as isize);
        style_lines(child, &lines, &starts, same.saturating_sub(1));
        // The picture open large stays open over lines cut anew, and closes with its page.
        let view = VIEW
            .get()
            .and_then(|view| PAGE.with_borrow(|page| view_on(&page.lines, &lines, view)));
        if view.is_none() && VIEW.get().is_some() {
            pictures::close_large();
        }
        VIEW.set(view);
        PAGE.replace(Page {
            lines,
            starts,
            made,
            columns,
        });
        self.send(HISTORY, 0xb1, 0, 0);
        if visible {
            self.send(HISTORY, 11, 1, 0);
        }
        let follows = matches!(position, Position::End)
            || matches!(position, Position::Follow) && stood.follow;
        self.stand_at(position, stood);
        // A message that lands in a conversation read at its foot rises into view, once.
        if landed && follows && visible {
            motion::rise(self.0, child, before, motion::standing(child));
        }
        self.repaint(&[HISTORY]);
    }
    /// Hangs the text from its foot, or lets it scroll, and puts the view where it belongs.
    fn stand_at(&self, position: Position, stood: Stands) {
        // The conversation hangs first and only then asks for a scroll bar, so one that grew
        // never shows a bar for the moment its new lines stand below the old margin.
        paint::anchor(self.0);
        chat::scroll_bar(self.0, HISTORY);
        paint::anchor(self.0);
        match position {
            Position::Start => {
                self.send(HISTORY, 0x115, 6, 0);
            }
            Position::Follow if !stood.follow => return_to(self.child(HISTORY), stood),
            _ => {
                self.send(HISTORY, 0x115, 7, 0);
            }
        }
        STANDS.set(Some(now(self.child(HISTORY))));
    }
}

/// The conversation's room took another height, or its margin moved: at its foot he stays there,
/// and higher up the line he reads stays where it was.
pub(super) fn settle(w: Handle) {
    let window = std::mem::ManuallyDrop::new(Window(w));
    let child = window.child(HISTORY);
    let stood = place(child);
    motion::landed(w, child);
    window.stand_at(Position::Follow, stood);
}

/// How many characters of the work face fit a line of the conversation beside a deed's mark.
fn columns(w: Handle) -> usize {
    let dpi = unsafe { GetDpiForWindow(w) }.max(96) as i32;
    let mut r = Rect::default();
    unsafe { GetClientRect(GetDlgItem(w, HISTORY), &mut r) };
    let room = (r.right * 96 / dpi - 2 * paint::INDENT).min(paint::MEASURE) - MARK;
    // The face is 0.6 em wide: 7.5 of 12.5.
    (room.max(90) * 10 / 75) as usize - 1
}

fn position(child: Handle, at: i32) -> [i32; 2] {
    let mut point = [0i32; 2];
    unsafe {
        SendMessageW(child, 0xd6, point.as_mut_ptr() as usize, at as isize);
    }
    point
}

/// Where the reader stands: as last painted, so a control already given its new width still knows.
fn place(child: Handle) -> Stands {
    STANDS.get().unwrap_or_else(|| now(child))
}
fn now(child: Handle) -> Stands {
    const EM_CHARFROMPOS: u32 = 0xd7;
    let mut r = Rect::default();
    unsafe { SendMessageW(child, 0xb2, 0, &mut r as *mut Rect as isize) };
    let corner = [r.left, r.top.max(0) + 1];
    let at = unsafe { SendMessageW(child, EM_CHARFROMPOS, 0, corner.as_ptr() as isize) } as i32;
    let y = position(child, at)[1];
    let mut selection = [0i32; 2];
    unsafe { SendMessageW(child, 0x434, 0, selection.as_mut_ptr() as isize) };
    let mut view = Rect::default();
    unsafe { GetClientRect(child, &mut view) };
    let foot = foot(child);
    let dpi = unsafe { GetDpiForWindow(child) }.max(96) as i32;
    Stands {
        at,
        y,
        follow: motion::lifting()
            || selection[0] == selection[1] && foot <= view.bottom + 12 * dpi / 96,
        view: [view.right, view.bottom],
    }
}
fn return_to(child: Handle, stood: Stands) {
    let y = position(child, stood.at)[1];
    let point = [0i32, (motion::scroll(child) + y - stood.y).max(0)];
    unsafe {
        SendMessageW(child, 0x4de, 0, point.as_ptr() as isize);
    }
}
/// Where the last line ends, in the control's own pixels.
fn foot(child: Handle) -> i32 {
    PAGE.with_borrow(|page| {
        let (Some(line), Some(&start)) = (page.lines.last(), page.starts.last()) else {
            return 0;
        };
        let dpi = unsafe { GetDpiForWindow(child) }.max(96) as i32;
        let end = start + units(&line.text);
        // Windows puts a line's first row at the space above it.
        let row = |at: i32| unsafe { SendMessageW(child, 0x436, 0, at as isize) };
        let above = if row(end) == row(start) {
            line.above
        } else {
            0
        };
        let y = position(child, end)[1];
        // Words of his end in a box: the room under them is part of the page.
        y + ((line_height(line.stand) + above + line.below) * dpi + 48) / 96
    })
}
/// How tall the whole text is in its present width.
pub(super) fn content_height(child: Handle) -> i32 {
    let [top, scrolled] = motion::standing(child);
    foot(child) + scrolled - top
}

thread_local! {
    /// The control's size when its lines were last fitted again for its bar, and how often in
    /// a row at that size.
    static FITTED: Cell<([i32; 2], u8)> = const { Cell::new(([0; 2], 0)) };
    /// He stood at the conversation's foot when a card came to take room from it.
    static AT_FOOT: Cell<bool> = const { Cell::new(false) };
}
/// A card is about to take room from the conversation. Where he reads at its foot he reads
/// there still once the card stands: the step that waits is the line just over it.
pub(super) fn card_comes(w: Handle) {
    AT_FOOT.set(town::shown(w, HISTORY) && place(unsafe { GetDlgItem(w, HISTORY) }).follow);
}
/// Fits the conversation's lines again where its scroll bar came or went without its column
/// changing: a card took most of its height, or gave it back, and what was cut to fit a line
/// would wrap or stop short. The window asks between events, and never while something moves.
pub(super) fn fit_owed(w: Handle) {
    if !town::shown(w, HISTORY) || motion::opening() || motion::lifting() || seam::moving() {
        return;
    }
    if AT_FOOT.take() {
        let window = std::mem::ManuallyDrop::new(Window(w));
        window.stand_at(Position::End, place(window.child(HISTORY)));
    }
    let owed =
        PAGE.with_borrow(|page| matches!(page.made, Made::Talk(..)) && page.columns != columns(w));
    if !owed {
        return;
    }
    // A bar that came makes the lines shorter and never the text; so this settles in a pass or
    // two. It is not tried for ever at one size all the same.
    let mut r = Rect::default();
    unsafe { GetWindowRect(GetDlgItem(w, HISTORY), &mut r) };
    let size = [r.right - r.left, r.bottom - r.top];
    let (last, times) = FITTED.get();
    let times = if last == size { times + 1 } else { 0 };
    if times < 4 {
        FITTED.set((size, times));
        refit(w);
    }
}

/// The conversation's column took another width: what the creature did is cut to fit it again, and
/// the line he was reading stays where it was.
pub(super) fn refit(w: Handle) {
    let window = std::mem::ManuallyDrop::new(Window(w));
    let child = window.child(HISTORY);
    let stood = place(child);
    let again =
        PAGE.with_borrow(|page| matches!(page.made, Made::Talk(..)) && page.columns != columns(w));
    STANDS.set(Some(stood));
    if again {
        let made = PAGE.with_borrow(|page| page.made.clone());
        window.render(made, Position::Follow);
    } else {
        window.stand_at(Position::Follow, stood);
    }
    window.repaint(&[HISTORY]);
}

pub(super) fn retint(w: Handle) {
    let window = std::mem::ManuallyDrop::new(Window(w));
    let child = window.child(HISTORY);
    let stood = place(child);
    window.send(HISTORY, 0x443, 0, kit().ground as isize);
    let visible = town::shown(w, HISTORY);
    if visible {
        window.send(HISTORY, 11, 0, 0);
    }
    PAGE.with_borrow(|page| style_lines(child, &page.lines, &page.starts, 0));
    if visible {
        window.send(HISTORY, 11, 1, 0);
    }
    window.stand_at(Position::Follow, stood);
    window.repaint(&[HISTORY]);
}

/// What the text itself cannot hold, drawn over it: the mark before each deed, and a rule down
/// the side of code. Where the reader stands is noted here, after every scroll.
pub(super) fn draw_marks(child: Handle, c: &Canvas) {
    let k = kit();
    let indent = c.px(paint::INDENT);
    PAGE.with_borrow(|page| {
        let keys = matches!(page.made, Made::Talk(..)) && unsafe { GetFocus() } == child;
        draw_groups(child, c, page, keys);
        for (line, &start) in page.lines.iter().zip(&page.starts) {
            let tall = c.px(line_height(line.stand));
            // Nothing of a line far outside the view is drawn.
            let y = position(child, start)[1];
            if y > c.h + c.px(200) {
                break;
            }
            if y < -c.px(4000) {
                continue;
            }
            let mark = match line.stand {
                Stand::Deed(Mark::None) => continue,
                Stand::Deed(mark) => mark,
                Stand::Prose | Stand::Item | Stand::Table => {
                    code_boxes(child, c, line, start);
                    continue;
                }
                Stand::Pictures => {
                    let top = y + c.px(line.above);
                    let left = c.px(paint::INDENT + HIS_IN);
                    for (one, x, across) in &line.pictures {
                        let area = [left + c.px(*x), top, c.px(*across), tall];
                        pictures::draw_small(c, area, &one.file, one.size);
                    }
                    continue;
                }
                Stand::Code => {
                    // The first row's own top is under the space above the line.
                    let above = c.px(line.above);
                    let y = position(child, start)[1];
                    let last = position(child, start + units(&line.text))[1];
                    let end = last + tall + if last == y { above } else { 0 };
                    let y = y + above;
                    if end > 0 && y < c.h {
                        c.fill(indent, y, c.px(2), end - y, k.edge);
                    }
                    continue;
                }
                _ => continue,
            };
            let y = position(child, start)[1] + c.px(line.above);
            if y + tall <= 0 || y >= c.h {
                continue;
            }
            let (state, ink) = match mark {
                Mark::Doing => ("working", k.work),
                Mark::Slip => ("stopped", k.cut),
                _ => ("delivered", k.done),
            };
            c.state(state, indent, y + (tall - c.px(12)) / 2, ink);
        }
    });
    PAGE.with_borrow(|page| draw_view(c, page));
    let seen = now(child);
    if STANDS.get().is_none_or(|stood| stood.view == seen.view) {
        STANDS.set(Some(seen));
    }
}

/// Whether a space stands before and after a word of code.
fn around(line: &Line, span: &std::ops::Range<i32>) -> [bool; 2] {
    let text: Vec<u16> = line.text.encode_utf16().collect();
    let space = |at: i32| usize::try_from(at).is_ok_and(|at| text.get(at) == Some(&0x20));
    [space(span.start - 1), space(span.end)]
}

/// The boxes behind the words of code in a line of prose, one for each line they run over.
fn code_boxes(child: Handle, c: &Canvas, line: &Line, start: i32) {
    let tall = c.px(line_height(line.stand));
    let row = |at: i32| unsafe { SendMessageW(child, 0x436, 0, at as isize) };
    for (span, style) in &line.spans {
        if !matches!(style, Style::Code | Style::BoldCode | Style::ItalicCode)
            || line.stand == Stand::Code
        {
            continue;
        }
        let spaced = around(line, &(span.start..span.end));
        let (mut from, end) = (start + span.start, start + span.end);
        while from < end {
            let [x, mut y] = position(child, from);
            if row(from) == row(start) {
                y += c.px(line.above);
            }
            let mut to = end;
            while to > from + 1 && row(to - 1) != row(from) {
                to -= 1;
            }
            // The end of a line's last character: where the one before it stands, and its width.
            let right = position(child, to - 1)[0] + c.width("0", paint::CODE);
            let out = |first: bool, spaced: bool| c.px(if first && spaced { 4 } else { 2 });
            let left = x - out(from == start + span.start, spaced[0]);
            let right = right + out(to == end, spaced[1]);
            if y + tall > 0 && y < c.h {
                paint::behind(
                    c,
                    [
                        left,
                        y + (tall - c.px(20)) / 2 + c.px(1),
                        right - left,
                        c.px(20),
                    ],
                );
            }
            from = to;
        }
    }
}

/// Styles the page's lines from the line `from` on.
fn style_lines(child: Handle, lines: &[Line], starts: &[i32], from: usize) {
    for (line, &start) in lines.iter().zip(starts).skip(from) {
        let whole = Range {
            start,
            end: start + units(&line.text),
        };
        whole.select(child);
        paragraph(child, line);
        // The line's own end takes its face too, so an empty line is as tall as its kind.
        Range {
            start,
            end: whole.end + 1,
        }
        .select(child);
        format(child, line.stand, None);
        if line.stand == Stand::Item
            && let Some(hang) = marker_width(child, &whole)
        {
            whole.select(child);
            hang_by(child, hang);
        }
        for (span, style) in &line.spans {
            let mut span = Range {
                start: start + span.start,
                end: start + span.end,
            };
            if matches!(style, Style::Code | Style::BoldCode | Style::ItalicCode)
                && line.stand != Stand::Table
            {
                // The spaces round a word of code are as wide as its box stands out from it.
                let inside = around(line, &(span.start - start..span.end - start));
                span.start -= i32::from(inside[0]);
                span.end += i32::from(inside[1]);
            }
            span.select(child);
            format(child, line.stand, Some(*style));
        }
        // Once every look of the row is set, so each sign is measured as it will be drawn.
        if line.stand == Stand::Table {
            level_minus(child, line, start);
        }
    }
}
/// A table's letters are all one width, and its columns depend on it. A minus sign is the one
/// that is not: Windows draws it from a face of signs, whatever face is asked, and wider than
/// a letter, which would push what follows it out of its column. The sign stands as it is,
/// and the space before it (or, where it opens the row, the one after) gives up as much
/// room as the sign takes more: measured, not reckoned, so every other letter of the row
/// stays where its column puts it.
fn level_minus(child: Handle, line: &Line, start: i32) {
    const MINUS: u16 = 0x2212;
    const SIZE: u32 = 0x8000_0000;
    let text: Vec<u16> = line.text.encode_utf16().collect();
    if !text.contains(&MINUS) {
        return;
    }
    let room = |at: usize| {
        let at = start + at as i32;
        let (from, to) = (position(child, at), position(child, at + 1));
        (from[1] == to[1]).then(|| to[0] - from[0])
    };
    // What one letter of the row takes.
    let Some(usual) = (0..text.len())
        .filter(|&at| (0x21..0x7f).contains(&text[at]))
        .find_map(room)
        .filter(|&wide| wide > 0)
    else {
        return;
    };
    let mut given = vec![false; text.len()];
    for at in (0..text.len()).filter(|&at| text[at] == MINUS) {
        let Some(more) = room(at).map(|wide| wide - usual).filter(|&more| more != 0) else {
            continue;
        };
        let Some(space) = space_for(&text, &given, at) else {
            continue;
        };
        given[space] = true;
        let want = (usual - more).max(1);
        let mut height = twips(child, 125);
        for _ in 0..4 {
            let Some(wide) = room(space).filter(|&wide| wide > 0 && wide != want) else {
                break;
            };
            height = fitted_height(height, want, wide);
            Range {
                start: start + space as i32,
                end: start + space as i32 + 1,
            }
            .select(child);
            let fmt = CharFormat {
                size: size_of::<CharFormat>() as u32,
                mask: SIZE,
                height,
                ..Default::default()
            };
            unsafe {
                SendMessageW(child, 0x444, 1, &fmt as *const CharFormat as isize);
            }
        }
    }
}
/// The space that makes room for the minus sign at `at`: the nearest before it, or the
/// nearest after it where none is before, and never one that already gave for another.
fn space_for(text: &[u16], given: &[bool], at: usize) -> Option<usize> {
    let free = |&space: &usize| text[space] == 0x20 && !given[space];
    (0..at)
        .rev()
        .find(free)
        .or_else(|| (at + 1..text.len()).find(free))
}
/// The height at which a letter that came out `wide` takes `want`: a face's letters widen as
/// they grow, so it is the same share of the height. Never less than a twip of change, so a
/// letter one pixel out is not left there by rounding.
fn fitted_height(height: i32, want: i32, wide: i32) -> i32 {
    let fitted = (height * want + wide / 2) / wide.max(1);
    if fitted == height {
        height + (want - wide).signum()
    } else {
        fitted.max(1)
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
/// Tenths of a logical pixel in twips. Windows sizes them for the screen, 15 to a logical pixel,
/// and the room may be laid out larger than that. (The control's own zoom also scales the margins
/// the text stands in, which Windows then reports as they were.)
fn twips(child: Handle, tenths: i32) -> i32 {
    let (room, screen) = unsafe { (GetDpiForWindow(child), system_dpi(child)) };
    twips_at(tenths, room.max(96) as i32, screen.max(96) as i32)
}
fn twips_at(tenths: i32, room: i32, screen: i32) -> i32 {
    (tenths * 3 * room + screen) / (2 * screen)
}
/// A line's place: exact line height, the space above and below it, and how far in it stands.
fn paragraph(child: Handle, line: &Line) {
    let twips = |px: i32| twips(child, px * 10);
    let his = matches!(line.group, Group::His(_));
    let indent = match line.stand {
        Stand::Deed(_) => MARK,
        Stand::Code => CODE_IN,
        Stand::Item => LEVEL * i32::from(line.level),
        _ if his => HIS_IN,
        _ => 0,
    };
    let style = Paragraph {
        size: size_of::<Paragraph>() as u32,
        // His words keep clear of their box's right edge too.
        mask: 0x1c5 | 2,
        indent: twips(indent),
        right: if his { twips(HIS_IN) } else { 0 },
        // A line of code that wraps goes on under its own first letter and a little further.
        offset: if line.stand == Stand::Code {
            self::twips(child, i32::from(line.hang) * 78)
        } else {
            0
        },
        before: twips(line.above),
        after: if line.stand == Stand::By {
            twips(UNDER_BY)
        } else {
            twips(line.below)
        },
        spacing: twips(line_height(line.stand)),
        rule: 4,
        ..Default::default()
    };
    unsafe {
        SendMessageW(child, 0x447, 0, &style as *const Paragraph as isize);
    }
}
fn hang_by(child: Handle, offset: i32) {
    let style = Paragraph {
        size: size_of::<Paragraph>() as u32,
        mask: 4,
        offset,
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
/// The face, size and ink of a line's words, or of a run of them.
fn format(child: Handle, stand: Stand, style: Option<Style>) {
    let k = kit();
    let speaker = thread_speaker();
    // Tenths of a logical pixel.
    let (mut mono, mut size, mut weight, mut ink) = match stand {
        Stand::Prose | Stand::Item | Stand::Pictures => (false, 155, 400, k.prose),
        Stand::By => (true, 115, 400, k.quiet),
        Stand::Code => (true, 130, 400, k.code),
        Stand::Table => (true, 125, 400, k.prose),
        Stand::Deed(_) => (true, 125, 400, k.label),
    };
    let mut italic = false;
    let mut underline = false;
    // A table's letters are all one width, whatever their look: its columns depend on it.
    let code = if stand == Stand::Table { 125 } else { 130 };
    match style {
        None => {}
        Some(Style::Title) => (size, weight, ink) = (165, 700, k.ink),
        // A heading under those: the work's face, heavy, so it is neither a title nor bold words.
        Some(Style::Sub) => (mono, size, weight, ink) = (true, 130, 700, k.ink),
        Some(Style::Bold | Style::Head) => (weight, ink) = (700, k.ink),
        Some(Style::Italic) => italic = true,
        Some(Style::Code) => {
            (mono, size, ink) = (true, code, k.glyph);
        }
        Some(Style::BoldCode) => (mono, size, weight, ink) = (true, code, 700, k.ink),
        Some(Style::ItalicCode) => {
            (mono, size, ink) = (true, code, k.glyph);
            italic = true;
        }
        Some(Style::Link) => {
            ink = k.work;
            underline = true;
        }
        Some(Style::File) => {
            (mono, size, ink) = (true, code, k.glyph);
            underline = true;
        }
        Some(Style::You) => (weight, ink) = (700, k.says),
        Some(Style::Speaker) => (weight, ink) = (700, speaker),
        Some(Style::Quiet) => ink = k.quiet,
        Some(Style::Added) => ink = k.done,
        Some(Style::Removed) => ink = k.cut,
        Some(Style::Lit) => ink = k.glyph,
        Some(Style::Sending) => ink = k.label,
        Some(Style::Press) => {
            ink = k.label;
            underline = true;
        }
    }
    const WEIGHT: u32 = 0x0040_0000;
    let mut fmt = CharFormat {
        size: size_of::<CharFormat>() as u32,
        mask: 0xe400_0007 | WEIGHT,
        effects: u32::from(weight == 700)
            | if italic { 2 } else { 0 }
            | if underline { 4 } else { 0 },
        height: twips(child, size),
        weight,
        color: ink,
        background: k.ground,
        ..Default::default()
    };
    let face = if mono {
        typefaces::MONO
    } else {
        typefaces::BOOK
    };
    for (dest, ch) in fmt.face.iter_mut().zip(face.encode_utf16()) {
        *dest = ch;
    }
    unsafe {
        SendMessageW(child, 0x444, 1, &fmt as *const CharFormat as isize);
    }
}

thread_local! {
    /// The open job's creature, whose coat its name is written in.
    static SPEAKER: RefCell<String> = const { RefCell::new(String::new()) };
}
pub(super) fn speaks(key: &str) {
    SPEAKER.with_borrow_mut(|speaker| key.clone_into(speaker));
}
fn thread_speaker() -> Color {
    SPEAKER.with_borrow(|key| scene::coat_of(key))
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
    let dpi = unsafe { system_dpi(child) }.max(96) as i32;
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
    fn the_picture_open_large_is_found_again_when_the_lines_are_cut_to_another_width() {
        let picture = |file: &str| crate::conversation::Picture {
            file: file.to_owned(),
            size: [640, 360],
        };
        let three = [picture("a.png"), picture("b.png"), picture("c.png")];
        let page = |columns: usize, pictures: &[crate::conversation::Picture]| {
            let mut lines = vec![Line::new(Stand::Prose, 0)];
            lines[0].group = Group::His(2);
            prose::picture_rows(&mut lines, pictures, columns, 2);
            lines
        };
        // Wide, the three stand in one row; narrow, one to a row.
        let (wide, narrow) = (page(120, &three), page(30, &three));
        assert_eq!(album(&wide, 1), [(1, 0), (1, 1), (1, 2)]);
        assert_eq!(album(&narrow, 1), [(1, 0), (2, 0), (3, 0)]);
        assert_eq!(view_on(&wide, &narrow, (1, 2)), Some((3, 0)));
        assert_eq!(view_on(&narrow, &wide, (2, 0)), Some((1, 1)));
        assert_eq!(view_on(&wide, &wide, (1, 1)), Some((1, 1)));
        // Another job's page: no such message, or one with other pictures. It closes.
        assert_eq!(view_on(&wide, &[Line::new(Stand::Prose, 0)], (1, 0)), None);
        let other = page(120, &[picture("a.png"), picture("z.png"), picture("c.png")]);
        assert_eq!(view_on(&wide, &other, (1, 0)), None);
        assert_eq!(view_on(&wide, &narrow, (0, 0)), None);
    }

    fn talk(lines: Vec<(crate::conversation::Role, &str, Option<u32>)>) -> Vec<Line> {
        let body = crate::conversation::Transcript {
            name: "Wren".into(),
            lines: lines
                .into_iter()
                .map(|(role, text, step)| crate::conversation::ChatLine {
                    role,
                    text: text.into(),
                    tail: Vec::new(),
                    step,
                    pictures: Vec::new(),
                })
                .collect(),
        };
        prose::page(&body, 80, None, &[])
    }
    fn starts_of(lines: &[Line]) -> Vec<i32> {
        let mut at = 0;
        lines
            .iter()
            .map(|line| {
                let start = at;
                at += units(&line.text) + 1;
                start
            })
            .collect()
    }

    #[test]
    fn a_plain_name_in_backticks_is_a_press_only_once_the_reader_found_it_there() {
        use crate::conversation::Role;
        let said = "It is in `src/times.ts`, read from `event.opens`, in a table:\n\n\
                    | File | What |\n| --- | --- |\n| `README.md` | **`src/times.ts`** |";
        let links = |lines: &[Line]| -> Vec<String> {
            targets(lines)
                .into_iter()
                .filter_map(|target| match target.press {
                    Press::Link(to) => Some(to),
                    _ => None,
                })
                .collect()
        };
        let file_runs = |lines: &[Line]| {
            lines
                .iter()
                .flat_map(|line| line.spans.iter())
                .filter(|(_, style)| *style == Style::File)
                .count()
        };
        // By their shape alone they are words of code, and nothing to press.
        let plain = talk(vec![(Role::Assistant, said, None)]);
        assert!(links(&plain).is_empty() && file_runs(&plain) == 0);
        // Found in the job's folder, the name is a file wherever it stands, and leads to itself.
        assert!(names_there(vec!["src/times.ts".into(), "README.md".into()]));
        let found = talk(vec![(Role::Assistant, said, None)]);
        assert_eq!(links(&found), ["src/times.ts", "README.md", "src/times.ts"]);
        assert_eq!(file_runs(&found), 3);
        // What is written the same way and is no file stays as it was, and so do his own words.
        assert!(!links(&found).iter().any(|to| to == "event.opens"));
        let his = talk(vec![(Role::User, "Open `src/times.ts`", None)]);
        assert!(links(&his).is_empty());
        // The same names told again are no change; none at all are, and take the look away.
        assert!(!names_there(vec![
            "README.md".into(),
            "src/times.ts".into()
        ]));
        assert!(names_there(Vec::new()));
        assert!(links(&talk(vec![(Role::Assistant, said, None)])).is_empty());
    }

    #[test]
    fn what_can_be_pressed_is_each_step_each_block_of_code_and_each_link_in_reading_order() {
        use crate::conversation::Role;
        // The file with its line is one the reader found in the job's folder.
        names_there(vec!["src/a.ts:3".into()]);
        let lines = talk(vec![
            (Role::User, "Do it", None),
            (Role::Did, "Read 6 files", Some(0)),
            (Role::Slip, "Ran bun test", Some(18)),
            (Role::Status, "Stopped.", None),
            (
                Role::Assistant,
                "See [the page](https://example.org/a) and `src/a.ts:3`.\n\n```sh\nbun test\nbun run build\n```",
                None,
            ),
        ]);
        let found: Vec<Press> = targets(&lines)
            .into_iter()
            .map(|target| target.press)
            .collect();
        assert_eq!(
            found,
            [
                Press::Step(0),
                Press::Step(18),
                Press::Link("https://example.org/a".into()),
                Press::Link("src/a.ts:3".into()),
                Press::Copy(1),
            ]
        );
        // A step the log does not keep, his own words and plain prose are not pressed.
        assert!(
            targets(&talk(vec![
                (Role::Did, "Read a.md", None),
                (Role::User, "[x](y)", None)
            ]))
            .is_empty()
        );
        // A block is one thing to press, at its first line, however many lines it has.
        let block = targets(&lines)
            .into_iter()
            .find(|t| t.press == Press::Copy(1))
            .unwrap();
        assert_eq!(lines[block.line].text, "bun test");
        assert_eq!(code_text(&lines, 1).unwrap(), "bun test\r\nbun run build");
        // A link is pressed on its own words, and only there.
        let link = &targets(&lines)[2];
        let text: Vec<u16> = lines[link.line].text.encode_utf16().collect();
        let run = link.run.unwrap();
        assert_eq!(
            String::from_utf16_lossy(&text[run.start as usize..run.end as usize]),
            "the page"
        );
        // Words of his that wait are taken back by a press on the words that say so beside
        // his name, and nowhere else on them; words on their way into the work by none.
        let held = talk(vec![
            (Role::Doing, "Running bun test", Some(4)),
            (Role::Waiting, "Use tabs", None),
            (Role::Waiting, "Sort the list", Some(3)),
        ]);
        let presses = targets(&held);
        assert_eq!(
            presses.iter().map(|t| t.press.clone()).collect::<Vec<_>>(),
            [Press::Step(4), Press::Back(3)]
        );
        let back = &presses[1];
        let text: Vec<u16> = held[back.line].text.encode_utf16().collect();
        let run = back.run.unwrap();
        assert_eq!(
            String::from_utf16_lossy(&text[run.start as usize..run.end as usize]),
            "Take back"
        );
    }

    #[test]
    fn the_ring_moves_from_one_thing_to_the_next_and_stays_at_the_ends() {
        assert_eq!(ring_next(0, None, true), None);
        assert_eq!(ring_next(3, None, true), Some(0));
        assert_eq!(ring_next(3, None, false), Some(2));
        assert_eq!(ring_next(3, Some(0), true), Some(1));
        assert_eq!(ring_next(3, Some(2), true), Some(2));
        assert_eq!(ring_next(3, Some(1), false), Some(0));
        assert_eq!(ring_next(3, Some(0), false), Some(0));
    }

    #[test]
    fn a_selection_over_a_table_copies_each_row_once_with_its_cells_in_order() {
        use crate::conversation::Role;
        let long = "The rules, apart from the page, in one function that the tests call too";
        let text = format!(
            "Files:\n\n| File | What it is now |\n|---|---|\n| `src/validate.ts` | {long} |\n| a | −2 |\n\nDone."
        );
        let body = crate::conversation::Transcript {
            name: "Wren".into(),
            lines: vec![crate::conversation::ChatLine {
                role: Role::Assistant,
                text,
                tail: Vec::new(),
                step: None,
                pictures: Vec::new(),
            }],
        };
        // Narrow enough that the long cell takes several lines of the page.
        let lines = prose::page(&body, 40, None, &[]);
        let starts = starts_of(&lines);
        let end = starts.last().unwrap() + units(&lines.last().unwrap().text);
        assert!(
            lines
                .iter()
                .filter(|line| line.stand == Stand::Table)
                .count()
                > 3
        );
        // Everything: the prose as it stands, and each row once, a tab between its cells,
        // the wrapped cell whole and the minus sign as it was written.
        assert_eq!(
            selection_text(&lines, &starts, 0, end).unwrap(),
            format!(
                "Wren\r\nFiles:\r\nFile\tWhat it is now\r\nsrc/validate.ts\t{long}\r\na\t−2\r\nDone."
            )
        );
        // From the middle of a row's second line to the next row: both rows, whole.
        let second = lines
            .iter()
            .position(|line| {
                matches!(
                    line.group,
                    Group::Table {
                        row: 1,
                        first: false,
                        ..
                    }
                )
            })
            .unwrap();
        let last = lines
            .iter()
            .position(|line| matches!(line.group, Group::Table { row: 2, .. }))
            .unwrap();
        assert_eq!(
            selection_text(&lines, &starts, starts[second] + 3, starts[last] + 1).unwrap(),
            format!("src/validate.ts\t{long}\r\na\t−2")
        );
        // Part of a line of prose is that part.
        assert_eq!(
            selection_text(&lines, &starts, starts[1] + 2, starts[2] + 4).unwrap(),
            "les:\r\nFile\tWhat it is now"
        );
        // A selection that touches no table is left to the control, as it always was.
        assert_eq!(
            selection_text(&lines, &starts, starts[1], starts[1] + 5),
            None
        );
        assert_eq!(selection_text(&lines, &starts, 5, 5), None);
    }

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

    #[test]
    fn the_conversations_text_keeps_its_size_against_the_room_at_every_scale() {
        // Windows draws `twips` of a face as so many pixels of the screen it opened on.
        let drawn = |tenths: i32, room: i32, screen: i32| {
            f64::from(twips_at(tenths, room, screen)) * f64::from(screen) / 1440.
        };
        for screen in [96, 144, 168, 192] {
            // The room may be larger than the screen's own scale, by his Windows text size.
            for percent in [100, 125, 150, 225] {
                let room = screen * percent / 100;
                for tenths in [115, 125, 135, 155, 240] {
                    let wanted = f64::from(tenths) / 10. * f64::from(room) / 96.;
                    let off = drawn(tenths, room, screen) - wanted;
                    assert!(off.abs() <= 0.07, "{tenths} at {room} on {screen}: {off}");
                }
            }
        }
        // At the screen's own scale a size is what it is called: 15.5 px is 232 twips and a half.
        assert_eq!([twips_at(155, 192, 192), twips_at(240, 96, 96)], [233, 360]);
    }

    #[test]
    fn a_box_behind_a_word_of_code_reaches_into_the_spaces_beside_it() {
        let mut line = Line {
            text: "in `src/times.ts`, 🌿 a".replace('`', ""),
            ..Line::default()
        };
        assert_eq!(around(&line, &(3..15)), [true, false]);
        assert_eq!(around(&line, &(0..2)), [false, true]);
        // Counted as Windows counts, a leaf is two.
        assert_eq!(around(&line, &(17..19)), [true, true]);
        assert_eq!(around(&line, &(20..21)), [true, false]);
        line.text.clear();
        assert_eq!(around(&line, &(0..0)), [false, false]);
    }
}
