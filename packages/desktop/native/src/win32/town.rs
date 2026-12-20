use super::*;
use crate::model::Resident;
pub(super) const HOME: i32 = 131;
pub(super) const UPDATES: i32 = 132;
pub(super) const SKY: i32 = 133;
pub(super) const FIRST: i32 = 134;
pub(super) const LAST: i32 = 136;
pub(super) const BEFORE: i32 = 137;
pub(super) const AFTER: i32 = 138;
pub(super) const HEADLINE: i32 = 139;
pub(super) const LATEST: i32 = 140;
pub(super) const VISIT: i32 = 141;
pub(super) const CLOCK: usize = 3;

#[derive(Default)]
pub(super) struct Town {
    pub(super) open: bool,
    pub(super) tools: bool,
    pub(super) lines: [String; 3],
    pub(super) place: Option<scene::Place>,
    pub(super) target: Option<String>,
    residents: Vec<Resident>,
    pub(super) revision: u64,
    selected: usize,
    pub(super) camera: camera::Camera,
}

pub(super) fn controls(t: &mut Template) {
    camera::controls(t);
    for id in FIRST..=LAST {
        t.add(id, 0x80, "", 0x10000, false);
    }
    t.add(BEFORE, 0x80, "Previous", 0x10000, false);
    t.add(AFTER, 0x80, "Next", 0x10000, false);
    t.add(SKY, 0x82, "Town", 13 | 0x100 | 0x0400_0000 | 0x10000, false);
    t.add(HEADLINE, 0x82, "Your town", 13, false);
    t.add(LATEST, 0x80, "Open result", 0x10000, false);
    t.add(VISIT, 0x80, "Chat", 0x10000, false);
}

pub(super) fn shown(w: Handle, id: i32) -> bool {
    unsafe { GetWindowLongW(GetDlgItem(w, id), -16) & 0x10000000 != 0 }
}
impl Town {
    pub(super) fn name_for(&self, key: &str) -> Option<&str> {
        self.residents
            .iter()
            .find(|p| p.key == key)
            .map(|p| p.name.as_str())
    }
    pub(super) fn portrait_for(&self, key: &str) -> Option<usize> {
        self.residents
            .iter()
            .find(|p| p.key == key)
            .map(Resident::portrait)
    }
    pub(super) fn result_for(&self, key: &str) -> Option<usize> {
        self.residents
            .iter()
            .position(|p| p.key == key && p.row.is_some())
    }
    pub(super) fn select(&mut self, index: usize) {
        self.selected = index;
    }
}

