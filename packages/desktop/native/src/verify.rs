use std::fs::{File, OpenOptions};
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::path::Path;

type Checked<T> = Result<T, &'static str>;

pub fn reader(path: &Path) -> Checked<File> {
    let pin = option_env!("STEAD_PINNED_READER").unwrap_or("");
    if pin.len() != 64 {
        return Err("This shell has no pinned reader. Use the paired Stead Native build.");
    }
    locked_reader(path, pin)
}

fn locked_reader(path: &Path, pin: &str) -> Checked<File> {
    const FILE_SHARE_READ: u32 = 1;
    const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
    let mut file = OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
        .map_err(|_| "Cannot open stead-reader.exe. Keep the preview files together.")?;
    let info = file
        .metadata()
        .map_err(|_| "Cannot inspect stead-reader.exe.")?;
    if !info.is_file() || info.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err("The Stead reader must be a regular file beside the shell.");
    }
    let digest = win32::sha256(&mut file)?;
    if !digest.eq_ignore_ascii_case(pin) {
        return Err(
            "The reader does not match this shell. Restore the complete Stead Native build.",
        );
    }
    Ok(file)
}

mod win32 {
    use super::Checked;
    use std::io::Read;
    use std::ptr::{null, null_mut};

    const BCRYPT_SHA256_ALG_HANDLE: isize = 0x41;
    const HASH_ERROR: &str = "Windows could not verify the Stead reader.";

    pub(super) fn sha256(input: &mut impl Read) -> Checked<String> {
        let mut handle = 0;
        let status = unsafe {
            BCryptCreateHash(
                BCRYPT_SHA256_ALG_HANDLE,
                &mut handle,
                null_mut(),
                0,
                null(),
                0,
                0,
            )
        };
        if status < 0 || handle == 0 {
            return Err(HASH_ERROR);
        }
        let hash = Hash(handle);
        let mut block = vec![0; 64 * 1024];
        loop {
            let used = input.read(&mut block).map_err(|_| HASH_ERROR)?;
            if used == 0 {
                break;
            }
            if unsafe { BCryptHashData(hash.0, block.as_ptr(), used as u32, 0) } < 0 {
                return Err(HASH_ERROR);
            }
        }
        let mut digest = [0u8; 32];
        if unsafe { BCryptFinishHash(hash.0, digest.as_mut_ptr(), digest.len() as u32, 0) } < 0 {
            return Err(HASH_ERROR);
        }
        let mut hex = String::with_capacity(64);
        for byte in digest {
            use std::fmt::Write;
            write!(&mut hex, "{byte:02x}").map_err(|_| HASH_ERROR)?;
        }
        Ok(hex)
    }

    struct Hash(isize);

    impl Drop for Hash {
        fn drop(&mut self) {
            unsafe {
                BCryptDestroyHash(self.0);
            }
        }
    }

    #[link(name = "bcrypt")]
    unsafe extern "system" {
        fn BCryptCreateHash(
            algorithm: isize,
            hash: *mut isize,
            storage: *mut u8,
            size: u32,
            key: *const u8,
            key_size: u32,
            flags: u32,
        ) -> i32;
        fn BCryptHashData(hash: isize, bytes: *const u8, length: u32, flags: u32) -> i32;
        fn BCryptFinishHash(hash: isize, output: *mut u8, length: u32, flags: u32) -> i32;
        fn BCryptDestroyHash(hash: isize) -> i32;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::io::Write;

    #[test]
    fn reader_is_pinned_and_locked_until_launch() {
        let path = std::env::temp_dir().join(format!("stead-reader-{}.test", std::process::id()));
        let expected = "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0";
        let mut created = File::create_new(&path).unwrap();
        created.write_all(&vec![b'a'; 1_000_000]).unwrap();
        drop(created);
        let guard = locked_reader(&path, expected).unwrap();
        assert!(File::open(&path).is_ok());
        assert!(OpenOptions::new().write(true).open(&path).is_err());
        assert!(fs::remove_file(&path).is_err());
        drop(guard);
        fs::write(&path, b"different build").unwrap();
        assert!(locked_reader(&path, expected).is_err());
        fs::remove_file(&path).unwrap();
        assert!(locked_reader(&path, expected).is_err());
    }
}
