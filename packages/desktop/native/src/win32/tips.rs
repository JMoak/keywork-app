use super::*;

const TOOLS: &[i32] = &[
    camera::LEFT,
    camera::RIGHT,
    town::BEFORE,
    town::AFTER,
    chat::SEND,
    chat::ROSTER,
    BACK,
    PREV_FILE,
    READ,
    PREV_REV,
    NEXT_REV,
];

fn caption(id: i32, reading: bool) -> Option<&'static str> {
    Some(match id {
        camera::LEFT => "Turn left  [",
        camera::RIGHT => "Turn right  ]",
        town::BEFORE => "Earlier creatures",
        town::AFTER => "More creatures",
        chat::SEND => "Send message  Ctrl+Enter",
        chat::ROSTER => "Choose a creature  Alt+Down",
        BACK => "Back  Esc",
        PREV_FILE => "Previous file  Ctrl+Page Up",
        READ if reading => "Next file  Ctrl+Page Down",
        PREV_REV => "Previous revision",
        NEXT_REV => "Next revision",
        _ => return None,
    })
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
    }
}

pub(super) unsafe fn label(w: Handle, data: isize) -> bool {
    const GET_DISPLAY_INFO_W: i32 = -530;
    let header = unsafe { &*(data as *const Header) };
    if header.code != GET_DISPLAY_INFO_W {
        return false;
    }
    let id = unsafe { GetDlgCtrlID(header.id) };
    let Some(label) = caption(id, town::shown(w, BACK)) else {
        return false;
    };
    let info = unsafe { &mut *(data as *mut Display) };
    for (ch, dest) in label.encode_utf16().chain([0]).zip(&mut info.buffer) {
        *dest = ch;
    }
    info.text = info.buffer.as_mut_ptr();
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
    fn glyph_hints_fit_the_native_buffer_and_follow_the_reader() {
        for &id in TOOLS {
            for reading in [false, true] {
                if id == READ && !reading {
                    assert_eq!(caption(id, reading), None);
                    continue;
                }
                let hint = caption(id, reading).unwrap();
                assert!(!hint.ends_with("  Enter"));
                assert!(!hint.is_empty() && hint.encode_utf16().count() < 80);
            }
        }
        for id in [chat::ASK_YES, chat::ASK_SHOW, chat::ASK_NO] {
            assert!(!TOOLS.contains(&id));
            assert_eq!(caption(id, false), None);
        }
        assert_eq!(caption(READ, true), Some("Next file  Ctrl+Page Down"));
    }
}