impl App {
    fn page(&self) -> usize {
        self.town.selected / 3 * 3
    }
    pub(super) fn first_conversation(&mut self) -> Outcome {
        if self.town.open && !self.chat.open && !self.town.residents.is_empty() {
            self.town.target = self
                .town
                .residents
                .get(self.town.selected)
                .map(|p| p.key.clone());
            self.open_chat()?;
        }
        Ok(())
    }
    pub(super) fn update_tools(&mut self) {
        let show = self.town.open
            && !self.reviewing()
            && (room::pointing() || room::town_focus(self.window.0));
        if self.town.tools != show {
            self.town.tools = show;
            self.compose();
            self.window.repaint(&[SKY]);
        }
    }
    pub(super) fn compose(&self) {
        let count = self.town.residents.len();
        self.window.text(
            TOGGLE_DETAIL,
            if self.reading && self.reader_list {
                "File"
            } else if self.reading || self.summary {
                "List"
            } else {
                "Details"
            },
        );
        room::arrange(
            &self.window,
            room::State {
                tools: self.town.tools && !self.reviewing(),
                people: count.saturating_sub(self.page()).min(3) as i32,
                paging: count > 3,
                reading: self.reading,
                reader_list: self.reader_list,
                next_file: self.reading && self.page.files > 1,
                revisions: self.reading && self.page.revisions > 1,
                sample: self.sample,
                feed: self.expanded,
                chat: self.chat.open,
                reviewing: self.reviewing(),
                review_choice: self.chat.review_choice,
                ask: self.has_request(),
                waiting: self.show_waiting(),
                result: self.has_result(),
                note: self.window.send(chat::NOTE, 0xe, 0, 0) > 0,
                draft: self.window.send(chat::DRAFT, 0xe, 0, 0) > 0,
                lines: room::draft_lines(self.window.0),
                summary: self.summary,
            },
        );
    }
    pub(super) fn name_town(&self) {
        let mut name = self.town.camera.description();
        for person in self.town.residents.iter().skip(self.page()).take(3) {
            name.push_str(". ");
            name.push_str(scene::caption(person).trim_end_matches('.'));
        }
        if let Err(reason) = self
            .names
            .label(SKY, &name)
            .and_then(|_| self.town.camera.name_controls(&self.names))
        {
            self.window.note(reason);
        }
    }
    pub(super) fn draw_town(&self) {
        let t = &self.town;
        let start = self.page();
        let people = &t.residents[start..t.residents.len().min(start + 3)];
        let selected = t.residents.get(t.selected);
        let current = self.connected && !self.loading && self.feed.revision == t.revision;
        let hint = if self.loading || self.connected && !current {
            "Finding your creatures…"
        } else if !self.connected {
            "Choose a running workspace"
        } else {
            "No conversations yet"
        };
        scene::set(self.window.0, people, t.selected - start, start, hint);
        for i in 0..3 {
            let id = FIRST + i;
            let resident = people.get(i as usize);
            self.window
                .text(id, resident.map_or("", |r| r.name.as_str()));
            if let Some(person) = resident
                && let Err(reason) = self.names.label(id, &scene::caption(person))
            {
                self.window.note(reason);
            }
        }
        let label = if let Some(p) = selected {
            format!("Chat with {}", p.name)
        } else if self.connected {
            "View feed".into()
        } else {
            "Workspace…".into()
        };
        self.window.text(VISIT, &label);
        self.window.text(
            HEADLINE,
            &selected.map_or_else(|| hint.to_owned(), scene::caption),
        );
        self.name_town();
        self.window
            .enable(VISIT, !self.loading && (selected.is_none() || current));
        self.compose();
        self.window
            .repaint(&[SKY, FIRST, FIRST + 1, LAST, HEADLINE]);
    }

