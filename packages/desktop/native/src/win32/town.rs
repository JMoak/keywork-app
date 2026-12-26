//! The town over everything: its creatures and their names, its tools, and what a press or a key
//! there does. A creature opens its own job; its houses are home.

use super::*;
use crate::model::Resident;
pub(super) const SKY: i32 = 133;
pub(super) const FIRST: i32 = 134;
pub(super) const LAST: i32 = 136;
pub(super) const BEFORE: i32 = 137;
pub(super) const AFTER: i32 = 138;
pub(super) const CLOCK: usize = 3;

#[derive(Default)]
pub(super) struct Town {
    pub(super) open: bool,
    pub(super) tools: bool,
    pub(super) lines: [String; 3],
    pub(super) place: Option<scene::Place>,
    residents: Vec<Resident>,
    /// The creature that is getting its name: it bears the name in the town as he writes it, and
    /// on its way to its door, until the town knows it by that name.
    pub(super) named: Option<Resident>,
    /// Creatures he could have picked are still on the street, after the card.
    company: bool,
    pub(super) revision: u64,
    /// The first of the three names that show.
    start: usize,
    /// A creature pressed while the rail was filtered: its job opens once the jobs are back.
    wanted: Option<String>,
    pub(super) camera: camera::Camera,
}

pub(super) fn controls(t: &mut Template) {
    camera::controls(t);
    for id in FIRST..=LAST {
        t.press(id, "", true);
    }
    t.press(BEFORE, "Previous", true);
    t.press(AFTER, "Next", true);
    for id in SIGN..=LAST_SIGN {
        t.press(id, "", true);
    }
    t.add(SKY, LABEL, "Town", 13 | 0x100 | 0x0400_0000 | TAB, false);
}

pub(super) fn shown(w: Handle, id: i32) -> bool {
    unsafe { GetWindowLongW(GetDlgItem(w, id), -16) & 0x10000000 != 0 }
}
impl Town {
    pub(super) fn resident(&self, index: usize) -> Option<&Resident> {
        self.residents.get(index)
    }
    pub(super) fn position(&self, key: &str) -> Option<usize> {
        self.residents.iter().position(|p| p.key == key)
    }
}

