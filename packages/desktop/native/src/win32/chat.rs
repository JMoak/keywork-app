//! The open job's conversation and the message box: what he writes and where it goes, and the
//! reader's answers to it. Home is the same box with no job under it.

use super::*;
use crate::conversation::{
    Asked, Event, Head, MAX_DRAFT, MOST_OFFERS, Quiet, Role, Tail, Transcript, Way, prompt,
};
use std::collections::HashMap;

mod review;

pub(super) const TRANSCRIPT: i32 = 116;
pub(super) const HISTORY: i32 = 117;
pub(super) const DRAFT: i32 = 119;
pub(super) const SEND: i32 = 120;
pub(super) const REVIEW: i32 = 121;
pub(super) const NOTE: i32 = 122;
pub(super) const CANCEL: i32 = 123;
/// The act of the key that stops the work; the pointer's way is Send while the box is empty.
pub(super) const STOP: i32 = 127;
pub(super) const REVIEW_TIMER: usize = 2;
/// One for each choice a request may offer.
pub(super) const ASK: i32 = 154;
pub(super) const LAST_ASK: i32 = ASK + MOST_OFFERS as i32 - 1;

const SHORTEN: &str = "Shorten the draft to 8,000 characters to send.";

/// What Enter and the send arrow do with his words while the open job works: they go into the
/// work now, as Enter does in Claude Code and in Codex. The press beside the arrow, and
/// Alt+Enter, do the other: there his words wait until the job is done with what it is at.
/// `Way::Later` here turns the two round, with their marks, their tips and their keys.
pub(super) const ENTER_WHILE_IT_WORKS: Way = Way::Now;

/// What a way's tip says before its key: what a press does with his words.
pub(super) const fn way_act(way: Way) -> &'static str {
    match way {
        Way::Now => "Send into the work now",
        Way::Later => "Send after this is done",
    }
}
/// Send's tip while the job works, and the tip of the press beside it.
pub(super) const fn send_tip_at_work() -> &'static str {
    match ENTER_WHILE_IT_WORKS {
        Way::Now => "Send into the work now  Enter or Ctrl+Enter",
        Way::Later => "Send after this is done  Enter or Ctrl+Enter",
    }
}
pub(super) const fn other_tip() -> &'static str {
    match ENTER_WHILE_IT_WORKS.other() {
        Way::Now => "Send into the work now  Alt+Enter",
        Way::Later => "Send after this is done  Alt+Enter",
    }
}

/// What the line by the message box says of words taken back: where they are now.
pub(super) const BACK_IN_THE_BOX: &str = "Taken back. It is in the message box again.";
const BACK_WITHOUT_PICTURES: &str =
    "Taken back. Its words are in the message box again. Add its pictures again.";
const BACK_AND_GONE: &str = "Taken back. It will not be sent.";
/// `restored`: the words went back into the message box, which was empty. `had` pictures went
/// with them, and `came` of those are attached again.
fn back_note(restored: bool, had: usize, came: usize) -> &'static str {
    match (restored, came < had) {
        (false, _) => BACK_AND_GONE,
        (true, true) => BACK_WITHOUT_PICTURES,
        (true, false) => BACK_IN_THE_BOX,
    }
}
/// The latest of his words that wait goes back into the message box when that is empty; every
/// other is taken back and gone.
fn goes_back_in(latest: bool, draft: &str, attached: usize) -> bool {
    latest && draft.trim().is_empty() && attached == 0
}
/// What the empty message box says while words of his wait: the key that takes the latest back
/// works from there, and only while the box is empty.
fn hint_while_waiting(hint: &str) -> String {
    format!("{hint}, or press Up to take back your last message")
}

#[derive(Default)]
pub(super) struct Chat {
    /// The last turn asked for, and the one the window stands in: a new job's is the reader's to
    /// begin, so until then the two differ.
    issued: u64,
    turn: u64,
    starting: Option<u64>,
    serial: u64,
    /// The open job; none at home.
    head: Option<Head>,
    /// The job that was open last.
    last: Option<String>,
    /// Unsent words, by job; home's under no key.
    drafts: HashMap<String, String>,
    pending: Option<String>,
    ready: bool,
    pub(super) body: Transcript,
    ask: Option<(u64, Asked)>,
    pub(super) question: Option<u64>,
    /// The pause a request stands before it can be answered.
    quiet: Option<Quiet>,
    /// The whole request shows where the conversation stood.
    reading: bool,
    /// Whether the reader was last told the message box holds words, for the creature to listen.
    drafting: bool,
    /// The message box held words when what now waits came, and has not been empty since: they
    /// were written as a message, so Enter sends them as one and never as an answer.
    stale: bool,
    /// Where the pointer went down in the conversation, until it comes up.
    down: Option<[i32; 2]>,
    /// The folder the reader keeps for pictures not sent yet; empty where none can be sent.
    pub(super) folder: String,
    /// A sample's own pictures, which it attaches one at a time for its stills.
    pub(super) sample_pictures: Vec<String>,
    /// How many drafts this window has saved, for their names.
    saved: u32,
    /// The pictures attached to each draft, by job; home's under no key. They are kept as his
    /// unsent words are.
    attached: pictures::Kept,
    /// What he sent while the creature worked, which the engine has taken: each with how many
    /// times he had spoken in the conversation by then, and the way he sent it. They stand at
    /// its foot until the conversation itself tells of them, as said or as waiting.
    waiting: Vec<(String, usize, Way)>,
    /// The way the message on its way was sent.
    way: Way,
    /// The words he asked to have taken back, until the reader says what became of them: their
    /// number, the words, and whether they were the latest that waited.
    taking: Option<(u32, String, bool)>,
    /// What the line by the message box says of where his last message went, and the way it
    /// went: it stands while that is so.
    told: Option<(String, Way)>,
    /// The line by the message box says what became of words he took back, until he writes
    /// on: what stood in the box when it said so.
    took_back: Option<String>,
    /// The link the pointer is on, whose tip says where it leads.
    hovered: Option<String>,
}
impl Chat {
    pub(super) fn turn(&self) -> u64 {
        self.turn
    }
    fn next_turn(&mut self) -> u64 {
        self.issued += 1;
        self.issued
    }
    /// A new reader counts turns from the start; his unsent words stay.
    pub(super) fn forget(&mut self) {
        *self = Self {
            drafts: std::mem::take(&mut self.drafts),
            ..Self::default()
        };
    }
    pub(super) fn open(&self) -> Option<&str> {
        self.head.as_ref().map(|head| head.key.as_str())
    }
    pub(super) fn creature(&self) -> Option<&str> {
        self.head.as_ref().map(|head| head.creature.as_str())
    }
    pub(super) fn agent(&self) -> Option<&str> {
        self.head.as_ref().map(|head| head.agent.as_str())
    }
    /// The open job's creature as a card names it: its short name, and its key for its coat.
    pub(super) fn who(&self) -> (String, String) {
        self.head
            .as_ref()
            .map(|head| (head.short.clone(), head.creature.clone()))
            .unwrap_or_default()
    }
    pub(super) fn asks(&self) -> bool {
        self.ask.is_some()
    }
    pub(super) fn ready(&self) -> bool {
        self.ready
    }
    pub(super) fn waits(&self) -> bool {
        self.pending.is_some()
    }
    /// Words he asked to have taken back are on their way back.
    pub(super) fn takes_back(&self) -> bool {
        self.taking.is_some()
    }
}

/// What waits on him in the open job that his own words answer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Waits {
    Nothing,
    /// A question that takes an answer in his own words.
    Question,
    /// A request with a choice that says no: his words go with it.
    Refusal,
}
/// `stale`: the words in the box were there before what waits came. They are a message, so
/// nothing that waits takes them by Enter.
fn waits_of(home: bool, question_takes_words: bool, request_has_a_no: bool, stale: bool) -> Waits {
    match (home || stale, question_takes_words, request_has_a_no) {
        (true, ..) => Waits::Nothing,
        (_, true, _) => Waits::Question,
        (_, _, true) => Waits::Refusal,
        _ => Waits::Nothing,
    }
}
/// Whether words stand in the box as a request or a question comes.
fn stale_when_it_comes(draft: &str) -> bool {
    !draft.trim().is_empty()
}
/// They stay a message until the box has been empty once.
fn stale_after_typing(stale: bool, draft: &str) -> bool {
    stale && !draft.trim().is_empty()
}
/// Where a message goes that was written before what waits came, in one sentence.
fn held_note(short: &str, waits: Waits) -> String {
    let what = if waits == Waits::Question {
        "question"
    } else {
        "request"
    };
    format!("Your message goes to {short} once the {what} is answered.")
}
/// What Enter or Send does from the message box.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Sent {
    /// The box is empty: nothing goes anywhere, whatever waits.
    Nothing,
    /// His words go to the job as a message.
    Message,
    /// His words answer the question that waits.
    Answer,
    /// His words go with a no to the request that waits.
    Refusal,
}
fn sent(words: bool, waits: Waits) -> Sent {
    match waits {
        _ if !words => Sent::Nothing,
        Waits::Question => Sent::Answer,
        Waits::Refusal => Sent::Refusal,
        Waits::Nothing => Sent::Message,
    }
}
/// What the empty message box says, and its name: what sending from it does at this moment.
fn reply_words(home: bool, short: &str, waits: Waits) -> [String; 2] {
    match waits {
        _ if home => [
            "What needs doing?".to_owned(),
            "What needs doing".to_owned(),
        ],
        Waits::Question => [
            format!("Answer {short} in your own words"),
            format!("Your answer to {short}"),
        ],
        Waits::Refusal => [
            format!("Say no, and tell {short} what to do instead"),
            format!("Say no to {short}, with what to do instead"),
        ],
        Waits::Nothing => [format!("Write to {short}"), format!("Message to {short}")],
    }
}

