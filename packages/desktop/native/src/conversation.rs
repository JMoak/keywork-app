//! The open job's lines: its head, pickers, conversation, request, question, changes and log.

use crate::model::{Fields, PICKERS};
use std::fmt::Write;
use std::time::{Duration, Instant};

pub const MAX_DRAFT: usize = 8000;

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Role {
    User,
    Assistant,
    Status,
    Failure,
    Notice,
    /// What the creature is at now, what it did, and what did not work.
    Doing,
    Did,
    Slip,
    /// Words of his that the engine holds: they are not said yet, and stand under all that is.
    Waiting,
}
impl Role {
    fn read(word: &str) -> Option<Self> {
        Some(match word {
            "user" => Self::User,
            "waiting" => Self::Waiting,
            "assistant" => Self::Assistant,
            "status" => Self::Status,
            "failure" => Self::Failure,
            "notice" => Self::Notice,
            "doing" => Self::Doing,
            "did" => Self::Did,
            "slip" => Self::Slip,
            _ => return None,
        })
    }
    /// A plain line of work rather than something said.
    pub fn deed(self) -> bool {
        matches!(self, Self::Doing | Self::Did | Self::Slip)
    }
    /// Words of his, said or still held by the engine.
    pub fn his(self) -> bool {
        matches!(self, Self::User | Self::Waiting)
    }
}

/// How his words reach a job that is at work: into the work now, as Enter does in the agent
/// programs' own windows, or kept until it is done with what it is at.
#[derive(Debug, Default, PartialEq, Eq, Clone, Copy)]
pub enum Way {
    Now,
    /// What sending always was: a job at rest starts on his words, one at work keeps them.
    #[default]
    Later,
}
impl Way {
    /// The line the reader is given his words on. `talk-send` is what it always was.
    pub const fn verb(self) -> &'static str {
        match self {
            Self::Now => "talk-now",
            Self::Later => "talk-send",
        }
    }
    pub const fn other(self) -> Self {
        match self {
            Self::Now => Self::Later,
            Self::Later => Self::Now,
        }
    }
    /// What stands beside his name on words the engine has taken and the conversation has not
    /// told of yet. The reader says the same of them once it tells of them.
    pub const fn held(self) -> &'static str {
        match self {
            Self::Now => "goes into the work now",
            Self::Later => "waits until this is done",
        }
    }
}

/// The tone of a few words after a line's own: quiet, added or removed.
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Tone {
    Quiet,
    Added,
    Removed,
}
pub type Tail = Vec<(Tone, String)>;

/// A line's tail, and the place of its step in the log where it says one: a last span that
/// begins with `s` and is a number, which is not shown.
fn tail(field: &str) -> Option<(Tail, Option<u32>)> {
    if field.is_empty() {
        return Some((Vec::new(), None));
    }
    let (shown, step) = match field.rsplit_once('\u{1e}') {
        Some((before, last)) if last.starts_with('s') => (before, Some(last)),
        None if field.starts_with('s') => ("", Some(field)),
        _ => (field, None),
    };
    let step = match step {
        Some(span) => Some(span[1..].parse::<u32>().ok().filter(|&n| n < 100_000)?),
        None => None,
    };
    if shown.is_empty() {
        return Some((Vec::new(), step));
    }
    let spans = shown
        .split('\u{1e}')
        .map(|span| {
            let mut chars = span.chars();
            let tone = match chars.next()? {
                'q' => Tone::Quiet,
                'a' => Tone::Added,
                'c' => Tone::Removed,
                _ => return None,
            };
            let words = chars.as_str();
            (!words.is_empty() && !words.chars().any(char::is_control))
                .then(|| (tone, words.to_owned()))
        })
        .collect::<Option<Tail>>()?;
    (spans.len() <= 8 && field.len() <= 2000).then_some((spans, step))
}

#[derive(Debug, PartialEq, Clone)]
pub struct ChatLine {
    pub role: Role,
    pub text: String,
    pub tail: Tail,
    /// Where the log keeps the step this line of work stands for; on words that wait, the
    /// number the reader takes them back by.
    pub step: Option<u32>,
    /// The pictures that went with words of his, in their order.
    pub pictures: Vec<Picture>,
}
/// One picture of a message: where its file is, or nowhere yet, and its size in its own pixels
/// (0 by 0 where the file does not say).
#[derive(Debug, PartialEq, Eq, Clone, Default)]
pub struct Picture {
    pub file: String,
    pub size: [u32; 2],
}
/// The most pictures one message takes.
pub const MOST_PICTURES: usize = 8;

#[derive(Debug, Default, PartialEq, Clone)]
pub struct Transcript {
    pub name: String,
    pub lines: Vec<ChatLine>,
}

impl Transcript {
    fn parse(fields: &mut Fields<'_>) -> Option<Self> {
        let name = fields.name(120)?;
        let mut remaining = 40000usize;
        let lines = (0..fields.count(512)?)
            .map(|_| {
                let role = Role::read(fields.take()?)?;
                let (tail, step) = tail(fields.take()?)?;
                let value = fields.take()?;
                if value.chars().any(|c| c.is_control() && c != '\u{1f}') {
                    return None;
                }
                remaining = remaining.checked_sub(value.encode_utf16().count())?;
                Some(ChatLine {
                    role,
                    text: value.replace('\u{1f}', "\r\n"),
                    tail,
                    step,
                    pictures: Vec::new(),
                })
            })
            .collect::<Option<Vec<_>>>()?;
        // What waits stands under all that was said and done, and nothing comes after it.
        let held = lines.iter().position(|line| line.role == Role::Waiting);
        if let Some(from) = held
            && lines[from..].iter().any(|line| line.role != Role::Waiting)
        {
            return None;
        }
        // Only a line of work has a place in the log, and only words that wait a number.
        if lines
            .iter()
            .any(|line| line.step.is_some() && !(line.role.deed() || line.role == Role::Waiting))
        {
            return None;
        }
        let mut body = Self { name, lines };
        // After the lines, where pictures went with any of his words: how many lines have
        // them, and for each its place, how many, and each picture's file and size.
        if fields.more() {
            let mut last = None;
            for _ in 0..fields.count(body.lines.len()).filter(|&m| m > 0)? {
                let at = fields.count(body.lines.len().checked_sub(1)?)?;
                // In the lines' own order, each once, and only words of his.
                if last.is_some_and(|last| at <= last) || !body.lines[at].role.his() {
                    return None;
                }
                last = Some(at);
                let count = fields.count(MOST_PICTURES).filter(|&n| n > 0)?;
                body.lines[at].pictures = (0..count)
                    .map(|_| {
                        let file = fields.words(1000)?;
                        let size = [fields.count(100_000)? as u32, fields.count(100_000)? as u32];
                        Some(Picture { file, size })
                    })
                    .collect::<Option<Vec<_>>>()?;
            }
        }
        Some(body)
    }

