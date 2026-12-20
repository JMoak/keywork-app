use super::*;

const CURRENT_USER: Handle = 0x80000001u32 as i32 as Handle;
const PATH: &str = r"Software\Stead\Native\Window";
const LAST: &str = "Last display";

#[repr(C)]
#[derive(Default)]
struct Display {
    monitor: Monitor,
    name: [u16; 32],
}

fn display(handle: Handle) -> Option<Display> {
    let mut info = Display::default();
    info.monitor.size = size_of::<Display>() as u32;
    (unsafe { GetMonitorInfoW(handle, (&raw mut info).cast()) } != 0).then_some(info)
}

#[repr(C)]
#[derive(Default)]
struct Placement {
    size: u32,
    flags: u32,
    show: u32,
    minimized: [i32; 2],
    maximized: [i32; 2],
    normal: Rect,
}

fn saved_position(r: &Rect, screen: &Rect, dpi: i32) -> [i32; 5] {
    // WINDOWPLACEMENT gives workspace coordinates, already offset for the taskbar.
    [
        r.left - screen.left,
        r.top - screen.top,
        r.right - r.left,
        r.bottom - r.top,
        dpi,
    ]
}

fn current(w: Handle) -> Option<(Display, [i32; 5], bool)> {
    let info = display(unsafe { MonitorFromWindow(w, 2) })?;
    let mut place = Placement {
        size: size_of::<Placement>() as u32,
        ..Placement::default()
    };
    if unsafe { GetWindowPlacement(w, &mut place) } == 0 {
        return None;
    }
    let zoomed = place.show == 3 || (unsafe { paint::IsIconic(w) } != 0 && place.flags & 2 != 0);
    let position = saved_position(
        &place.normal,
        &info.monitor.screen,
        unsafe { display_dpi(w) } as i32,
    );
    Some((info, position, zoomed))
}

pub(super) fn fit_text(w: Handle) {
    if unsafe { paint::IsIconic(w) } != 0 {
        return;
    }
    let Some((info, position, false)) = current(w) else {
        return;
    };
    let dpi = position[4];
    let work = &info.monitor.work;
    if let Some([x, y, width, height]) = bounds(position, work, dpi, room::target_dpi(dpi as u32))
        && (width > position[2] || height > position[3])
    {
        unsafe {
            SetWindowPos(w, 0, x, y, width, height, 0x14);
        }
    }
}

pub(super) fn save(w: Handle) {
    let Some((info, [x, y, width, height, dpi], zoomed)) = current(w) else {
        return;
    };
    if store(&info.name, &[x, y, width, height, dpi, i32::from(zoomed)]) {
        store(&wide(LAST), &info.name);
    }
}

pub(super) fn restore(w: Handle) -> Option<bool> {
    let default = unsafe { MonitorFromWindow(w, 2) };
    let mut target = Target::default();
    if load(&wide(LAST), &mut target.name) {
        unsafe {
            EnumDisplayMonitors(
                0,
                std::ptr::null(),
                find_display,
                &mut target as *mut Target as isize,
            );
        }
    }
    let handle = if target.handle == 0 {
        default
    } else {
        target.handle
    };
    let info = display(handle)?;
    let mut saved = [0i32; 6];
    let (position, zoomed) = if load(&info.name, &mut saved) {
        let [x, y, width, height, dpi, zoom] = saved;
        ([x, y, width, height, dpi], zoom == 1)
    } else {
        let mut legacy = [0i32; 5];
        if !load(&info.name, &mut legacy) {
            return None;
        }
        (legacy, false)
    };
    let mut dx = 0;
    let mut dy = 0;
    if unsafe { GetDpiForMonitor(handle, 0, &mut dx, &mut dy) } < 0 || dx == 0 {
        dx = unsafe { display_dpi(w) };
    }
    let [x, y, width, height] = bounds(
        position,
        &info.monitor.work,
        dx as i32,
        room::target_dpi(dx),
    )?;
    (unsafe { SetWindowPos(w, 0, x, y, width, height, 0x14) } != 0).then_some(zoomed)
}

