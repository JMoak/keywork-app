use super::*;

impl App {
    pub(super) fn start_review(&mut self) {
        if !self.chat.ready || self.chat.pending.is_some() {
            return;
        }
        let Some((_, text)) = &self.chat.ask else {
            return;
        };
        self.window
            .visible(&[FEED, LABEL, DRAFT, SEND, REVIEW, CLOSE, PROMPT], false);
        self.window.visible(DECISIONS, true);
        self.window.visible(&[TRANSCRIPT], true);
        self.window.visible(&[CHAT_RESULT], false);
        self.window.enable(ROSTER, false);
        self.window.text(
            TRANSCRIPT,
            "Permission request   ·   Check the action before answering",
        );
        self.window.text(HISTORY, text);
        self.window.send(HISTORY, 0xb1, 0, 0);
        self.window.send(HISTORY, 0xb7, 0, 0);
        layout(self.window.0);
        self.window.focus(CANCEL);
        self.chat.quiet = Some(Quiet::new(Instant::now()));
        self.reset_review();
    }
    pub(in crate::win32) fn reset_review(&mut self) {
        if let Some(quiet) = &mut self.chat.quiet {
            *quiet = Quiet::new(Instant::now());
            self.window.enable(ALLOW, false);
            self.window.enable(DENY, false);
            self.window
                .note("Check the request   ·   Esc cancels without answering");
            if unsafe { SetTimer(self.window.0, REVIEW_TIMER, 100, 0) } == 0 {
                self.finish_review();
                self.window
                    .note("Review unavailable. Open the full app to respond.");
            }
        }
    }
    pub(super) fn record_review_key(&mut self) {
        if let Some(quiet) = self.chat.quiet.as_mut() {
            quiet.key(Instant::now());
        }
    }
    fn can_answer(&self) -> bool {
        self.chat.ready
            && self.chat.ask.is_some()
            && self
                .chat
                .quiet
                .as_ref()
                .is_some_and(|q| q.ready(Instant::now()))
            && unsafe { GetForegroundWindow() == self.window.0 }
    }
    pub(in crate::win32) fn arm_review(&self) {
        if self.can_answer() {
            unsafe {
                KillTimer(self.window.0, REVIEW_TIMER);
            }
            self.window.enable(DENY, true);
            self.window.enable(ALLOW, true);
            self.window
                .note("This action only   ·   Cancel leaves the request pending");
        }
    }
    pub(super) fn finish_review(&mut self) {
        if self.chat.quiet.take().is_none() {
            return;
        }
        unsafe {
            KillTimer(self.window.0, REVIEW_TIMER);
        }
        self.window.visible(DECISIONS, false);
        self.window
            .visible(&[FEED, LABEL, DRAFT, SEND, REVIEW, CLOSE], true);
        if self.town.open {
            self.window.visible(&[TRANSCRIPT, FEED, CLOSE], false);
            self.window.visible(&[PROMPT], true);
        }
        self.window.text(TRANSCRIPT, "&Conversation");
        layout(self.window.0);
        self.window.transcript(&self.chat.body, true);
        self.sync_controls();
        self.sync_result();
        self.window.focus(DRAFT);
        self.window.note("F6 switches panes   ·   Esc goes back");
    }
    pub(super) fn answer(&mut self, allow: bool) -> Outcome {
        if !self.can_answer() {
            return Ok(());
        }
        let Some((sequence, _)) = self.chat.ask.take() else {
            return Ok(());
        };
        self.finish_review();
        self.window
            .note("Checking the current request with Keywork…");
        let verdict = if allow { "allow" } else { "deny" };
        self.reader.send(format!(
            "talk-answer {} {} {sequence} {verdict}",
            self.chat.epoch, self.chat.turn
        ))
    }
}
