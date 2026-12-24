#[path = "build/resource.rs"]
mod resource;

/// Where the art's first palette, the night's, holds the colours the icon is drawn in.
const NIGHT: usize = 0;
const LIGHT: usize = 9;
const HOUSE: usize = 10;

fn main() {
    println!("cargo:rerun-if-env-changed=STEAD_HABITAT");
    println!("cargo:rerun-if-env-changed=STEAD_VERSION");
    println!("cargo:rerun-if-changed=build/resource.rs");
    let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
    let art = match std::env::var_os("STEAD_HABITAT") {
        Some(path) => std::fs::read(path).expect("missing Stead artwork"),
        None => vec![0; 84],
    };
    let swatch = |at: usize| [art[at * 3], art[at * 3 + 1], art[at * 3 + 2]];
    let colours = resource::Colours {
        night: swatch(NIGHT),
        house: swatch(HOUSE),
        light: swatch(LIGHT),
    };
    let version = std::env::var("STEAD_VERSION").unwrap_or_else(|_| "0.1.0".into());
    let resources = out.join("stead.res");
    std::fs::write(&resources, resource::file(&colours, &version)).unwrap();
    std::fs::write(out.join("habitat.bin"), art).unwrap();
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
        println!("cargo:rustc-link-arg-bins={}", resources.display());
    }
}