fn bounds(
    [x, y, width, height, old]: [i32; 5],
    area: &Rect,
    dpi: i32,
    text: i32,
) -> Option<[i32; 4]> {
    if !(48..=960).contains(&old)
        || width <= 0
        || height <= 0
        || area.right <= area.left
        || area.bottom <= area.top
    {
        return None;
    }
    let convert = |n: i32| i64::from(n) * i64::from(dpi) / i64::from(old);
    let axis = |start: i32, end: i32, offset: i32, size: i32, minimum: i32| {
        let length = convert(size)
            .max(i64::from(minimum * text / 96))
            .min(i64::from(end - start));
        let pos = convert(offset).clamp(0, i64::from(end - start) - length);
        (start + pos as i32, length as i32)
    };
    let (x, width) = axis(area.left, area.right, x, width, 420);
    let (y, height) = axis(area.top, area.bottom, y, height, 465);
    Some([x, y, width, height])
}

#[derive(Default)]
struct Target {
    name: [u16; 32],
    handle: Handle,
}
unsafe extern "system" fn find_display(
    handle: Handle,
    _dc: Handle,
    _r: *mut Rect,
    data: isize,
) -> i32 {
    let target = unsafe { &mut *(data as *mut Target) };
    if display(handle).is_some_and(|info| info.name == target.name) {
        target.handle = handle;
        return 0;
    }
    1
}
fn load<T, const N: usize>(name: &[u16], data: &mut [T; N]) -> bool {
    let size = size_of_val(data) as u32;
    let mut bytes = size;
    let rc = unsafe {
        RegGetValueW(
            CURRENT_USER,
            wide(PATH).as_ptr(),
            name.as_ptr(),
            8,
            std::ptr::null_mut(),
            data.as_mut_ptr().cast(),
            &mut bytes,
        )
    };
    rc == 0 && bytes == size
}
fn store<T, const N: usize>(name: &[u16], data: &[T; N]) -> bool {
    unsafe {
        RegSetKeyValueW(
            CURRENT_USER,
            wide(PATH).as_ptr(),
            name.as_ptr(),
            3,
            data.as_ptr().cast(),
            size_of_val(data) as u32,
        ) == 0
    }
}

#[link(name = "advapi32")]
unsafe extern "system" {
    fn RegGetValueW(
        key: Handle,
        path: *const u16,
        name: *const u16,
        flags: u32,
        kind: *mut u32,
        value: *mut u32,
        bytes: *mut u32,
    ) -> i32;
    fn RegSetKeyValueW(
        key: Handle,
        path: *const u16,
        name: *const u16,
        kind: u32,
        value: *const u8,
        bytes: u32,
    ) -> i32;
}
#[link(name = "user32")]
unsafe extern "system" {
    fn GetWindowPlacement(w: Handle, placement: *mut Placement) -> i32;
    fn EnumDisplayMonitors(
        dc: Handle,
        clip: *const Rect,
        callback: unsafe extern "system" fn(Handle, Handle, *mut Rect, isize) -> i32,
        data: isize,
    ) -> i32;
}
#[link(name = "shcore")]
unsafe extern "system" {
    fn GetDpiForMonitor(handle: Handle, kind: i32, x: *mut u32, y: *mut u32) -> i32;
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn normal_bounds_of_a_maximized_window_apply_the_taskbar_offset_once() {
        let screen = Rect {
            left: -1920,
            top: 0,
            right: 0,
            bottom: 1080,
        };
        let normal = Rect {
            left: -1820,
            top: 50,
            right: -820,
            bottom: 750,
        };
        let saved = saved_position(&normal, &screen, 96);
        let area = Rect { top: 40, ..screen };
        assert_eq!(bounds(saved, &area, 96, 96), Some([-1820, 90, 1000, 700]));
    }
    #[test]
    fn saved_offsets_follow_the_display_and_never_leave_its_work_area() {
        let area = Rect {
            left: -1920,
            top: 40,
            right: 0,
            bottom: 1080,
        };
        assert_eq!(
            bounds([80, 20, 900, 600, 96], &area, 144, 144),
            Some([-1800, 70, 1350, 900])
        );
        assert_eq!(
            bounds([i32::MAX, -100, 3000, 900, 96], &area, 96, 96),
            Some([-1920, 40, 1920, 900])
        );
        assert_eq!(
            bounds([0, 0, 300, 200, 96], &area, 96, 192),
            Some([-1920, 40, 840, 930])
        );
        assert_eq!(bounds([0, 0, 900, 600, 0], &area, 96, 96), None);
    }
}