pub(super) fn add_controls(t: &mut Template) {
    t.drawn(TRANSCRIPT, "Request");
    // The figure stands beside the conversation and over nothing.
    t.drawn(FIGURE, "");
    t.add(HISTORY, EDIT, "", TAB | 0x0020_0844, true);
    t.press(REVIEW, "Request", true);
    for id in ASK..=LAST_ASK {
        t.press(id, "", true);
    }
    t.drawn(QUESTION, "");
    t.rows(ANSWERS, 0x10, false);
    t.press(REPLY, "Answer", true);
    t.add(NOTE, LABEL, "", 0x80, false);
    t.press(CANCEL, "Back", true);
    t.add(DRAFT, EDIT, "", TAB | 0x0020_1044, true);
    t.press(PICTURES, "Attached pictures", true);
    t.press(ADD, "Add pictures", true);
    t.press(LATER, way_act(ENTER_WHILE_IT_WORKS.other()), true);
    t.press(SEND, "Send", true);
}

#[link(name = "user32")]
unsafe extern "system" {
    fn ShowScrollBar(window: Handle, bar: i32, show: i32) -> i32;
    fn ClientToScreen(w: Handle, point: *mut i32) -> i32;
}

// Win32 reserves a full scroll track even for one line in a multiline edit.
// Restore it as soon as content needs scrolling, including after a resize.
pub(super) fn scroll_bar(w: Handle, id: i32) {
    if !matches!(id, HISTORY | DRAFT) || !town::shown(w, id) {
        return;
    }
    unsafe {
        let edit = GetDlgItem(w, id);
        let mut r = Rect::default();
        let needed = if id == DRAFT {
            SendMessageW(edit, 0xba, 0, 0) > room::MOST_LINES as isize
        } else {
            GetClientRect(edit, &mut r);
            transcript::content_height(edit) > r.bottom
        };
        if needed != (GetWindowLongW(edit, -16) & 0x0020_0000 != 0) {
            ShowScrollBar(edit, 1, i32::from(needed));
        }
    }
}

impl Window {
    pub(super) fn init_chat(&self) {
        self.send(DRAFT, 0x00c5, 65535, 0);
        self.send(HISTORY, 0x435, 0, 150000);
        paint::hint(self, SEARCH, "Find a job");
        paint::hint(self, DRAFT, "What needs doing?");
    }
    pub(super) fn note(&self, message: &str) {
        self.say_note(message, false);
    }
    /// A note that something failed, with Try again beside it.
    pub(super) fn failure(&self, message: &str) {
        self.say_note(message, true);
    }
    fn say_note(&self, message: &str, retry: bool) {
        if self.value(NOTE) == message && room::retrying() == retry {
            return;
        }
        self.text(NOTE, message);
        room::retry(self.0, retry);
        room::note(self.0, !message.is_empty());
    }
}

impl App {
    pub(super) fn open_key(&self) -> Option<&str> {
        self.chat.open()
    }
    pub(super) fn save_draft(&mut self) {
        let key = self.chat.open().unwrap_or_default().to_owned();
        let text = self.window.value(DRAFT);
        if text.is_empty() {
            self.chat.drafts.remove(&key);
        } else {
            self.chat.drafts.insert(key, text);
        }
    }
    pub(super) fn can_leave(&mut self) -> bool {
        self.save_draft();
        if self.chat.drafts.is_empty() && self.chat.pending.is_none() {
            return true;
        }
        let message = if self.chat.pending.is_some() {
            "A message is being sent. Leaving now may discard drafts and you will need to check whether the message arrived. Leave anyway?"
        } else {
            "Your unsent drafts are kept in this window. Discard them and leave?"
        };
        unsafe {
            MessageBoxW(
                self.window.0,
                wide(message).as_ptr(),
                wide("Stead").as_ptr(),
                0x134,
            ) == 6
        }
    }
    pub(super) fn reviewing(&self) -> bool {
        self.chat.reading
    }
    pub(super) fn may_leave(&self) -> bool {
        if self.reviewing() {
            return false;
        }
        if self.chat.pending.is_some() {
            self.window
                .note("Waiting for the server to confirm your message.");
            return false;
        }
        true
    }

    /// Everything of the last job goes; what comes next is the reader's to say.
    fn leave_job(&mut self) {
        self.close_picker();
        self.at_left();
        self.chat.starting = None;
        self.chat.drafting = false;
        self.chat.ready = false;
        self.chat.ask = None;
        self.chat.quiet = None;
        self.chat.waiting.clear();
        self.chat.taking = None;
        self.chat.told = None;
        self.chat.took_back = None;
        self.chat.body = Transcript::default();
        // What one job's replies name is nothing in another's.
        transcript::names_there(Vec::new());
        cards::show_request(Default::default(), None);
        self.set_question(0, None);
        self.window.text(HISTORY, "");
        self.window.note("");
    }
    fn stand_in(&mut self, head: Option<Head>) {
        let home = head.is_none();
        if let Some(head) = &head {
            self.chat.last = Some(head.key.clone());
        }
        self.chat.head = head;
        self.home = home;
        self.pane = room::Pane::Talk;
        let words = self
            .chat
            .drafts
            .get(self.chat.open().unwrap_or_default())
            .cloned()
            .unwrap_or_default();
        self.window.text(DRAFT, &words);
        self.show_attached();
        let end = words.encode_utf16().count();
        self.window.send(DRAFT, 0xb1, end, end as isize);
        self.name_job();
        rail::show(self);
        self.draw_town();
        self.sync_controls();
        self.compose();
        self.window.focus(DRAFT);
    }
    /// The words that name the open job's parts, and its creature's.
    fn name_job(&mut self) {
        let head = self.chat.head.clone().unwrap_or_default();
        transcript::speaks(&head.creature);
        let talk = if self.home {
            "Conversation".to_owned()
        } else {
            format!("Conversation with {}", head.short)
        };
        if let Err(reason) = self.names.label(HISTORY, &talk) {
            self.window.note(reason);
        }
        self.say_reply();
        self.show_head(head);
    }
    /// What in the open job waits on him that the message box answers.
    fn waiting(&self) -> Waits {
        waits_of(
            self.home,
            self.chat.question.is_some() && cards::takes_words(),
            self.chat.ask.is_some() && cards::refusal().is_some(),
            self.chat.stale,
        )
    }
    /// What waits that his words would answer, whenever they were written.
    fn waits_for_words(&self) -> Waits {
        waits_of(
            self.home,
            self.chat.question.is_some() && cards::takes_words(),
            self.chat.ask.is_some() && cards::refusal().is_some(),
            false,
        )
    }
    /// Something came to wait on him: words that stand in the message box already were written
    /// as a message, and stay one.
    pub(super) fn something_came(&mut self) {
        self.chat.stale = stale_when_it_comes(&self.window.value(DRAFT));
    }
    /// The message box says what sending from it does now, while it is empty and in its name;
    /// and the note says where words go that were written before what waits came.
    pub(super) fn say_reply(&mut self) {
        let short = self.chat.who().0;
        let waits = self.waits_for_words();
        if waits == Waits::Nothing {
            self.chat.stale = false;
        }
        let [hint, name] = reply_words(self.home, &short, self.waiting());
        // While words of his wait and nothing asks for an answer, the empty box says how the
        // latest is taken back from there.
        let takes_back = self.waiting() == Waits::Nothing && self.latest_waiting().is_some();
        let hint = if takes_back {
            hint_while_waiting(&hint)
        } else {
            hint
        };
        paint::hint(&self.window, DRAFT, &hint);
        if let Err(reason) = self.names.label(DRAFT, &name) {
            self.window.note(reason);
        }
        let known = self.window.value(NOTE);
        let ours = [Waits::Question, Waits::Refusal].map(|waits| held_note(&short, waits));
        if self.chat.stale {
            self.window.note(&held_note(&short, waits));
        } else if ours.contains(&known) {
            self.window.note("");
        }
    }

