#[path = "src/blocks.rs"]
mod blocks;

use std::{env, fs, path::PathBuf};

fn main() {
    for input in env::args_os().skip(1) {
        let path = PathBuf::from(input);
        let frame = blocks::Frame::read(&fs::read_to_string(&path).expect("read town packet"))
            .expect("decode town");
        assert!(frame.marker(0).is_some(), "Pip and workshop missing");
        let mut rgba = Vec::with_capacity(frame.pixels.len() * 4);
        let mut hits = Vec::with_capacity(frame.pixels.len());
        for (index, p) in frame.pixels.iter().enumerate() {
            let [b, g, r, _] = p.to_le_bytes();
            rgba.extend_from_slice(&[r, g, b, 255]);
            hits.push(frame.target(index % frame.width, index / frame.width));
        }
        fs::write(path.with_extension("rgba"), rgba).expect("save town");
        fs::write(path.with_extension("hits"), hits).expect("save targets");
    }
}
