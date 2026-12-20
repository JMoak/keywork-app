use super::*;

impl App {
    pub(super) fn waiting(&self) -> Option<(usize, &str, &str)> {
        if self.has_request()
            || !self.connected
            || self.loading
            || self.town.revision != self.feed.revision
        {
            return None;
        }
        self.feed
            .entries
            .iter()
            .enumerate()
            .find_map(|(index, entry)| {
                let who = self.feed.name(entry);
                if self.sample && self.sample_request && who == "Moss" {
                    return Some((index, who, "asks to read invitation.md"));
                }
                if entry.state != "needs-you" {
                    return None;
                }
                let question = entry.request_line().unwrap_or("Review request?");
                Some((index, who, question))
            })
    }
    pub(in crate::win32) fn show_waiting(&self) -> bool {
        let Some((row, who, question)) = self.waiting() else {
            return false;
        };
        scene::bind_portrait(REVIEW, self.feed.portrait(&self.feed.entries[row]));
        let label = paint::request_text(who, question);
        if self.window.value(REVIEW) != label {
            if self.sample {
                access::announce(self.window.0, &format!("{who} {question}"), true);
            }
            self.window.text(REVIEW, &label);
        }
        self.enable_question(true);
        true
    }
    pub(super) fn enable_question(&self, enabled: bool) {
        for id in [REVIEW, ASK_YES, ASK_SHOW, ASK_NO] {
            self.window
                .enable(id, enabled && self.chat.pending.is_none());
        }
    }
    pub(super) fn visit_request(&mut self, row: usize) -> Outcome {
        if !self.may_leave() || self.chat.reconnecting {
            return Ok(());
        }
        if !self.feed.shown.contains(&row) {
            self.window.text(SEARCH, "");
            self.feed.filter(String::new());
        }
        self.feed.selected = Some(row);
        self.show(None, false);
        let before = self.chat.turn;
        self.pick_feed()?;
        if before == self.chat.turn {
            self.expanded = true;
            self.focus_feed(true);
        } else {
            self.window.focus(HISTORY);
        }
        Ok(())
    }
    pub(in crate::win32) fn current_question(&self) -> Option<(&str, &str)> {
        Some((
            self.chat.selected.as_deref()?,
            self.chat.ask.as_ref()?.1.lines().next()?,
        ))
    }
    pub(super) fn set_request(&mut self, sequence: u64, text: String) {
        self.finish_review();
        let question = text.lines().next().unwrap_or("");
        let index = self.window.send(ROSTER, 0x147, 0, 0) as usize;
        let who = self
            .chat
            .people
            .get(index)
            .map(|person| self.town.name_for(&person.key).unwrap_or(&person.label))
            .unwrap_or("Request");
        if !text.is_empty()
            && self.chat.ask.as_ref().map(|ask| ask.0) != Some(sequence)
            && !self
                .feed
                .held_requests
                .as_ref()
                .unwrap_or(&self.feed.entries)
                .iter()
                .any(|entry| {
                    entry.state == "needs-you"
                        && entry.request_line() == Some(question)
                        && self
                            .chat
                            .selected
                            .as_deref()
                            .is_some_and(|key| self.feed.conversation(entry) == Some(key))
                })
        {
            access::announce(self.window.0, &format!("{who} {question}"), true);
        }
        scene::bind_portrait(REVIEW, None);
        self.window
            .text(REVIEW, &paint::request_text(who, question));
        self.chat.ask = (!text.is_empty()).then(|| (sequence, format!("{who} {text}")));
        self.sync_controls();
        self.compose();
    }
    pub(in crate::win32) fn request_key(&self, key: usize, focus: Handle) -> Option<i32> {
        if !town::shown(self.window.0, ASK_SHOW)
            || focus == self.window.child(DRAFT)
            || focus == self.window.child(ROSTER)
            || focus == self.window.child(SEARCH)
            || focus == self.window.child(LIST)
            || !self.window.enabled(ASK_SHOW)
        {
            return None;
        }
        review_shortcut(key)
    }
    pub(super) fn start_review(&mut self, choice: i32) {
        if !self.chat.ready || self.chat.pending.is_some() {
            return;
        }
        let Some((_, text)) = &self.chat.ask else {
            return;
        };
        if self.names.label(HISTORY, "Permission request").is_err() {
            self.window
                .note("Review unavailable. Open the full app to respond.");
            return;
        }
        self.chat.review_choice = choice;
        self.chat.quiet = Some(Quiet::new(Instant::now()));
        self.compose();
        self.window.enable(ROSTER, false);
        self.window.text(
            TRANSCRIPT,
            match choice {
                ASK_YES => "Review before allowing once",
                ASK_NO => "Review before denying",
                _ => "Permission request   ·   Check the action before answering",
            },
        );
        self.window.review_text(text);
        self.window.send(HISTORY, 0xb1, 0, 0);
        self.window.send(HISTORY, 0xb7, 0, 0);
        layout(self.window.0);
        self.window.focus(CANCEL);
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
        self.chat.review_choice = 0;
        unsafe {
            KillTimer(self.window.0, REVIEW_TIMER);
        }
        self.compose();
        let _ = self.name_conversation(self.window.send(ROSTER, 0x147, 0, 0) as usize);
        self.window.text(TRANSCRIPT, "&Conversation");
        layout(self.window.0);
        self.window
            .messages(&self.chat.body, &self.chat.steps, true);
        self.sync_controls();
        self.compose();
        self.window.focus(DRAFT);
        self.window.note("");
    }
    pub(super) fn answer(&mut self, allow: bool) -> Outcome {
        if !self.can_answer() {
            return Ok(());
        }
        let Some((sequence, _)) = self.chat.ask.take() else {
            return Ok(());
        };
        self.finish_review();
        if self.sample {
            self.sample_request = false;
            if self.reader.busy {
                let verdict = if allow { "allow" } else { "deny" };
                self.reader.send(format!(
                    "talk-answer {} {} {sequence} {verdict}",
                    self.chat.epoch, self.chat.turn
                ))?;
            }
            self.compose();
            self.window.note(if allow {
                "Sample allowed once. No action ran."
            } else {
                "Sample denied. No action ran."
            });
            return Ok(());
        }
        self.window.note("Checking the current request with Stead…");
        let verdict = if allow { "allow" } else { "deny" };
        self.reader.send(format!(
            "talk-answer {} {} {sequence} {verdict}",
            self.chat.epoch, self.chat.turn
        ))
    }
}

fn review_shortcut(key: usize) -> Option<i32> {
    match key {
        0x59 => Some(ASK_YES),
        0x4e => Some(ASK_NO),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_yes_and_no_shortcuts_enter_review() {
        assert_eq!(review_shortcut(b'Y' as usize), Some(ASK_YES));
        assert_eq!(review_shortcut(b'N' as usize), Some(ASK_NO));
        assert_eq!(review_shortcut(b'S' as usize), None);
    }
}
