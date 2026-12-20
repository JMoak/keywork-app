use super::*;
use std::ffi::c_void;
use std::ptr::null_mut;

pub(super) const NAME_ERROR: &str = "Could not name a Windows control.";

pub(super) struct Names {
    window: Handle,
    service: *mut *const usize,
}
const CONTROLS: &[(i32, &str)] = &[
    (SKY, "Town"),
    (town::BEFORE, "Earlier creatures"),
    (town::AFTER, "More creatures"),
    (camera::LEFT, "turn the stead a quarter to the left"),
    (camera::RIGHT, "turn the stead a quarter to the right"),
    (chat::ROSTER, "Chat with"),
    (chat::HISTORY, "Conversation"),
    (chat::DRAFT, "Message"),
    (SEARCH, "Search feed"),
    (LIST, "Feed updates"),
    (DETAIL, "Result details"),
];

const KEYS: &[(i32, &str)] = &[
    (camera::LEFT, "["),
    (camera::RIGHT, "]"),
    (camera::VIEW, "V"),
    (camera::STYLE, "T"),
    (camera::LIGHT, "L"),
    (camera::MAP, "M"),
    (chat::SEND, "Ctrl+Enter"),
];

impl Names {
    pub(super) fn install(window: Handle) -> Outcome<Self> {
        const CLASS: Guid = Guid([0xb5f8350b, 0x48b10548, 0xbd88eea6, 0xe7a5b400]);
        const SERVICE: Guid = Guid([0x6e26e776, 0x495d04f0, 0x3033e480, 0x69312e35]);
        let mut service = null_mut();
        unsafe {
            if CoInitializeEx(null_mut(), 2) < 0 {
                return Err("Could not initialize Windows accessibility.");
            }
            if CoCreateInstance(&CLASS, 0, 1, &SERVICE, &mut service) < 0 {
                CoUninitialize();
                return Err("Windows accessibility services are unavailable.");
            }
        }
        let names = Self { window, service };
        for &(id, name) in CONTROLS {
            names.label(id, name)?;
        }
        for &(id, key) in KEYS {
            names.string(id, SHORTCUT, key)?;
        }
        names.string(chat::DRAFT, HELP, "Ctrl+Enter to send")?;
        names.pane(SKY)?;
        names.string(SKY, HELP, "Up and down arrows or J and K step through places. Enter opens a place. Left and right arrows turn the stead.")?;
        Ok(names)
    }

    pub(super) fn label(&self, id: i32, name: &str) -> Outcome {
        self.string(id, NAME, name)
    }

    pub(super) fn description(&self, id: i32, line: &str) -> Outcome {
        if line.is_empty() {
            self.clear(id, &[DESCRIPTION]);
            return Ok(());
        }
        self.string(id, DESCRIPTION, line)
    }

    fn pane(&self, id: i32) -> Outcome {
        #[repr(C)]
        struct Variant {
            kind: u16,
            reserved: [u16; 3],
            data: [usize; 2],
        }
        type Set =
            unsafe extern "system" fn(*mut *const usize, Handle, i32, i32, Guid, Variant) -> i32;
        const VT_I4: u16 = 3;
        const ROLE_SYSTEM_PANE: usize = 0x10;
        let role = Variant {
            kind: VT_I4,
            reserved: [0; 3],
            data: [ROLE_SYSTEM_PANE, 0],
        };
        unsafe {
            let set: Set = std::mem::transmute(*(*self.service).add(6));
            if set(
                self.service,
                GetDlgItem(self.window, id),
                CLIENT,
                0,
                ROLE,
                role,
            ) < 0
            {
                return Err(NAME_ERROR);
            }
        }
        Ok(())
    }

    fn string(&self, id: i32, property: Guid, name: &str) -> Outcome {
        type SetString =
            unsafe extern "system" fn(*mut *const usize, Handle, i32, i32, Guid, *const u16) -> i32;
        unsafe {
            let set: SetString = std::mem::transmute(*(*self.service).add(7));
            if set(
                self.service,
                GetDlgItem(self.window, id),
                CLIENT,
                0,
                property,
                wide(&spoken(name)).as_ptr(),
            ) < 0
            {
                self.clear(id, &[property]);
                return Err(NAME_ERROR);
            }
        }
        Ok(())
    }
    fn clear(&self, id: i32, properties: &[Guid]) {
        type Clear =
            unsafe extern "system" fn(*mut *const usize, Handle, i32, i32, *const Guid, i32) -> i32;
        unsafe {
            let clear: Clear = std::mem::transmute(*(*self.service).add(9));
            clear(
                self.service,
                GetDlgItem(self.window, id),
                CLIENT,
                0,
                properties.as_ptr(),
                properties.len() as i32,
            );
        }
    }
}