    pub(super) fn go_home(&mut self) -> Outcome {
        if !self.may_leave() {
            return Ok(());
        }
        if self.home {
            self.show_pane(room::Pane::Talk)?;
            self.window.focus(DRAFT);
            return Ok(());
        }
        self.save_draft();
        self.leave_job();
        self.close_plan();
        self.chat.turn = self.chat.next_turn();
        self.stand_in(None);
        if self.connected {
            self.reader.send(format!("home {}", self.chat.turn))?;
        }
        Ok(())
    }
    pub(super) fn open_job(&mut self, key: &str) -> Outcome {
        if self.loading || !self.connected || !self.may_leave() {
            return Ok(());
        }
        if self.chat.open() == Some(key) {
            self.show_pane(room::Pane::Talk)?;
            self.window.focus(DRAFT);
            return Ok(());
        }
        let Some(job) = self.jobs.get(key).cloned() else {
            return Ok(());
        };
        self.save_draft();
        self.leave_job();
        self.close_plan();
        self.chat.turn = self.chat.next_turn();
        if let Some(index) = self.town.position(&job.creature) {
            self.town.camera.greet(index);
        }
        // What the rail knows of it stands at once; the reader says the rest.
        self.stand_in(Some(Head {
            key: job.key,
            title: job.title,
            project: job.project,
            running: job.state == "working",
            creature: job.creature,
            short: job.short,
            ..Head::default()
        }));
        self.reader
            .send(format!("job-open {} {key}", self.chat.turn))
    }

    /// The job he had open last, or the newest where he has opened none.
    pub(super) fn open_last(&mut self) -> Outcome {
        let last = self
            .chat
            .last
            .clone()
            .filter(|key| self.jobs.get(key).is_some())
            .or_else(|| self.jobs.rows.first().map(|job| job.key.clone()));
        match last {
            Some(key) => self.open_job(&key),
            None => Ok(()),
        }
    }

