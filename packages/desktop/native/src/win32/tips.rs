use super::*;

const TOOLS: &[i32] = &[
    camera::LEFT,
    camera::RIGHT,
    town::BEFORE,
    town::AFTER,
    HOME_MARK,
    GAUGE,
    GAUGE + 1,
    LAST_GAUGE,
    SEAM,
    SIGN,
    SIGN + 1,
    SIGN + 2,
    SIGN + 3,
    SIGN + 4,
    LAST_SIGN,
    NEW,
    REFRESH,
    PANE_JOBS,
    PANE_TALK,
    PANE_SIDE,
    CHANGES,
    PLACE,
    TAB_CHANGES,
    TAB_LOG,
    OPEN,
    PANEL_SHUT,
    EDGE,
    PICK,
    PICK + 1,
    PICK + 2,
    PICK + 3,
    LAST_PICK,
    chat::SEND,
    ADD,
    LATER,
    REPLY,
    chat::REVIEW,
    chat::ASK,
    chat::ASK + 1,
    chat::ASK + 2,
    chat::ASK + 3,
    chat::ASK + 4,
    chat::LAST_ASK,
];

/// What a control's tip says: what a press does, and the key that does the same.
fn caption(id: i32, stops: bool) -> Option<&'static str> {
    Some(match id {
        camera::LEFT => "Turn left  [",
        camera::RIGHT => "Turn right  ]",
        town::BEFORE => "Earlier creatures  Left",
        town::AFTER => "More creatures  Right",
        HOME_MARK => "Home  Ctrl+H",
        SEAM => "Drag to size the town, double-click for its usual height  Alt+Up, Alt+Down",
        SIGN => "Show this project's jobs  Alt+1",
        id if id == SIGN + 1 => "Show this project's jobs  Alt+2",
        id if id == SIGN + 2 => "Show this project's jobs  Alt+3",
        id if id == SIGN + 3 => "Show this project's jobs  Alt+4",
        id if id == SIGN + 4 => "Show this project's jobs  Alt+5",
        LAST_SIGN => "Show this project's jobs  Alt+6",
        NEW => "Start a job  Ctrl+N",
        REFRESH => "Try again  F5",
        PANE_JOBS => "Jobs  Ctrl+2",
        PANE_TALK => "Conversation  Ctrl+3",
        PANE_SIDE | CHANGES | TAB_CHANGES => "Show what changed  Ctrl+D",
        TAB_LOG => "Show each step  Ctrl+L",
        PANEL_SHUT => "Close the panel  Ctrl+D",
        PLACE => "Open this job's folder  Ctrl+Shift+O",
        OPEN => "Open this file in your editor  Ctrl+Shift+D",
        EDGE => "Drag to size the panel, double-click for its usual width  Alt+Left, Alt+Right",
        PICK => "Choose the project  Ctrl+P",
        id if id == PICK + 1 => "Choose who does it  Ctrl+R",
        id if id == PICK + 2 => "Choose the agent and model  Ctrl+K",
        id if id == PICK + 3 => "Choose the effort  Ctrl+E",
        LAST_PICK => "Choose when it asks you  Ctrl+Shift+A",
        chat::SEND if stops => "Stop the work  Ctrl+.",
        chat::SEND => "Send  Enter or Ctrl+Enter",
        ADD => "Add pictures  Ctrl+Shift+I",
        LATER => chat::other_tip(),
        REPLY => "Answer  Ctrl+Enter",
        _ => return None,
    })
}

thread_local! {
    /// The words of the tip that shows; Windows reads them where they stand.
    static WORDS: RefCell<Vec<u16>> = const { RefCell::new(Vec::new()) };
    /// The tips' own window, and the window they belong to.
    static TIPS: Cell<[Handle; 2]> = const { Cell::new([0; 2]) };
    /// What the tip that was asked for says, and where the pointer was when it came.
    static SAID: RefCell<Option<(String, [i32; 2])>> = const { RefCell::new(None) };
}
/// The tool of the tip that is raised by a press and not by resting the pointer: it says where
/// a link in the conversation leads.
const LEADS: Handle = 0x7e57;
const TTM_TRACKACTIVATE: u32 = 0x400 + 17;
const TTM_TRACKPOSITION: u32 = 0x400 + 18;
const TTM_SETMAXTIPWIDTH: u32 = 0x400 + 24;