impl App {
    fn page(&self) -> &[Resident] {
        if let Some(named) = &self.town.named {
            return std::slice::from_ref(named);
        }
        let all = &self.town.residents;
        let start = self.town.start.min(all.len());
        &all[start..all.len().min(start + 3)]
    }
    pub(super) fn update_tools(&mut self) {
        let show = self.town.open
            && !self.reviewing()
            && (room::pointing() || room::town_focus(self.window.0));
        if self.town.tools != show {
            self.town.tools = show;
            self.compose();
            room::track_names();
            self.window.repaint(&[SKY]);
        }
    }
    /// What the room is laid out for now.
    pub(super) fn compose(&self) {
        let ask = if self.chat.asks() { cards::offers() } else { 0 };
        let question = if self.chat.question.is_some() && ask == 0 {
            cards::asking()
        } else {
            None
        };
        // The card over the message box opens and closes over 260 ms.
        let card = if self.home {
            gate::answers().is_some()
        } else {
            ask > 0 || question.is_some()
        };
        let card_shown = motion::card(self.window.0, card);
        let lists = [1, 2, 3].map(|list| self.jobs.home(list).len() as i32);
        // The town keeps its first height between two cards while nobody lives there, and until
        // the one he chose is home and the others are gone.
        let first = gate::answers().is_some()
            || self.town.named.is_some()
            || self.town.company
            || self.gate_stood() && self.town.residents.is_empty();
        room::arrange(
            &self.window,
            room::State {
                tools: self.town.tools && !self.reviewing(),
                people: self.page().len() as i32,
                named: self.town.named.is_some(),
                paging: self.town.residents.len() > 3,
                signs: self.signs.1.len().min(signs::MOST) as i32,
                gauges: self.plans.len().min(3) as i32,
                own_gauge: self.own_gauge(),
                home: self.home,
                pane: self.pane,
                panel: self.side.open,
                files: panel::files(),
                picks: picker::shown(),
                pop: self.picker.listed(),
                pop_shown: motion::sheet_shown(),
                note: self.window.send(chat::NOTE, 0xe, 0, 0) > 0,
                retry: room::retrying(),
                lines: room::draft_lines(self.window.0),
                pictures: self.attached().len() as i32,
                later: self.shows_other_way(),
                viewing: transcript::viewing(),
                reviewing: self.reviewing(),
                ask,
                question,
                card_shown,
                closing: 0,
                lists,
                plan: self.plan.hangs(),
                gate: if self.home { gate::standing() } else { None },
                first: first && lists == [0; 3],
            },
        );
    }
    pub(super) fn name_town(&self) {
        let mut name = self.town.camera.description();
        for person in self.page() {
            name.push_str(". ");
            name.push_str(scene::caption(person).trim_end_matches('.'));
        }
        for creature in gate::creatures() {
            name.push_str(". ");
            name.push_str(&creature);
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
        let current = self.connected && !self.loading && self.jobs.revision == t.revision;
        let hint = if self.loading || self.away || self.connected && !current {
            "Finding your creatures…"
        } else if !self.connected {
            "Choose a running workspace"
        } else {
            "No creatures here yet"
        };
        let chosen = self.chat.creature().and_then(|key| t.position(key));
        scene::set(self.window.0, self.page(), &t.residents, chosen, hint);
        for i in 0..3 {
            let id = FIRST + i;
            let resident = self.page().get(i as usize);
            self.window
                .say(id, resident.map_or("", |r| r.name.as_str()));
            if let Some(person) = resident
                && let Err(reason) = self.names.label(id, &scene::caption(person))
            {
                self.window.note(reason);
            }
        }
        self.name_town();
        self.compose();
        self.window.repaint(&[SKY, FIRST, FIRST + 1, LAST, FIGURE]);
    }

    /// The name on the card stands over the creature it is for.
    pub(super) fn name_candidate(&mut self) {
        let named = self.candidate_named();
        if self.town.named != named {
            self.town.named = named;
            self.draw_town();
            room::track_names();
            room::fit_labels(self);
        }
    }
    /// The town shows it under its own key now, or not at all.
    pub(super) fn forget_candidate(&mut self) {
        let gone = |named: &Resident| scene::marker_of(&named.key).is_none();
        let company = scene::shows(gate::is_candidate);
        let left = self.town.company && !company;
        self.town.company = company;
        if gate::figures() == 0 && self.town.named.as_ref().is_some_and(gone) {
            self.town.named = None;
            self.forget_given();
            self.draw_town();
        } else if left {
            self.compose();
        }
    }

    pub(super) fn residents(&mut self, revision: u64, people: Vec<Resident>) {
        if !self.connected || self.jobs.revision != revision {
            return;
        }
        self.town.revision = revision;
        let old = &self.town.residents;
        let same_roster = !people.is_empty()
            && old.len() == people.len()
            && old.iter().zip(&people).all(|(old, new)| {
                old.key == new.key && old.name == new.name && old.portrait() == new.portrait()
            });
        self.town.camera.new_revision(same_roster);
        self.town.residents = people;
        if self.town.start >= self.town.residents.len() {
            self.town.start = 0;
        }
        self.draw_town();
        if !same_roster {
            // Coats changed hands: every name written in one is written again.
            transcript::retint(self.window.0);
            self.window
                .repaint(&[LIST, HOME, HOME + 1, LAST_HOME, chat::REVIEW, QUESTION]);
        }
    }
    pub(super) fn clear_town(&mut self) {
        self.release_pointer();
        scene::clear_frames();
        self.town = Town {
            open: self.town.open,
            ..Town::default()
        };
        self.schedule_town();
        self.draw_town();
    }
    pub(super) fn town_view(&mut self) {
        self.town.open = true;
        self.town.camera.sync(&self.window);
        self.draw_town();
        self.window.focus(chat::DRAFT);
        self.refresh_motion();
    }
    pub(super) fn refresh_motion(&mut self) {
        let animate = paint::motion();
        self.town.camera.set_motion(animate);
        self.schedule_town();
    }
    pub(super) fn scene_press(&mut self, target: scene::Hit) -> Outcome {
        if self.loading || self.town.revision != self.jobs.revision {
            return Ok(());
        }
        // While he picks who should work with him the town is for that alone.
        if gate::figures() > 0 {
            if let Some(place) = gate::pressed(&target) {
                self.pick_figure(place)?;
                self.window.focus(GATE_NAME);
            }
            return Ok(());
        }
        if let scene::Hit::Plan(plan) = target {
            self.press_plan(plan, true);
            return Ok(());
        }
        let mapped = self.town.camera.mapped();
        if mapped {
            self.move_camera(camera::MAP)?;
        }
        match target {
            scene::Hit::Resident(key) => self.visit(&key)?,
            // The hall and the storehouse are everyone's: what waits there and what came of it
            // stands on the home page.
            _ if !mapped => self.go_home()?,
            _ => {}
        }
        Ok(())
    }
    /// A creature's own job, the first of them as the reader orders them; home, with a word, for
    /// one that has none.
    fn visit(&mut self, key: &str) -> Outcome {
        let Some(index) = self.town.position(key) else {
            return Ok(());
        };
        if !self.may_leave() {
            return Ok(());
        }
        // Its own name shows among the three from now on.
        self.town.start = index / 3 * 3;
        self.town.camera.greet(index);
        let first = self
            .jobs
            .rows
            .iter()
            .find(|job| job.creature == key)
            .map(|job| job.key.clone());
        if let Some(job) = first {
            return self.open_job(&job);
        }
        if !self.window.value(SEARCH).is_empty() {
            self.town.wanted = Some(key.to_owned());
            self.window.text(SEARCH, "");
            return self.find();
        }
        let name = self.town.residents[index].short.clone();
        self.go_home()?;
        self.window
            .note(&format!("{name} has no jobs yet. Write one here."));
        self.draw_town();
        self.draw_blocks()
    }
    /// The jobs came back whole: a creature pressed while they were filtered is visited now.
    pub(super) fn visit_wanted(&mut self) -> Outcome {
        match self.town.wanted.take() {
            Some(key) => self.visit(&key),
            None => Ok(()),
        }
    }
    fn turn_page(&mut self, start: usize, id: i32) {
        self.town.start = start;
        self.draw_town();
        room::track_names();
        room::fit_labels(self);
        self.window.focus(id);
    }
    pub(super) fn town_press(&mut self, id: i32) -> Outcome {
        let count = self.town.residents.len();
        let start = self.town.start;
        match id {
            FIRST..=LAST => {
                let Some(key) = scene::resident_key((id - FIRST) as usize) else {
                    return Ok(());
                };
                if gate::candidate(&key).is_some() {
                    self.window.focus(GATE_NAME);
                } else {
                    self.visit(&key)?;
                }
            }
            BEFORE if count > 0 => {
                let last = (count - 1) / 3 * 3;
                self.turn_page(if start == 0 { last } else { start - 3 }, BEFORE);
            }
            AFTER if count > 0 => {
                self.turn_page(if start + 3 >= count { 0 } else { start + 3 }, AFTER);
            }
            camera::EYE => self.lens_key(0x45)?,
            camera::ANGLE => self.lens_key(0x43)?,
            camera::VIEW | camera::FLAT..=camera::LIGHT => self.move_camera(id)?,
            _ => {}
        }
        Ok(())
    }
    /// The next name to the left or right, over to the next three at either end.
    fn step_name(&mut self, id: i32, right: bool) {
        let count = self.town.residents.len();
        let at = self.town.start + (id - FIRST) as usize;
        let next = if right {
            (at + 1) % count
        } else {
            (at + count - 1) % count
        };
        self.turn_page(next / 3 * 3, FIRST + (next % 3) as i32);
    }
    pub(super) fn town_key(&mut self, key: usize, ctrl: bool, focus: i32) -> Outcome<bool> {
        let name = (FIRST..=LAST).contains(&focus);
        if key == 0x0d && name {
            self.town_press(focus)?;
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
            0x0d if !ctrl && focus == SKY && self.town_ready() => {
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
            0xdb | 0x25 if !ctrl && (!name || key == 0xdb) => self.move_camera(camera::LEFT)?,
            0xdd | 0x27 if !ctrl && (!name || key == 0xdd) => self.move_camera(camera::RIGHT)?,
            0x25 | 0x27 if name && !self.town.residents.is_empty() => {
                self.step_name(focus, key == 0x27);
            }
            _ => return Ok(false),
        }
        Ok(true)
    }
}

#[link(name = "user32")]
unsafe extern "system" {
    fn UpdateWindow(w: Handle) -> i32;
}

impl Window {
    /// Repaints only `area` (left, top, width, height in the child's client pixels) of a child.
    pub(super) fn repaint_area(&self, id: i32, [x, y, w, h]: [i32; 4]) {
        let child = self.child(id);
        if child != 0 && w > 0 && h > 0 {
            let area = Rect {
                left: x,
                top: y,
                right: x + w,
                bottom: y + h,
            };
            // Painted now, area by area, so each paint covers its own area and not their bounds.
            unsafe {
                InvalidateRect(child, &area, 0);
                UpdateWindow(child);
            }
        }
    }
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
