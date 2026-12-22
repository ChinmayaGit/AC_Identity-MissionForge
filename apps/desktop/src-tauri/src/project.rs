//! Project storage (ADR-005): a project is a folder holding `missionforge.json`.
//! Pure file functions, no Tauri types, so they are unit-tested directly.

use mission_engine::{Mission, parse_mission};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

pub const PROJECT_FILE: &str = "missionforge.json";
pub const PROJECT_FORMAT: &str = "0.1.0";
const MAX_FILE_BYTES: u64 = 16 * 1024 * 1024;
const MAX_RECENT: usize = 10;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub format_version: String,
    pub name: String,
    pub missions: Vec<Mission>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RecentProject {
    pub path: String,
    pub name: String,
}

fn check_name(name: &str) -> Result<String, String> {
    let n = name.trim();
    if n.is_empty() || n.chars().count() > 80 {
        return Err("Project name must be 1–80 characters".into());
    }
    Ok(n.to_string())
}

pub fn create_project(dir: &Path, name: &str) -> Result<Project, String> {
    let name = check_name(name)?;
    if dir.join(PROJECT_FILE).exists() {
        return Err(format!("{} already contains a MissionForge project", dir.display()));
    }
    fs::create_dir_all(dir).map_err(|e| format!("Cannot create {}: {e}", dir.display()))?;
    let project = Project { format_version: PROJECT_FORMAT.into(), name, missions: vec![] };
    save_project(dir, &project)?;
    Ok(project)
}

/// Reads an untrusted project file: size-capped, format-checked, every mission schema-validated.
pub fn open_project(dir: &Path) -> Result<Project, String> {
    let file = dir.join(PROJECT_FILE);
    let meta = fs::metadata(&file).map_err(|_| format!("No MissionForge project in {}", dir.display()))?;
    // Regular files only (a symlink to /dev/zero reports length 0 and never ends), and cap the read itself.
    if !meta.is_file() {
        return Err(format!("{} is not a regular file", file.display()));
    }
    let mut text = String::new();
    fs::File::open(&file)
        .and_then(|f| f.take(MAX_FILE_BYTES + 1).read_to_string(&mut text))
        .map_err(|e| format!("Cannot read {}: {e}", file.display()))?;
    if text.len() as u64 > MAX_FILE_BYTES {
        return Err("Project file is larger than 16 MB".into());
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase", deny_unknown_fields)]
    struct Raw { format_version: String, name: String, missions: Vec<Value> }
    let raw: Raw = serde_json::from_str(&text).map_err(|e| format!("Project file is damaged: {e}"))?;
    if raw.format_version != PROJECT_FORMAT {
        return Err(format!("Unsupported project format {}", raw.format_version));
    }
    let missions = raw
        .missions
        .iter()
        .enumerate()
        .map(|(i, m)| parse_mission(&m.to_string()).map_err(|e| format!("Mission {} is invalid: {e}", i + 1)))
        .collect::<Result<_, _>>()?;
    Ok(Project { format_version: raw.format_version, name: check_name(&raw.name)?, missions })
}

/// Atomic save: write a temp file next to the target, then rename over it, so a crash never leaves half a file.
pub fn save_project(dir: &Path, project: &Project) -> Result<(), String> {
    let name = check_name(&project.name)?;
    let mut ids: Vec<&str> = project.missions.iter().map(|m| m.id.as_str()).collect();
    ids.sort_unstable();
    if let Some(w) = ids.windows(2).find(|w| w[0] == w[1]) {
        return Err(format!("Mission id \"{}\" is used more than once", w[0]));
    }
    // Never write a file that open_project would refuse: that would lock the user out of their project.
    for (i, m) in project.missions.iter().enumerate() {
        let text = serde_json::to_string(m).map_err(|e| e.to_string())?;
        parse_mission(&text).map_err(|e| format!("Mission {} is invalid: {e}", i + 1))?;
    }
    let json = serde_json::to_string_pretty(&Project { name, ..project.clone() }).map_err(|e| e.to_string())?;
    write_atomic(&dir.join(PROJECT_FILE), &json)
}

fn write_atomic(path: &Path, text: &str) -> Result<(), String> {
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|e| format!("Cannot write {}: {e}", tmp.display()))?;
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Cannot save {}: {e}", path.display())
    })
}

/// Export target: `.json` only and size-capped, so a compromised page can't drop scripts or huge files.
pub fn write_export(path: &Path, contents: &str) -> Result<(), String> {
    if path.extension().and_then(|e| e.to_str()) != Some("json") {
        return Err("Export files must end in .json".into());
    }
    if contents.len() > 1024 * 1024 {
        return Err("Export is larger than 1 MB".into());
    }
    serde_json::from_str::<Value>(contents).map_err(|e| format!("Export is not valid JSON: {e}"))?;
    write_atomic(path, contents)
}