    pub fn ending(&self) -> Option<&str> {
        let line = self.lines.get(self.said().checked_sub(1)?)?;
        matches!(line.role, Role::Status | Role::Failure).then_some(line.text.as_str())
    }
    /// How many of its lines are said and done: all but the words that wait at its foot.
    pub fn said(&self) -> usize {
        self.lines
            .iter()
            .rposition(|line| line.role != Role::Waiting)
            .map_or(0, |at| at + 1)
    }
    /// The words of his that wait and can be taken back, each with its number, in their order.
    pub fn waiting(&self) -> impl DoubleEndedIterator<Item = (u32, &ChatLine)> {
        self.lines
            .iter()
            .filter(|line| line.role == Role::Waiting)
            .filter_map(|line| Some((line.step?, line)))
    }
}

/// The open job's head.
#[derive(Debug, Default, PartialEq, Clone)]
pub struct Head {
    pub key: String,
    pub title: String,
    pub project: String,
    pub branch: String,
    pub running: bool,
    pub agent: String,
    pub model: String,
    pub creature: String,
    pub short: String,
    /// An agent program works the job, and takes words into its work itself. Where the engine
    /// works it, or the reader does not say, words sent while it works only ever wait.
    pub program: bool,
    /// The job has a folder of its own that he can open from its head.
    pub folder: bool,
}

/// The list behind the project's name in the open job's head: it is told as a picker's rows are,
/// and stands after the message's own pickers.
pub const PLACE: usize = PICKERS.len();
/// The list of the files an `@` in his words may name, and the short one behind the plus beside
/// the arrow: each is shown as a picker's list is, and is none of the message's pickers.
pub const AT: usize = PICKERS.len() + 1;
pub const ADD_MENU: usize = PICKERS.len() + 2;

/// One thing an `@` may name: its own name, the folder it lies in from the job's own folder
/// (with forward slashes; nothing for the job's own folder), and whether it is a folder itself.
#[derive(Debug, Default, PartialEq, Clone)]
pub struct AtRow {
    pub name: String,
    pub folder: String,
    pub dir: bool,
}

/// What matches what he has typed after an `@`: the rows he may take, what the list says with
/// none to take, and what its last line says when there are more files than were gathered.
#[derive(Debug, Default, PartialEq, Clone)]
pub struct AtRows {
    pub rows: Vec<AtRow>,
    pub empty: String,
    pub more: String,
}

/// One thing the reader settled for the window to start outside itself.
#[derive(Debug, PartialEq, Clone)]
pub enum Leave {
    /// A file or a folder in his editor: the editor's own program, what to open in it, and the
    /// line where one is known (else 0).
    Editor {
        exe: String,
        path: String,
        line: u32,
    },
    /// A folder in Explorer.
    Folder(String),
    /// A file shown selected in its folder.
    Select(String),
    /// A web address for his browser.
    Link(String),
}

/// What to start, and what to tell him once it started, or did not.
#[derive(Debug, PartialEq, Clone)]
pub struct Out {
    pub leave: Leave,
    pub done: String,
    pub failed: String,
}

/// One picker under the message box: which it is (its place in `PICKERS`) and what it says.
#[derive(Debug, Default, PartialEq, Clone)]
pub struct Control {
    pub picker: usize,
    pub words: String,
    pub quiet: String,
    pub free: bool,
}

#[derive(Debug, Default, PartialEq, Clone)]
pub struct Choice {
    pub group: String,
    pub id: u32,
    pub name: String,
    pub note: String,
    /// A quiet word beside the name.
    pub tag: String,
    pub chosen: bool,
    /// It only tells him something, such as a program that is not signed in: no press takes it.
    pub tells: bool,
}

#[derive(Debug, Default, PartialEq, Clone)]
pub struct Choices {
    pub picker: usize,
    pub empty: String,
    pub rows: Vec<Choice>,
}

/// A creature's question, one card at a time.
#[derive(Debug, Default, PartialEq, Clone)]
pub struct Question {
    pub place: String,
    pub header: String,
    pub text: String,
    pub several: bool,
    pub own: bool,
    pub choices: Vec<(String, String)>,
}

#[derive(Debug, Default, PartialEq, Clone)]
pub struct Change {
    pub path: String,
    pub added: u32,
    pub deleted: u32,
    pub note: String,
}

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum LineKind {
    Same,
    Added,
    Removed,
    Gap,
    Words,
}

/// One line of a file's changed hunks.
#[derive(Debug, PartialEq, Clone)]
pub struct Hunk {
    pub kind: LineKind,
    pub old: u32,
    pub new: u32,
    pub text: String,
}

/// One row of the log.
#[derive(Debug, PartialEq, Clone)]
pub struct Step {
    pub role: Role,
    pub title: String,
    pub note: String,
}

/// The most choices a request may come with.
pub const MOST_OFFERS: usize = 6;

/// One of the choices the program that asks offers, in its words, and the key that takes it.
#[derive(Debug, Default, PartialEq, Clone)]
pub struct Offer {
    pub key: char,
    pub label: String,
    pub note: String,
}

/// A request: the whole of it, what is asked and what it is about, and the choices offered.
#[derive(Debug, Default, PartialEq, Clone)]
pub struct Asked {
    pub sheet: String,
    pub verb: String,
    /// The command, the file or the address, whole and in its own lines.
    pub subject: String,
    /// How many lines the sheet has beyond that: a file's old and new text, what else it carries.
    pub more: u32,
    pub offers: Vec<Offer>,
    /// Why the program asks, where it says.
    pub reason: String,
}