impl Drop for Names {
    fn drop(&mut self) {
        unsafe {
            for &(id, _) in CONTROLS {
                self.clear(id, &[NAME]);
            }
            self.clear(SKY, &[ROLE, HELP, DESCRIPTION]);
            self.clear(chat::DRAFT, &[HELP]);
            for &(id, _) in KEYS {
                self.clear(id, &[SHORTCUT]);
            }
            for id in [camera::VIEW, camera::STYLE, camera::LIGHT, camera::MAP] {
                self.clear(id, &[NAME]);
            }
            for id in town::FIRST..=town::LAST {
                self.clear(id, &[NAME, DESCRIPTION]);
            }
            let release: unsafe extern "system" fn(*mut *const usize) -> u32 =
                std::mem::transmute(*(*self.service).add(2));
            release(self.service);
            CoUninitialize();
        }
    }
}

#[derive(Clone, Copy)]
#[repr(C)]
struct Guid([u32; 4]);
const CLIENT: i32 = -4;
const SHORTCUT: Guid = Guid([0x7d9bceee, 0x49797d1e, 0x80518293, 0x342c17f4]);
const ROLE: Guid = Guid([0xcb905ff2, 0x4c057bd1, 0xc2e6c8b3, 0x704d3641]);
const HELP: Guid = Guid([0xc831e11f, 0x4a9944db, 0x8fcb6897, 0x31728b97]);
const DESCRIPTION: Guid = Guid([0x4d48dfe4, 0x491fbd3f, 0x2d4948a6, 0x88c5206f]);
const NAME: Guid = Guid([0x608d3df8, 0x4aa78128, 0x5ef528a4, 0x91722649]);

#[link(name = "ole32")]
unsafe extern "system" {
    fn CoInitializeEx(reserved: *mut c_void, flags: u32) -> i32;
    fn CoUninitialize();
    fn CoCreateInstance(
        class: *const Guid,
        outer: Handle,
        context: u32,
        iid: *const Guid,
        object: *mut *mut *const usize,
    ) -> i32;
}

