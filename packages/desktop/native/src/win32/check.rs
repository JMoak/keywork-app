//! The build's own check, on the sample: the window finds, opens, writes, sends words to wait and
//! takes them back, shows what changed, takes a file, a link, a file named plainly and the job's
//! folder as far as the seam that would start them, names a file after an `@`, and comes home,
//! each step once the reader has answered the one before. Nothing is started: a check's seam
//! only notes.

use super::*;
use crate::conversation::{AT as AT_LIST, PLACE as PLACE_LIST};
use out::{Arg, Start};

const FOUND: &str = "invitation";
const SAID: &str = "When does the garden open? \u{1f33f}";
const ANSWER: &str = "Doors open at 6:30 pm.";
const NEXT: &str = "Next draft";
/// What he sends to wait while the creature works, and takes back.
const KEPT: &str = "And the address under them";
/// The quiet sample's job that opens with words of his waiting.
const HOLDS: &str = "Take bookings on Sundays";
/// What Pip's reply in the quiet sample names plainly in backticks: a file of its folder, and
/// words that are none.
const NAMED: &str = "src/invitation.tsx";
const NO_FILE: &str = "event.opens";
/// A file it names with its line, and words that are written like one and name a place on
/// the web's own machine.
const LINED: &str = "src/times.ts:2";
/// The file his letters `time` find first among the quiet sample's.
const TIMES: &str = "src/times.ts";
const NO_PLACE: &str = "localhost:3000";
/// The quiet sample's jobs, and the least of the busy one's.
const QUIET: usize = 6;
const BUSY: usize = 30;

#[derive(Default, Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Step {
    #[default]
    Opens,
    Finds,
    Clears,
    Reads,
    /// His words are sent to wait behind the work, stand as waiting, and are taken back.
    Keeps,
    Holds,
    TakesBack,
    Writes,
    Shows,
    /// What he opens outside the window reaches the seam, which in a check only notes it: a
    /// changed file, a page on the web and a file that a reply names, and the job's folder
    /// from the list behind its project's name.
    OpensChange,
    OpensLink,
    Lined,
    OpensFile,
    /// A file the reply names plainly is a press, because the reader found it in the job's
    /// folder; what is written the same way and is no file is none.
    Names,
    OpensNamed,
    Places,
    OpensFolder,
    /// An `@` in his words lists the job's files over the box, his letters narrow it, Enter
    /// takes a row into his words, and Esc shuts it and leaves them as typed.
    Ats,
    Narrows,
    Dismisses,
    Leaves,
    /// A job opens that holds words of his from before.
    Stands,
    Returns,
    Refreshes,
    /// The engine is about to go away, and is away.
    Loses,
    Waits,
}