pub enum Event {
    Home(u64),
    Job(u64, Head),
    Controls(u64, Vec<Control>),
    Choices(u64, Choices),
    Chat(u64, bool, Transcript),
    /// The words after the running line at the conversation's foot.
    Doing(u64, Tail),
    Replied(u64),
    Sent(u64, u64, bool, String),
    /// What became of words he asked to have taken back: their number, whether they were, and
    /// why not where they were not; then how many pictures went with them, and the files of
    /// those that are at hand.
    Back(u64, u32, bool, String, usize, Vec<String>),
    /// A note under the conversation, and whether it offers Try again.
    Notice(u64, String, bool),
    /// A request, or None once it is answered.
    Ask(u64, u64, Option<Asked>),
    Question(u64, u64, Option<Question>),
    /// The files, and whether they are what a request asks for, not on the disk yet.
    Changes(u64, u64, [u32; 2], Vec<Change>, bool),
    Change(u64, u64, usize, Vec<Hunk>),
    Run(u64, usize, Step),
    Output(u64, usize, String),
    /// Something of the open job leaves the window.
    Out(u64, Out),
    /// The words in backticks in the open job's replies that are files or folders of the job's
    /// own folder, as the reader found them there: each is a press.
    Names(u64, Vec<String>),
    /// Whether an `@` in his words names a file where he writes now.
    At(u64, bool),
    AtRows(u64, AtRows),
}

impl Event {
    pub fn parse(kind: &str, f: &mut Fields<'_>) -> Option<Self> {
        let turn: u64 = f.number()?;
        // Before the first job the pickers, the home page and its notes stand under turn 0, and
        // so does what an `@` names in the project chosen for the first one.
        let at_home = matches!(
            kind,
            "controls" | "home" | "notice" | "choices" | "at" | "at-rows"
        );
        if turn == 0 && !at_home {
            return None;
        }
        Some(match kind {
            "home" => Self::Home(turn),
            "job" => Self::Job(
                turn,
                Head {
                    key: f.key()?,
                    title: f.name(400)?,
                    project: f.name(120)?,
                    branch: f.words(120)?,
                    running: f.flag()?,
                    agent: f.words(60)?,
                    model: f.words(120)?,
                    creature: f.key()?,
                    short: f.name(130)?,
                    // Last, and only where the reader says it: whether a program works it, and
                    // then whether it has a folder he can open.
                    program: f.more() && f.flag()?,
                    folder: f.more() && f.flag()?,
                },
            ),
            "controls" => {
                let mut seen = [false; PICKERS.len()];
                let controls = (0..f.count(PICKERS.len())?)
                    .map(|_| {
                        let picker = picker(f.take()?)?;
                        (!std::mem::replace(&mut seen[picker], true)).then_some(())?;
                        Some(Control {
                            picker,
                            words: f.name(120)?,
                            quiet: f.words(120)?,
                            free: f.flag()?,
                        })
                    })
                    .collect::<Option<_>>()?;
                Self::Controls(turn, controls)
            }
            "choices" => {
                let picker = match f.take()? {
                    "place" => PLACE,
                    word => picker(word)?,
                };
                let empty = f.words(120)?;
                let rows = (0..f.count(500)?)
                    .map(|_| {
                        let mut choice = Choice {
                            group: f.words(120)?,
                            id: f.number()?,
                            name: f.name(200)?,
                            note: f.words(200)?,
                            tag: f.words(40)?,
                            ..Choice::default()
                        };
                        match f.take()? {
                            "0" => {}
                            "1" => choice.chosen = true,
                            "2" => choice.tells = true,
                            _ => return None,
                        }
                        Some(choice)
                    })
                    .collect::<Option<Vec<_>>>()?;
                (rows.is_empty() != empty.is_empty()).then_some(())?;
                Self::Choices(
                    turn,
                    Choices {
                        picker,
                        empty,
                        rows,
                    },
                )
            }
            "chat" => Self::Chat(turn, f.flag()?, Transcript::parse(f)?),
            "doing" => Self::Doing(turn, tail(f.take()?)?.0),
            "replied" => Self::Replied(turn),
            "sent" => Self::Sent(turn, f.positive()?, f.flag()?, f.text(2048)?),
            "back" => {
                let number = f.number().filter(|&n| n > 0 && n < 100_000)?;
                let (taken, why) = (f.flag()?, f.words(400)?);
                let had = f.count(MOST_PICTURES)?;
                let mut files = Vec::new();
                while f.more() {
                    files.push(f.name(1000)?);
                }
                // Words taken back need no reason, and words that were not have one; and no
                // more files are named than pictures went with them.
                if taken != why.is_empty() || files.len() > had {
                    return None;
                }
                Self::Back(turn, number, taken, why, had, files)
            }
            "notice" => {
                let text = f.text(2048)?;
                let retry = f.more();
                if retry && f.take()? != "retry" {
                    return None;
                }
                Self::Notice(turn, text, retry)
            }
            "ask" => {
                let serial = f.positive()?;
                let sheet = f.text(12000)?;
                // An answered request says only that it is gone.
                let asked = if sheet.is_empty() {
                    None
                } else {
                    Some(Asked {
                        sheet,
                        verb: f.name(64)?,
                        subject: f.text(12000).filter(|subject| !subject.trim().is_empty())?,
                        more: f.number()?,
                        offers: offers(f)?,
                        reason: if f.more() {
                            f.words(400)?
                        } else {
                            String::new()
                        },
                    })
                };
                Self::Ask(turn, serial, asked)
            }
            "question" => {
                let serial = f.positive()?;
                if !f.more() {
                    return Some(Self::Question(turn, serial, None));
                }
                let question = Question {
                    place: f.words(24)?,
                    header: f.words(120)?,
                    text: f.name(600)?,
                    several: f.flag()?,
                    own: f.flag()?,
                    choices: (0..f.count(12)?)
                        .map(|_| Some((f.name(200)?, f.words(300)?)))
                        .collect::<Option<_>>()?,
                };
                // It must be possible to answer it.
                (question.own || !question.choices.is_empty()).then_some(())?;
                Self::Question(turn, serial, Some(question))
            }
            "changes" => {
                let revision = f.number()?;
                let counts = [f.number()?, f.number()?];
                let files = (0..f.count(400)?)
                    .map(|_| {
                        Some(Change {
                            path: f.name(1000)?,
                            added: f.number()?,
                            deleted: f.number()?,
                            note: f.words(60)?,
                        })
                    })
                    .collect::<Option<_>>()?;
                Self::Changes(turn, revision, counts, files, f.more() && f.flag()?)
            }
            "change" => {
                let (revision, index) = (f.number()?, f.count(399)?);
                let rows = (0..f.count(6100)?)
                    .map(|_| {
                        Some(Hunk {
                            kind: match f.take()? {
                                " " => LineKind::Same,
                                "+" => LineKind::Added,
                                "-" => LineKind::Removed,
                                "@" => LineKind::Gap,
                                "!" => LineKind::Words,
                                _ => return None,
                            },
                            old: f.number()?,
                            new: f.number()?,
                            text: f.words(2000)?,
                        })
                    })
                    .collect::<Option<_>>()?;
                Self::Change(turn, revision, index, rows)
            }
            "run" => {
                let index = f.count(1999)?;
                let role = Role::read(f.take()?).filter(|role| role.deed())?;
                Self::Run(
                    turn,
                    index,
                    Step {
                        role,
                        title: f.name(300)?,
                        note: f.words(160)?,
                    },
                )
            }
            "run-output" => Self::Output(turn, f.count(1999)?, f.text(4_200_000)?),
            "at" => Self::At(turn, f.flag()?),
            "at-rows" => {
                let (empty, more) = (f.words(120)?, f.words(120)?);
                let rows = (0..f.count(16)?)
                    .map(|_| {
                        Some(AtRow {
                            name: f.name(400)?,
                            folder: f.words(400)?,
                            dir: f.flag()?,
                        })
                    })
                    .collect::<Option<Vec<_>>>()?;
                // It has rows to take, or says in a line why it has none; never both or neither.
                (rows.is_empty() != empty.is_empty()).then_some(())?;
                // Nothing in a name or a folder leads out of the job's own folder.
                let leaves = |path: &str| {
                    path.starts_with('/')
                        || path.contains([':', '\\'])
                        || path.split('/').any(|part| part == ".." || part == ".")
                };
                if rows
                    .iter()
                    .any(|row| row.name.contains('/') || leaves(&row.name) || leaves(&row.folder))
                {
                    return None;
                }
                Self::AtRows(turn, AtRows { rows, empty, more })
            }
            "names" => Self::Names(
                turn,
                (0..f.count(400)?)
                    .map(|_| f.name(300))
                    .collect::<Option<_>>()?,
            ),
            "out" => {
                let kind = f.take()?;
                let (exe, target) = (f.words(1000)?, f.name(2100)?);
                let line: u32 = f.number().filter(|line| *line < 10_000_000)?;
                // Only an editor has a program and a line of its own.
                let leave = match kind {
                    "editor" if !exe.is_empty() => Leave::Editor {
                        exe,
                        path: target,
                        line,
                    },
                    "folder" if exe.is_empty() && line == 0 => Leave::Folder(target),
                    "select" if exe.is_empty() && line == 0 => Leave::Select(target),
                    "link" if exe.is_empty() && line == 0 => Leave::Link(target),
                    _ => return None,
                };
                let out = Out {
                    leave,
                    done: f.name(400)?,
                    failed: f.name(400)?,
                };
                Self::Out(turn, out)
            }
            _ => return None,
        })
    }
}