    pub(super) fn chat_disconnected(&mut self) {
        self.save_draft();
        self.close_picker();
        let uncertain = self.chat.pending.take().is_some();
        self.pictures_land(false);
        self.chat.waiting.clear();
        self.chat.taking = None;
        self.chat.told = None;
        self.chat.starting = None;
        self.chat.ask = None;
        self.chat.ready = false;
        self.chat.body = Transcript::default();
        self.finish_review();
        self.chat.quiet = None;
        cards::show_request(Default::default(), None);
        self.set_question(0, None);
        self.compose();
        self.window
            .text(HISTORY, "Not connected. Your draft stays in this window.");
        self.window.failure(if uncertain {
            "Send unconfirmed. Check the conversation before sending again."
        } else {
            READER_OFFLINE
        });
        self.sync_controls();
    }
    /// The engine is away for a moment: nothing can be answered or sent until it is back, and what
    /// stands in the conversation and in the box stays.
    pub(super) fn chat_waits(&mut self) {
        self.close_picker();
        self.finish_review();
        self.chat.starting = None;
        self.chat.quiet = None;
        self.chat.ready = false;
        self.chat.ask = None;
        self.chat.taking = None;
        cards::show_request(Default::default(), None);
        self.set_question(0, None);
        if let Some(draft) = self.chat.pending.take() {
            // Whether it arrived shows once the conversation is back; the words are his again.
            self.show_talk(None, false);
            if self.window.value(DRAFT).is_empty() {
                self.window.text(DRAFT, &draft);
            }
            self.save_draft();
        }
        self.compose();
        self.sync_controls();
    }
    /// The open job works, an agent program works it, and nothing of it waits on him: his
    /// words can go into the work, or wait until it is done with it.
    fn two_ways(&self) -> bool {
        let head = self.chat.head.as_ref();
        !self.home
            && self.chat.ready
            && two_ways(
                head.is_some_and(|head| head.running),
                head.is_some_and(|head| head.program),
                self.chat.ask.is_some() || self.chat.question.is_some(),
            )
    }
    /// The way his words go: by Enter and the send arrow, or by the press beside it.
    fn way_of(&self, enter: bool) -> Way {
        way_of(self.two_ways(), enter)
    }
    /// The press beside Send shows while there are two ways and something to send.
    pub(super) fn shows_other_way(&self) -> bool {
        self.two_ways() && !self.stops()
    }
    /// The latest of his words that wait and can be taken back.
    fn latest_waiting(&self) -> Option<u32> {
        self.chat
            .body
            .waiting()
            .next_back()
            .map(|(number, _)| number)
    }
    /// With the box empty and work under way its key stops the work.
    fn stops(&self) -> bool {
        self.chat.head.as_ref().is_some_and(|head| head.running)
            && self.chat.ready
            && self.chat.pending.is_none()
            && self.window.send(DRAFT, 0xe, 0, 0) == 0
            && self.attached().is_empty()
    }
    /// The pictures attached to the message box that shows.
    pub(super) fn attached(&self) -> &[pictures::Attached] {
        self.chat.attached.of(self.chat.open().unwrap_or_default())
    }
    /// The message box shows what is attached to it, and makes room.
    pub(super) fn show_attached(&mut self) {
        let held = self.attached().to_vec();
        room::set_pictures(self.window.0, held.len() as i32);
        pictures::strip(held);
        self.window.repaint(&[PICTURES]);
    }
    /// What a paste, a drop or the picker brought: pictures are attached, up to eight; any
    /// other file's path goes into his words where the caret stands.
    pub(super) fn take_in(&mut self, brought: pictures::Brought) -> Outcome {
        if gate::asks() || self.reviewing() || !town::shown(self.window.0, DRAFT) {
            return Ok(());
        }
        let key = self.chat.open().unwrap_or_default().to_owned();
        let held = self.attached().len();
        let mut said: Option<&str> = None;
        let mut made = Vec::new();
        match brought {
            pictures::Brought::Bitmap(dib) => {
                let (room, over) = pictures::room_for(held, 1);
                if over {
                    said = Some(pictures::TOO_MANY);
                } else if room > 0 {
                    match self.save_bitmap(&dib) {
                        Ok((one, smaller)) => {
                            made.push(one);
                            said = smaller.then_some(pictures::MADE_SMALLER);
                        }
                        Err(why) => said = Some(why),
                    }
                }
            }
            pictures::Brought::Files(files) => {
                let told: Vec<_> = files
                    .into_iter()
                    .map(|path| {
                        let kind = pictures::kind_of(&pictures::first_bytes(&path));
                        (path, kind)
                    })
                    .collect();
                let sorted = pictures::sorted(&told);
                let (room, over) = pictures::room_for(held, sorted.pictures.len());
                if over {
                    said = Some(pictures::TOO_MANY);
                }
                for (path, kind) in sorted.pictures.iter().take(room) {
                    match self.save_file(path, *kind) {
                        Ok((one, smaller)) => {
                            made.push(one);
                            if smaller {
                                said = said.or(Some(pictures::MADE_SMALLER));
                            }
                        }
                        Err(why) => said = Some(why),
                    }
                }
                if !sorted.paths.is_empty() {
                    // As a terminal does: each path, in quotes where it holds a space.
                    let text = wide(&pictures::quoted(&sorted.paths));
                    self.window.send(DRAFT, 0xc2, 1, text.as_ptr() as isize);
                }
            }
        }
        if !made.is_empty() {
            self.chat.attached.add(&key, made);
            self.show_attached();
        }
        if let Some(said) = said {
            self.window.note(said);
        }
        self.sync_controls();
        self.window.focus(DRAFT);
        Ok(())
    }
    /// The next free name in the drafts folder, of this kind.
    fn draft_path(&mut self, kind: pictures::Kind) -> Result<std::path::PathBuf, &'static str> {
        if self.chat.folder.is_empty() {
            return Err(pictures::NOWHERE);
        }
        self.chat.saved += 1;
        let name = pictures::draft_name(std::process::id(), self.chat.saved, kind);
        Ok(std::path::Path::new(&self.chat.folder).join(name))
    }
    /// A copied bitmap becomes a PNG among the drafts; one too large is made to fit.
    fn save_bitmap(&mut self, dib: &[u8]) -> Result<(pictures::Attached, bool), &'static str> {
        let image = pictures::Image::from_dib(dib).ok_or(pictures::NOT_A_PICTURE)?;
        let to = self.draft_path(pictures::Kind::Png)?;
        if !image.save(&to, None) {
            return Err(pictures::NOT_A_PICTURE);
        }
        self.fit(&image, to)
    }
    /// A picture file is copied among the drafts as it is; one too large is made to fit.
    fn save_file(
        &mut self,
        from: &std::path::Path,
        kind: pictures::Kind,
    ) -> Result<(pictures::Attached, bool), &'static str> {
        let to = self.draft_path(kind)?;
        if std::fs::copy(from, &to).is_err() {
            return Err(pictures::NOT_A_PICTURE);
        }
        if std::fs::metadata(&to).is_ok_and(|file| file.len() <= pictures::LIMIT) {
            let size = pictures::Image::read(&to).map_or([0, 0], |image| image.size());
            return Ok((
                pictures::Attached {
                    path: to.to_string_lossy().into_owned(),
                    size,
                },
                false,
            ));
        }
        let Some(image) = pictures::Image::read(&to) else {
            let _ = std::fs::remove_file(&to);
            return Err(pictures::NOT_A_PICTURE);
        };
        self.fit(&image, to)
    }
    /// The saved draft as it is attached: where it fits, as it is; where it is over the limit,
    /// written again smaller beside it, and the large one removed.
    fn fit(
        &mut self,
        image: &pictures::Image,
        saved: std::path::PathBuf,
    ) -> Result<(pictures::Attached, bool), &'static str> {
        let whole = std::fs::metadata(&saved).is_ok_and(|file| file.len() <= pictures::LIMIT);
        let (path, smaller) = if whole {
            (saved, false)
        } else {
            let _ = std::fs::remove_file(&saved);
            let to = self.draft_path(pictures::Kind::Jpeg)?;
            if !pictures::fitted(image, &to, pictures::LIMIT) {
                return Err(pictures::NOT_A_PICTURE);
            }
            (to, true)
        };
        let size = pictures::Image::read(&path).map_or(image.size(), |made| made.size());
        Ok((
            pictures::Attached {
                path: path.to_string_lossy().into_owned(),
                size,
            },
            smaller,
        ))
    }
    /// One attached picture is taken away, and its draft with it.
    pub(super) fn detach(&mut self, at: usize) {
        let key = self.chat.open().unwrap_or_default().to_owned();
        let folder = self.chat.folder.clone();
        let Some(gone) = self.chat.attached.take_away(&key, at, &folder) else {
            return;
        };
        pictures::forget(&gone.path);
        self.show_attached();
        self.sync_controls();
        if self.attached().is_empty() {
            self.window.focus(DRAFT);
        }
    }
    /// He pasted files or a bitmap into the message box.
    pub(super) fn pasted(&mut self) -> Outcome {
        match pictures::from_clipboard(self.window.0) {
            Some(brought) => self.take_in(brought),
            None => Ok(()),
        }
    }
    /// The press that adds pictures: Windows' own picker, several at once.
    pub(super) fn add_pictures(&mut self) -> Outcome {
        if self.check || !town::shown(self.window.0, DRAFT) {
            return Ok(());
        }
        let files = pictures::choose(self.window.0);
        if files.is_empty() {
            return Ok(());
        }
        self.take_in(pictures::Brought::Files(files))
    }
    /// A sample attaches the next of its own pictures; past its last it begins again.
    pub(super) fn attach_sample(&mut self) -> Outcome {
        if self.chat.sample_pictures.is_empty() {
            return Ok(());
        }
        let at = self.chat.saved as usize % self.chat.sample_pictures.len();
        let file = std::path::PathBuf::from(&self.chat.sample_pictures[at]);
        self.take_in(pictures::Brought::Files(vec![file]))
    }
    /// A press on the attached pictures: on one's corner it is taken away; else it has the ring.
    pub(super) fn strip_pressed(&mut self) -> Outcome {
        let child = self.window.child(PICTURES);
        let Some(point) = room::pointer_in(child) else {
            return Ok(());
        };
        match pictures::strip_at(child, point) {
            Some((at, true)) => self.detach(at),
            Some((at, false)) => {
                pictures::ring(at);
                self.window.repaint(&[PICTURES]);
            }
            None => {}
        }
        Ok(())
    }
    /// The keys of the attached pictures: Left and Right move the ring, Delete, Backspace,
    /// Enter and Space take the ringed one away.
    pub(super) fn strip_key(&mut self, key: usize) -> Outcome<bool> {
        let count = self.attached().len();
        let at = pictures::ringed().min(count.saturating_sub(1));
        match key {
            0x25 => pictures::ring(at.saturating_sub(1)),
            0x27 => pictures::ring((at + 1).min(count.saturating_sub(1))),
            0x2e | 0x08 | 0x0d | 0x20 if count > 0 => {
                self.detach(at);
                pictures::ring(at.min(count.saturating_sub(2)));
            }
            _ => return Ok(false),
        }
        self.window.repaint(&[PICTURES]);
        Ok(true)
    }
    fn can_send(&self, draft: &str) -> bool {
        let there = if self.home {
            self.connected && !self.loading && self.chat.starting.is_none() && !gate::asks()
        } else {
            self.chat.ready
        };
        there && self.chat.pending.is_none() && draft.encode_utf16().count() <= MAX_DRAFT
    }
    pub(super) fn sync_controls(&mut self) {
        let draft = self.window.value(DRAFT);
        room::draft(self.window.0);
        // The open job's creature turns to listen while the message box holds words.
        let drafting = self.chat.ready && !self.home && !draft.trim().is_empty();
        if drafting != self.chat.drafting {
            self.chat.drafting = drafting;
            let _ = self.reader.send(format!(
                "talk-draft {} {}",
                self.chat.turn,
                u8::from(drafting)
            ));
        }
        let stops = self.stops();
        // While the job works there are two ways to send: Send says which is its own, and the
        // other stands beside it.
        let other = self.shows_other_way();
        self.show_send(stops, self.two_ways().then_some(ENTER_WHILE_IT_WORKS));
        room::set_other_way(self.window.0, other);
        self.window.enable(LATER, other && self.can_send(&draft));
        self.window.enable(SEND, stops || self.can_send(&draft));
        let asked = self.chat.ready && self.chat.ask.is_some();
        self.window.enable(REVIEW, asked);
        self.arm_answers();
        if draft.encode_utf16().count() > MAX_DRAFT {
            self.window.note(SHORTEN);
        } else if self.window.value(NOTE) == SHORTEN {
            self.window.note("");
        }
        self.window.repaint(&[DRAFT, SEND, LATER]);
    }
    pub(super) fn words_changed(&mut self, _id: i32) -> Outcome {
        // What was said of words taken back has been read once he writes on.
        if (self.chat.took_back.as_ref()).is_some_and(|then| *then != self.window.value(DRAFT)) {
            self.chat.took_back = None;
            let note = self.window.value(NOTE);
            if [BACK_IN_THE_BOX, BACK_WITHOUT_PICTURES, BACK_AND_GONE].contains(&note.as_str()) {
                self.window.note("");
            }
        }
        // Once the box has been empty he sees what Enter does with what he writes next.
        let stale = stale_after_typing(self.chat.stale, &self.window.value(DRAFT));
        if stale != self.chat.stale {
            self.chat.stale = stale;
            self.say_reply();
        }
        self.sync_controls();
        // His words are an answer to a question that stands: Answer wakes with them.
        self.own_words();
        // And where they name a file after an `@`, its list follows them.
        self.at_follow()
    }
    /// `enter`: by Enter or the send arrow, and not by the press beside it or its key.
    fn send_chat(&mut self, enter: bool) -> Outcome {
        let draft = self.window.value(DRAFT);
        if self.reviewing() || !self.can_send(&draft) {
            return Ok(());
        }
        // Sending shuts the list of the files an `@` names.
        if self.picker.asked() == Some(crate::conversation::AT) {
            self.close_picker();
        }
        let held = self.attached().to_vec();
        if draft.trim().is_empty() && held.is_empty() {
            // Nothing to send yet: the key says where the words go.
            self.window.focus(DRAFT);
            return Ok(());
        }
        // Pictures alone go with no words at all, which the reader is told with a hyphen.
        let Some(encoded) = send_words(&draft, held.len()) else {
            return Ok(());
        };
        let encoded = format!("{encoded}{}", pictures::tail(&held));
        // While something waits on him, his words are his answer to it: a question's answer in
        // his own words, or a no with what to do instead. They go nowhere else meanwhile.
        match (
            sent(!draft.trim().is_empty(), self.waiting()),
            cards::refusal(),
        ) {
            (Sent::Answer, _) => return self.answer_question(),
            (Sent::Refusal, Some(place)) => {
                // A no carries words and no pictures: they stay in the box, and it says so.
                self.answer(place)?;
                if !held.is_empty() {
                    self.window.note(pictures::STAY);
                }
                return Ok(());
            }
            // Pictures alone are no answer to what waits: they are kept for his next message.
            (Sent::Nothing, _) if self.waits_for_words() != Waits::Nothing => {
                self.window.note(pictures::STAY);
                return Ok(());
            }
            _ => {}
        }
        if self.home {
            // The words stay in the box until they are a job's.
            let turn = self.chat.next_turn();
            self.chat.starting = Some(turn);
            self.window.note("");
            self.window.enable(SEND, false);
            return self.reader.send(format!("job-new {turn} {encoded}"));
        }
        // To a job at rest there is one way. To one at work his words go into the work, or wait.
        let way = self.way_of(enter);
        self.chat.serial += 1;
        self.reader.send(format!(
            "{} {} {} {encoded}",
            way.verb(),
            self.chat.turn,
            self.chat.serial
        ))?;
        // The words leave the box at once, shown in grey in the conversation until it comes back
        // with them; they return to the box if the send fails. So do the pictures.
        self.pictures_ride();
        self.show_talk(Some(&draft), false);
        self.window.text(DRAFT, "");
        self.chat.pending = Some(draft);
        self.chat.way = way;
        self.chat.told = None;
        self.save_draft();
        self.window.note("");
        self.window.focus(DRAFT);
        self.sync_controls();
        Ok(())
    }
    /// He takes back words that wait: by a press on them, by Enter with the ring on them, or
    /// with Up from the empty message box, which takes the latest. One at a time.
    pub(super) fn take_back(&mut self, number: u32) -> Outcome {
        if !self.chat.ready || self.chat.taking.is_some() || self.reviewing() {
            return Ok(());
        }
        let Some(text) = (self.chat.body.waiting())
            .find(|(known, _)| *known == number)
            .map(|(_, line)| line.text.clone())
        else {
            return Ok(());
        };
        let latest = self.latest_waiting() == Some(number);
        self.chat.taking = Some((number, text, latest));
        self.reader
            .send(format!("talk-back {} {number}", self.chat.turn))
    }
    /// Up in the message box, while it is empty and words of his wait: the latest comes back.
    pub(super) fn back_key(&mut self, focus: i32, repeat: bool) -> Outcome<bool> {
        let empty = self.window.send(DRAFT, 0xe, 0, 0) == 0 && self.attached().is_empty();
        let Some(latest) = self.latest_waiting().filter(|_| focus == DRAFT && empty) else {
            return Ok(false);
        };
        if self.home || self.waiting() != Waits::Nothing {
            return Ok(false);
        }
        if !repeat {
            self.take_back(latest)?;
        }
        Ok(true)
    }
    /// The reader says what became of the words he took back.
    fn taken_back(&mut self, number: u32, taken: bool, why: &str, had: usize, files: Vec<String>) {
        let Some((_, text, latest)) = self.chat.taking.take_if(|(known, ..)| *known == number)
        else {
            return;
        };
        if !taken {
            self.window.note(why);
            return;
        }
        let draft = self.window.value(DRAFT);
        let restored = goes_back_in(latest, &draft, self.attached().len());
        let mut came = 0;
        if restored {
            self.window.text(DRAFT, &text);
            let end = text.encode_utf16().count();
            self.window.send(DRAFT, 0xb1, end, end as isize);
            // Its pictures are attached again from where the reader kept them.
            if !files.is_empty() {
                let files = files.iter().map(std::path::PathBuf::from).collect();
                let _ = self.take_in(pictures::Brought::Files(files));
                came = self.attached().len();
            }
            // They are a message, whatever waits on him now: Enter sends them as one.
            self.chat.stale = self.waits_for_words() != Waits::Nothing;
            self.save_draft();
            self.say_reply();
            self.sync_controls();
            self.window.focus(DRAFT);
        }
        self.window.note(back_note(restored, had, came));
        self.chat.took_back = Some(self.window.value(DRAFT));
    }
    /// The note that says where his last message went stands while that is so: until nothing of
    /// his waits any more, or, of words that went into the work, until the work at hand is over.
    fn settle_told(&mut self) {
        let Some((note, way)) = self.chat.told.clone() else {
            return;
        };
        let on_its_way = self.chat.pending.is_some() || !self.chat.waiting.is_empty();
        let waits = on_its_way || self.chat.body.waiting().next().is_some();
        // Words that went into the work are in it until it replies or is over.
        let held = self.chat.body.lines.len() > self.chat.body.said();
        let holds = match way {
            Way::Later => waits,
            Way::Now => on_its_way || held || self.chat.body.ending().is_none(),
        };
        if holds {
            return;
        }
        self.chat.told = None;
        if self.window.value(NOTE) == note {
            self.window.note("");
        }
    }
    pub(super) fn stop(&mut self) -> Outcome {
        if self.chat.ready && self.chat.head.as_ref().is_some_and(|head| head.running) {
            self.reader.send(format!("stop {}", self.chat.turn))?;
        }
        Ok(())
    }

    pub(super) fn chat_command(&mut self, id: i32) -> Outcome {
        match id {
            ASK..=LAST_ASK if town::shown(self.window.0, id) => self.answer(id - ASK)?,
            CANCEL | 2 if self.reviewing() => self.finish_review(),
            _ if self.reviewing() => {}
            SEND if self.stops() => self.stop()?,
            SEND => self.send_chat(true)?,
            LATER if self.shows_other_way() => self.send_chat(false)?,
            REPLY => self.answer_question()?,
            REVIEW if self.chat.ask.is_some() => self.start_review(),
            _ => {}
        }
        Ok(())
    }
    /// Enter sends from the message box; with Shift it is a new line. While a question or a
    /// request waits, what it sends is his answer in his own words (`send_chat`).
    pub(super) fn send_key(&mut self, focus: i32) -> Outcome<bool> {
        if focus != DRAFT {
            return Ok(false);
        }
        self.send_chat(true)?;
        Ok(true)
    }
    /// Alt+Enter sends from the message box the other way while the job works. At any other
    /// time there is one way to send, and it is that.
    pub(super) fn other_way_key(&mut self, focus: i32) -> Outcome<bool> {
        if focus != DRAFT || self.home {
            return Ok(false);
        }
        self.send_chat(false)?;
        Ok(true)
    }

    pub(super) fn handle_chat(&mut self, event: Event) -> Outcome {
        let turn = self.chat.turn;
        match event {
            Event::Home(t) if t == turn => {
                self.save_draft();
                self.leave_job();
                self.stand_in(None);
            }
            Event::Job(t, head) if self.chat.starting == Some(t) => {
                // The words became a job: they are its first message now, and its pictures
                // are the reader's.
                self.window.text(DRAFT, "");
                self.chat.attached.became_a_job();
                self.save_draft();
                self.leave_job();
                self.window.text(SEARCH, "");
                self.chat.turn = t;
                self.stand_in(Some(head));
            }
            Event::Job(t, head) if t == turn && !self.home => {
                if self.chat.head.as_ref() != Some(&head) {
                    self.chat.head = Some(head);
                    self.name_job();
                    self.sync_controls();
                    self.compose();
                }
            }
            Event::Controls(t, controls) if t == turn => self.show_controls(controls),
            Event::Choices(t, choices) if t == turn => self.show_choices(choices),
            Event::Chat(t, ready, body) if t == turn && !self.home => self.show_chat(ready, body),
            Event::Doing(t, tail) if t == turn && !self.home => self.show_doing(tail),
            Event::Replied(t) if t == turn && self.chat.ready => {
                access::announce(
                    self.window.0,
                    &format!("{} replied", self.chat.body.name),
                    false,
                );
                // It has answered what went into its work: the note of that is done.
                if let Some((note, Way::Now)) = &self.chat.told {
                    if self.window.value(NOTE) == *note {
                        self.window.note("");
                    }
                    self.chat.told = None;
                }
            }
            Event::Back(t, number, taken, why, had, files) if t == turn && !self.home => {
                self.taken_back(number, taken, &why, had, files);
            }
            Event::Sent(t, serial, accepted, message)
                if (t, serial) == (turn, self.chat.serial) =>
            {
                let Some(draft) = self.chat.pending.take() else {
                    return Ok(());
                };
                self.pictures_land(accepted);
                // The turn at hand is not over while the creature works, nor while it waits
                // for his answer to a request or a question.
                let running = self.chat.head.as_ref().is_some_and(|head| head.running)
                    || self.chat.ask.is_some()
                    || self.chat.question.is_some();
                if queued(accepted, running, holds(&self.chat.body, &draft)) {
                    // The engine has it and the conversation does not tell of it yet: it
                    // stays where he sent it, and says what becomes of it, until it does.
                    self.chat
                        .waiting
                        .push((draft.clone(), said(&self.chat.body), self.chat.way));
                    self.show_talk(None, false);
                } else if !accepted {
                    self.show_talk(None, false);
                    if self.window.value(DRAFT).is_empty() {
                        self.window.text(DRAFT, &draft);
                    }
                }
                self.save_draft();
                // That it was sent shows in the conversation; the note is for what does not.
                let waits = self.waits_for_words();
                if accepted && waits != Waits::Nothing {
                    // It was written before what waits came, and goes after the answer.
                    let short = self.chat.who().0;
                    self.window.note(&held_note(&short, waits));
                } else {
                    // Where it went, in the reader's words; nothing where it simply went.
                    self.window.note(&message);
                    if accepted && !message.is_empty() {
                        self.chat.told = Some((message, self.chat.way));
                    }
                }
                self.sync_controls();
            }
            Event::Notice(t, text, retry) if t == turn || self.chat.starting == Some(t) => {
                if self
                    .chat
                    .starting
                    .take_if(|starting| *starting == t)
                    .is_some()
                {
                    self.sync_controls();
                }
                if retry {
                    let known = self.window.value(NOTE);
                    let text = if text.is_empty() { known } else { text };
                    self.window.failure(if text.is_empty() {
                        READER_OFFLINE
                    } else {
                        &text
                    });
                } else {
                    self.window.note(&text);
                    self.say_by_the_panel(&text);
                }
            }
            Event::Ask(t, serial, asked) if t == turn && !self.home => {
                self.set_request(serial, asked);
            }
            Event::Question(t, serial, question) if t == turn && !self.home => {
                self.set_question(serial, question);
            }
            Event::Changes(t, revision, counts, files, asked) if t == turn && !self.home => {
                self.side.asked |= asked;
                self.show_changes(revision, counts, files)?;
            }
            Event::Change(t, revision, index, lines) if t == turn => {
                self.show_lines(revision, index, lines);
            }
            Event::Run(t, index, step) if t == turn && !self.home => self.show_step(index, step),
            Event::Output(t, index, text) if t == turn => self.show_output(index, &text),
            Event::Out(t, out) if t == turn && !self.home => self.leave(out),
            Event::At(t, lists) => self.told_at(t, lists),
            Event::AtRows(t, found) if t == turn => self.show_at_rows(found),
            // A plain name the reader found in the job's folder is a press from now on: the
            // conversation is drawn again as it stands, where he reads it.
            Event::Names(t, names) if t == turn && !self.home => {
                if transcript::names_there(names) && !self.reviewing() {
                    let ringed = transcript::ringed();
                    let sending = self.chat.pending.as_deref();
                    let sending = sending.filter(|sent| !holds(&self.chat.body, sent));
                    self.show_talk(sending, false);
                    // More to press before it must not move the ring off what it is on.
                    if let Some(press) = ringed {
                        transcript::ring_on(&press);
                    }
                }
            }
            _ => {}
        }
        Ok(())
    }

    /// Something in the conversation was pressed, by the pointer or by its key.
    pub(super) fn press_talk(&mut self, press: transcript::Press) -> Outcome {
        match press {
            transcript::Press::Step(index) => self.open_step(index as usize)?,
            transcript::Press::Picture(line, which) => {
                transcript::open_picture(self.window.0, line, which);
            }
            transcript::Press::Copy(block) => {
                // The build's hidden check never writes to his clipboard.
                if !self.check
                    && let Some(text) = transcript::code_of(block)
                    && transcript::to_clipboard(self.window.0, &text)
                {
                    transcript::copied(self.window.0, block);
                    access::announce(self.window.0, "Copied", false);
                }
            }
            transcript::Press::Back(number) => self.take_back(number)?,
            // A web link goes to his browser and a file of the job to his editor, once the
            // reader has settled that it may: where it leads stood in its tip before the press.
            transcript::Press::Link(to) => self.open_link(&to)?,
        }
        Ok(())
    }
    /// A key while the conversation has the keyboard: J and K move a ring over what can be
    /// pressed, Enter presses the ringed one, C copies a block of code.
    pub(super) fn talk_key(&mut self, key: usize, repeat: bool) -> Outcome<bool> {
        if self.home || self.reviewing() {
            return Ok(false);
        }
        match key {
            // Home goes to the conversation's start and End to its foot.
            0x24 | 0x23 => {
                let to = talk_end(key);
                self.window.send(HISTORY, 0x115, to, 0);
            }
            0x4a | 0x4b => {
                transcript::ring_moves(self.window.0, key == 0x4a);
                // A link the ring lands on says where it leads, before Enter opens it.
                match (transcript::ringed(), transcript::ring_point(self.window.0)) {
                    (Some(transcript::Press::Link(to)), Some(point)) => tips::say_at(&to, point),
                    _ => tips::hush(false),
                }
            }
            0x0d if !repeat => {
                let Some(press) = transcript::ringed() else {
                    return Ok(false);
                };
                self.press_talk(press)?;
            }
            0x43 if !repeat => {
                let Some(block) = transcript::block_to_copy(self.window.0) else {
                    return Ok(false);
                };
                self.press_talk(transcript::Press::Copy(block))?;
            }
            _ => return Ok(false),
        }
        Ok(true)
    }
    /// The pointer moved in the conversation, or left it: a link it comes onto says where it
    /// leads, under the pointer, and stops saying so when the pointer is off it.
    pub(super) fn talk_hover(&mut self, at: Option<[i32; 2]>) {
        let pressed = at.and_then(|[x, y]| transcript::pressed(self.window.0, x, y));
        let link = match pressed {
            Some(transcript::Press::Link(to)) => Some(to),
            _ => None,
        };
        if link == self.chat.hovered {
            return;
        }
        let was = std::mem::replace(&mut self.chat.hovered, link);
        match (&self.chat.hovered, at) {
            (Some(to), Some(mut point)) => {
                unsafe { ClientToScreen(self.window.child(HISTORY), point.as_mut_ptr()) };
                tips::say_at(to, [point[0], point[1] + 18]);
            }
            _ if was.is_some() => tips::hush(false),
            _ => {}
        }
    }
    /// The pointer in the conversation: a press and a release in one place, with nothing
    /// selected, presses what is there.
    pub(super) fn talk_pointer(&mut self, kind: u32, point: [i32; 2]) -> Outcome {
        if kind == 0x201 {
            self.chat.down = Some(point);
            return Ok(());
        }
        // A press anywhere closes the picture that is open large.
        if transcript::viewing() {
            self.chat.down = None;
            transcript::view_key(self.window.0, 0x1b);
            return Ok(());
        }
        let Some(down) = self.chat.down.take() else {
            return Ok(());
        };
        let still = (down[0] - point[0]).abs() < 5 && (down[1] - point[1]).abs() < 5;
        let mut selection = [0i32; 2];
        self.window
            .send(HISTORY, 0x434, 0, selection.as_mut_ptr() as isize);
        if !still || selection[0] != selection[1] || self.reviewing() {
            return Ok(());
        }
        if let Some(press) = transcript::pressed(self.window.0, point[0], point[1]) {
            self.press_talk(press)?;
        }
        Ok(())
    }
    /// The pictures of the message box leave it with the message they go with.
    fn pictures_ride(&mut self) {
        let key = self.chat.open().unwrap_or_default().to_owned();
        let rides = self.chat.attached.ride(&key).iter();
        let rides = rides.map(|one| crate::conversation::Picture {
            file: one.path.clone(),
            size: one.size,
        });
        transcript::rides(rides.collect());
        self.show_attached();
    }
    /// The send came to nothing: the pictures are in the box again, to try once more. Or it
    /// was taken: they are the reader's now.
    fn pictures_land(&mut self, taken: bool) {
        transcript::rides(Vec::new());
        self.chat.attached.land(taken);
        if !taken {
            self.show_attached();
        }
    }
    /// The conversation as it stands, with his message on its way and those the engine took.
    pub(super) fn show_talk(&self, sending: Option<&str>, reset: bool) {
        let taken = taken(&self.chat.waiting);
        self.window
            .messages(&self.chat.body, sending, &taken, reset);
        // A page that no longer has the picture that was open large closed it.
        room::set_viewing(self.window.0, transcript::viewing());
    }
    fn show_chat(&mut self, ready: bool, body: Transcript) {
        if !ready {
            self.chat.ask = None;
            cards::show_request(Default::default(), None);
            self.finish_review();
        }
        let fresh = self.chat.body.lines.is_empty();
        let changed = body != self.chat.body;
        let held = self.latest_waiting().is_some();
        self.chat.waiting = still_waiting(&self.chat.waiting, &body);
        if !ready {
            self.chat.taking = None;
        }
        if changed && !self.reviewing() {
            // His message on its way stays under what comes meanwhile, until it is there itself.
            let sending = self
                .chat
                .pending
                .as_deref()
                .filter(|sent| !holds(&body, sent));
            let taken = taken(&self.chat.waiting);
            self.window.messages(&body, sending, &taken, fresh);
        }
        if ready && !self.chat.ready {
            if self.window.value(NOTE) != access::NAME_ERROR {
                self.window.note("");
            }
        } else if !ready {
            // Its words are still here: its engine went away and is looked for again.
            if stands(&body) {
                self.window.note(COMING_BACK);
            } else {
                self.window.failure(READER_OFFLINE);
            }
        }
        if changed
            && ready
            && self.chat.ready
            && let Some(reason) = body.ending()
        {
            access::announce(self.window.0, reason, false);
        }
        self.chat.ready = ready;
        self.chat.body = body;
        self.settle_told();
        // The empty box says how the latest is taken back while there is one to take.
        if held != self.latest_waiting().is_some() {
            self.say_reply();
        }
        self.compose();
        self.sync_controls();
    }
    /// The running line's words go on; nothing else of the conversation does.
    fn show_doing(&mut self, tail: Tail) {
        // Only words of his that wait stand under the running line.
        let said = self.chat.body.said();
        let Some(line) = self.chat.body.lines[..said]
            .last_mut()
            .filter(|line| line.role == Role::Doing && line.tail != tail)
        else {
            return;
        };
        line.tail = tail;
        if !self.reviewing() {
            let sending = self.chat.pending.clone();
            self.show_talk(sending.as_deref(), false);
        }
    }
}