fn leads(owner: Handle) -> Tool {
    const TRACK: u32 = 0x20;
    const ABSOLUTE: u32 = 0x80;
    Tool {
        size: size_of::<Tool>() as u32,
        flags: TRACK | ABSOLUTE,
        owner,
        id: LEADS,
        rect: Rect::default(),
        instance: 0,
        text: usize::MAX as *mut u16,
        data: 0,
        reserved: 0,
    }
}
/// Raises a tip with these words just under a point of the screen. It stays until he presses
/// or types, or moves the pointer away.
pub(super) fn say_at(words: &str, [x, y]: [i32; 2]) {
    let [tips, owner] = TIPS.get();
    if tips == 0 || words.is_empty() {
        return;
    }
    SAID.set(Some((words.to_owned(), room::pointer_now())));
    let tool = leads(owner);
    let place = ((y + 4) << 16) | (x & 0xffff);
    unsafe {
        SendMessageW(tips, TTM_TRACKACTIVATE, 0, &tool as *const Tool as isize);
        SendMessageW(tips, TTM_TRACKPOSITION, 0, place as isize);
        SendMessageW(tips, TTM_TRACKACTIVATE, 1, &tool as *const Tool as isize);
    }
}
/// What the raised tip says, while one is up.
pub(super) fn said() -> Option<String> {
    SAID.with_borrow(|said| said.as_ref().map(|(words, _)| words.clone()))
}
/// Takes the raised tip away: `moved` only once the pointer has left where it was.
pub(super) fn hush(moved: bool) {
    let Some(at) = SAID.with_borrow(|said| said.as_ref().map(|(_, at)| *at)) else {
        return;
    };
    if moved {
        let now = room::pointer_now();
        if (now[0] - at[0]).abs() < 24 && (now[1] - at[1]).abs() < 24 {
            return;
        }
    }
    SAID.set(None);
    let [tips, owner] = TIPS.get();
    let tool = leads(owner);
    unsafe { SendMessageW(tips, TTM_TRACKACTIVATE, 0, &tool as *const Tool as isize) };
}

#[repr(C)]
struct Tool {
    size: u32,
    flags: u32,
    owner: Handle,
    id: Handle,
    rect: Rect,
    instance: Handle,
    text: *mut u16,
    data: isize,
    reserved: usize,
}
#[repr(C)]
struct Header {
    from: Handle,
    id: Handle,
    code: i32,
}
#[repr(C)]
struct Display {
    header: Header,
    text: *mut u16,
    buffer: [u16; 80],
    instance: Handle,
    flags: u32,
    data: isize,
}

pub(super) fn install(window: &Window) {
    const TTM_ADDTOOLW: u32 = 0x400 + 50;
    const ID_IS_HWND: u32 = 1;
    const SUBCLASS: u32 = 0x10;
    const TRANSPARENT: u32 = 0x100;
    unsafe {
        if InitCommonControlsEx(&[8, 0xff]) == 0 {
            return;
        }
        let instance = GetModuleHandleW(std::ptr::null());
        let tips = CreateWindowExW(
            0x08000008,
            wide("tooltips_class32").as_ptr(),
            std::ptr::null(),
            0x80000003,
            0,
            0,
            0,
            0,
            window.0,
            0,
            instance,
            0,
        );
        if tips == 0 {
            return;
        }
        for &id in TOOLS {
            let tool = Tool {
                size: size_of::<Tool>() as u32,
                flags: ID_IS_HWND | SUBCLASS | TRANSPARENT,
                owner: window.0,
                id: window.child(id),
                rect: Rect::default(),
                instance: 0,
                text: usize::MAX as *mut u16,
                data: 0,
                reserved: 0,
            };
            SendMessageW(tips, TTM_ADDTOOLW, 0, &tool as *const Tool as isize);
        }
        // One more, raised by a press: where a link leads, in as many lines as it takes.
        TIPS.set([tips, window.0]);
        let tool = leads(window.0);
        SendMessageW(tips, TTM_ADDTOOLW, 0, &tool as *const Tool as isize);
        SendMessageW(tips, TTM_SETMAXTIPWIDTH, 0, 900);
    }
}

