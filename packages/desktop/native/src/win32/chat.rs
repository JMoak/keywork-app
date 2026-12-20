use super::*;
use crate::conversation::{Creature, Event, MAX_DRAFT, Quiet, prompt};
use std::collections::HashMap;

mod review;

pub(super) const TALK: i32 = 112;
pub(super) const FEED: i32 = 113;
pub(super) const ROSTER: i32 = 115;
pub(super) const TRANSCRIPT: i32 = 116;
pub(super) const HISTORY: i32 = 117;
pub(super) const DRAFT: i32 = 119;
pub(super) const SEND: i32 = 120;
pub(super) const REVIEW: i32 = 121;
pub(super) const NOTE: i32 = 122;
pub(super) const CANCEL: i32 = 123;
pub(super) const DENY: i32 = 124;
pub(super) const ALLOW: i32 = 125;
pub(super) const REVIEW_TIMER: usize = 2;
pub(super) const CHAT_RESULT: i32 = 143;
pub(super) const ASK_YES: i32 = 154;
pub(super) const ASK_SHOW: i32 = 155;
pub(super) const ASK_NO: i32 = 156;
pub(super) const REQUEST_BUTTONS: [(i32, &str); 3] = [
    (ASK_YES, "Review before allowing once (y)"),
    (ASK_SHOW, "Show request"),
    (ASK_NO, "Review before denying (n)"),
];

const CHAT_CONTROLS: &[i32] = &[ROSTER, CHAT_RESULT, HISTORY, DRAFT, SEND, REVIEW];

#[derive(Default)]
pub(super) struct Chat {
    pub(super) open: bool,
    pub(super) reconnecting: bool,
    epoch: u64,
    turn: u64,
    serial: u64,
    people: Vec<Creature>,
    selected: Option<String>,
    drafts: HashMap<String, String>,
    pending: Option<String>,
    ready: bool,
    body: crate::conversation::Transcript,
    steps: Vec<crate::conversation::Step>,
    ask: Option<(u64, String)>,
    quiet: Option<Quiet>,
    pub(super) review_choice: i32,
}

pub(super) fn add_controls(t: &mut Template) {
    const TAB: u32 = 0x10000;
    t.add(ROSTER, 0x85, "", TAB | 0x0020_0213, false);
    t.add(FEED, 0x80, "&Back", TAB, false);
    t.add(CHAT_RESULT, 0x80, "Open result", TAB, false);
    t.add(TRANSCRIPT, 0x82, "&Conversation", 0, false);
    t.add(HISTORY, 0x81, "", TAB | 0x0020_0844, true);
    t.add(DRAFT, 0x81, "", TAB | 0x0020_1044, true);
    t.add(SEND, 0x80, "&Send", TAB, false);
    t.add(REVIEW, 0x80, "&Review request", TAB, false);
    t.add(CANCEL, 0x80, "Cancel", TAB, false);
    t.add(DENY, 0x80, "Deny", TAB, false);
    t.add(ALLOW, 0x80, "Allow once", TAB, false);
    t.add(NOTE, 0x82, "", 0x80, false);
    for (id, name) in REQUEST_BUTTONS {
        t.add(id, 0x80, name, TAB, false);
    }
}

pub(super) fn notification(id: i32, code: usize) -> bool {
    matches!(
        (id, code),
        (ROSTER, 1)
            | (DRAFT, 0x300)
            | (
                FEED | SEND | REVIEW | CANCEL | DENY | ALLOW | CHAT_RESULT | ASK_YES..=ASK_NO,
                0
            )
    )
}

#[link(name = "user32")]
unsafe extern "system" {
    fn ShowScrollBar(window: Handle, bar: i32, show: i32) -> i32;
}

// Win32 reserves a full scroll track even for one line in a multiline edit.
// Restore it as soon as content needs scrolling, including after a resize.
pub(super) fn scroll_bar(w: Handle, id: i32) {
    if !matches!(id, HISTORY | DRAFT | DETAIL) || !town::shown(w, id) {
        return;
    }
    unsafe {
        let edit = GetDlgItem(w, id);
        let mut r = Rect::default();
        SendMessageW(edit, 0xb2, 0, &mut r as *mut Rect as isize);
        let lines = SendMessageW(edit, 0xba, 0, 0);
        let dpi = GetDpiForWindow(w).max(96) as isize;
        let line = (if id == HISTORY { 22 } else { 20 }) * dpi / 96;
        let needed = if id == DRAFT {
            GetClientRect(edit, &mut r);
            lines > 1 && lines * line > r.bottom as isize
        } else {
            lines > 1 && lines * line > (r.bottom - r.top) as isize
        };
        show_scroll(edit, needed);
    }
}