fn picker(word: &str) -> Option<usize> {
    PICKERS.iter().position(|picker| *picker == word)
}

/// His words as one bounded argument of a command.
pub fn prompt(draft: &str) -> Option<String> {
    if draft.trim().is_empty() || draft.encode_utf16().count() > MAX_DRAFT {
        return None;
    }
    hex(draft)
}

/// Text as hexadecimal digits, for a command that ends at a space or a new line.
pub fn hex(text: &str) -> Option<String> {
    if text.contains('\0') {
        return None;
    }
    let text = text.replace("\r\n", "\n");
    let mut hex = String::with_capacity(text.len() * 2);
    for byte in text.bytes() {
        write!(&mut hex, "{byte:02x}").ok()?;
    }
    Some(hex)
}

/// A request's choices: one at least, each with a key of its own.
fn offers(f: &mut Fields) -> Option<Vec<Offer>> {
    let mut taken = Vec::new();
    let offers = (0..f.count(MOST_OFFERS)?)
        .map(|_| {
            let mut keys = f.take()?.chars();
            let key = keys.next().filter(char::is_ascii_lowercase)?;
            (keys.next().is_none() && !taken.contains(&key)).then(|| taken.push(key))?;
            // Each in the program's own words, whole: the card wraps what is long.
            Some(Offer {
                key,
                label: f.name(600)?,
                note: f.words(600)?,
            })
        })
        .collect::<Option<Vec<_>>>()?;
    (!offers.is_empty()).then_some(offers)
}

/// The pause before a request can be answered, so a press or a key meant for something else never
/// is an answer. Keys in a hurry make it longer.
pub struct Quiet {
    until: Instant,
    early: u32,
}

