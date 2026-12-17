use super::*;
use crate::conversation::{Creature, Event, MAX_DRAFT, Quiet, prompt};
use std::collections::HashMap;

mod review;

pub(super) const TALK: i32 = 112;
const FEED: i32 = 113;
const WHO: i32 = 114;
const ROSTER: i32 = 115;
const TRANSCRIPT: i32 = 116;
const HISTORY: i32 = 117;
const LABEL: i32 = 118;
const DRAFT: i32 = 119;
const SEND: i32 = 120;
const REVIEW: i32 = 121;
const NOTE: i32 = 122;
const CANCEL: i32 = 123;
const DENY: i32 = 124;
const ALLOW: i32 = 125;
pub(super) const REVIEW_TIMER: usize = 2;
pub(super) const CHAT_RESULT: i32 = 143;
pub(super) const PROMPT: i32 = 153;
const FEED_CONTROLS: &[i32] = &[
    FIND_LABEL, SEARCH, REFRESH, COUNT, LIST, TITLE, DETAIL, READ, BACK, STATUS,
];
const CHAT_CONTROLS: &[i32] = &[
    WHO, ROSTER, FEED, TRANSCRIPT, HISTORY, LABEL, DRAFT, SEND, REVIEW, NOTE,
];
const DECISIONS: &[i32] = &[CANCEL, DENY, ALLOW];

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
    body: String,
    ask: Option<(u64, String)>,
    quiet: Option<Quiet>,
}

pub(super) fn add_controls(t: &mut Template) {
    const TAB: u32 = 0x10000;
    t.add(WHO, 0x82, "Chat &with", 0, false);
    t.add(ROSTER, 0x85, "", TAB | 0x0020_0213, false);
    t.add(FEED, 0x80, "&Back", TAB, false);
    t.add(CHAT_RESULT, 0x80, "Open result", TAB, false);
    t.add(TRANSCRIPT, 0x82, "&Conversation", 0, false);
    t.add(HISTORY, 0x81, "", TAB | 0x0020_0844, true);
    t.add(LABEL, 0x82, "&Message    ·    Ctrl+Enter to send", 0, false);
    t.add(PROMPT, 0x82, "", 13 | 0x100, false);
    t.add(DRAFT, 0x81, "", TAB | 0x0020_1044, true);
    t.add(SEND, 0x80, "&Send", TAB, false);
    t.add(REVIEW, 0x80, "&Review request", TAB, false);
    t.add(CANCEL, 0x80, "Cancel", TAB, false);
    t.add(DENY, 0x80, "Deny", TAB, false);
    t.add(ALLOW, 0x80, "Allow once", TAB, false);
    t.add(NOTE, 0x82, "", 0x80, false);
}