/// Whether a conversation that cannot be used now still says what was said in it, rather than only
/// why it is not there.
fn stands(body: &Transcript) -> bool {
    body.lines.is_empty() || body.lines.iter().any(|line| line.role != Role::Notice)
}

/// The scroll a key asks of the conversation: Home its top, End its foot.
fn talk_end(key: usize) -> usize {
    if key == 0x24 { 6 } else { 7 }
}
/// His words as a send line carries them: hexadecimal digits, or a hyphen for none where
/// pictures go alone. None where there is nothing to send, or the words are not sendable.
fn send_words(draft: &str, pictures: usize) -> Option<String> {
    if draft.trim().is_empty() {
        return (pictures > 0).then(|| "-".to_owned());
    }
    prompt(draft)
}
/// How many times he has spoken in the conversation.
fn said(body: &Transcript) -> usize {
    body.lines
        .iter()
        .filter(|line| line.role == Role::User)
        .count()
}
/// Whether a message that was sent waits for the turn at hand: the engine took it, the creature
/// is at work, and the conversation does not have it yet.
fn queued(accepted: bool, running: bool, held: bool) -> bool {
    accepted && running && !held
}
/// Whether there are two ways to send to the open job. It must be at work: a job at rest takes
/// his words the one way there is. An agent program must work it: the program takes words into
/// its work itself, where the engine would cut the step in flight of a job it works itself, and
/// Enter must never do that. And nothing of it may wait on him: while it waits for his answer
/// his words only wait, as the note by the box says.
fn two_ways(running: bool, program: bool, asks: bool) -> bool {
    running && program && !asks
}
/// The way his words go. A job at rest, one the engine works itself, or one that waits for his
/// answer takes them the one way it always did; a program's job at work takes them the way of
/// the key or the press he used.
fn way_of(two_ways: bool, enter: bool) -> Way {
    match (two_ways, enter) {
        (false, _) => Way::Later,
        (true, true) => ENTER_WHILE_IT_WORKS,
        (true, false) => ENTER_WHILE_IT_WORKS.other(),
    }
}
/// What the engine took of his and the conversation does not tell of yet, each with its way.
fn taken(waiting: &[(String, usize, Way)]) -> Vec<(String, Way)> {
    waiting
        .iter()
        .map(|(text, _, way)| (text.clone(), *way))
        .collect()
}
/// Those of his waiting messages that the conversation still does not have: one is there once
/// he has said it among what he has said since he sent it, or once the conversation tells of
/// it as words the engine holds.
fn still_waiting(waiting: &[(String, usize, Way)], body: &Transcript) -> Vec<(String, usize, Way)> {
    let plain = |text: &str| text.replace("\r\n", "\n").trim().to_owned();
    let of = |role: Role| -> Vec<String> {
        body.lines
            .iter()
            .filter(|line| line.role == role)
            .map(|line| plain(&line.text))
            .collect()
    };
    let his = of(Role::User);
    // Each of the engine's is one message of his, so each stands for one of these at most.
    let mut held = of(Role::Waiting);
    let mut from = 0;
    let mut left = Vec::new();
    for (text, had, way) in waiting {
        // Each is looked for after the one before it, so two alike are both waited for.
        let start = (*had).max(from).min(his.len());
        if let Some(at) = his[start..].iter().position(|line| *line == plain(text)) {
            from = start + at + 1;
        } else if let Some(at) = held.iter().position(|line| *line == plain(text)) {
            held.remove(at);
        } else {
            left.push((text.clone(), *had, *way));
        }
    }
    left
}

