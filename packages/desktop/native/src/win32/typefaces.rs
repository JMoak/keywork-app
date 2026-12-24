use super::{Handle, Outcome};
use std::ffi::c_void;
use std::ptr::null_mut;

pub(super) const MONO: &str = "JetBrains Mono";
pub(super) const MONO_MEDIUM: &str = "JetBrains Mono Medium";
pub(super) const BOOK: &str = "Source Serif 4";
pub(super) const BOOK_HEAVY: &str = "Source Serif 4 SemiBold";

/// The face Windows writes title bars in: its variable one where this Windows has it.
pub(super) fn system() -> &'static str {
    thread_local! {
        static FACE: std::cell::OnceCell<&'static str> = const { std::cell::OnceCell::new() };
    }
    const NEWER: &str = "Segoe UI Variable Text";
    FACE.with(|face| *face.get_or_init(|| if installed(NEWER) { NEWER } else { "Segoe UI" }))
}

/// Whether Windows has a face of this name: asked for, it is the one that comes.
fn installed(name: &str) -> bool {
    let wide: Vec<u16> = name.encode_utf16().chain([0]).collect();
    let mut got = [0u16; 32];
    unsafe {
        let dc = CreateCompatibleDC(0);
        if dc == 0 {
            return false;
        }
        let font = CreateFontW(-16, 0, 0, 0, 400, 0, 0, 0, 1, 0, 0, 5, 0, wide.as_ptr());
        let before = SelectObject(dc, font);
        let count = GetTextFaceW(dc, 32, got.as_mut_ptr());
        SelectObject(dc, before);
        DeleteObject(font);
        DeleteDC(dc);
        count > 1 && got[..count as usize - 1] == wide[..wide.len() - 1]
    }
}

pub(super) fn load() -> Outcome<[Font; 3]> {
    let mut factory = null_mut();
    let iid = [0x958db99au32, 0x4f09be2a, 0x18657daf, 0xd3d10398];
    if unsafe { DWriteCreateFactory(0, iid.as_ptr(), &mut factory) } < 0 {
        return Err("This preview requires DirectWrite with WOFF2 support.");
    }
    let factory = Interface(factory);
    Ok([
        // Windows draws a variable font only in its named cuts, and fakes every other weight. The
        // first serif is cut for text and has the one; the second brings the heavier ones.
        factory.install(include_bytes!("../../../../ui/node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2"))?,
        factory.install(include_bytes!("../../../../ui/node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-normal.woff2"))?,
        factory.install(include_bytes!("../../../../ui/node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-opsz-normal.woff2"))?,
    ])
}

pub(super) struct Font(Handle);
impl Drop for Font {
    fn drop(&mut self) {
        unsafe {
            RemoveFontMemResourceEx(self.0);
        }
    }
}

type Object = *mut *const usize;
struct Interface(Object);

impl Interface {
    fn install(&self, bytes: &[u8]) -> Outcome<Font> {
        const WOFF2: u32 = 2;
        type Unpack = unsafe extern "system" fn(Object, u32, *const u8, u32, *mut Object) -> i32;
        type Size = unsafe extern "system" fn(Object, *mut u64) -> i32;
        type Read =
            unsafe extern "system" fn(Object, *mut *mut c_void, u64, u64, *mut *mut c_void) -> i32;
        type ReleaseFragment = unsafe extern "system" fn(Object, *mut c_void);
        let mut stream = null_mut();
        unsafe {
            // IDWriteFactory5::UnpackFontFile follows the 47 inherited and earlier COM slots.
            let unpack: Unpack = std::mem::transmute(*(*self.0).add(47));
            if unpack(
                self.0,
                WOFF2,
                bytes.as_ptr(),
                bytes.len() as u32,
                &mut stream,
            ) < 0
            {
                return Err("Could not unpack a bundled font.");
            }
            let stream = Interface(stream);
            let table = *stream.0;
            let read: Read = std::mem::transmute(*table.add(3));
            let release: ReleaseFragment = std::mem::transmute(*table.add(4));
            let size: Size = std::mem::transmute(*table.add(5));
            let mut length = 0;
            let mut data = null_mut();
            let mut context = null_mut();
            if size(stream.0, &mut length) < 0
                || length > u32::MAX.into()
                || read(stream.0, &mut data, 0, length, &mut context) < 0
            {
                return Err("Could not read a bundled font.");
            }
            let mut count = 0;
            let handle = AddFontMemResourceEx(data, length as u32, 0, &mut count);
            release(stream.0, context);
            if handle == 0 {
                return Err("Windows could not load a bundled font.");
            }
            Ok(Font(handle))
        }
    }
}

impl Drop for Interface {
    fn drop(&mut self) {
        unsafe {
            let release: unsafe extern "system" fn(Object) -> u32 =
                std::mem::transmute(*(*self.0).add(2));
            release(self.0);
        }
    }
}

#[link(name = "dwrite")]
unsafe extern "system" {
    fn DWriteCreateFactory(kind: u32, iid: *const u32, factory: *mut Object) -> i32;
}
#[link(name = "gdi32")]
unsafe extern "system" {
    fn AddFontMemResourceEx(
        data: *mut c_void,
        length: u32,
        reserved: usize,
        count: *mut u32,
    ) -> Handle;
    fn RemoveFontMemResourceEx(font: Handle) -> i32;
    fn CreateCompatibleDC(dc: Handle) -> Handle;
    fn DeleteDC(dc: Handle) -> i32;
    fn SelectObject(dc: Handle, object: Handle) -> Handle;
    fn DeleteObject(object: Handle) -> i32;
    fn GetTextFaceW(dc: Handle, count: i32, name: *mut u16) -> i32;
    fn CreateFontW(
        height: i32,
        width: i32,
        escapement: i32,
        orientation: i32,
        weight: i32,
        italic: u32,
        underline: u32,
        strike: u32,
        charset: u32,
        out: u32,
        clip: u32,
        quality: u32,
        pitch: u32,
        face: *const u16,
    ) -> Handle;
}