impl Quiet {
    pub fn new(now: Instant) -> Self {
        Self {
            until: now + Duration::from_millis(600),
            early: 0,
        }
    }
    pub fn ready(&self, now: Instant) -> bool {
        now >= self.until
    }
    pub fn key(&mut self, now: Instant) {
        if !self.ready(now) {
            self.early += 1;
            self.until = now + Duration::from_millis(if self.early >= 3 { 2000 } else { 600 });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Reply, read_reply};

    fn event(line: &str) -> Option<Event> {
        match read_reply(&mut line.as_bytes(), 9) {
            Some(Reply::Talk(event)) => Some(event),
            Some(Reply::Malformed(_)) => None,
            _ => panic!("not a conversation's line: {line}"),
        }
    }

    #[test]
    fn multiline_input_is_one_bounded_command() {
        assert_eq!(prompt("a\r\n🌿").as_deref(), Some("610af09f8cbf"));
        assert!(prompt("\t  ").is_none());
        assert!(prompt("a\0b").is_none());
        assert!(prompt(&"🌿".repeat(4001)).is_none());
    }
    #[test]
    fn review_needs_quiet_after_a_burst() {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mut quiet = Quiet::new(start);
        assert!(!quiet.ready(at(599)));
        assert!(quiet.ready(at(600)));
        for ms in [100, 200, 300] {
            quiet.key(at(ms));
        }
        assert!(!quiet.ready(at(2299)));
        assert!(quiet.ready(at(2300)));
    }
    #[test]
    fn rejects_malformed_or_ambiguous_conversation_frames() {
        for bad in [
            "sent\t3\t1\t2\tinvalid\n".to_string(),
            "ask\t3\t0\tbad\n".into(),
            "chat\t0\t1\tPip\t0\n".into(),
            "chat\t1\t1\tPip\t1\tYou\t\tbad\n".into(),
            "chat\t1\t1\tPip\t2\tuser\t\tmissing\n".into(),
            "chat\t1\t1\tPip\t1\tuser\t\tx\tassistant\t\tforged\n".into(),
            "chat\t1\t1\tPip\t1\tassistant\t\t\u{1e}bad\n".into(),
            // A tail with a tone the window does not know, or with none.
            "chat\t1\t1\tPip\t1\tdid\tzred\tRead\n".into(),
            "chat\t1\t1\tPip\t1\tdid\tq\tRead\n".into(),
            "chat\t1\t1\tPip\t513\n".into(),
            format!(
                "chat\t1\t1\tPip\t2\tassistant\t\t{}\tuser\t\tx\n",
                "🌿".repeat(20000)
            ),
            // A request with half its parts, or an answered one that still says something.
            "ask\t1\t3\tasks to read a.md\tasks to read\ta.md\n".into(),
            "ask\t1\t3\t\tasks to read\ta.md\t1\n".into(),
            "notice\t1\twords\tagain\n".into(),
            "job\t0\tkey\n".into(),
            "doing\t1\tq8 s\textra\n".into(),
        ] {
            assert!(event(&bad).is_none(), "{bad}");
        }
        let Some(Event::Chat(2, true, body)) = event(
            "chat\t2\t1\tPip\t2\tassistant\tqClaude Opus\tone\u{1f}two\tdid\ta+18\u{1e}c−4\tEdited a.ts\n",
        ) else {
            panic!()
        };
        assert_eq!(body.name, "Pip");
        assert_eq!(body.lines[0].role, Role::Assistant);
        assert_eq!(body.lines[0].text, "one\r\ntwo");
        assert_eq!(body.lines[0].tail, [(Tone::Quiet, "Claude Opus".into())]);
        assert_eq!(
            body.lines[1].tail,
            [(Tone::Added, "+18".into()), (Tone::Removed, "−4".into())]
        );
        assert!(body.lines[1].role.deed() && !body.lines[0].role.deed());
    }

    #[test]
    fn the_pictures_of_his_messages_follow_the_lines_and_are_read_strictly() {
        // The reader's own example: his message with two pictures, the second not at hand.
        let file = r"C:\Users\keeper\AppData\Roaming\stead\native-pictures\6eb2\937e.png";
        let said = "chat\t7\t1\tWren\t2\tuser\tq2 pictures\tWhy is this crooked?\tassistant\tqClaude Opus 5.6\tIt leans.";
        let Some(Event::Chat(7, true, body)) =
            event(&format!("{said}\t1\t0\t2\t{file}\t1280\t720\t\t0\t0\n"))
        else {
            panic!()
        };
        assert_eq!(
            body.lines[0].pictures,
            [
                Picture {
                    file: file.to_owned(),
                    size: [1280, 720]
                },
                Picture {
                    file: String::new(),
                    size: [0, 0]
                },
            ]
        );
        assert!(body.lines[1].pictures.is_empty());
        // Without the tail the line is what it always was.
        let Some(Event::Chat(_, _, plain)) = event(&format!("{said}\n")) else {
            panic!()
        };
        assert!(plain.lines.iter().all(|line| line.pictures.is_empty()));
        for bad in [
            // None where one is said, a place that is no line of his, the same line twice.
            "\t0",
            "\t1\t1\t1\ta.png\t1\t1",
            "\t1\t2\t1\ta.png\t1\t1",
            "\t2\t0\t1\ta.png\t1\t1\t0\t1\tb.png\t1\t1",
            // No picture, or more than eight; fields that do not come out even.
            "\t1\t0\t0",
            "\t1\t0\t9\ta\t1\t1\ta\t1\t1\ta\t1\t1\ta\t1\t1\ta\t1\t1\ta\t1\t1\ta\t1\t1\ta\t1\t1\ta\t1\t1",
            "\t1\t0\t1\ta.png\t1",
            "\t1\t0\t1\ta.png\t1\t1\textra",
            "\t1\t0\t1\ta.png\twide\t1",
        ] {
            assert!(event(&format!("{said}{bad}\n")).is_none(), "{bad}");
        }
    }

    #[test]
    fn words_the_engine_holds_come_under_all_that_is_said_each_with_the_number_it_is_taken_back_by()
    {
        let said = "chat\t7\t1\tWren\t5\tuser\t\tRebuild the form\tdoing\tq8 s\tRunning bun test";
        let held = "waiting\tqgoes into the work now\tUse tabs\twaiting\tqwaits until this is done\u{1e}s3\tSort the list\twaiting\tqwaits until this is done\u{1e}q1 picture\u{1e}s12\t";
        let file = r"C:\Users\keeper\AppData\Roaming\stead\native-pictures\6eb2\937e.png";
        let Some(Event::Chat(7, true, body)) =
            event(&format!("{said}\t{held}\t1\t4\t1\t{file}\t640\t360\n"))
        else {
            panic!()
        };
        let roles: Vec<Role> = body.lines.iter().map(|line| line.role).collect();
        assert_eq!(
            roles,
            [
                Role::User,
                Role::Doing,
                Role::Waiting,
                Role::Waiting,
                Role::Waiting
            ]
        );
        // What is said and done ends at the running line: its seconds count on there.
        assert_eq!(body.said(), 2);
        assert_eq!(body.ending(), None);
        // Words on their way into the work have no number, and nothing takes them back.
        assert_eq!(body.lines[2].step, None);
        let numbered: Vec<(u32, &str)> = body
            .waiting()
            .map(|(number, line)| (number, line.text.as_str()))
            .collect();
        assert_eq!(numbered, [(3, "Sort the list"), (12, "")]);
        // Their pictures come as a said message's do, and their words beside his name.
        assert_eq!(body.lines[4].pictures.len(), 1);
        assert_eq!(body.lines[4].pictures[0].size, [640, 360]);
        assert_eq!(
            body.lines[3].tail,
            [(Tone::Quiet, "waits until this is done".into())]
        );
        assert!(Role::Waiting.his() && Role::User.his() && !Role::Assistant.his());
        assert!(!Role::Waiting.deed());
        // The work ended under them: that is the conversation's ending all the same.
        let Some(Event::Chat(_, _, ended)) = event(
            "chat\t7\t1\tWren\t2\tstatus\t\tYou stopped the work.\twaiting\tqwaits until this is done\u{1e}s1\tSort the list\n",
        ) else {
            panic!()
        };
        assert_eq!(ended.ending(), Some("You stopped the work."));
        assert_eq!(Transcript::default().said(), 0);
        for bad in [
            // Something said or done after words that wait.
            "chat\t1\t1\tPip\t2\twaiting\tqwaits until this is done\u{1e}s1\tSort\tuser\t\tThanks\n",
            "chat\t1\t1\tPip\t2\twaiting\t\tSort\tdoing\tq2 s\tWorking\n",
            // A number that is none, and one on a line that is neither work nor waiting.
            "chat\t1\t1\tPip\t1\twaiting\tsx\tSort\n",
            "chat\t1\t1\tPip\t1\tuser\ts3\tSort\n",
            "chat\t1\t1\tPip\t1\tassistant\tqOpus\u{1e}s3\tSorted\n",
            // Pictures on a line that is no words of his.
            "chat\t1\t1\tPip\t2\tdoing\tq2 s\tWorking\twaiting\t\tSort\t1\t0\t1\ta.png\t1\t1\n",
        ] {
            assert!(event(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn the_two_ways_have_a_line_each_and_what_was_taken_back_is_told_strictly() {
        // The line he always sent is the one that waits; the other is new.
        assert_eq!(
            [Way::Later.verb(), Way::Now.verb()],
            ["talk-send", "talk-now"]
        );
        assert_eq!(
            [Way::Later.other(), Way::Now.other()],
            [Way::Now, Way::Later]
        );
        assert_eq!(Way::default(), Way::Later);
        assert_eq!(
            [Way::Later.held(), Way::Now.held()],
            ["waits until this is done", "goes into the work now"]
        );
        // Taken back, with two pictures of which one is at hand.
        let Some(Event::Back(4, 3, true, why, 2, files)) =
            event("back\t4\t3\t1\t\t2\tC:\\kept\\a.png\n")
        else {
            panic!()
        };
        assert!(why.is_empty());
        assert_eq!(files, ["C:\\kept\\a.png"]);
        // Not taken back, and why.
        assert!(matches!(
            event("back\t4\t3\t0\tThat message was no longer waiting. Nothing was taken back.\t0\n"),
            Some(Event::Back(4, 3, false, why, 0, files)) if why.starts_with("That message") && files.is_empty()
        ));
        for bad in [
            // No number, or none the reader gives.
            "back\t4\t0\t1\t\t0\n",
            "back\t4\tthree\t1\t\t0\n",
            "back\t4\t100000\t1\t\t0\n",
            // Taken back with a reason, or not with none.
            "back\t4\t3\t1\tWhy\t0\n",
            "back\t4\t3\t0\t\t0\n",
            // More files than pictures, more pictures than a message takes, a file with no name.
            "back\t4\t3\t1\t\t0\ta.png\n",
            "back\t4\t3\t1\t\t9\n",
            "back\t4\t3\t1\t\t2\ta.png\t\n",
            // Half a line, and one of no turn.
            "back\t4\t3\t1\n",
            "back\t0\t3\t1\t\t0\n",
        ] {
            assert!(event(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn a_line_of_work_says_where_the_log_keeps_its_step_after_its_tail() {
        let step = |tail: &str| match event(&format!("chat\t1\t1\tPip\t1\tdid\t{tail}\tRan it\n")) {
            Some(Event::Chat(_, _, body)) => Some((body.lines[0].tail.clone(), body.lines[0].step)),
            _ => None,
        };
        // The place alone, and after a tail of one or two spans: it is not one of the tail's.
        assert_eq!(step("s18"), Some((Vec::new(), Some(18))));
        assert_eq!(
            step("q2 failed\u{1e}s18"),
            Some((vec![(Tone::Quiet, "2 failed".into())], Some(18)))
        );
        assert_eq!(
            step("a+4\u{1e}c−4\u{1e}s0").map(|(tail, step)| (tail.len(), step)),
            Some((2, Some(0)))
        );
        // No place: as it always was.
        assert_eq!(
            step("q12 passed"),
            Some((vec![(Tone::Quiet, "12 passed".into())], None))
        );
        assert_eq!(step(""), Some((Vec::new(), None)));
        // A place that is no number, or one before the end, makes the line no line.
        assert_eq!(step("sx"), None);
        assert_eq!(step("s"), None);
        assert_eq!(step("s3\u{1e}q12 passed"), None);
        assert_eq!(step("s123456"), None);
    }

    #[test]
    fn a_requests_choices_come_as_the_program_gave_them_or_not_at_all() {
        let ask = |choices: &str| {
            event(&format!(
                "ask\t1\t3\tsheet\tasks to run\tls\t0\t{choices}\n"
            ))
        };
        let Some(Event::Ask(1, 3, Some(asked))) =
            ask("3\tn\tNo, and say why\t\ta\tFor this session\tUntil it closes\ty\tYes\t")
        else {
            panic!()
        };
        let said: Vec<_> = (asked.offers.iter())
            .map(|offer| (offer.key, offer.label.as_str(), offer.note.as_str()))
            .collect();
        assert_eq!(
            said,
            [
                ('n', "No, and say why", ""),
                ('a', "For this session", "Until it closes"),
                ('y', "Yes", "")
            ]
        );
        let row = |key: char| format!("\t{key}\tWords\t");
        let rows = |keys: &str| {
            format!(
                "{}{}",
                keys.len(),
                keys.chars().map(row).collect::<String>()
            )
        };
        assert!(ask(&rows("abcdef")).is_some());
        // What is asked comes whole and in its own lines, with how many more its sheet holds.
        let Some(Event::Ask(1, 3, Some(asked))) =
            event("ask\t1\t3\tsheet\tasks to run\tone\u{1f}  two\t4\t1\ty\tYes\t\n")
        else {
            panic!()
        };
        assert_eq!((asked.subject.as_str(), asked.more), ("one\r\n  two", 4));
        assert!(event("ask\t1\t3\tsheet\tasks to run\t \t0\t1\ty\tYes\t\n").is_none());
        assert!(event("ask\t1\t3\tsheet\tasks to run\tls\tmany\t1\ty\tYes\t\n").is_none());
        // An answer's words come whole: the card wraps them, so nothing is shortened on the way.
        let long = "w".repeat(600);
        let Some(Event::Ask(1, 3, Some(asked))) = ask(&format!("1\ty\t{long}\t{long}")) else {
            panic!()
        };
        assert_eq!(asked.offers[0].label, long);
        assert_eq!(asked.offers[0].note, long);
        assert!(ask(&format!("1\ty\t{long}w\t")).is_none());
        for bad in [
            // Nothing to answer with, or more than the card holds.
            "0".to_owned(),
            rows("abcdefg"),
            // Two choices on one key, and keys no letter types.
            rows("yny"),
            rows("y1"),
            rows("Y"),
            // Fewer rows than it says, and a choice without words.
            "2\ty\tYes\t".to_owned(),
            "1\ty\t\t".to_owned(),
        ] {
            assert!(ask(&bad).is_none(), "{bad:?}");
        }
    }

    #[test]
    fn a_job_and_its_pickers_come_whole() {
        let (key, creature) = ("a".repeat(64), "c".repeat(64));
        let line = format!(
            "job\t4\t{key}\tShow the times\tgarden-site\tpip/times\t1\tClaude\tOpus 5.6\t{creature}\tPip\n"
        );
        let Some(Event::Job(4, head)) = event(&line) else {
            panic!()
        };
        assert!(head.running && head.branch == "pip/times" && head.short == "Pip");
        // A line that does not say whether an agent program works the job says that none does:
        // then nothing of his goes into its work.
        assert!(!head.program);
        let says = |flag: &str| event(&line.replace("\tPip\n", &format!("\tPip\t{flag}\n")));
        assert!(matches!(says("1"), Some(Event::Job(4, head)) if head.program));
        assert!(matches!(says("0"), Some(Event::Job(4, head)) if !head.program && head.running));
        // After that it may say whether the job has a folder he can open; one that does not
        // say has none.
        assert!(matches!(says("1"), Some(Event::Job(4, head)) if !head.folder));
        assert!(matches!(says("0\t1"), Some(Event::Job(4, head)) if head.folder && !head.program));
        assert!(matches!(says("1\t0"), Some(Event::Job(4, head)) if !head.folder && head.program));
        for bad in ["yes", "2", "", "1\t2", "1\t", "1\t1\t1"] {
            assert!(says(bad).is_none(), "{bad:?}");
        }
        assert!(event(&line.replace(&creature, "pip")).is_none());
        assert!(event(&line.replace("\t1\tClaude", "\tyes\tClaude")).is_none());
        let Some(Event::Controls(0, controls)) =
            event("controls\t0\t2\tproject\tgarden-site\t\t1\tagent\tClaude\tOpus 5.6\t1\n")
        else {
            panic!()
        };
        assert_eq!((controls[0].picker, controls[1].picker), (0, 2));
        for bad in [
            "controls\t1\t1\tcolour\tRed\t\t1\n",
            "controls\t1\t2\teffort\tHigh\t\t1\teffort\tLow\t\t1\n",
            "controls\t1\t1\teffort\t\t\t1\n",
        ] {
            assert!(event(bad).is_none());
        }
        let Some(Event::Choices(4, choices)) =
            event("choices\t4\tagent\t\t1\tClaude\t0\tOpus 5.6\tThe strongest\tdefault\t1\n")
        else {
            panic!()
        };
        assert!(choices.rows[0].chosen && choices.rows[0].group == "Claude");
        assert_eq!(choices.rows[0].tag, "default");
        assert!(matches!(
            event("choices\t4\tagent\tNothing matches.\t0\n"),
            Some(Event::Choices(4, choices)) if choices.rows.is_empty()
        ));
        assert!(event("choices\t4\tagent\t\t0\n").is_none());
        let row = |mark: &str| {
            event(&format!(
                "choices\t4\tagent\t\t1\tCodex\t0\tCodex\tIt is not signed in\t\t{mark}\n"
            ))
        };
        let Some(Event::Choices(4, choices)) = row("2") else {
            panic!()
        };
        assert!(choices.rows[0].tells && !choices.rows[0].chosen);
        assert!(row("0").is_some() && row("3").is_none() && row("").is_none());
        // The list behind the project's name comes as a picker's rows do, and is none of the
        // message's pickers: no control of theirs is ever it.
        let Some(Event::Choices(4, place)) = event(
            "choices\t4\tplace\t\t2\t\t0\tOpen folder\tIn Explorer\t\t0\t\t1\tOpen in Cursor\t\t\t0\n",
        ) else {
            panic!()
        };
        assert_eq!(place.picker, PLACE);
        assert_eq!(place.rows[1].name, "Open in Cursor");
        assert!(PLACE >= PICKERS.len());
        assert!(event("controls\t1\t1\tplace\tgarden-site\t\t1\n").is_none());
    }

    #[test]
    fn what_leaves_the_window_is_told_whole_or_not_at_all() {
        let said =
            "Opened src/a.ts at line 3 in Cursor.\tCursor did not start. Nothing was opened.";
        let out = |fields: &str| event(&format!("out\t4\t{fields}\t{said}\n"));
        let Some(Event::Out(4, editor)) =
            out("editor\tC:\\Programs\\cursor\\Cursor.exe\tC:\\work\\garden\\src\\a.ts\t3")
        else {
            panic!()
        };
        assert_eq!(
            editor.leave,
            Leave::Editor {
                exe: r"C:\Programs\cursor\Cursor.exe".into(),
                path: r"C:\work\garden\src\a.ts".into(),
                line: 3,
            }
        );
        assert_eq!(editor.done, "Opened src/a.ts at line 3 in Cursor.");
        assert_eq!(editor.failed, "Cursor did not start. Nothing was opened.");
        let leaves = |fields: &str| {
            out(fields).map(|event| match event {
                Event::Out(4, out) => out.leave,
                _ => panic!(),
            })
        };
        assert_eq!(
            leaves("folder\t\tC:\\work\\garden\t0"),
            Some(Leave::Folder(r"C:\work\garden".into()))
        );
        assert_eq!(
            leaves("select\t\tC:\\work\\garden\\a.ts\t0"),
            Some(Leave::Select(r"C:\work\garden\a.ts".into()))
        );
        assert_eq!(
            leaves("link\t\thttps://example.org/a%20b\t0"),
            Some(Leave::Link("https://example.org/a%20b".into()))
        );
        // Only an editor has a program and a line; nothing else is a kind; and each says what
        // to tell him both ways.
        for bad in [
            "editor\t\tC:\\work\\a.ts\t3",
            "folder\tC:\\x\\Cursor.exe\tC:\\work\t0",
            "folder\t\tC:\\work\t2",
            "link\t\thttps://example.org/\t1",
            "select\t\t\t0",
            "run\t\tC:\\work\\a.cmd\t0",
            "editor\tC:\\x\\Cursor.exe\tC:\\work\\a.ts\t-1",
            "editor\tC:\\x\\Cursor.exe\tC:\\work\\a.ts\t10000000",
        ] {
            assert!(out(bad).is_none(), "{bad}");
        }
        assert!(event("out\t4\tfolder\t\tC:\\work\t0\tOpened.\n").is_none());
        assert!(event("out\t4\tfolder\t\tC:\\work\t0\tOpened.\t\n").is_none());
        assert!(event("out\t4\tfolder\t\tC:\\work\t0\tOpened.\tNo.\tmore\n").is_none());
        // Before a job is open there is nothing of one to leave.
        assert!(event("out\t0\tfolder\t\tC:\\work\t0\tOpened.\tNo.\n").is_none());
    }

    #[test]
    fn what_an_at_may_name_comes_as_rows_inside_the_jobs_folder_or_as_a_line_that_says_why_none() {
        assert!(matches!(event("at\t0\t1\n"), Some(Event::At(0, true))));
        assert!(matches!(event("at\t7\t0\n"), Some(Event::At(7, false))));
        assert!(event("at\t7\t2\n").is_none() && event("at\t7\n").is_none());
        let Some(Event::AtRows(4, found)) = event(
            "at-rows\t4\t\tMore files than are listed here.\t2\tparts\tsrc\t1\tREADME.md\t\t0\n",
        ) else {
            panic!()
        };
        assert_eq!(
            found.rows,
            [
                AtRow {
                    name: "parts".into(),
                    folder: "src".into(),
                    dir: true
                },
                AtRow {
                    name: "README.md".into(),
                    folder: String::new(),
                    dir: false
                },
            ]
        );
        assert_eq!(found.more, "More files than are listed here.");
        // At home too, under the turn before any job.
        assert!(matches!(
            event("at-rows\t0\tNo file matches.\t\t0\n"),
            Some(Event::AtRows(0, found)) if found.rows.is_empty() && found.empty == "No file matches."
        ));
        for bad in [
            // Rows and a line that says there are none, or neither.
            "at-rows\t4\tNo file matches.\t\t1\ta.ts\t\t0\n",
            "at-rows\t4\t\t\t0\n",
            // More rows than it says, or fewer; a row cut short.
            "at-rows\t4\t\t\t1\ta.ts\t\t0\tb.ts\t\t0\n",
            "at-rows\t4\t\t\t2\ta.ts\t\t0\n",
            "at-rows\t4\t\t\t1\ta.ts\t\n",
            "at-rows\t4\t\t\t17\n",
            // A name that is a path, and paths that lead out of the job's folder.
            "at-rows\t4\t\t\t1\tsrc/a.ts\t\t0\n",
            "at-rows\t4\t\t\t1\ta.ts\t../beside\t0\n",
            "at-rows\t4\t\t\t1\ta.ts\tsrc/../..\t0\n",
            "at-rows\t4\t\t\t1\ta.ts\t/etc\t0\n",
            "at-rows\t4\t\t\t1\ta.ts\tC:/work\t0\n",
            "at-rows\t4\t\t\t1\ta.ts\tsrc\\parts\t0\n",
            "at-rows\t4\t\t\t1\t..\t\t1\n",
            "at-rows\t4\t\t\t1\t\t\t0\n",
        ] {
            assert!(event(bad).is_none(), "{bad:?}");
        }
    }

    #[test]
    fn the_names_that_are_files_come_counted_and_each_says_something() {
        let Some(Event::Names(4, names)) = event("names\t4\t2\tREADME.md\tsrc/my notes.md\n")
        else {
            panic!()
        };
        assert_eq!(names, ["README.md", "src/my notes.md"]);
        assert!(matches!(event("names\t4\t0\n"), Some(Event::Names(4, names)) if names.is_empty()));
        for bad in [
            "names\t4\t2\tREADME.md\n",
            "names\t4\t1\tREADME.md\tmore\n",
            "names\t4\t1\t \n",
            "names\t4\t401\n",
            "names\t0\t1\tREADME.md\n",
            "names\t4\n",
        ] {
            assert!(event(bad).is_none(), "{bad:?}");
        }
    }

    #[test]
    fn questions_changes_and_the_log_are_strict() {
        let Some(Event::Question(2, 1, Some(question))) = event(
            "question\t2\t1\t1 of 2\tHours\tWhich hours?\t0\t1\t2\t10 to 4\tAs on Saturday\tAll day\t\n",
        ) else {
            panic!()
        };
        assert_eq!(question.choices.len(), 2);
        assert!(question.own && !question.several);
        assert!(matches!(
            event("question\t2\t3\n"),
            Some(Event::Question(2, 3, None))
        ));
        // A question nobody could answer.
        assert!(event("question\t2\t1\t\tHours\tWhich?\t0\t0\t0\n").is_none());
        let Some(Event::Changes(2, 1, [26, 7], files, false)) =
            event("changes\t2\t1\t26\t7\t2\tsrc/a.tsx\t18\t4\t\tsrc/b.ts\t8\t3\tnew\n")
        else {
            panic!()
        };
        assert_eq!((files[1].added, files[1].note.as_str()), (8, "new"));
        assert!(event("changes\t2\t1\t26\t7\t2\tsrc/a.tsx\t18\t4\t\n").is_none());
        assert!(matches!(
            event("changes\t2\t1\t5\t0\t1\tteas.md\t5\t0\twaits for you\t1\n"),
            Some(Event::Changes(2, 1, [5, 0], _, true))
        ));
        let Some(Event::Change(2, 1, 0, rows)) =
            event("change\t2\t1\t0\t3\t \t41\t41\t  return (\t-\t44\t0\t  <p>\t@\t0\t0\t\n")
        else {
            panic!()
        };
        assert_eq!(rows[1].kind, LineKind::Removed);
        assert_eq!(
            (rows[0].text.as_str(), rows[2].kind),
            ("  return (", LineKind::Gap)
        );
        assert!(event("change\t2\t1\t0\t1\t~\t1\t1\tx\n").is_none());
        assert!(matches!(
            event("run\t2\t7\tdid\tRan bun test\t12 passed · 1.2 s\n"),
            Some(Event::Run(2, 7, step)) if step.role == Role::Did
        ));
        assert!(event("run\t2\t7\tuser\tRan bun test\t\n").is_none());
        assert!(matches!(
            event("run-output\t2\t7\tone\u{1f}two\n"),
            Some(Event::Output(2, 7, text)) if text == "one\r\ntwo"
        ));
    }
}