pub(super) fn notification(id: i32, code: usize) -> bool {
    matches!(
        (id, code),
        (ROSTER, 1)
            | (DRAFT, 0x300)
            | (
                FEED | SEND | REVIEW | CANCEL | DENY | ALLOW | CHAT_RESULT | PROMPT,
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
    if !matches!(id, HISTORY | DRAFT) || !town::shown(w, id) {
        return;
    }
    unsafe {
        let edit = GetDlgItem(w, id);
        let mut r = Rect::default();
        SendMessageW(edit, 0xb2, 0, &mut r as *mut Rect as isize);
        let lines = SendMessageW(edit, 0xba, 0, 0);
        let dpi = GetDpiForWindow(w).max(96) as isize;
        let line = (if id == HISTORY { 19 } else { 16 }) * dpi / 96;
        let needed =
            !town::shown(w, SKY) || (lines > 1 && lines * line > (r.bottom - r.top) as isize);
        if needed != (GetWindowLongW(edit, -16) & 0x0020_0000 != 0) {
            ShowScrollBar(edit, 1, i32::from(needed));
        }
    }
}

pub(super) fn layout_beside(
    w: Handle,
    x: i32,
    top: i32,
    width: i32,
    height: i32,
    place: &impl Fn(i32, i32, i32, i32, i32),
) {
    if !town::shown(w, HISTORY) {
        return;
    }
    if town::shown(w, CANCEL) {
        place(TRANSCRIPT, x, top, width, 44);
        place(HISTORY, x, top + 44, width, height - top - 136);
        place(NOTE, x, height - 90, width, 34);
        let step = width / 3;
        for (i, id) in DECISIONS.iter().enumerate() {
            place(*id, x + i as i32 * step, height - 50, step - 4, 38);
        }
        return;
    }
    let bottom = height - 58;
    let review = town::shown(w, REVIEW);
    let label = town::shown(w, LABEL);
    let note = bottom
        - if review {
            47
        } else if label {
            23
        } else {
            39
        };
    place(HISTORY, x, top, width, note - top - 2);
    place(
        NOTE,
        x + 8,
        note,
        width
            - if review {
                160
            } else if label {
                151
            } else {
                16
            },
        bottom - note,
    );
    place(LABEL, x + width - 141, bottom - 23, 141, 21);
    place(REVIEW, x + width - 146, bottom - 39, 146, 32);
    place(PROMPT, x, bottom, 20, 42);
    place(DRAFT, x + 20, bottom, width - 61, 42);
    place(SEND, x + width - 41, bottom, 41, 42);
}

pub(super) fn layout_chat(
    w: Handle,
    width: i32,
    height: i32,
    place: &impl Fn(i32, i32, i32, i32, i32),
) -> bool {
    let shown = |id| unsafe { GetWindowLongW(GetDlgItem(w, id), -16) & 0x10000000 != 0 };
    if !shown(HISTORY) {
        return false;
    }
    let full = width - 36;
    let buttons = height - 94;
    place(WHO, 18, 10, full - 140, 22);
    let extra = if shown(CHAT_RESULT) { 131 } else { 0 };
    place(ROSTER, 18, 29, full - 102 - extra, 250);
    place(CHAT_RESULT, width - 243, 37, 123, 34);
    place(FEED, width - 112, 37, 94, 34);
    place(TRANSCRIPT, 18, 87, full, 21);
    place(NOTE, 18, buttons + 43, full, 46);
    if shown(CANCEL) {
        place(HISTORY, 18, 112, full, buttons - 124);
        place(CANCEL, 18, buttons, 102, 35);
        place(DENY, width - 246, buttons, 88, 35);
        place(ALLOW, width - 150, buttons, 132, 35);
    } else {
        let draft = (height / 6).clamp(45, 130);
        place(HISTORY, 18, 112, full, buttons - draft - 163);
        place(LABEL, 18, buttons - draft - 36, full, 22);
        place(DRAFT, 18, buttons - draft - 11, full, draft);
        place(SEND, 18, buttons, 96, 35);
        place(REVIEW, 123, buttons, 151, 35);
        place(CLOSE, width - 113, buttons, 95, 35);
    }
    true
}

impl Window {
    pub(super) fn visible(&self, ids: &[i32], show: bool) {
        for &id in ids {
            unsafe {
                ShowWindow(self.child(id), if show { 8 } else { 0 });
            }
        }
    }
    pub(super) fn hide_feed(&self) {
        self.visible(FEED_CONTROLS, false);
        self.visible(&[CLOSE, CHAT_RESULT], false);
    }
    pub(super) fn feed_controls(&self, feed: bool) {
        self.visible(&[CHAT_RESULT, PROMPT], false);
        self.visible(FEED_CONTROLS, feed);
        self.visible(CHAT_CONTROLS, !feed);
        self.visible(DECISIONS, false);
        self.repaint(town::HEADER);
        self.visible(&[CLOSE], true);
        self.send(DRAFT, 0x00c5, 65535, 0);
        self.send(HISTORY, 0x00c5, 150000, 0);
        layout(self.0);
    }
    fn hint(&self) {
        if town::shown(self.0, town::SKY) && town::shown(self.0, DRAFT) {
            let short = self.send(NOTE, 0x000e, 0, 0) <= 20 && !town::shown(self.0, REVIEW);
            if town::shown(self.0, LABEL) != short {
                self.visible(&[LABEL], short);
                layout(self.0);
            }
        }
    }
    pub(super) fn note(&self, message: &str) {
        self.text(NOTE, message);
        self.hint();
    }
    fn transcript(&self, body: &str, reset: bool) {
        let top = self.send(HISTORY, 0xce, 0, 0);
        let lines = self.send(HISTORY, 0xba, 0, 0);
        let mut a = 0u32;
        let mut b = 0u32;
        self.send(
            HISTORY,
            0xb0,
            (&mut a as *mut u32) as usize,
            (&mut b as *mut u32) as isize,
        );
        let mut rect = Rect::default();
        unsafe {
            GetClientRect(self.child(HISTORY), &mut rect);
        }
        let line_height = (unsafe { GetDpiForWindow(self.0) } as i32 * 19 / 96).max(1);
        let follow = reset || (a == b && top + (rect.bottom / line_height) as isize >= lines - 1);
        self.text(HISTORY, body);
        if follow {
            self.send(HISTORY, 0xb1, body.encode_utf16().count(), -1);
            self.send(HISTORY, 0xb7, 0, 0);
        } else {
            self.send(HISTORY, 0xb1, a as usize, b as isize);
            self.send(HISTORY, 0xb6, 0, top - self.send(HISTORY, 0xce, 0, 0));
        }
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
                wide("Stead Native").as_ptr(),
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
            .chain([&CHAT_RESULT])
            .any(|&id| self.window.child(id) == focus)
    }
    pub(super) fn focus_draft(&self) {
        self.window.focus(DRAFT);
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
                    .note("Conversation unavailable. F5 refreshes the town.");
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
        self.window.feed_controls(false);
        self.window.visible(&[REVIEW], false);
        if self.town.open {
            self.window
                .visible(&[WHO, ROSTER, FEED, TRANSCRIPT, CLOSE], false);
            self.window.visible(&[PROMPT], true);
            self.draw_town();
        }
        self.load_chat()
    }
    pub(super) fn load_chat(&mut self) -> Outcome {
        self.chat.ready = false;
        self.sync_result();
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
        self.window
            .focus(if self.town.open { HISTORY } else { FEED });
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
    pub(super) fn sync_result(&self) {
        if !self.chat.open {
            return;
        }
        let has = self.chat.quiet.is_none()
            && self.chat.ready
            && self
                .chat
                .selected
                .as_deref()
                .and_then(|key| self.town.result_for(key))
                .is_some();
        if town::shown(self.window.0, CHAT_RESULT) != has {
            self.window.visible(&[CHAT_RESULT], has);
            layout(self.window.0);
        }
    }
    pub(super) fn leave_chat(&mut self) -> Outcome {
        if self.chat.quiet.is_some() {
            self.finish_review();
            return Ok(());
        }
        if self.busy() {
            return Ok(());
        }
        self.save_draft();
        if self.connected {
            self.reader
                .send(format!("talk-close {}", self.chat.epoch))?;
        }
        self.chat.open = false;
        self.chat.ready = false;
        self.chat.ask = None;
        self.window.feed_controls(true);
        if self.town.from_chat {
            self.town_view();
        } else {
            self.window.focus(LIST);
        }
        Ok(())
    }
    fn busy(&self) -> bool {
        if self.chat.pending.is_none() {
            return false;
        }
        self.window
            .note("Waiting for the server to confirm your message.");
        true
    }
    fn switch_creature(&mut self, index: usize) -> Outcome {
        if self.busy() || self.chat.quiet.is_some() || index >= self.chat.people.len() {
            return Ok(());
        }
        self.save_draft();
        self.chat.turn += 1;
        self.chat.ready = false;
        self.chat.ask = None;
        self.chat.body.clear();
        let key = self.chat.people[index].key.clone();
        self.window.send(ROSTER, 0x14e, index, 0);
        self.window
            .text(DRAFT, self.chat.drafts.get(&key).map_or("", String::as_str));
        self.chat.selected = Some(key);
        self.sync_result();
        self.window.send(
            DRAFT,
            0xb1,
            self.window.value(DRAFT).encode_utf16().count(),
            -1,
        );
        self.window.enable(DRAFT, true);
        self.window.enable(REVIEW, false);
        self.window.visible(&[REVIEW], false);
        self.window.enable(SEND, false);
        self.window.text(HISTORY, "Loading conversation…");
        self.window.note(if self.sample {
            "Offline sample   ·   Replies are scripted"
        } else {
            "Connecting…"
        });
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
        self.chat.body.clear();
        self.finish_review();
        self.window.enable(ROSTER, false);
        self.sync_result();
        self.window.text(
            HISTORY,
            "Disconnected. Press F5 to reconnect. Your draft stays in this window.",
        );
        self.window.note(if uncertain {
            "Send unconfirmed. Check the conversation before sending again."
        } else {
            "Offline   ·   F5 reconnects"
        });
        self.sync_controls();
    }
    fn sync_controls(&self) {
        let draft = self.window.value(DRAFT);
        let too_long = draft.encode_utf16().count() > MAX_DRAFT;
        let idle = self.chat.pending.is_none();
        self.window.enable(
            SEND,
            self.chat.ready && idle && !too_long && !draft.trim().is_empty(),
        );
        let review = self.chat.open && self.chat.quiet.is_none() && self.chat.ask.is_some();
        if town::shown(self.window.0, REVIEW) != review {
            self.window.visible(&[REVIEW], review);
            layout(self.window.0);
        }
        self.window.enable(REVIEW, self.chat.ask.is_some() && idle);
        self.window.enable(
            ROSTER,
            self.chat.quiet.is_none()
                && idle
                && !self.chat.people.is_empty()
                && !self.chat.reconnecting,
        );
        self.window.hint();
        scroll_bar(self.window.0, DRAFT);
        self.window.text(
            LABEL,
            if self.town.open && too_long {
                "Over 8,000 chars"
            } else if self.town.open {
                "Ctrl+Enter to send"
            } else if too_long {
                "&Message   ·   Shorten to 8,000 characters to send"
            } else {
                "&Message   ·   Ctrl+Enter to send"
            },
        );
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

    pub(super) fn chat_key(
        &mut self,
        key: usize,
        ctrl: bool,
        focus: Handle,
        repeat: bool,
    ) -> Outcome<bool> {
        if ctrl && key == 0x57 {
            unsafe {
                PostMessageW(self.window.0, ACTION, CLOSE as usize, 0);
            }
            return Ok(true);
        }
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
            0x1b if self.town.open => self.window.focus(camera::ISO),
            0x1b => self.leave_chat()?,
            0x54 if ctrl && !repeat => self.leave_chat()?,
            0x0d if ctrl && focus == self.window.child(DRAFT) => self.send_chat()?,
            0x75 => self.window.focus(if focus == self.window.child(DRAFT) {
                HISTORY
            } else {
                DRAFT
            }),
            0x74 if !self.busy() => {
                self.chat_disconnected();
                self.refresh()?;
            }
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
                    let from_chat = self.town.from_chat;
                    self.town.from_chat = false;
                    self.leave_chat()?;
                    self.navigate(LATEST)?;
                    self.town.return_to_chat = self.reading;
                    self.town.from_chat = from_chat;
                }
            }
            FEED | 2 => self.leave_chat()?,
            PROMPT => self.focus_draft(),
            SEND => self.send_chat()?,
            DRAFT => self.sync_controls(),
            REVIEW => self.start_review(),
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
                        return Err("Could not display the conversation list.");
                    }
                }
                self.chat.people = people;
                self.sync_portraits();
                if self.chat.people.is_empty() {
                    self.window
                        .text(HISTORY, "No conversations available. Press F5 to refresh.");
                    return Ok(false);
                }
                self.window.enable(ROSTER, true);
                self.switch_creature(index)?;
                if !self.check
                    && unsafe { GetFocus() }
                        == self
                            .window
                            .child(if self.town.open { HISTORY } else { FEED })
                {
                    self.window.focus(DRAFT);
                }
            }
            Event::Chat(e, t, ready, body) if (e, t) == (epoch, turn) => {
                if !ready {
                    self.chat.ask = None;
                    self.finish_review();
                }
                if self.chat.quiet.is_none() && body != self.chat.body {
                    self.window.transcript(&body, self.chat.body.is_empty());
                }
                if ready && !self.chat.ready {
                    self.window.note(if self.town.open && self.sample {
                        "Scripted replies"
                    } else if self.town.open {
                        "Esc to town"
                    } else if self.sample {
                        "Offline sample   ·   Scripted replies   ·   Esc goes back"
                    } else {
                        "F6 switches panes   ·   Esc goes back"
                    });
                } else if !ready {
                    self.window
                        .note("Waiting for a connection   ·   F5 reconnects");
                }
                self.chat.ready = ready;
                self.sync_result();
                self.chat.body = body;
                self.sync_controls();
                if self.check && self.sample && ready && self.feed.revision > 1 {
                    if self.chat.serial == 0 {
                        self.window.text(DRAFT, "When does the garden open? 🌿");
                        self.send_chat()?;
                        self.window.text(DRAFT, "Next draft");
                    } else if self.chat.pending.is_none()
                        && self.chat.body.contains("Doors open at 6:30 pm.")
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
                            || self.window.value(town::HEADLINE) != "Event requirements"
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
                        self.leave_chat()?;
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
                    self.window.note(&message);
                    self.sync_controls();
                }
            }
            Event::Notice(e, t, text) if e == epoch && (t == turn || t == 0) => {
                self.window.note(&text);
            }
            Event::Ask(e, t, sequence, text) if (e, t) == (epoch, turn) => {
                self.finish_review();
                self.chat.ask = (!text.is_empty()).then_some((sequence, text));
                self.sync_controls();
                self.window.note(if self.chat.ask.is_some() {
                    "Permission requested   ·   Choose Review request to inspect it."
                } else {
                    "No pending request on this conversation."
                });
            }
            _ => {}
        }
        Ok(false)
    }
}
