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
    (chat::HISTORY, "Conversation"),
    (chat::DRAFT, "What needs doing"),
    (SEARCH, "Find a job"),
    (LIST, "Jobs"),
    (POP_FIND, "Type to find"),
    (POP_LIST, "Choices"),
    (FILES, "Changed files"),
    (DIFF, "Changed lines"),
    (LOG, "Log of what was done"),
    (ANSWERS, "Answers to choose from"),
];

const KEYS: &[(i32, &str)] = &[
    (camera::LEFT, "["),
    (camera::RIGHT, "]"),
    (camera::VIEW, "V"),
    (camera::STYLE, "T"),
    (camera::LIGHT, "L"),
    (camera::MAP, "M"),
    (HOME_MARK, "Ctrl+H"),
    (GAUGE, "Ctrl+U"),
    (GAUGE + 1, "Ctrl+U"),
    (LAST_GAUGE, "Ctrl+U"),
    (NEW, "Ctrl+N"),
    (SEARCH, "Ctrl+F"),
    (LIST, "Ctrl+2"),
    (chat::DRAFT, "Ctrl+3"),
    (chat::SEND, "Enter"),
    (LATER, "Alt+Enter"),
    (CHANGES, "Ctrl+D"),
    (PLACE, "Ctrl+Shift+O"),
    (OPEN, "Ctrl+Shift+D"),
    (TAB_CHANGES, "Ctrl+D"),
    (TAB_LOG, "Ctrl+L"),
    (PICK, "Ctrl+P"),
    (PICK + 1, "Ctrl+R"),
    (PICK + 2, "Ctrl+K"),
    (PICK + 3, "Ctrl+E"),
    (PICK + 4, "Ctrl+Shift+A"),
    (REFRESH, "F5"),
    (REPLY, "Ctrl+Enter"),
    (SEAM, "Alt+Up, Alt+Down"),
    (EDGE, "Alt+Left, Alt+Right"),
    (SIGN, "Alt+1"),
    (SIGN + 1, "Alt+2"),
    (SIGN + 2, "Alt+3"),
    (SIGN + 3, "Alt+4"),
    (SIGN + 4, "Alt+5"),
    (LAST_SIGN, "Alt+6"),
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
        names.string(
            chat::DRAFT,
            HELP,
            "Enter to send, Shift+Enter for a new line",
        )?;
        names.pane(SKY)?;
        names.string(SKY, HELP, "Up and down arrows or J and K step through places. Enter opens a place. Left and right arrows turn the stead.")?;
        Ok(names)
    }

    pub(super) fn label(&self, id: i32, name: &str) -> Outcome {
        self.string(id, NAME, name)
    }

    pub(super) fn shortcut(&self, id: i32, key: &str) -> Outcome {
        self.string(id, SHORTCUT, key)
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
            for id in HOME..=LAST_HOME {
                self.clear(id, &[NAME]);
            }
            for id in (chat::ASK..=chat::LAST_ASK).chain([chat::REVIEW]) {
                self.clear(id, &[SHORTCUT]);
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
    pub(super) fn announce_updates(&self, jobs: &Jobs) {
        for (label, important) in updates(&self.jobs, jobs, self.open_key()) {
            if important || self.connected {
                announce(self.window.0, &label, important);
            }
        }
    }
}

/// What the jobs that came say that those before them did not: a job that needs him, each on its
/// own; the rest that finished, one by name and several in one line. The open job speaks for
/// itself in its conversation.
fn updates(old: &Jobs, new: &Jobs, open: Option<&str>) -> Vec<(String, bool)> {
    let mut said = Vec::new();
    let mut routine = Vec::new();
    for job in &new.rows {
        if open == Some(job.key.as_str()) {
            continue;
        }
        let news = match job.state.as_str() {
            "needs-you" => true,
            "delivered" | "replied" | "stopped" => old.revision > 0,
            _ => false,
        };
        if !news
            || old
                .get(&job.key)
                .is_some_and(|before| before.state == job.state)
        {
            continue;
        }
        if job.needs {
            said.push((format!("{} needs you: {}", job.short, job.title), true));
        } else {
            routine.push(job);
        }
    }
    if let [job] = routine[..] {
        said.push((format!("{} {}: {}", job.short, job.state, job.title), false));
    } else if !routine.is_empty() {
        let mut names = Vec::new();
        for job in &routine {
            if !names.contains(&job.short.as_str()) {
                names.push(job.short.as_str());
            }
        }
        said.push((
            format!("{} updates from {}", routine.len(), names.join(", ")),
            false,
        ));
    }
    said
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
    use crate::model::Job;

    fn job(key: &str, short: &str, state: &str) -> Job {
        Job {
            key: key.into(),
            short: short.into(),
            title: "Garden".into(),
            state: state.into(),
            needs: state == "needs-you",
            ..Job::default()
        }
    }
    fn jobs(revision: u64, rows: Vec<Job>) -> Jobs {
        Jobs {
            revision,
            total: rows.len(),
            rows,
            ..Jobs::default()
        }
    }

    #[test]
    fn a_job_that_needs_him_is_announced_whosever_it_is_and_the_open_one_is_not_said_twice() {
        let old = jobs(
            1,
            vec![job("1", "Pip", "working"), job("2", "Pip", "working")],
        );
        let asks = |keys: &[&str]| {
            jobs(
                2,
                keys.iter()
                    .map(|key| job(key, "Pip", "needs-you"))
                    .collect(),
            )
        };
        // Two creatures of one name are two jobs still.
        assert_eq!(updates(&old, &asks(&["1"]), Some("1")).len(), 0);
        assert_eq!(updates(&old, &asks(&["1", "2"]), Some("1")).len(), 1);
        assert_eq!(updates(&old, &asks(&["1", "2"]), None).len(), 2);
        // Said once: the same rows again, resorted, say nothing.
        assert!(updates(&asks(&["1", "2"]), &asks(&["2", "1"]), None).is_empty());
        let replied = jobs(3, vec![job("1", "Pip", "replied")]);
        assert_eq!(updates(&old, &replied, Some("1")).len(), 0);
        assert_eq!(updates(&old, &replied, Some("2")).len(), 1);
        assert_eq!(spoken("Pip   ·   replied  ·  Garden"), "Pip replied Garden");
    }

    #[test]
    fn announce_new_states_and_waiting_jobs_without_replaying_history() {
        let old = jobs(
            1,
            vec![
                job("1", "Pip", "delivered"),
                job("2", "Pip", "needs-you"),
                job("3", "Pip", "working"),
            ],
        );
        assert_eq!(
            updates(&Jobs::default(), &old, None),
            [("Pip needs you: Garden".to_owned(), true)]
        );
        let mut next = old.rows.clone();
        next[2] = job("3", "Pip", "replied");
        assert_eq!(
            updates(&old, &jobs(2, next.clone()), None),
            [("Pip replied: Garden".to_owned(), false)]
        );
        next.push(job("4", "Moss", "delivered"));
        next.push(job("5", "Pip", "stopped"));
        assert_eq!(
            updates(&old, &jobs(2, next), None),
            [("3 updates from Pip, Moss".to_owned(), false)]
        );
    }
}