    pub(super) fn residents(&mut self, revision: u64, people: Vec<Resident>) {
        if !self.connected
            || self.feed.revision != revision
            || people
                .iter()
                .any(|p| p.row.is_some_and(|index| index >= self.feed.entries.len()))
        {
            return;
        }
        let active = self.town_key_in_use();
        let key = active.or_else(|| {
            self.town
                .residents
                .get(self.town.selected)
                .map(|r| r.key.as_str())
        });
        let selected = people.iter().position(|r| Some(r.key.as_str()) == key);
        if active.is_some() && selected.is_none() {
            // A removed resident must never leave an active composer under another name.
            self.chat_disconnected();
            self.window
                .note("Conversation unavailable. Try again (F5).");
        }
        self.town.selected = selected.unwrap_or(0);
        self.town.revision = revision;
        let same_roster = !people.is_empty()
            && self.town.residents.len() == people.len()
            && self.town.residents.iter().zip(&people).all(|(old, new)| {
                old.key == new.key && old.name == new.name && old.portrait() == new.portrait()
            });
        self.town.camera.new_revision(same_roster);
        let previous = self.feed.selected;
        let top = self.window.send(LIST, LB_GETTOPINDEX, 0, 0) as usize;
        let anchor = self
            .feed
            .shown
            .get(top)
            .map(|&i| self.feed.entries[i].key.clone());
        if self.feed.bind_authors(&people) {
            self.show(anchor, self.reading);
            if self.reading
                && previous == self.feed.selected
                && let Some(entry) = self.feed.selected.and_then(|i| self.feed.entries.get(i))
            {
                scene::bind_portrait(BYLINE, self.feed.portrait(entry));
                let name = self.feed.name(entry);
                self.window.text(BYLINE, name);
                let file = self.window.value(FILENAME);
                if let Err(reason) = self
                    .names
                    .label(DETAIL, &format!("{name}, {file}, read only"))
                {
                    self.window.text(STATUS, reason);
                }
            }
        }
        self.town.residents = people;
        self.sync_portraits();
        self.draw_town();
        self.window.repaint(&[LIST]);
    }
    pub(super) fn clear_town(&mut self) {
        self.release_pointer();
        scene::clear_frames();
        self.feed.authors.clear();
        scene::bind_portrait(BYLINE, None);
        scene::bind_portrait(chat::REVIEW, None);
        self.town = Town {
            open: self.town.open,
            ..Town::default()
        };
        self.schedule_town();
        self.draw_town();
    }
    pub(super) fn town_view(&mut self) {
        self.town.open = true;
        self.expanded = false;
        self.town.camera.sync(&self.window);
        self.draw_town();
        self.window.focus(WORKSPACE);
        self.refresh_motion();
    }
    pub(super) fn refresh_motion(&mut self) {
        let animate = paint::motion();
        self.town.camera.set_motion(animate);
        self.schedule_town();
    }
    pub(super) fn navigate(&mut self, id: i32) -> Outcome {
        if self.reviewing() {
            return Ok(());
        }
        if id == WORKSPACE {
            if self.may_leave() {
                self.choose()?;
            }
            return Ok(());
        }
        match id {
            HOME => {
                self.town.tools = true;
                self.compose();
                self.window.focus(camera::LEFT);
            }
            UPDATES => {
                if self.reading {
                    self.focus_feed(false);
                } else if !shown(self.window.0, LIST) {
                    self.expand_feed()?;
                } else {
                    self.window.focus(LIST);
                }
            }
            LATEST => {
                self.back()?;
                if self.loading || self.town.revision != self.feed.revision {
                    return Ok(());
                }
                let Some(row) = self
                    .town
                    .residents
                    .get(self.town.selected)
                    .and_then(|p| p.row)
                else {
                    return Ok(());
                };
                if !self.feed.shown.contains(&row) {
                    self.window.text(SEARCH, "");
                    self.feed.filter(String::new());
                }
                self.feed.selected = Some(row);
                self.show(None, false);
                self.open()?;
            }
            TALK | VISIT => {
                self.back()?;
                self.expanded = false;
                self.first_conversation()?;
                self.compose();
                if self.chat.open {
                    self.focus_draft();
                } else if !self.connected && id == VISIT {
                    self.choose()?;
                } else if id == VISIT {
                    self.expand_feed()?;
                } else {
                    self.window.focus(WORKSPACE);
                }
            }
            _ => {}
        }
        Ok(())
    }
    pub(super) fn pick_feed(&mut self) -> Outcome {
        if self.town.revision != self.feed.revision {
            return Ok(());
        }
        let Some(row) = self.feed.selected else {
            return Ok(());
        };
        let Some(entry) = self.feed.entries.get(row) else {
            return Ok(());
        };
        let key = self.feed.conversation(entry);
        let index = self
            .town
            .residents
            .iter()
            .position(|p| Some(p.key.as_str()) == key);
        if let Some(index) = index {
            self.select_resident(index)?;
        }
        Ok(())
    }
    pub(super) fn follow_roster(&mut self, key: &str) {
        if let Some(index) = self.town.residents.iter().position(|p| p.key == key) {
            self.town.selected = index;
            self.draw_town();
        }
    }
    pub(super) fn scene_press(&mut self, target: scene::Hit) -> Outcome {
        if self.loading || self.town.revision != self.feed.revision {
            return Ok(());
        }
        let mapped = self.town.camera.mapped();
        if mapped {
            self.move_camera(camera::MAP)?;
        }
        match target {
            scene::Hit::Resident(key) => self.pick_key(&key)?,
            scene::Hit::House if !mapped => self.navigate(TALK)?,
            scene::Hit::Storehouse if !mapped => self.expand_feed()?,
            _ => {}
        }
        Ok(())
    }
    fn pick_key(&mut self, key: &str) -> Outcome {
        if let Some(index) = self.town.residents.iter().position(|p| p.key == key) {
            self.pick(index)?;
        }
        Ok(())
    }
    fn pick(&mut self, index: usize) -> Outcome {
        self.back()?;
        self.expanded = false;
        self.select_resident(index)?;
        self.town.tools = true;
        self.compose();
        room::fit_labels(self);
        self.window.focus(FIRST + (self.town.selected % 3) as i32);
        Ok(())
    }
    fn select_resident(&mut self, index: usize) -> Outcome {
        if self.loading || self.town.revision != self.feed.revision {
            return Ok(());
        }
        if let Some(resident) = self.town.residents.get(index) {
            let key = resident.key.clone();
            if self.chat.open && !self.aim_chat(&key)? {
                return Ok(());
            }
            self.town.selected = index;
            self.town.camera.greet(index);
            self.first_conversation()?;
            self.draw_town();
        }
        Ok(())
    }
    pub(super) fn town_press(&mut self, id: i32) -> Outcome {
        let count = self.town.residents.len();
        let start = self.page();
        match id {
            FIRST..=LAST => {
                if let Some(key) = scene::resident_key((id - FIRST) as usize) {
                    self.pick_key(&key)?;
                }
            }
            BEFORE if count > 0 => self.pick(if start == 0 { count - 1 } else { start - 3 })?,
            AFTER if count > 0 => self.pick(if start + 3 >= count { 0 } else { start + 3 })?,
            camera::EYE => self.lens_key(0x45)?,
            camera::ANGLE => self.lens_key(0x43)?,
            camera::VIEW | camera::FLAT..=camera::LIGHT => self.move_camera(id)?,
            LATEST | VISIT => self.navigate(id)?,
            _ => {}
        }
        Ok(())
    }
    pub(super) fn town_key(&mut self, key: usize, ctrl: bool, focus: Handle) -> Outcome<bool> {
        let count = self.town.residents.len();
        let name = (FIRST..=LAST).find(|&i| self.window.child(i) == focus);
        if key == 0x0d
            && let Some(id) = name
        {
            self.town_press(id)?;
            self.navigate(VISIT)?;
            return Ok(true);
        }
        match key {
            0x26 | 0x28 | 0x4a | 0x4b if !ctrl && self.town_ready() => {
                let forward = matches!(key, 0x28 | 0x4a);
                if let Some(place) = scene::step_place(self.town.place.as_ref(), forward) {
                    if let Err(reason) = self.names.description(SKY, &place.line) {
                        self.window.note(reason);
                    }
                    self.window.focus(SKY);
                    access::announce(self.window.0, &place.line, false);
                    self.town.place = Some(place);
                }
            }
            0x0d if !ctrl && focus == self.window.child(SKY) && self.town_ready() => {
                if let Some(place) = self.town.place.take() {
                    if let Err(reason) = self.names.description(SKY, "") {
                        self.window.note(reason);
                    }
                    if let Some(hit) = place.hit {
                        self.scene_press(hit)?;
                    }
                }
            }
            0x4d if !ctrl => self.move_camera(camera::MAP)?,
            0x56 if !ctrl => self.move_camera(camera::VIEW)?,
            0x49 | 0x43 | 0x45 if !ctrl => self.lens_key(key)?,
            0x54 if !ctrl => self.move_camera(camera::STYLE)?,
            0x4c if !ctrl => self.move_camera(camera::LIGHT)?,
            0x1b if self.town.camera.mapped() => self.move_camera(camera::MAP)?,
            0xdb | 0x25 if !ctrl && (name.is_none() || key == 0xdb) => {
                self.move_camera(camera::LEFT)?
            }
            0xdd | 0x27 if !ctrl && (name.is_none() || key == 0xdd) => {
                self.move_camera(camera::RIGHT)?
            }
            0x25 if count > 0 => self.pick((self.town.selected + count - 1) % count)?,
            0x27 if count > 0 => self.pick((self.town.selected + 1) % count)?,
            0x1b => self.navigate(TALK)?,
            _ => return Ok(false),
        }
        Ok(true)
    }
}

impl Window {
    pub(super) fn repaint(&self, ids: &[i32]) {
        for &id in ids {
            let child = self.child(id);
            if child != 0 {
                unsafe {
                    InvalidateRect(child, std::ptr::null(), 0);
                }
            }
        }
    }
}