impl App {
    fn listed(&self, id: i32) -> usize {
        self.window.send(id, LB_COUNT, 0, 0).max(0) as usize
    }
    fn job_of(&self, short: &str) -> Outcome<String> {
        self.jobs
            .rows
            .iter()
            .find(|job| job.short == short)
            .map(|job| job.key.clone())
            .ok_or("A sample creature has no job.")
    }
    /// The town is drawn for the jobs the window holds.
    fn settled(&self) -> bool {
        self.connected
            && !self.loading
            && self.town.revision == self.jobs.revision
            && self.town.camera.drawn()
    }
    /// The next step, once what it waits for has come. True when all of them held.
    pub(super) fn check_step(&mut self) -> Outcome<bool> {
        if !self.check {
            return Ok(false);
        }
        let rows = self.jobs.rows.len();
        let shown = |id: i32| town::shown(self.window.0, id);
        match self.step {
            Step::Opens => {
                if !self.settled() {
                    return Ok(false);
                }
                if let Sample::First(card) = self.reader.sample {
                    return self.check_first(card, rows);
                }
                if self.listed(LIST) != rows {
                    return Err("The jobs did not fill their list.");
                }
                if !self.sample {
                    return Ok(true);
                }
                let home = (HOME..=LAST_HOME).map(|id| self.listed(id)).sum::<usize>();
                if !self.home || !shown(SKY) || !shown(chat::DRAFT) || shown(camera::VIEW) {
                    return Err("The sample should open at home under a quiet town.");
                }
                match self.reader.sample {
                    Sample::Busy if rows >= BUSY => return Ok(true),
                    Sample::Empty if rows == 0 => return Ok(true),
                    Sample::Quiet if rows == QUIET && home > 0 => {}
                    Sample::Request if rows == QUIET => return Ok(true),
                    Sample::Away if rows == QUIET => {
                        self.window.text(chat::DRAFT, NEXT);
                        self.command(chat::DRAFT, 0x300)?;
                        self.step = Step::Loses;
                        return Ok(false);
                    }
                    _ => return Err("The sample did not bring its jobs."),
                }
                self.step = Step::Finds;
                self.window.text(SEARCH, FOUND);
                self.command(SEARCH, 0x300)?;
            }
            Step::Finds if rows == 1 => {
                if self.listed(LIST) != 1 {
                    return Err("Find did not filter the jobs.");
                }
                self.step = Step::Clears;
                self.window.text(SEARCH, "");
                self.command(SEARCH, 0x300)?;
            }
            Step::Clears if rows == QUIET => {
                self.step = Step::Reads;
                let job = self.job_of("Pip")?;
                self.open_job(&job)?;
            }
            Step::Reads if self.answers("Pip") => {
                if !shown(chat::HISTORY) || !shown(HEAD) || !shown(LIST) {
                    return Err("The open job did not take its place.");
                }
                self.step = Step::Keeps;
                self.window.text(chat::DRAFT, SAID);
                self.command(chat::SEND, 0)?;
                if !self.chat.waits() {
                    return Err("The message did not leave.");
                }
            }
            // The creature works on what he said. What he writes now can go the other way.
            Step::Keeps if !self.chat.waits() => {
                if shown(LATER) {
                    return Err("The other way to send stood there with nothing to send.");
                }
                self.window.text(chat::DRAFT, KEPT);
                self.command(chat::DRAFT, 0x300)?;
                if !town::shown(self.window.0, LATER) || !self.window.enabled(LATER) {
                    return Err("A job at work did not offer the other way to send.");
                }
                self.step = Step::Holds;
                self.command(LATER, 0)?;
                if !self.chat.waits() || !self.window.value(chat::DRAFT).is_empty() {
                    return Err("The words to wait did not leave.");
                }
            }
            Step::Holds => {
                let held = self.chat.body.waiting().find(|(_, line)| line.text == KEPT);
                let Some(number) = held.map(|(number, _)| number) else {
                    return Ok(false);
                };
                let talk = self.window.value(chat::HISTORY);
                if !talk.contains(crate::conversation::Way::Later.held())
                    || !talk.contains("Take back")
                    || !self.window.value(chat::NOTE).contains("waits until")
                    || shown(LATER)
                {
                    return Err("The words that wait did not stand in sight as waiting.");
                }
                self.step = Step::TakesBack;
                self.press_talk(transcript::Press::Back(number))?;
                if !self.chat.takes_back() {
                    return Err("The words that wait were not asked back.");
                }
            }
            Step::TakesBack => {
                if self.chat.takes_back() || self.chat.body.waiting().next().is_some() {
                    return Ok(false);
                }
                if self.window.value(chat::DRAFT) != KEPT
                    || self.window.value(chat::NOTE) != chat::BACK_IN_THE_BOX
                    || self.window.value(chat::HISTORY).contains(KEPT)
                {
                    return Err("The words taken back did not come back into the message box.");
                }
                self.step = Step::Writes;
                self.window.text(chat::DRAFT, NEXT);
                self.command(chat::DRAFT, 0x300)?;
            }
            Step::Writes => {
                let talk = self.window.value(chat::HISTORY);
                if self.chat.waits() || !talk.contains(ANSWER) {
                    return Ok(false);
                }
                if !talk.contains(SAID) || self.window.value(chat::DRAFT) != NEXT {
                    return Err("The next draft did not outlast the message sent before it.");
                }
                self.step = Step::Shows;
                self.act(CHANGES)?;
            }
            Step::Shows => {
                if self.listed(FILES) != 2 || self.listed(DIFF) < 10 {
                    return Ok(false);
                }
                if !shown(FILES) || !shown(DIFF) || !shown(chat::HISTORY) {
                    return Err("The changes did not open beside the conversation.");
                }
                if !shown(OPEN) || !shown(PLACE) || !self.window.enabled(PLACE) {
                    return Err("The open job did not offer its ways out of the window.");
                }
                if !self.outside.notes() || self.outside.last().is_some() {
                    return Err("A check must start nothing, and nothing had been asked for.");
                }
                self.step = Step::OpensChange;
                self.command(OPEN, 0)?;
            }
            // The chosen changed file goes to the editor, at its first changed line.
            Step::OpensChange => {
                let Some(at) = self.noted_editor() else {
                    return Ok(false);
                };
                let said = self.window.value(chat::NOTE);
                if !at.contains(r"\garden-site\src\invitation.tsx:")
                    || !said.starts_with("Opened src/invitation.tsx at line ")
                    || !said.ends_with(" in Cursor.")
                {
                    return Err("A changed file did not go to the editor at its line.");
                }
                let page = transcript::links()
                    .into_iter()
                    .find(|to| to.starts_with("https://"));
                self.step = Step::OpensLink;
                let page = page.ok_or("The sample's reply names no page on the web.")?;
                self.press_talk(transcript::Press::Link(page))?;
            }
            // A page on the web is handed over as its address, and nothing else is.
            Step::OpensLink => {
                let Some(Start::Link(href)) = self.outside.last() else {
                    return Ok(false);
                };
                if !href.starts_with("https://developer.mozilla.org/")
                    || self.window.value(chat::NOTE)
                        != "Opened developer.mozilla.org in your browser."
                {
                    return Err("A web link did not go to the browser as its address.");
                }
                self.step = Step::Lined;
                return self.check_step();
            }
            // A file named with its line is a press by the reader's word, as a plain one is.
            Step::Lined => {
                if !transcript::links().iter().any(|to| to == LINED) {
                    return Ok(false);
                }
                self.step = Step::OpensFile;
                self.press_talk(transcript::Press::Link(LINED.into()))?;
            }
            // A file the creature named goes to the editor at the line it named.
            Step::OpensFile => {
                let Some(at) = self.noted_editor().filter(|at| at.ends_with(":2")) else {
                    return Ok(false);
                };
                if !at.ends_with(r"\garden-site\src\times.ts:2")
                    || self.window.value(chat::NOTE) != "Opened src/times.ts at line 2 in Cursor."
                {
                    return Err("A file named in a reply did not go to the editor at its line.");
                }
                self.step = Step::Names;
                return self.check_step();
            }
            Step::Names => {
                let links = transcript::links();
                if !links.iter().any(|to| to == NAMED) {
                    return Ok(false);
                }
                let talk = self.window.value(chat::HISTORY);
                for none in [NO_FILE, NO_PLACE] {
                    if links.iter().any(|to| to == none) || !talk.contains(none) {
                        return Err("Words in backticks that name no file became a press.");
                    }
                }
                self.step = Step::OpensNamed;
                self.press_talk(transcript::Press::Link(NAMED.into()))?;
            }
            // It goes to the editor as the file alone: it named no line.
            Step::OpensNamed => {
                let Some(Start::Program { program, args }) = self.outside.last() else {
                    return Ok(false);
                };
                let [Arg::Plain(file)] = args.as_slice() else {
                    return Ok(false);
                };
                if !program.ends_with("Cursor.exe")
                    || !file.ends_with(r"\garden-site\src\invitation.tsx")
                    || self.window.value(chat::NOTE) != "Opened src/invitation.tsx in Cursor."
                {
                    return Err("A file named plainly in a reply did not go to the editor.");
                }
                self.step = Step::Places;
                self.act(PLACE)?;
            }
            // The list behind the project's name: its folder, and the editor found.
            Step::Places => {
                if self.picker.listed() != Some(PLACE_LIST) {
                    return Ok(false);
                }
                if self.listed(POP_LIST) != 2 || !picker::takes(0) || !picker::takes(1) {
                    return Err("The list behind the project's name did not come with its rows.");
                }
                self.step = Step::OpensFolder;
                self.press_row(POP_LIST, 0)?;
            }
            // Its folder goes to Explorer as a folder to show.
            Step::OpensFolder => {
                let Some(Start::Program { program, args }) = self.outside.last() else {
                    return Ok(false);
                };
                let [Arg::AsWritten(folder)] = args.as_slice() else {
                    return Ok(false);
                };
                if !program.ends_with("explorer.exe")
                    || !folder.ends_with("\\garden-site\"")
                    || !folder.starts_with('"')
                    || self.window.value(chat::NOTE) != "Opened garden-site in Explorer."
                    || self.picker.open()
                {
                    return Err("The job's folder did not go to Explorer as a folder to show.");
                }
                if !self.names_files() {
                    return Err("In a job of a project an `@` did not name a file.");
                }
                // After the draft he has in the box, he begins to name a file.
                self.step = Step::Ats;
                self.types(&format!("{NEXT} @"))?;
            }
            // The list of the job's files stands over the box, and the keyboard stays in it.
            Step::Ats => {
                if self.picker.listed() != Some(AT_LIST) {
                    return Ok(false);
                }
                // It shows what there is while the files are gathered: all eight are there once
                // the gathering has gone a level down.
                let listed = self.at_paths();
                if listed.len() < 8 {
                    return Ok(false);
                }
                if listed[0] != "src/" || self.listed(POP_LIST) != 8 {
                    return Err("An `@` did not list the job's files, the shallowest first.");
                }
                if listed.iter().any(|path| path.contains("node_modules")) {
                    return Err("What the project ignores was offered to name.");
                }
                self.step = Step::Narrows;
                self.types(&format!("{NEXT} @time"))?;
            }
            // His letters narrow it: the files with them in their own names, the shortest first.
            Step::Narrows => {
                let listed = self.at_paths();
                if listed.first().map(String::as_str) != Some(TIMES) {
                    return Ok(false);
                }
                if listed.len() != 4 || self.picker.listed() != Some(AT_LIST) {
                    return Err("His letters after the `@` did not narrow the list.");
                }
                // Enter takes the row and sends nothing.
                self.step = Step::Dismisses;
                self.keyboard(0x0d, false, false)?;
                if self.window.value(chat::DRAFT) != format!("{NEXT} @{TIMES} ")
                    || self.picker.asked().is_some()
                    || self.chat.waits()
                {
                    return Err("Enter did not put the file's path into his words.");
                }
                self.types(&format!("{NEXT} @inv"))?;
            }
            // Esc shuts the list and leaves his words as he typed them; it stays shut while
            // he goes on with the same words.
            Step::Dismisses => {
                if self.picker.listed() != Some(AT_LIST) || self.at_paths().is_empty() {
                    return Ok(false);
                }
                self.keyboard(0x1b, false, false)?;
                let typed = format!("{NEXT} @inv");
                if self.home || self.picker.asked().is_some() {
                    return Err("Esc did not shut the list of files and nothing else.");
                }
                if self.window.value(chat::DRAFT) != typed {
                    return Err("Esc did not leave his words as he typed them.");
                }
                self.types(&format!("{typed}i"))?;
                if self.picker.asked().is_some() {
                    return Err("The list he shut came back for the same words.");
                }
                // The draft is as it was, for the steps that follow.
                self.types(NEXT)?;
                self.step = Step::Leaves;
                let job = self.job_of("Moss")?;
                self.open_job(&job)?;
            }
            Step::Leaves if self.answers("Moss") => {
                if !self.window.value(chat::DRAFT).is_empty() {
                    return Err("One job's draft came along to another.");
                }
                // Moss's other job holds words of his from before the window opened.
                self.step = Step::Stands;
                let held = self.jobs.rows.iter().find(|job| job.title == HOLDS);
                let job = held.map(|job| job.key.clone());
                self.open_job(&job.ok_or("The sample's job with waiting words is not there.")?)?;
            }
            Step::Stands if self.answers("Moss") && self.chat.body.lines.len() > 1 => {
                // They stand as waiting, with the press that takes them back.
                if self.chat.body.waiting().count() != 1
                    || !self.window.value(chat::HISTORY).contains("Take back")
                {
                    return Err("The words that wait in the sample did not come.");
                }
                self.step = Step::Returns;
                let job = self.job_of("Pip")?;
                self.open_job(&job)?;
            }
            Step::Returns if self.answers("Pip") => {
                if self.window.value(chat::DRAFT) != NEXT {
                    return Err("The draft did not stay with its job.");
                }
                self.keyboard(0x1b, false, false)?;
                if !self.home || !self.window.value(chat::DRAFT).is_empty() {
                    return Err("Esc did not go home.");
                }
                self.step = Step::Refreshes;
                self.refresh()?;
            }
            Step::Refreshes if self.settled() => {
                return if rows == QUIET && self.listed(LIST) == QUIET && self.home {
                    Ok(true)
                } else {
                    Err("Refresh lost the jobs.")
                };
            }
            Step::Loses if self.away => {
                self.step = Step::Waits;
                return self.stands(rows, false);
            }
            Step::Waits if self.settled() => return self.stands(rows, true),
            _ => {}
        }
        Ok(false)
    }
    /// All that stood before the engine went away stands, and he can send only while it is there.
    fn stands(&self, rows: usize, there: bool) -> Outcome<bool> {
        let kept = rows == QUIET
            && self.listed(LIST) == QUIET
            && self.town.revision == self.jobs.revision
            && self.window.value(chat::DRAFT) == NEXT;
        let said = self.window.value(chat::NOTE) == COMING_BACK;
        if !kept || said == there || self.window.enabled(chat::SEND) != there {
            return Err("The engine went away for a moment and the window did not stay as it was.");
        }
        Ok(there)
    }
    /// The first minute opens on its own card, in the message box's place, or on none.
    fn check_first(&self, card: &str, rows: usize) -> Outcome<bool> {
        let shown = |id: i32| town::shown(self.window.0, id);
        let jobs = if matches!(card, "engine" | "update") {
            QUIET
        } else {
            0
        };
        if !self.home || !shown(SKY) || rows != jobs {
            return Err("The first minute should open at home.");
        }
        if card == "project" {
            return if shown(chat::DRAFT) && !shown(GATE) {
                Ok(true)
            } else {
                Err("With a creature and no project the message box works at once.")
            };
        }
        let Some(answers) = gate::answers() else {
            return Ok(false);
        };
        let (expected, figures) = match card {
            "engine" | "consent" => (2, 0),
            // The card that follows its own answer only tells, and has no key.
            "update" => (0, 0),
            "program" => (1, 0),
            _ => (1, 4),
        };
        // Whom he may pick must have come into the town before they can be told apart there.
        let there = (0..figures).all(|i| scene::marker_of(&gate::key_of(i)).is_some());
        let to_come = card == "update" && answers > 0;
        if (figures == gate::figures() && !there) || motion::opening() || to_come {
            return Ok(false);
        }
        if answers != expected
            || figures != gate::figures()
            || shown(chat::DRAFT)
            || !shown(GATE)
            || !(0..answers).all(|i| shown(GATE_ANSWER + i))
            || shown(GATE_NAME) != (figures > 0)
        {
            return Err("The card does not stand in the message box's place.");
        }
        Ok(true)
    }
    /// Writes in the message box as he would: the words, the caret after them, and the box's
    /// own telling that they changed.
    fn types(&mut self, words: &str) -> Outcome {
        const EM_SETSEL: u32 = 0xb1;
        self.window.text(chat::DRAFT, words);
        let end = words.encode_utf16().count();
        self.window.send(chat::DRAFT, EM_SETSEL, end, end as isize);
        self.command(chat::DRAFT, 0x300)
    }
    /// What the seam last noted for the sample's editor: the file and line it would have been
    /// started with, as `--goto` takes them. None while the last thing noted is something else.
    fn noted_editor(&self) -> Option<String> {
        let Some(Start::Program { program, args }) = self.outside.last() else {
            return None;
        };
        match args.as_slice() {
            [Arg::Plain(flag), Arg::Plain(at)]
                if flag == "--goto" && program.ends_with("Cursor.exe") =>
            {
                Some(at.clone())
            }
            _ => None,
        }
    }
    /// The open job is this creature's, and its conversation has come.
    fn answers(&self, short: &str) -> bool {
        self.chat.who().0 == short && self.chat.ready() && !self.chat.body.lines.is_empty()
    }
}