pub(super) unsafe fn label(w: Handle, data: isize) -> bool {
    const GET_DISPLAY_INFO_W: i32 = -530;
    let header = unsafe { &*(data as *const Header) };
    if header.code != GET_DISPLAY_INFO_W {
        return false;
    }
    let id = if header.id == LEADS {
        -1
    } else {
        unsafe { GetDlgCtrlID(header.id) }
    };
    let label = match id {
        -1 => said(),
        GAUGE..=LAST_GAUGE => frame::gauge_tip((id - GAUGE) as usize),
        // The card's own tips say the key that works where the keyboard is at this moment; an
        // answer has one only where its row had to shorten a path, and it says the words whole.
        chat::REVIEW => Some(cards::whole_tip()),
        chat::ASK..=chat::LAST_ASK => cards::answer_tip((id - chat::ASK) as usize),
        // While the open job works Send says which of the two ways is its own.
        chat::SEND if !picker::stops() && picker::ways().is_some() => {
            Some(chat::send_tip_at_work().to_owned())
        }
        chat::SEND if !picker::stops() => Some(cards::send_tip().to_owned()),
        // Where an `@` names a file the plus has both, and says the key of each.
        ADD if at::names_here() => Some(at::ADD_TIP.to_owned()),
        _ => caption(id, picker::stops()).map(str::to_owned),
    };
    let Some(label) = label else {
        return false;
    };
    let _ = w;
    let info = unsafe { &mut *(data as *mut Display) };
    info.text = WORDS.with_borrow_mut(|words| {
        *words = wide(&label);
        words.as_mut_ptr()
    });
    true
}

#[link(name = "comctl32")]
unsafe extern "system" {
    fn InitCommonControlsEx(classes: *const [u32; 2]) -> i32;
}
#[link(name = "user32")]
unsafe extern "system" {
    fn CreateWindowExW(
        ex: u32,
        class: *const u16,
        title: *const u16,
        style: u32,
        x: i32,
        y: i32,
        width: i32,
        height: i32,
        owner: Handle,
        menu: Handle,
        instance: Handle,
        param: isize,
    ) -> Handle;
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_tip_says_what_a_press_does_and_the_key_that_does_it_too() {
        for &id in TOOLS {
            if (GAUGE..=LAST_GAUGE).contains(&id) {
                // A gauge's tip begins with the reader's words: when its plan starts again.
                assert_eq!(caption(id, false), None);
                assert_eq!(frame::GAUGE_ACT, "Show each limit  Ctrl+U");
                assert_eq!(shortcut(b'U'.into(), false), Some(GAUGE));
                continue;
            }
            if id == chat::REVIEW || (chat::ASK..=chat::LAST_ASK).contains(&id) {
                // The card's tips are made of the request that stands (`cards`).
                assert_eq!(caption(id, false), None);
                continue;
            }
            for stops in [false, true] {
                let hint = caption(id, stops).unwrap();
                let (act, key) = hint.split_once("  ").unwrap();
                assert!(!act.is_empty() && !key.is_empty(), "{hint}");
                assert!(!hint.ends_with("  Enter"));
            }
        }
        // The key a tip names is the key that acts.
        for (key, shift, id) in [
            (b'N', false, NEW),
            (b'H', false, HOME_MARK),
            (b'D', false, CHANGES),
            (b'L', false, TAB_LOG),
            (b'P', false, PICK),
            (b'R', false, PICK + 1),
            (b'K', false, PICK + 2),
            (b'E', false, PICK + 3),
            (b'A', true, LAST_PICK),
            (b'O', true, PLACE),
            (b'D', true, OPEN),
        ] {
            assert_eq!(shortcut(key.into(), shift), Some(id));
            let named = format!("Ctrl+{}{}", if shift { "Shift+" } else { "" }, key as char);
            assert!(caption(id, false).unwrap().ends_with(&format!("  {named}")));
        }
        // An answer says itself on its button, so it has no words of ours for a tip: its tip is
        // its own words whole, and only where its row had to shorten a path in them.
        for id in chat::ASK..=chat::LAST_ASK {
            assert!(TOOLS.contains(&id));
            assert_eq!(caption(id, false), None);
            assert_eq!(cards::answer_tip((id - chat::ASK) as usize), None);
        }
        assert_eq!(caption(chat::SEND, true), Some("Stop the work  Ctrl+."));
        // With nothing waiting, Send's tip is its usual one.
        assert_eq!(caption(chat::SEND, false), Some(cards::send_tip()));
    }
}
