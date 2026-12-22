//! Extracted AC Identity world geometry (ADR-009): `<app data>/worlds/<Scene>.glb`, written by tools/ac-world.

use std::fs;
use std::path::{Path, PathBuf};

const MAX_WORLD_BYTES: u64 = 64 * 1024 * 1024;

/// Scene names are file stems chosen by the extractor; anything else could escape the worlds folder.
fn check_scene(scene: &str) -> Result<(), String> {
    let ok = !scene.is_empty() && scene.len() <= 64 && scene.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
    if ok { Ok(()) } else { Err(format!("Invalid scene name {scene:?}")) }
}

pub fn list_worlds(dir: &Path) -> Vec<String> {
    let mut out: Vec<String> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            (p.extension()? == "glb" && p.is_file()).then(|| p.file_stem()?.to_str().map(String::from))?
        })
        .filter(|s| check_scene(s).is_ok())
        .collect();
    out.sort();
    out
}

pub fn read_world(dir: &Path, scene: &str) -> Result<Vec<u8>, String> {
    check_scene(scene)?;
    let path: PathBuf = dir.join(format!("{scene}.glb"));
    let meta = fs::metadata(&path).map_err(|_| format!("World {scene} is not extracted yet (run tools/ac-world/extract.sh)"))?;
    if !meta.is_file() || meta.len() > MAX_WORLD_BYTES {
        return Err(format!("World file for {scene} is not a regular file under 64 MB"));
    }
    fs::read(&path).map_err(|e| format!("Cannot read {}: {e}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_and_reads_worlds_and_blocks_traversal() {
        let d = std::env::temp_dir().join(format!("mf-worlds-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        fs::write(d.join("Forli_dusk.glb"), b"glTF").unwrap();
        fs::write(d.join("notes.txt"), b"x").unwrap();
        fs::write(d.join("bad name.glb"), b"x").unwrap();
        assert_eq!(list_worlds(&d), vec!["Forli_dusk"]);
        assert_eq!(read_world(&d, "Forli_dusk").unwrap(), b"glTF");
        assert!(read_world(&d, "../etc/passwd").unwrap_err().contains("Invalid"));
        assert!(read_world(&d, "Roma_Coloseum_Foggy").unwrap_err().contains("not extracted"));
        assert!(list_worlds(&d.join("missing")).is_empty());
    }
}
