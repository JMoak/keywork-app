use super::*;
use crate::model::Resident;
pub(super) const BRAND: i32 = 130;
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
pub(super) const MODE: i32 = 142;
pub(super) const CLOCK: usize = 3;
pub(super) const TOWN_ONLY: &[i32] = &[
    SKY,
    FIRST,
    FIRST + 1,
    LAST,
    BEFORE,
    AFTER,
    HEADLINE,
    LATEST,
    VISIT,
];
pub(super) const HEADER: &[i32] = &[BRAND, HOME, UPDATES, TALK, WORKSPACE, MODE];

#[derive(Default)]
pub(super) struct Town {
    pub(super) open: bool,
    pub(super) from_result: bool,
    pub(super) from_chat: bool,
    pub(super) return_to_chat: bool,
    pub(super) target: Option<String>,
    residents: Vec<Resident>,
    pub(super) revision: u64,
    selected: usize,
    pub(super) camera: camera::Camera,
}

pub(super) fn header(t: &mut Template, sample: bool) {
    t.add(BRAND, 0x82, "Stead", 13, false);
    t.add(HOME, 0x80, "Town", 0x10000, false);
    t.add(UPDATES, 0x80, "Feed", 0x10000, false);
    t.add(TALK, 0x80, "Chat", 0x10000, false);
    t.add(
        MODE,
        0x82,
        if sample {
            "Offline sample"
        } else {
            "Local workspace"
        },
        13,
        false,
    );
    t.add(WORKSPACE, 0x80, "&Workspace…", 0x10000, false);
}
pub(super) fn controls(t: &mut Template) {
    camera::controls(t);
    t.add(SKY, 0x82, "Town", 13 | 0x100 | 0x0400_0000, false);
    for id in FIRST..=LAST {
        t.add(id, 0x80, "", 0x10000, false);
    }
    t.add(BEFORE, 0x80, "Previous", 0x10000, false);
    t.add(AFTER, 0x80, "Next", 0x10000, false);
    t.add(HEADLINE, 0x82, "Your town", 13, false);
    t.add(LATEST, 0x80, "Open result", 0x10000, false);
    t.add(VISIT, 0x80, "Chat", 0x10000, false);
}

pub(super) fn shown(w: Handle, id: i32) -> bool {
    unsafe { GetWindowLongW(GetDlgItem(w, id), -16) & 0x10000000 != 0 }
}
pub(super) fn layout_header(width: i32, place: &impl Fn(i32, i32, i32, i32, i32)) -> i32 {
    let small = width < 670;
    let tiny = width < 525;
    let step = if tiny {
        72
    } else if small {
        83
    } else {
        96
    };
    let x = if tiny {
        width / 2 - 3 * step / 2
    } else if width < 800 {
        142
    } else {
        width / 2 - 3 * step / 2
    };
    let h = if small { 55 } else { 66 };
    let y = (h - 36) / 2;
    place(
        BRAND,
        if tiny { 12 } else { 24 },
        y - 1,
        if tiny { 38 } else { 115 },
        38,
    );
    place(HOME, x, y, step - 4, 36);
    place(UPDATES, x + step, y, step - 4, 36);
    place(TALK, x + 2 * step, y, step - 4, 36);
    if width >= 915 {
        place(MODE, width - 293, y, 142, 36);
    } else {
        place(MODE, -5, -5, 1, 1);
    }
    if width >= 715 {
        place(WORKSPACE, width - 151, y, 127, 36);
    } else {
        place(WORKSPACE, width - 57, y, 42, 36);
    }
    h
}
pub(super) fn layout_town(
    w: Handle,
    width: i32,
    height: i32,
    place: &impl Fn(i32, i32, i32, i32, i32),
) {
    let stacked = width < 760;
    let left = if stacked {
        width
    } else {
        (width * 60 / 100).min(width - 350)
    };
    let bottom = if stacked {
        (height / 2).min(height - 218)
    } else {
        height
    };
    let sky = bottom
        - if stacked {
            89
        } else {
            (height / 5).clamp(114, 142)
        };
    place(SKY, 0, 0, left, sky + camera::BAND);
    camera::layout(left, sky, place);
    let margin = if stacked { 12 } else { left / 12 };
    let y = bottom - if stacked { 30 } else { 52 };
    let result = shown(w, LATEST) || shown(w, chat::CHAT_RESULT);
    place(
        HEADLINE,
        margin,
        y,
        left - 2 * margin - if result { 108 } else { 0 },
        28,
    );
    for id in [LATEST, chat::CHAT_RESULT] {
        place(id, left - margin - 105, y, 105, 28);
    }

    let x = if stacked { 10 } else { left + 6 };
    let top = if stacked { bottom } else { 10 };
    let space = width - x - if stacked { 10 } else { 22 };
    let count = (FIRST..=LAST).filter(|id| shown(w, *id)).count().max(1) as i32;
    let page = if shown(w, BEFORE) { 23 } else { 0 };
    let workspace = if space < 308 { 32 } else { 88 };
    let slot = ((space - 2 * page - workspace - 53) / count).min(94);
    place(BEFORE, x, top, page, 28);
    for i in 0..count {
        place(FIRST + i, x + page + i * slot, top, slot, 28);
    }
    place(AFTER, x + page + count * slot, top, page, 28);
    place(UPDATES, x + space - workspace - 49, top, 46, 28);
    place(WORKSPACE, x + space - workspace, top, workspace, 28);
    place(VISIT, x, top + 52, space.min(212), 36);
    chat::layout_beside(w, x, top + 34, space, height, place);
}

