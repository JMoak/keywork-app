use super::*;

const CURRENT_USER: Handle = 0x80000001u32 as i32 as Handle;
const PATH: &str = r"Software\Stead\Native\Window";
const LAST: &str = "Last display";
/// The town's height with a job open and at home, and the side panel's width; 0 for the usual.
/// Kept anew since a job's town became a strip: the height he once gave the band it was is not
/// one he gave the strip.
const SIZES: &str = "Sizes of the strip";
const BAND_SIZES: &str = "Sizes";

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

/// Whether a window on `own` desktop may restore and save the keeper's remembered position, when
/// `input` is the desktop receiving input. A window on any other desktop (a capture's hidden one)
/// is not where the keeper works: it neither reads nor writes his place. When the input desktop
/// cannot be read (the screen is locked, or a secure prompt is up) only the interactive `Default`
/// desktop keeps its place; when its own cannot be read, the window keeps today's behaviour.
fn keeps_place(own: Option<&[u16]>, input: Option<&[u16]>) -> bool {
    match (own, input) {
        (None, _) => true,
        (Some(own), Some(input)) => same_name(own, input),
        (Some(own), None) => same_name(own, &wide("Default")[..7]),
    }
}

/// Desktop names compare as Windows compares them, without regard to case.
fn same_name(a: &[u16], b: &[u16]) -> bool {
    let lower = |c: u16| if (65..=90).contains(&c) { c + 32 } else { c };
    a.len() == b.len() && a.iter().zip(b).all(|(x, y)| lower(*x) == lower(*y))
}

fn desktop_name(desktop: Handle) -> Option<Vec<u16>> {
    let mut name = [0u16; 256];
    let mut needed = 0u32;
    // UOI_NAME
    let read = unsafe {
        GetUserObjectInformationW(
            desktop,
            2,
            name.as_mut_ptr().cast(),
            size_of_val(&name) as u32,
            &mut needed,
        )
    };
    if read == 0 {
        return None;
    }
    let end = name.iter().position(|&c| c == 0).unwrap_or(name.len());
    Some(name[..end].to_vec())
}

/// Whether this window's thread sits on the desktop receiving input.
fn on_keepers_desktop() -> bool {
    let own = desktop_name(unsafe { GetThreadDesktop(GetCurrentThreadId()) });
    // DESKTOP_READOBJECTS; fails while the screen is locked or a secure prompt is up.
    let input = unsafe { OpenInputDesktop(0, 0, 0x0001) };
    let input_name = if input == 0 {
        None
    } else {
        let name = desktop_name(input);
        unsafe { CloseDesktop(input) };
        name
    };
    keeps_place(own.as_deref(), input_name.as_deref())
}

pub(super) fn save(w: Handle) {
    if !on_keepers_desktop() {
        return;
    }
    let Some((info, [x, y, width, height, dpi], zoomed)) = current(w) else {
        return;
    };
    if store(&info.name, &[x, y, width, height, dpi, i32::from(zoomed)]) {
        store(&wide(LAST), &info.name);
    }
}

/// The sizes he gave the town and the side panel, kept beside the window's place and under the
/// same rule: only a window on the desktop he works on reads or keeps them.
pub(super) fn sizes() -> Option<[i32; 3]> {
    if !on_keepers_desktop() {
        return None;
    }
    let mut sizes = [0i32; 3];
    if load(&wide(SIZES), &mut sizes) {
        return Some(sizes);
    }
    load(&wide(BAND_SIZES), &mut sizes).then(|| since_the_band(sizes))
}
/// What he kept while a job's town was a band: home's height and the panel's width still hold.
fn since_the_band([_, home, panel]: [i32; 3]) -> [i32; 3] {
    [0, home, panel]
}
pub(super) fn save_sizes(sizes: [i32; 3]) {
    if on_keepers_desktop() {
        store(&wide(SIZES), &sizes);
    }
}

pub(super) fn restore(w: Handle) -> Option<bool> {
    if !on_keepers_desktop() {
        return None;
    }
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
    fn GetThreadDesktop(thread: u32) -> Handle;
    fn OpenInputDesktop(flags: u32, inherit: i32, access: u32) -> Handle;
    fn CloseDesktop(desktop: Handle) -> i32;
    fn GetUserObjectInformationW(
        object: Handle,
        index: i32,
        info: *mut u8,
        length: u32,
        needed: *mut u32,
    ) -> i32;
    fn GetWindowPlacement(w: Handle, placement: *mut Placement) -> i32;
    fn EnumDisplayMonitors(
        dc: Handle,
        clip: *const Rect,
        callback: unsafe extern "system" fn(Handle, Handle, *mut Rect, isize) -> i32,
        data: isize,
    ) -> i32;
}
#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetCurrentThreadId() -> u32;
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
    fn the_height_he_gave_the_band_is_not_the_strips_and_the_rest_he_kept_still_holds() {
        assert_eq!(since_the_band([300, 420, 512]), [0, 420, 512]);
        assert_eq!(since_the_band([0, 0, 0]), [0, 0, 0]);
        assert_ne!(SIZES, BAND_SIZES);
    }
    #[test]
    fn only_a_window_on_the_desktop_receiving_input_keeps_the_keepers_place() {
        let name = |text: &str| wide(text)[..text.len()].to_vec();
        let (default, capture, winlogon) =
            (name("Default"), name("stead-film-1"), name("Winlogon"));
        // His own run: the window is where the input is, whatever the case of the name.
        assert!(keeps_place(Some(&default), Some(&default)));
        assert!(keeps_place(Some(&name("default")), Some(&default)));
        // A capture on a hidden desktop, while he works on his own: neither restored nor saved.
        assert!(!keeps_place(Some(&capture), Some(&default)));
        // His window while a secure prompt holds the input, and a capture's then.
        assert!(!keeps_place(Some(&default), Some(&winlogon)));
        assert!(keeps_place(Some(&default), None));
        assert!(!keeps_place(Some(&capture), None));
        // Its own desktop unknown: today's behaviour.
        assert!(keeps_place(None, Some(&default)));
        assert!(keeps_place(None, None));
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