fn scroll_bar_changed(w: Handle) -> bool {
    let style = || unsafe { GetWindowLongW(GetDlgItem(w, DRAFT), -16) };
    let before = style();
    scroll_bar(w, DRAFT);
    style() != before
}

pub(super) fn show_scroll(edit: Handle, needed: bool) {
    unsafe {
        if needed != (GetWindowLongW(edit, -16) & 0x0020_0000 != 0) {
            ShowScrollBar(edit, 1, i32::from(needed));
        }
    }
}

impl Window {
    pub(super) fn init_chat(&self) {
        self.send(DRAFT, 0x00c5, 65535, 0);
        self.send(HISTORY, 0x435, 0, 150000);
    }
    pub(super) fn note(&self, message: &str) {
        self.text(NOTE, message);
        room::note(self.0, !message.is_empty());
    }
}

impl App {
    pub(super) fn clear_chat_controls(&self) {
        self.window.text(DRAFT, "");
        self.window.text(HISTORY, "");
        self.window.send(ROSTER, 0x14b, 0, 0);
    }
    fn save_draft(&mut self) {
        if let Some(key) = &self.chat.selected {
            let text = self.window.value(DRAFT);
            if text.is_empty() {
                self.chat.drafts.remove(key);
            } else {
                self.chat.drafts.insert(key.clone(), text);
            }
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
        self.chat.quiet.is_some()
    }
    pub(super) fn in_conversation(&self, focus: Handle) -> bool {
        CHAT_CONTROLS
            .iter()
            .any(|&id| self.window.child(id) == focus)
    }
    pub(super) fn focus_draft(&self) {
        self.window.focus(if self.chat.selected.is_some() {
            DRAFT
        } else {
            HISTORY
        });
    }
    pub(super) fn live_chat(&self) -> Option<&str> {
        self.chat
            .ready
            .then_some(self.chat.selected.as_deref())
            .flatten()
    }
    pub(super) fn town_key_in_use(&self) -> Option<&str> {
        if self.town.open && self.chat.open {
            self.town
                .target
                .as_deref()
                .or(self.chat.selected.as_deref())
        } else {
            None
        }
    }
    pub(super) fn aim_chat(&mut self, key: &str) -> Outcome<bool> {
        if !self.may_leave() || self.chat.reconnecting {
            return Ok(false);
        }
        if self.chat.people.is_empty() {
            self.town.target = Some(key.to_owned());
        } else if self.chat.selected.as_deref() != Some(key) {
            let Some(index) = self.chat.people.iter().position(|p| p.key == key) else {
                self.window
                    .note("Conversation unavailable. Try again (F5).");
                return Ok(false);
            };
            self.switch_creature(index)?;
        }
        Ok(true)
    }
    pub(super) fn open_chat(&mut self) -> Outcome {
        if self.loading || !self.connected || self.chat.open {
            return Ok(());
        }
        self.back()?;
        self.chat.open = true;
        self.compose();
        self.load_chat()
    }
    pub(super) fn load_chat(&mut self) -> Outcome {
        self.chat.ready = false;
        self.compose();
        self.chat.epoch += 1;
        self.chat.reconnecting = false;
        self.chat.people.clear();
        self.window.send(ROSTER, 0x14b, 0, 0);
        self.window.enable(ROSTER, false);
        self.window.enable(DRAFT, false);
        self.window.enable(REVIEW, false);
        self.window.enable(SEND, false);
        self.window.text(HISTORY, "Loading conversations…");
        self.window
            .note("Select a creature to read its conversation.");

        self.reader.send(format!("talk {}", self.chat.epoch))
    }
    pub(super) fn may_leave(&self) -> bool {
        self.chat.quiet.is_none() && !self.busy()
    }
    pub(super) fn sync_portraits(&self) {
        if !self.chat.open {
            return;
        }
        for (i, person) in self.chat.people.iter().enumerate() {
            let skin = self
                .town
                .portrait_for(&person.key)
                .map_or(0, |index| index + 1);
            self.window.send(ROSTER, 0x151, i, skin as isize);
        }
        self.window.repaint(&[ROSTER]);
    }
    pub(super) fn has_result(&self) -> bool {
        self.chat.ready
            && self
                .chat
                .selected
                .as_deref()
                .and_then(|key| self.town.result_for(key))
                .is_some()
    }
    pub(super) fn has_request(&self) -> bool {
        self.chat.ask.is_some()
    }
    fn busy(&self) -> bool {
        if self.chat.pending.is_none() {
            return false;
        }
        self.window
            .note("Waiting for the server to confirm your message.");
        true
    }
    fn name_conversation(&self, index: usize) -> Outcome {
        let name = self.chat.people.get(index).map_or_else(
            || "Conversation".to_owned(),
            |person| format!("Conversation with {}", person.label),
        );
        self.names.label(HISTORY, &name)
    }
    fn switch_creature(&mut self, index: usize) -> Outcome {
        if self.busy() || self.chat.quiet.is_some() || index >= self.chat.people.len() {
            return Ok(());
        }
        self.save_draft();
        self.chat.turn += 1;
        self.chat.ready = false;
        self.chat.ask = None;
        self.chat.body = Default::default();
        self.chat.steps.clear();
        let key = self.chat.people[index].key.clone();
        self.window.send(ROSTER, 0x14e, index, 0);
        self.window
            .text(DRAFT, self.chat.drafts.get(&key).map_or("", String::as_str));
        self.follow_roster(&key);
        self.chat.selected = Some(key);
        self.compose();
        self.window.send(
            DRAFT,
            0xb1,
            self.window.value(DRAFT).encode_utf16().count(),
            -1,
        );
        self.window.enable(DRAFT, true);
        self.window.enable(REVIEW, false);
        self.window.enable(SEND, false);
        self.window.text(HISTORY, "Loading conversation…");
        self.window.repaint(&[ROSTER]);
        self.window
            .note(self.name_conversation(index).err().unwrap_or(""));
        self.reader.send(format!(
            "talk-pick {} {} {index}",
            self.chat.epoch, self.chat.turn
        ))
    }
    pub(super) fn chat_disconnected(&mut self) {
        if !self.chat.open {
            return;
        }
        self.save_draft();
        let uncertain = self.chat.pending.take().is_some();
        self.chat.ask = None;
        self.chat.ready = false;
        self.chat.reconnecting = true;
        self.chat.body = Default::default();
        self.chat.steps.clear();
        self.finish_review();
        self.window.enable(ROSTER, false);
        self.compose();
        self.window.text(
            HISTORY,
            "Not connected. Try again (F5). Your draft stays in this window.",
        );
        self.window.note(if uncertain {
            "Send unconfirmed. Check the conversation before sending again."
        } else {
            READER_OFFLINE
        });
        self.sync_controls();
    }
    fn sync_controls(&self) {
        let draft = self.window.value(DRAFT);
        room::draft(self.window.0, !draft.is_empty());
        let too_long = draft.encode_utf16().count() > MAX_DRAFT;
        let idle = self.chat.pending.is_none();
        self.window.enable(
            SEND,
            self.chat.ready && idle && !too_long && !draft.trim().is_empty(),
        );
        self.enable_question(
            self.chat.ask.is_some() && self.chat.ready || self.waiting().is_some(),
        );
        self.window.enable(
            ROSTER,
            self.chat.quiet.is_none()
                && idle
                && !self.chat.people.is_empty()
                && !self.chat.reconnecting,
        );
        if too_long {
            self.window
                .note("Shorten the draft to 8,000 characters to send.");
        } else if self.window.value(NOTE).starts_with("Shorten the draft") {
            self.window.note("");
        }
        if scroll_bar_changed(self.window.0) {
            paint::pad(self.window.0);
        }
        self.window.repaint(&[DRAFT, SEND]);
    }
    fn send_chat(&mut self) -> Outcome {
        if !self.chat.ready || self.chat.pending.is_some() || self.chat.quiet.is_some() {
            return Ok(());
        }
        let draft = self.window.value(DRAFT);
        let choice = self.window.send(ROSTER, 0x147, 0, 0) as usize;
        if self.chat.people.get(choice).map(|p| &p.key) != self.chat.selected.as_ref() {
            return Ok(());
        }
        let Some(encoded) = prompt(&draft) else {
            return Ok(());
        };
        self.chat.serial += 1;
        self.reader.send(format!(
            "talk-send {} {} {} {encoded}",
            self.chat.epoch, self.chat.turn, self.chat.serial
        ))?;
        self.chat.pending = Some(draft);
        self.window.note("Sending…");
        self.window.focus(DRAFT);
        self.sync_controls();
        Ok(())
    }

    pub(super) fn chat_key(&mut self, key: usize, ctrl: bool, focus: Handle) -> Outcome<bool> {
        if self.chat.quiet.is_some() {
            if !matches!(key, 0x10..=0x12 | 0x5b | 0x5c) {
                self.record_review_key();
            }
            if key == 0x1b {
                self.finish_review();
                return Ok(true);
            }
            return Ok(false);
        }
        if focus == self.window.child(ROSTER) && self.window.send(ROSTER, 0x157, 0, 0) != 0 {
            return Ok(false);
        }
        match key {
            0x1b if focus == self.window.child(DRAFT) => self.window.focus(SKY),
            0x1b => self.navigate(HOME)?,
            0x0d if ctrl && focus == self.window.child(DRAFT) => self.send_chat()?,
            0x75 => self.window.focus(if focus == self.window.child(DRAFT) {
                HISTORY
            } else {
                DRAFT
            }),
            _ => return Ok(false),
        }
        Ok(true)
    }
    pub(super) fn chat_command(&mut self, id: i32) -> Outcome {
        if self.chat.quiet.is_some() {
            return match id {
                ALLOW | DENY => self.answer(id == ALLOW),
                CANCEL | 2 => {
                    self.finish_review();
                    Ok(())
                }
                _ => Ok(()),
            };
        }
        match id {
            ROSTER => {
                let index = self.window.send(ROSTER, 0x147, 0, 0);
                if index >= 0
                    && self
                        .chat
                        .people
                        .get(index as usize)
                        .is_some_and(|p| Some(&p.key) != self.chat.selected.as_ref())
                {
                    self.switch_creature(index as usize)?;
                }
            }
            CHAT_RESULT if self.may_leave() => {
                if self.town.revision != self.feed.revision {
                    return Ok(());
                }
                if let Some(index) = self
                    .chat
                    .selected
                    .as_deref()
                    .and_then(|key| self.town.result_for(key))
                {
                    self.town.select(index);
                    self.navigate(LATEST)?;
                }
            }
            FEED | 2 => self.navigate(TALK)?,
            SEND => self.send_chat()?,
            DRAFT => self.sync_controls(),
            REVIEW | ASK_YES..=ASK_NO if town::shown(self.window.0, id) => {
                if self.chat.ask.is_some() {
                    self.start_review(id);
                } else if let Some((row, _, _)) = self.waiting() {
                    self.visit_request(row)?;
                }
            }
            _ => {}
        }
        Ok(())
    }
    pub(super) fn handle_chat(&mut self, event: Event) -> Outcome<bool> {
        if !self.chat.open || self.chat.reconnecting {
            return Ok(false);
        }
        let epoch = self.chat.epoch;
        let turn = self.chat.turn;
        match event {
            Event::Roster(e, people) if e == epoch => {
                let target = self.town.target.take();
                let requested = target.as_ref().or(self.chat.selected.as_ref());
                let index = people.iter().position(|p| Some(&p.key) == requested);
                if (target.is_some() || self.town.open && requested.is_some()) && index.is_none() {
                    self.window
                        .text(HISTORY, "This conversation is no longer available.");
                    self.window
                        .note("Press F5 to refresh or Ctrl+2 to open Feed.");
                    return Ok(false);
                }
                let index = index.unwrap_or(0);
                for (i, p) in people.iter().enumerate() {
                    if self
                        .window
                        .send(ROSTER, 0x143, 0, wide(&p.label).as_ptr() as isize)
                        != i as isize
                    {
                        self.chat.people.clear();
                        self.window.send(ROSTER, 0x14b, 0, 0);
                        self.chat_disconnected();
                        self.window
                            .text(HISTORY, "Could not display the conversation list.");
                        self.window
                            .note("Press F5 to refresh or Ctrl+2 to open Feed.");
                        return Ok(false);
                    }
                }
                self.chat.people = people;
                paint::roster_width(self.window.0);
                self.sync_portraits();
                if self.chat.people.is_empty() {
                    self.window
                        .text(HISTORY, "No conversations available. Press F5 to refresh.");
                    return Ok(false);
                }
                self.window.enable(ROSTER, true);
                self.switch_creature(index)?;
                if !self.check
                    && unsafe { GetFocus() } == self.window.child(WORKSPACE)
                    && !self.expanded
                    && !self.reading
                {
                    self.window.focus(HISTORY);
                }
            }
            Event::Steps(e, t, steps)
                if (e, t) == (epoch, turn) && self.chat.ready && self.chat.steps != steps =>
            {
                self.chat.steps = steps;
                if self.chat.quiet.is_none() {
                    self.window
                        .messages(&self.chat.body, &self.chat.steps, false);
                }
            }
            Event::Replied(e, t) if (e, t) == (epoch, turn) && self.chat.ready => {
                access::announce(
                    self.window.0,
                    &format!("{} replied", self.chat.body.name),
                    false,
                );
            }
            Event::Chat(e, t, ready, body) if (e, t) == (epoch, turn) => {
                if !ready {
                    self.chat.steps.clear();
                    self.chat.ask = None;
                    self.finish_review();
                }
                if self.chat.quiet.is_none() && body != self.chat.body {
                    self.window
                        .messages(&body, &self.chat.steps, self.chat.body.lines.is_empty());
                }
                if ready && !self.chat.ready && self.window.value(NOTE) != access::NAME_ERROR {
                    self.window.note("");
                } else if !ready {
                    self.window.note(READER_OFFLINE);
                }
                let changed = ready && self.chat.ready && body != self.chat.body;
                self.chat.ready = ready;
                if ready
                    && self.sample
                    && self.sample_request
                    && self.chat.ask.is_none()
                    && self.window.send(ROSTER, 0x147, 0, 0) == 1
                {
                    let request = "asks to read invitation.md\r\nOffline sample. No file will be opened.\r\n\r\nFile\r\n│ invitation.md";
                    self.set_request(0, request.to_owned());
                }
                if changed && let Some(reason) = body.ending() {
                    access::announce(self.window.0, reason, false);
                }
                self.compose();
                self.chat.body = body;
                self.sync_controls();
                if self.check_chat && ready {
                    if self.chat.serial == 0 {
                        self.window.text(DRAFT, "When does the garden open? 🌿");
                        self.send_chat()?;
                        self.window.text(DRAFT, "Next draft");
                    } else if self.chat.pending.is_none()
                        && self.chat.body.lines.iter().any(|line| {
                            line.role == crate::conversation::Role::Assistant
                                && line.text.contains("Doors open at 6:30 pm.")
                        })
                    {
                        if self.window.value(DRAFT) != "Next draft"
                            || !self.window.value(HISTORY).contains("🌿")
                        {
                            return Err("The sample did not complete the native conversation.");
                        }
                        // A town selection must switch the conversation without reusing
                        // its neighbour's draft, even before the next reply arrives.
                        self.town_press(town::FIRST + 1)?;
                        if !town::shown(self.window.0, SKY)
                            || !town::shown(self.window.0, HISTORY)
                            || !self.window.value(DRAFT).is_empty()
                            || self.window.value(town::HEADLINE)
                                != "Moss delivered Event requirements."
                        {
                            return Err(
                                "Town selection lost the thread or exposed a different draft.",
                            );
                        }
                        self.town_press(town::FIRST)?;
                        if self.window.value(DRAFT) != "Next draft" {
                            return Err("Returning to Pip lost the unsent draft.");
                        }
                        self.window.text(DRAFT, "");
                        self.navigate(HOME)?;
                        if !self.town.open {
                            return Err("Leaving Chat did not restore Town.");
                        }
                        return Ok(self.feed.position() == Some(0));
                    }
                }
            }
            Event::Sent(e, t, serial, accepted, message)
                if (e, t, serial) == (epoch, turn, self.chat.serial) =>
            {
                if let Some(draft) = self.chat.pending.take() {
                    if accepted && self.window.value(DRAFT) == draft {
                        self.window.text(DRAFT, "");
                    }
                    self.save_draft();
                    self.window.note(if accepted && self.sample {
                        ""
                    } else {
                        &message
                    });
                    self.sync_controls();
                }
            }
            Event::Notice(e, t, text) if e == epoch && (t == turn || t == 0) => {
                self.window.note(&text);
            }
            Event::Ask(e, t, sequence, text) if (e, t) == (epoch, turn) => {
                self.set_request(sequence, text);
            }
            _ => {}
        }
        Ok(false)
    }
}