impl Town {
    pub(super) fn portrait_for(&self, key: &str) -> Option<usize> {
        self.residents.iter().find(|p| p.key == key).map(|p| p.skin)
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
    pub(super) fn sample_conversation(&mut self) -> Outcome {
        if self.sample && self.town.open && !self.chat.open && !self.town.residents.is_empty() {
            self.navigate(VISIT)?;
            self.window.focus(camera::ISO);
        }
        Ok(())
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
        scene::set(people, t.selected - start, start, hint);
        if !t.open {
            return;
        }
        for i in 0..3 {
            let id = FIRST + i;
            let resident = people.get(i as usize);
            self.window
                .text(id, resident.map_or("", |r| r.name.as_str()));
            self.window.visible(&[id], resident.is_some());
        }
        self.window.visible(&[BEFORE, AFTER], t.residents.len() > 3);
        self.window.visible(
            &[LATEST],
            !self.chat.open && selected.is_some_and(|r| r.row.is_some()),
        );
        self.window.visible(&[VISIT], !self.chat.open);
        self.window.enable(LATEST, current);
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
            selected.map_or(hint, |r| {
                if r.title.is_empty() {
                    &r.name
                } else {
                    &r.title
                }
            }),
        );
        self.window
            .enable(VISIT, !self.loading && (selected.is_none() || current));
        layout(self.window.0);
        self.window.repaint(TOWN_ONLY);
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
                .note("Conversation unavailable. Press F5 to reconnect.");
        }
        self.town.selected = selected.unwrap_or(0);
        self.town.revision = revision;
        self.town.camera.reset();
        scene::bind_portraits(&people, &self.feed);
        self.town.residents = people;
        self.sync_result();
        self.sync_portraits();
        self.draw_town();
        self.window.repaint(&[LIST]);
    }
    pub(super) fn clear_town(&mut self) {
        self.release_pointer();
        scene::clear_frames();
        scene::bind_portraits(&[], &self.feed);
        self.town = Town {
            open: self.town.open,
            from_chat: self.town.open && self.chat.open,
            ..Town::default()
        };
        self.draw_town();
    }
    pub(super) fn town_view(&mut self) {
        self.town.open = true;
        self.town.from_result = false;
        self.town.return_to_chat = false;
        self.town.from_chat = false;
        self.window.feed_controls(true);
        self.window.hide_feed();
        self.window.visible(&[BRAND, HOME, TALK, MODE], false);
        self.window.visible(&[SKY, HEADLINE, VISIT], true);
        self.window.visible(camera::CONTROLS, true);
        self.town.camera.sync(&self.window);
        self.draw_town();
        self.window.repaint(HEADER);
        self.window.focus(camera::ISO);
        if !self.check {
            unsafe {
                SetTimer(
                    self.window.0,
                    CLOCK,
                    if paint::motion() { 32 } else { 250 },
                    0,
                );
            }
        }
    }
    fn feed_view(&mut self) {
        unsafe {
            KillTimer(self.window.0, CLOCK);
        }
        self.release_pointer();
        self.town.open = false;
        self.window.visible(HEADER, true);
        self.window.visible(TOWN_ONLY, false);
        self.window.visible(camera::CONTROLS, false);
        self.window.feed_controls(true);
        self.window.repaint(HEADER);
        self.window.focus(LIST);
    }
    pub(super) fn navigate(&mut self, id: i32) -> Outcome {
        if self.reviewing() {
            return Ok(());
        }
        if self.town.open && self.chat.open {
            match id {
                HOME => {
                    self.window.focus(camera::ISO);
                    return Ok(());
                }
                TALK | VISIT => {
                    self.focus_draft();
                    return Ok(());
                }
                LATEST => return self.chat_command(chat::CHAT_RESULT),
                _ => {}
            }
        }
        if id == WORKSPACE && self.chat.open {
            if self.may_leave() {
                self.choose()?;
            }
            return Ok(());
        }
        if self.chat.open {
            if id == TALK || !self.may_leave() {
                return Ok(());
            }
            self.town.from_chat = false;
            self.leave_chat()?;
        }
        let was_home = self.town.open;
        if id == HOME {
            self.back()?;
            self.town_view();
            return self.sample_conversation();
        }
        if id == UPDATES {
            self.town.return_to_chat = false;
            self.town.from_result = false;
            self.back()?;
            self.feed_view();
            return Ok(());
        }
        if id == WORKSPACE {
            return self.choose();
        }
        if matches!(id, TALK | VISIT) && !self.connected {
            return self.choose();
        }
        if self.loading || !self.connected {
            return Ok(());
        }
        let resident = self.town.residents.get(self.town.selected);
        if id == VISIT && resident.is_none() {
            self.feed_view();
            return Ok(());
        }
        if id == LATEST {
            self.town.return_to_chat = false;
            if self.town.revision != self.feed.revision {
                return Ok(());
            }
            let Some(row) = resident.and_then(|p| p.row) else {
                return Ok(());
            };
            if !self.feed.shown.contains(&row) {
                self.window.text(SEARCH, "");
                self.feed.filter(String::new());
            }
            self.feed.selected = Some(row);
            self.feed_view();
            self.show(None, false);
            self.town.from_result = was_home;
            self.open()?;
        } else {
            self.town.target = if was_home {
                resident.map(|p| p.key.clone())
            } else {
                None
            };
            self.town.from_chat = was_home;
            self.open_chat()?;
        }
        Ok(())
    }
    pub(super) fn scene_press(&mut self, target: u8) -> Outcome {
        if self.loading || self.town.revision != self.feed.revision {
            return Ok(());
        }
        match target {
            203 => self.move_camera(camera::MAP)?,
            1..=202 if self.town.camera.mapped() => {
                self.move_camera(camera::MAP)?;
                if target <= 200 {
                    self.pick((target as usize - 1) % 100)?;
                }
            }
            1..=200 => self.pick((target as usize - 1) % 100)?,
            201 => self.navigate(TALK)?,
            202 => self.navigate(UPDATES)?,
            _ => {}
        }
        Ok(())
    }
    fn pick(&mut self, index: usize) -> Outcome {
        if let Some(resident) = self.town.residents.get(index) {
            let key = resident.key.clone();
            if self.chat.open && !self.aim_chat(&key)? {
                return Ok(());
            }
            self.town.selected = index;
            self.town.camera.greet(index);
            self.draw_town();
            self.window.focus(FIRST + (index % 3) as i32);
        }
        Ok(())
    }
    pub(super) fn town_press(&mut self, id: i32) -> Outcome {
        let count = self.town.residents.len();
        let start = self.page();
        match id {
            FIRST..=LAST => self.pick(start + (id - FIRST) as usize)?,
            BEFORE if count > 0 => self.pick(if start == 0 { count - 1 } else { start - 3 })?,
            AFTER if count > 0 => self.pick(if start + 3 >= count { 0 } else { start + 3 })?,
            camera::EYE => self.lens_key(0x45)?,
            camera::ANGLE => self.lens_key(0x43)?,
            camera::FLAT..=camera::LIGHT => self.move_camera(id)?,
            LATEST | VISIT => self.navigate(id)?,
            _ => {}
        }
        Ok(())
    }
    pub(super) fn town_key(&mut self, key: usize, ctrl: bool, focus: Handle) -> Outcome<bool> {
        let count = self.town.residents.len();
        let on_name = (FIRST..=LAST).any(|i| self.window.child(i) == focus);
        match key {
            0x4d if !ctrl => self.move_camera(camera::MAP)?,
            0x49 | 0x43 | 0x45 if !ctrl => self.lens_key(key)?,
            0x54 if !ctrl => self.move_camera(camera::STYLE)?,
            0x4c if !ctrl => self.move_camera(camera::LIGHT)?,
            0x1b if self.town.camera.mapped() => self.move_camera(camera::MAP)?,
            0xdb | 0x25 if !ctrl && (!on_name || key == 0xdb) => self.move_camera(camera::LEFT)?,
            0xdd | 0x27 if !ctrl && (!on_name || key == 0xdd) => self.move_camera(camera::RIGHT)?,
            0x25 if count > 0 => self.pick((self.town.selected + count - 1) % count)?,
            0x27 if count > 0 => self.pick((self.town.selected + 1) % count)?,
            0x0d if (FIRST..=LAST).any(|i| self.window.child(i) == focus) => {
                self.navigate(VISIT)?
            }
            0x54 if ctrl => self.navigate(TALK)?,
            0x46 if ctrl => {
                self.navigate(UPDATES)?;
                self.window.focus(SEARCH);
            }
            0x4f if ctrl => self.navigate(WORKSPACE)?,
            0x57 if ctrl => unsafe {
                PostMessageW(self.window.0, ACTION, CLOSE as usize, 0);
            },
            0x74 => self.refresh()?,
            0x1b => self.window.focus(camera::ISO),
            _ => return Ok(false),
        }
        Ok(true)
    }
}

impl Window {
    pub(super) fn repaint(&self, ids: &[i32]) {
        for &id in ids {
            unsafe {
                InvalidateRect(self.child(id), std::ptr::null(), 0);
            }
        }
    }
}