pub fn load_recent(file: &Path) -> Vec<RecentProject> {
    // A missing or damaged recent list is not worth an error: start empty.
    let mut list: Vec<RecentProject> =
        fs::read_to_string(file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    list.truncate(MAX_RECENT);
    list
}

pub fn save_recent(file: &Path, list: &[RecentProject]) -> Result<(), String> {
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    write_atomic(file, &serde_json::to_string_pretty(list).map_err(|e| e.to_string())?)
}

/// Most recent first, no duplicates, capped.
pub fn push_recent(mut list: Vec<RecentProject>, entry: RecentProject) -> Vec<RecentProject> {
    list.retain(|r| r.path != entry.path);
    list.insert(0, entry);
    list.truncate(MAX_RECENT);
    list
}

pub fn remove_recent(mut list: Vec<RecentProject>, path: &str) -> Vec<RecentProject> {
    list.retain(|r| r.path != path);
    list
}

pub fn recent_entry(dir: &Path, project: &Project) -> RecentProject {
    RecentProject { path: PathBuf::from(dir).display().to_string(), name: project.name.clone() }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("mf-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        d
    }

    #[test]
    fn create_save_reopen_round_trip() {
        let d = tmp("roundtrip");
        let mut p = create_project(&d, "  Rooftops  ").unwrap();
        assert_eq!(p.name, "Rooftops");
        p.name = "Rooftops v2".into();
        p.missions.push(parse_mission(include_str!("../../../../packages/mission-format/examples/rooftop-chase.mission.json")).unwrap());
        save_project(&d, &p).unwrap();
        assert_eq!(open_project(&d).unwrap(), p);
        assert!(!d.join("missionforge.json.tmp").exists());
    }

    #[test]
    fn refuses_to_overwrite_existing_project() {
        let d = tmp("exists");
        create_project(&d, "A").unwrap();
        assert!(create_project(&d, "B").unwrap_err().contains("already contains"));
        assert_eq!(open_project(&d).unwrap().name, "A");
    }

    #[test]
    fn refuses_to_save_a_mission_that_would_not_reopen() {
        let d = tmp("badsave");
        let mut p = create_project(&d, "A").unwrap();
        let mut m = parse_mission(include_str!("../../../../packages/mission-format/examples/rooftop-chase.mission.json")).unwrap();
        m.title = String::new(); // schema requires minLength 1
        p.missions.push(m);
        assert!(save_project(&d, &p).unwrap_err().contains("Mission 1 is invalid"));
        assert!(open_project(&d).unwrap().missions.is_empty(), "previous file must be untouched");
    }

    #[cfg(unix)]
    #[test]
    fn rejects_non_regular_project_file() {
        let d = tmp("devzero");
        fs::create_dir_all(&d).unwrap();
        std::os::unix::fs::symlink("/dev/zero", d.join(PROJECT_FILE)).unwrap();
        assert!(open_project(&d).unwrap_err().contains("not a regular file"));
    }

    #[test]
    fn refuses_duplicate_mission_ids_and_trims_name_on_save() {
        let d = tmp("dupes");
        let mut p = create_project(&d, "A").unwrap();
        let m = parse_mission(include_str!("../../../../packages/mission-format/examples/rooftop-chase.mission.json")).unwrap();
        p.missions = vec![m.clone(), m];
        assert!(save_project(&d, &p).unwrap_err().contains("more than once"));
        p.missions.pop();
        p.name = "  Spaced  ".into();
        save_project(&d, &p).unwrap();
        assert_eq!(open_project(&d).unwrap().name, "Spaced");
    }

    #[test]
    fn recent_list_is_capped_on_load() {
        let f = tmp("bigrecent").join("recent.json");
        let many: Vec<_> = (0..50).map(|i| RecentProject { path: i.to_string(), name: "x".into() }).collect();
        save_recent(&f, &many).unwrap();
        assert_eq!(load_recent(&f).len(), 10);
    }

    #[test]
    fn export_accepts_only_json() {
        let d = tmp("export");
        fs::create_dir_all(&d).unwrap();
        write_export(&d.join("m.json"), "{\"a\":1}").unwrap();
        assert!(write_export(&d.join("evil.sh"), "{}").unwrap_err().contains(".json"));
        assert!(write_export(&d.join("bad.json"), "not json").is_err());
        assert!(!d.join("evil.sh").exists());
    }

    #[test]
    fn rejects_bad_names() {
        assert!(create_project(&tmp("blank"), "   ").is_err());
        assert!(create_project(&tmp("long"), &"x".repeat(81)).is_err());
    }

    #[test]
    fn reports_damaged_and_missing_files() {
        let d = tmp("damaged");
        create_project(&d, "A").unwrap();
        fs::write(d.join(PROJECT_FILE), "{ not json").unwrap();
        assert!(open_project(&d).unwrap_err().contains("damaged"));
        assert!(open_project(&tmp("missing")).unwrap_err().contains("No MissionForge project"));
    }

    #[test]
    fn rejects_invalid_mission_inside_project() {
        let d = tmp("badmission");
        create_project(&d, "A").unwrap();
        let bad = r#"{"formatVersion":"0.1.0","name":"A","missions":[{"id":"../x"}]}"#;
        fs::write(d.join(PROJECT_FILE), bad).unwrap();
        assert!(open_project(&d).unwrap_err().contains("Mission 1 is invalid"));
    }

    #[test]
    fn recent_list_dedupes_orders_and_caps() {
        let e = |p: &str| RecentProject { path: p.into(), name: p.into() };
        let mut l = vec![];
        for i in 0..12 {
            l = push_recent(l, e(&i.to_string()));
        }
        l = push_recent(l, e("5"));
        assert_eq!(l.len(), 10);
        assert_eq!(l[0].path, "5");
        assert_eq!(l.iter().filter(|r| r.path == "5").count(), 1);
        assert!(remove_recent(l, "5").iter().all(|r| r.path != "5"));
    }

    #[test]
    fn recent_survives_save_and_tolerates_damage() {
        let f = tmp("recent").join("recent.json");
        save_recent(&f, &[RecentProject { path: "/a".into(), name: "A".into() }]).unwrap();
        assert_eq!(load_recent(&f).len(), 1);
        fs::write(&f, "garbage").unwrap();
        assert!(load_recent(&f).is_empty());
    }
}