fn spoken(text: &str) -> String {
    text.split('·')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

pub(super) fn announce(window: Handle, message: &str, important: bool) {
    if message.is_empty() || unsafe { UiaClientsAreListening() } == 0 {
        return;
    }
    unsafe {
        let mut provider = null_mut();
        if UiaHostProviderFromHwnd(window, &mut provider) < 0 || provider.is_null() {
            return;
        }
        let text = SysAllocString(wide(&spoken(message)).as_ptr());
        let activity = SysAllocString(wide(if important { "Request" } else { "Update" }).as_ptr());
        if !text.is_null() && !activity.is_null() {
            const OTHER: i32 = 4;
            const IMPORTANT_ALL: i32 = 0;
            const MOST_RECENT: i32 = 3;
            UiaRaiseNotificationEvent(
                provider,
                OTHER,
                if important {
                    IMPORTANT_ALL
                } else {
                    MOST_RECENT
                },
                text,
                activity,
            );
        }
        SysFreeString(activity);
        SysFreeString(text);
        let release: unsafe extern "system" fn(*mut *const usize) -> u32 =
            std::mem::transmute(*(*provider).add(2));
        release(provider);
    }
}

impl App {
    pub(super) fn announce_updates(&self, entries: &[crate::model::Entry]) {
        for (label, important) in updates(
            &self.feed,
            entries,
            self.current_question(),
            self.live_chat(),
        ) {
            if important || self.connected {
                announce(self.window.0, &label, important);
            }
        }
    }
}

fn updates(
    feed: &Feed,
    entries: &[crate::model::Entry],
    current: Option<(&str, &str)>,
    live: Option<&str>,
) -> impl Iterator<Item = (String, bool)> {
    let prior: std::collections::HashMap<_, _> =
        feed.entries.iter().map(|row| (&row.key, row)).collect();
    let held = feed.held_requests.as_ref().map(|entries| {
        entries
            .iter()
            .map(|row| (&row.key, row))
            .collect::<std::collections::HashMap<_, _>>()
    });
    let mut urgent = Vec::new();
    let mut routine = Vec::new();
    for entry in entries {
        let state = entry.state.as_str();
        let request = state == "needs-you";
        if state == "replied" && live.is_some() && feed.conversation(entry) == live {
            continue;
        }
        let previous = if request {
            held.as_ref().unwrap_or(&prior)
        } else {
            &prior
        };
        if !request
            && (feed.revision == 0
                || !matches!(
                    state,
                    "delivered" | "replied" | "earned" | "stuck" | "stopped"
                ))
            || previous.get(&entry.key).is_some_and(|old| {
                old.state == entry.state
                    && old.name == entry.name
                    && old.title == entry.title
                    && old.author == entry.author
                    && (!request || old.request_line() == entry.request_line())
            })
        {
            continue;
        }
        let label = if request && let Some(line) = entry.request_line() {
            let who = feed.name(entry);
            format!("{who} {line}")
        } else {
            feed.label(entry)
        };
        if request
            && current
                .is_some_and(|(key, text)| feed.conversation(entry) == Some(key) && text == label)
        {
            continue;
        }
        if request {
            urgent.push((label, true));
        } else {
            routine.push((feed.name(entry), label));
        }
    }
    if routine.len() == 1 {
        urgent.push((routine.remove(0).1, false));
    } else if !routine.is_empty() {
        let mut names = Vec::new();
        for (name, _) in &routine {
            if !names.contains(name) {
                names.push(*name);
            }
        }
        urgent.push((
            format!("{} updates from {}", routine.len(), names.join(", ")),
            false,
        ));
    }
    urgent.into_iter()
}

#[link(name = "uiautomationcore")]
unsafe extern "system" {
    fn UiaClientsAreListening() -> i32;
    fn UiaHostProviderFromHwnd(window: Handle, provider: *mut *mut *const usize) -> i32;
    fn UiaRaiseNotificationEvent(
        provider: *mut *const usize,
        kind: i32,
        processing: i32,
        text: *const u16,
        activity: *const u16,
    ) -> i32;
}
#[link(name = "oleaut32")]
unsafe extern "system" {
    fn SysAllocString(value: *const u16) -> *mut u16;
    fn SysFreeString(value: *mut u16);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Entry;

    #[test]
    fn the_same_question_from_a_different_creature_is_still_announced() {
        let mut feed = Feed::default();
        let rows = ["pip", "pip-2"].map(|slug| Entry {
            key: slug.into(),
            author: slug.into(),
            name: slug.into(),
            state: "needs-you".into(),
            title: "Garden".into(),
            question: "asks to read a.md".into(),
            stale: false,
            detail: "Garden\r\n\r\nneeds you\r\n\r\nasks to read a.md".into(),
        });
        feed.replace(1, rows.to_vec());
        feed.bind_authors(&[0, 1].map(|i| crate::model::Resident {
            key: i.to_string(),
            name: "Pip".into(),
            state: "Needs you".into(),
            title: "Garden".into(),
            row: Some(i),
            skin: i,
            coat: 0,
        }));
        let mut next = rows;
        for row in &mut next {
            row.question = row.question.replace("a.md", "b.md");
        }
        let current = Some(("0", "Pip asks to read b.md"));
        assert_eq!(updates(&feed, &next[..1], current, None).count(), 0);
        assert_eq!(updates(&feed, &next, current, None).count(), 1);
        feed.held_requests = Some(next.to_vec());
        assert_eq!(updates(&feed, &next, None, None).count(), 0);
        next[0].state = "replied".into();
        assert_eq!(updates(&feed, &next, None, Some("0")).count(), 0);
        assert_eq!(updates(&feed, &next, None, Some("1")).count(), 1);
        assert_eq!(spoken("Pip   ·   replied  ·  Garden"), "Pip replied Garden");
    }

    #[test]
    fn a_new_request_in_the_same_work_names_the_new_subject() {
        let mut feed = Feed::default();
        let mut row = Entry {
            key: "1".into(),
            author: String::new(),
            name: "Pip".into(),
            state: "needs-you".into(),
            title: "Garden".into(),
            question: "asks to read a.md".into(),
            stale: false,
            detail: "Garden\r\n\r\nPip   ·   needs you\r\n\r\nasks to read a.md".into(),
        };
        feed.replace(1, vec![row.clone()]);
        row.question = row.question.replace("a.md", "b.md");
        assert_eq!(
            updates(&feed, &[row], None, None).next(),
            Some(("Pip asks to read b.md".into(), true))
        );
    }

    #[test]
    fn announce_new_states_and_pending_requests_without_replaying_history() {
        let row = |key: &str, state: &str| Entry {
            key: key.into(),
            author: String::new(),
            name: "Pip".into(),
            state: state.into(),
            title: "Garden".into(),
            ..Entry::default()
        };
        let mut feed = Feed::default();
        let old = vec![
            row("1", "delivered"),
            row("2", "needs-you"),
            row("3", "working"),
        ];
        assert_eq!(
            updates(&feed, &old, None, None).collect::<Vec<_>>(),
            [("Pip   ·   needs you   ·   Garden".to_owned(), true)]
        );
        feed.replace(1, old.clone());
        let mut next = old;
        next[2] = row("3", "replied");
        next.push(row("4", "delivered"));
        assert_eq!(
            updates(&feed, &next, None, None).collect::<Vec<_>>(),
            [("2 updates from Pip".to_owned(), false)]
        );
    }
}
