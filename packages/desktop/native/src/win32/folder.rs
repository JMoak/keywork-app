use super::{Handle, Outcome, wide};
use std::ffi::{OsString, c_void};
use std::os::windows::ffi::OsStringExt;
use std::path::{Component, Path, Prefix};

#[repr(C)]
struct Browse {
    owner: Handle,
    root: *const c_void,
    display_name: *mut u16,
    title: *const u16,
    flags: u32,
    callback: usize,
    param: isize,
    image: i32,
}

#[link(name = "ole32")]
unsafe extern "system" {
    fn CoInitializeEx(reserved: *mut c_void, flags: u32) -> i32;
    fn CoUninitialize();
    fn CoTaskMemFree(item: *mut c_void);
}
#[link(name = "shell32")]
unsafe extern "system" {
    fn SHBrowseForFolderW(info: *mut Browse) -> *mut c_void;
    fn SHGetPathFromIDListEx(item: *const c_void, path: *mut u16, capacity: u32, flags: u32)
    -> i32;
}

const NOT_LOCAL: &str = "Choose a folder on this computer.";

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe {
            CoUninitialize();
        }
    }
}

/// The system's own dialog for a folder, under the title the reader gives it.
pub fn choose(owner: Handle, title: &str) -> Outcome<Option<OsString>> {
    const APARTMENT_THREADED: u32 = 2;
    const FILESYSTEM: u32 = 1;
    const EDIT_BOX: u32 = 0x10;
    const NEW_DIALOG: u32 = 0x40;
    if unsafe { CoInitializeEx(std::ptr::null_mut(), APARTMENT_THREADED) } < 0 {
        return Err("Windows could not open the folder picker.");
    }
    let _apartment = Apartment;
    let title = wide(title);
    let mut display = [0u16; 260];
    let mut info = Browse {
        owner,
        root: std::ptr::null(),
        display_name: display.as_mut_ptr(),
        title: title.as_ptr(),
        flags: FILESYSTEM | EDIT_BOX | NEW_DIALOG,
        callback: 0,
        param: 0,
        image: 0,
    };
    let mut path = vec![0u16; 32768];
    let item = unsafe { SHBrowseForFolderW(&mut info) };
    if item.is_null() {
        return Ok(None);
    }
    let ok = unsafe { SHGetPathFromIDListEx(item, path.as_mut_ptr(), path.len() as u32, 0) };
    unsafe {
        CoTaskMemFree(item);
    }
    if ok == 0 {
        return Err(NOT_LOCAL);
    }
    let end = path
        .iter()
        .position(|&c| c == 0)
        .ok_or("The folder path is too long.")?;
    let value = OsString::from_wide(&path[..end]);
    let folder = Path::new(&value);
    if !folder.is_absolute()
        || !matches!(folder.components().next(),Some(Component::Prefix(prefix)) if matches!(prefix.kind(), Prefix::Disk(_)|Prefix::VerbatimDisk(_)))
    {
        return Err(NOT_LOCAL);
    }
    Ok(Some(value))
}
