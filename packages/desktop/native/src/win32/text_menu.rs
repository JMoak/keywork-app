use super::*;

pub(super) fn install(window: &Window) {
    unsafe {
        SetWindowSubclass(
            window.child(chat::HISTORY),
            context_menu,
            chat::HISTORY as usize,
            0,
        );
    }
}

unsafe extern "system" fn context_menu(
    child: Handle,
    msg: u32,
    a: usize,
    b: isize,
    _: usize,
    _: usize,
) -> isize {
    const WM_CONTEXTMENU: u32 = 0x7b;
    if msg != WM_CONTEXTMENU {
        return unsafe { DefSubclassProc(child, msg, a, b) };
    }
    unsafe {
        let menu = CreatePopupMenu();
        if menu == 0 {
            return 0;
        }
        let mut range = [0i32; 2];
        SendMessageW(child, 0x434, 0, range.as_mut_ptr() as isize);
        let disabled = if range[0] == range[1] { 1 } else { 0 };
        AppendMenuW(menu, disabled, 1, wide("&Copy\tCtrl+C").as_ptr());
        AppendMenuW(menu, 0, 2, wide("Select &all\tCtrl+A").as_ptr());
        let mut rect = Rect::default();
        GetWindowRect(child, &mut rect);
        let (x, y) = menu_position(b, &rect);
        let action = TrackPopupMenu(menu, 0x182, x, y, 0, child, std::ptr::null());
        DestroyMenu(menu);
        match action {
            1 if disabled == 0 => {
                SendMessageW(child, 0x301, 0, 0);
            }
            2 => {
                SendMessageW(child, 0xb1, 0, -1);
            }
            _ => {}
        }
    }
    0
}

fn menu_position(point: isize, rect: &Rect) -> (i32, i32) {
    if point == -1 {
        ((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2)
    } else {
        (point as i16 as i32, (point >> 16) as i16 as i32)
    }
}

type Subclass = unsafe extern "system" fn(Handle, u32, usize, isize, usize, usize) -> isize;
#[link(name = "comctl32")]
unsafe extern "system" {
    fn SetWindowSubclass(w: Handle, callback: Subclass, id: usize, data: usize) -> i32;
    fn DefSubclassProc(w: Handle, msg: u32, a: usize, b: isize) -> isize;
}
#[link(name = "user32")]
unsafe extern "system" {
    fn CreatePopupMenu() -> Handle;
    fn AppendMenuW(menu: Handle, flags: u32, id: usize, label: *const u16) -> i32;
    fn TrackPopupMenu(
        menu: Handle,
        flags: u32,
        x: i32,
        y: i32,
        reserved: i32,
        owner: Handle,
        rect: *const Rect,
    ) -> i32;
    fn DestroyMenu(menu: Handle) -> i32;
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn menu_uses_signed_screen_coordinates_and_keyboard_anchor() {
        let rect = Rect {
            left: -600,
            top: 20,
            right: -200,
            bottom: 180,
        };
        assert_eq!(menu_position(-1, &rect), (-400, 100));
        assert_eq!(menu_position((87 << 16) | 0xfe70, &rect), (-400, 87));
    }
}
