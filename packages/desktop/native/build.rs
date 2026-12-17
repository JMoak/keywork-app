fn main() {
    println!("cargo:rerun-if-env-changed=STEAD_HABITAT");
    let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join("habitat.bin");
    if let Some(path) = std::env::var_os("STEAD_HABITAT") {
        std::fs::copy(path, out).expect("missing Stead artwork");
    } else {
        std::fs::write(out, [0; 78]).unwrap();
    }
    println!("cargo:rerun-if-env-changed=STEAD_READER_SHA256");
    if let Some(digest) = std::env::var_os("STEAD_READER_SHA256") {
        let value = digest.to_str().expect("SHA-256 must be ASCII");
        assert!(
            value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit()),
            "invalid reader SHA-256"
        );
        println!("cargo:rustc-env=STEAD_PINNED_READER={value}");
    } else {
        println!("cargo:rustc-env=STEAD_PINNED_READER=");
    }
    if std::env::var("TARGET").as_deref() == Ok("x86_64-pc-windows-msvc") {
        println!("cargo:rerun-if-changed=stead.manifest");
        println!("cargo:rustc-link-arg=/MANIFEST:EMBED");
        println!("cargo:rustc-link-arg=/MANIFESTINPUT:stead.manifest");
    }
}