/// Whether his message already stands in the conversation, as the last thing he said or the
/// last of his that the engine holds.
fn holds(body: &Transcript, sent: &str) -> bool {
    let plain = |text: &str| text.replace("\r\n", "\n").trim().to_owned();
    body.lines
        .iter()
        .rfind(|line| line.role.his())
        .is_some_and(|line| plain(&line.text) == plain(sent))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conversation::ChatLine;

    #[test]
    fn what_he_sent_while_it_worked_waits_in_sight_until_the_conversation_has_it() {
        let said_line = |text: &str| ChatLine {
            role: Role::User,
            text: text.into(),
            tail: Vec::new(),
            step: None,
            pictures: Vec::new(),
        };
        let body = |texts: &[&str]| Transcript {
            name: "Wren".into(),
            lines: texts.iter().map(|text| said_line(text)).collect(),
        };
        // The engine took it while the creature works, and the conversation has not got it:
        // it waits. Refused, or sent to a creature at rest, or there already, it does not.
        assert!(queued(true, true, false));
        assert!(!queued(false, true, false) && !queued(true, false, false));
        assert!(!queued(true, true, true));
        // He had spoken once when he sent it.
        let spoken = body(&["Rebuild the form"]);
        assert_eq!(said(&spoken), 1);
        let waiting = vec![("And sort the list".to_owned(), said(&spoken), Way::Later)];
        // While the turn at hand goes on it is not in the conversation, and stays.
        assert_eq!(still_waiting(&waiting, &spoken), waiting);
        // The turn ended and the engine tells of it: now the conversation has it, and it goes.
        let told = body(&["Rebuild the form", "And sort the list\r\n"]);
        assert!(still_waiting(&waiting, &told).is_empty());
        // The same words said before he sent them are not this message.
        let before = body(&["And sort the list"]);
        let again = vec![("And sort the list".to_owned(), 1, Way::Later)];
        assert_eq!(still_waiting(&again, &before), again);
        // Two that are alike are each waited for.
        let two = vec![
            ("ok".to_owned(), 1, Way::Later),
            ("ok".to_owned(), 1, Way::Later),
        ];
        assert_eq!(
            still_waiting(&two, &body(&["first", "ok"])),
            [("ok".to_owned(), 1, Way::Later)]
        );
        assert!(still_waiting(&two, &body(&["first", "ok", "ok"])).is_empty());
    }

    #[test]
    fn while_the_job_works_enter_sends_into_the_work_and_the_other_way_waits() {
        // The one place that says what Enter does to a job at work.
        assert_eq!(ENTER_WHILE_IT_WORKS, Way::Now);
        // A job at work: Enter and the arrow go the way of that constant, the press beside
        // the arrow and Alt+Enter the other.
        assert_eq!(way_of(true, true), ENTER_WHILE_IT_WORKS);
        assert_eq!(way_of(true, false), ENTER_WHILE_IT_WORKS.other());
        // A job at rest, one that waits for his answer, and home: sending is what it always
        // was, by either key.
        assert_eq!([way_of(false, true), way_of(false, false)], [Way::Later; 2]);
        // There are two ways only to a job at work that an agent program works, while nothing
        // of it waits on him. A job the engine works itself would have its step cut.
        assert!(two_ways(true, true, false));
        for (running, program, asks) in [
            (false, true, false),
            (true, false, false),
            (true, true, true),
            (false, false, false),
        ] {
            assert!(!two_ways(running, program, asks));
            // So Enter there is the old line, whatever the constant says.
            assert_eq!(
                way_of(two_ways(running, program, asks), true).verb(),
                "talk-send"
            );
        }
        assert_eq!(way_of(two_ways(true, true, false), true).verb(), "talk-now");
        // The line the reader is given, byte for byte: the old one waits, the new one goes in.
        let line = |way: Way| format!("{} 7 3 {}", way.verb(), prompt("Use tabs").unwrap());
        assert_eq!(line(Way::Later), "talk-send 7 3 5573652074616273");
        assert_eq!(line(Way::Now), "talk-now 7 3 5573652074616273");
        // Each way says what it does and names its key: Send keeps both of its keys, and the
        // press beside it has Alt+Enter.
        assert_eq!(
            send_tip_at_work(),
            "Send into the work now  Enter or Ctrl+Enter"
        );
        assert_eq!(other_tip(), "Send after this is done  Alt+Enter");
        assert_eq!(
            [way_act(Way::Now), way_act(Way::Later)],
            ["Send into the work now", "Send after this is done"]
        );
        for tip in [send_tip_at_work(), other_tip()] {
            let (act, key) = tip.split_once("  ").unwrap();
            assert!(way_act(Way::Now) == act || way_act(Way::Later) == act);
            assert!(key.contains("Enter"));
        }
        assert!(send_tip_at_work().starts_with(way_act(ENTER_WHILE_IT_WORKS)));
        assert!(other_tip().starts_with(way_act(ENTER_WHILE_IT_WORKS.other())));
    }

    #[test]
    fn what_the_engine_holds_takes_the_place_of_what_the_window_held_and_goes_back_where_it_can() {
        let line = |role: Role, text: &str, number: Option<u32>| ChatLine {
            role,
            text: text.into(),
            tail: Vec::new(),
            step: number,
            pictures: Vec::new(),
        };
        let body = |lines: Vec<ChatLine>| Transcript {
            name: "Wren".into(),
            lines,
        };
        // He sent it to wait, and the engine took it: the window holds it at the foot.
        let spoken = body(vec![line(Role::User, "Rebuild the form", None)]);
        let mine = vec![("Sort the list".to_owned(), said(&spoken), Way::Later)];
        assert_eq!(still_waiting(&mine, &spoken), mine);
        assert_eq!(taken(&mine), [("Sort the list".to_owned(), Way::Later)]);
        // The reader tells of it as words the engine holds: it stands once, as the reader's.
        let told = body(vec![
            line(Role::User, "Rebuild the form", None),
            line(Role::Doing, "Running bun test", None),
            line(Role::Waiting, "Sort the list\r\n", Some(1)),
        ]);
        assert!(still_waiting(&mine, &told).is_empty());
        assert!(holds(&told, "Sort the list"));
        assert_eq!(said(&told), 1);
        // Two alike that both wait: each of the engine's stands for one of his, no more.
        let two = vec![
            ("ok".to_owned(), 1, Way::Later),
            ("ok".to_owned(), 1, Way::Later),
        ];
        let one_told = body(vec![
            line(Role::User, "Rebuild the form", None),
            line(Role::Waiting, "ok", Some(1)),
        ]);
        assert_eq!(still_waiting(&two, &one_told), [two[1].clone()]);
        // One he took back before the other was told of: the other is still found, though he
        // has now said and sent fewer than when he sent it.
        let after = vec![("And the address".to_owned(), 3, Way::Later)];
        let fewer = body(vec![
            line(Role::User, "Rebuild the form", None),
            line(Role::Waiting, "And the address", Some(2)),
        ]);
        assert!(still_waiting(&after, &fewer).is_empty());
        // Words that went into the work give way to the same words said.
        let went = vec![("Use tabs".to_owned(), 1, Way::Now)];
        let in_it = body(vec![
            line(Role::User, "Rebuild the form", None),
            line(Role::User, "Use tabs", None),
        ]);
        assert!(still_waiting(&went, &in_it).is_empty());

        // The latest that waits goes back into the empty box; an earlier one, or any while
        // the box holds words or a picture, is taken back and gone, and the note says which.
        assert!(goes_back_in(true, " \r\n", 0));
        assert!(!goes_back_in(false, "", 0));
        assert!(!goes_back_in(true, "Half a thought", 0));
        assert!(!goes_back_in(true, "", 1));
        assert_eq!(back_note(true, 0, 0), BACK_IN_THE_BOX);
        assert_eq!(back_note(true, 2, 2), BACK_IN_THE_BOX);
        assert_eq!(back_note(true, 2, 1), BACK_WITHOUT_PICTURES);
        assert_eq!(back_note(false, 2, 0), BACK_AND_GONE);
        // The empty box says how, while there is one to take back.
        assert_eq!(
            hint_while_waiting(&reply_words(false, "Wren", Waits::Nothing)[0]),
            "Write to Wren, or press Up to take back your last message"
        );
        // Nothing he reads of all this is the engine's word for it.
        for words in [
            BACK_IN_THE_BOX,
            BACK_WITHOUT_PICTURES,
            BACK_AND_GONE,
            send_tip_at_work(),
            other_tip(),
            &hint_while_waiting("Write to Wren"),
        ] {
            for engine in ["steer", "queue", "turn", "behavio", "prompt"] {
                assert!(!words.to_lowercase().contains(engine), "{words}");
            }
        }
    }

    #[test]
    fn both_send_lines_carry_his_words_or_a_hyphen_and_then_each_pictures_path() {
        let attached = |path: &str| pictures::Attached {
            path: path.to_owned(),
            size: [640, 360],
        };
        let line = |draft: &str, held: &[pictures::Attached]| {
            send_words(draft, held.len()).map(|words| format!("{words}{}", pictures::tail(held)))
        };
        let (one, two) = (attached("C:\\d\\4812-1.png"), attached("C:\\d\\4812-2.jpg"));
        // Words and two pictures in an open job, byte for byte as the reader reads it.
        let sent = line("Why is this crooked?", &[one.clone(), two]).unwrap();
        assert_eq!(
            format!("talk-send 7 3 {sent}"),
            "talk-send 7 3 57687920697320746869732063726f6f6b65643f 433a5c645c343831322d312e706e67 433a5c645c343831322d322e6a7067"
        );
        // A new job from home with one picture and no words: a hyphen for the words.
        let alone = line("  ", std::slice::from_ref(&one)).unwrap();
        assert_eq!(
            format!("job-new 8 {alone}"),
            "job-new 8 - 433a5c645c343831322d312e706e67"
        );
        // Words alone are the line they always were; nothing at all is no line.
        assert_eq!(line("Hello", &[]).unwrap(), "48656c6c6f");
        assert_eq!(line("", &[]), None);
        // Pictures alone are no answer to a request: there is nothing to say no with.
        assert_eq!(sent_by(false), Sent::Nothing);
        // In the conversation Home asks for its top and End for its foot.
        assert_eq!([talk_end(0x24), talk_end(0x23)], [6, 7]);
    }
    fn sent_by(words: bool) -> Sent {
        sent(words, Waits::Refusal)
    }

    #[test]
    fn words_written_before_a_request_came_are_a_message_and_never_its_answer() {
        // The request first, the box empty: he sees what Enter will do, and what he then writes
        // says no with his words.
        let stale = stale_when_it_comes("");
        assert!(!stale);
        let stale = stale_after_typing(stale, "Use the other list");
        assert_eq!(waits_of(false, false, true, stale), Waits::Refusal);
        assert_eq!(
            sent(true, waits_of(false, false, true, stale)),
            Sent::Refusal
        );
        // His words first, the request under them: Enter sends them as the message they were
        // written as, and the request stays.
        let stale = stale_when_it_comes("And while you are there, sort the list");
        assert!(stale);
        let stale = stale_after_typing(stale, "And while you are there, sort the list too");
        assert_eq!(waits_of(false, false, true, stale), Waits::Nothing);
        assert_eq!(
            sent(true, waits_of(false, false, true, stale)),
            Sent::Message
        );
        assert_eq!(
            held_note("Wren", Waits::Refusal),
            "Your message goes to Wren once the request is answered."
        );
        // The same for a question, in both orders.
        assert_eq!(waits_of(false, true, false, true), Waits::Nothing);
        assert_eq!(
            sent(true, waits_of(false, true, false, true)),
            Sent::Message
        );
        assert_eq!(
            sent(true, waits_of(false, true, false, false)),
            Sent::Answer
        );
        assert_eq!(
            held_note("Moss", Waits::Question),
            "Your message goes to Moss once the question is answered."
        );
        // Once the box has been empty, what he writes next is an answer again; spaces alone
        // are an empty box.
        let stale = stale_after_typing(true, "  ");
        assert!(!stale);
        assert_eq!(waits_of(false, false, true, stale), Waits::Refusal);
        assert!(!stale_when_it_comes(" \r\n"));
    }

    #[test]
    fn the_message_box_is_the_one_place_for_his_own_words_and_says_what_sending_does() {
        // Nothing waits: it writes to the creature, as it always did.
        assert_eq!(waits_of(false, false, false, false), Waits::Nothing);
        assert_eq!(
            reply_words(false, "Wren", Waits::Nothing),
            ["Write to Wren", "Message to Wren"]
        );
        assert_eq!(sent(true, Waits::Nothing), Sent::Message);
        // A question waits that takes his own words: they answer it.
        assert_eq!(waits_of(false, true, false, false), Waits::Question);
        assert_eq!(
            reply_words(false, "Moss", Waits::Question)[0],
            "Answer Moss in your own words"
        );
        assert_eq!(sent(true, Waits::Question), Sent::Answer);
        // A request waits that has a no: they go with it.
        assert_eq!(waits_of(false, false, true, false), Waits::Refusal);
        assert_eq!(
            reply_words(false, "Wren", Waits::Refusal)[0],
            "Say no, and tell Wren what to do instead"
        );
        assert_eq!(sent(true, Waits::Refusal), Sent::Refusal);
        // A request with no way to say no, or a question that takes no words of his, leaves
        // the box as it was: his words are a message.
        assert_eq!(waits_of(false, false, false, false), Waits::Nothing);
        // With an empty box Enter does nothing, whatever waits.
        for waits in [Waits::Nothing, Waits::Question, Waits::Refusal] {
            assert_eq!(sent(false, waits), Sent::Nothing);
            // Its name for a screen reader says the same as its words.
            let [hint, name] = reply_words(false, "Wren", waits);
            assert!(hint.contains("Wren") && name.contains("Wren"));
        }
        // At home there is no job to wait: the box starts one.
        assert_eq!(waits_of(true, true, true, false), Waits::Nothing);
        assert_eq!(
            reply_words(true, "", Waits::Nothing)[0],
            "What needs doing?"
        );
        // Stead adds no question, warning or limit of its own to either.
        for waits in [Waits::Question, Waits::Refusal] {
            let [hint, _] = reply_words(false, "Wren", waits);
            assert!(!hint.contains('?') && !hint.to_lowercase().contains("sure"));
        }
    }

    #[test]
    fn a_message_on_its_way_gives_way_to_the_same_one_in_the_conversation() {
        let said = |text: &str| ChatLine {
            role: Role::User,
            text: text.into(),
            tail: Vec::new(),
            step: None,
            pictures: Vec::new(),
        };
        let mut body = Transcript {
            name: "Pip".into(),
            lines: vec![said("When?")],
        };
        assert!(!holds(&body, "When does it open?\r\nSoon?"));
        body.lines.push(said("When does it open?\r\nSoon?"));
        assert!(holds(&body, "When does it open?\nSoon? "));
        assert!(!holds(&Transcript::default(), "When?"));
    }

    #[test]
    fn a_conversation_whose_engine_is_coming_back_keeps_its_words_and_a_lost_one_says_why() {
        let line = |role, text: &str| ChatLine {
            role,
            text: text.into(),
            tail: Vec::new(),
            step: None,
            pictures: Vec::new(),
        };
        let mut body = Transcript {
            name: "Pip".into(),
            lines: vec![line(Role::Notice, "Conversation unavailable.")],
        };
        assert!(!stands(&body));
        body.lines.insert(0, line(Role::User, "When?"));
        assert!(stands(&body));
        // One nobody has spoken in yet has nothing to lose.
        assert!(stands(&Transcript::default()));
    }

    #[test]
    fn a_new_reader_counts_turns_afresh_and_keeps_his_words() {
        let mut chat = Chat::default();
        chat.drafts.insert("job".into(), "Not sent yet".into());
        assert_eq!([chat.next_turn(), chat.next_turn()], [1, 2]);
        chat.forget();
        assert_eq!((chat.next_turn(), chat.turn()), (1, 0));
        assert_eq!(chat.drafts["job"], "Not sent yet");
    }
}
