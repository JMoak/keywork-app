//! The build's own check, on the sample: the window finds, opens, writes, shows what changed, and
//! comes home, each step once the reader has answered the one before.

use super::*;

const FOUND: &str = "invitation";
const SAID: &str = "When does the garden open? \u{1f33f}";
const ANSWER: &str = "Doors open at 6:30 pm.";
const NEXT: &str = "Next draft";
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
    Writes,
    Shows,
    Leaves,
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
                self.step = Step::Writes;
                self.window.text(chat::DRAFT, SAID);
                self.command(chat::SEND, 0)?;
                if !self.chat.waits() {
                    return Err("The message did not leave.");
                }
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
                self.step = Step::Leaves;
                let job = self.job_of("Moss")?;
                self.open_job(&job)?;
            }
            Step::Leaves if self.answers("Moss") => {
                if !self.window.value(chat::DRAFT).is_empty() {
                    return Err("One job's draft came along to another.");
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
    /// The open job is this creature's, and its conversation has come.
    fn answers(&self, short: &str) -> bool {
        self.chat.who().0 == short && self.chat.ready() && !self.chat.body.lines.is_empty()
    }
}
