//! MissionForge mission engine. Phase 0: the mission data contract, mirroring
//! packages/mission-format/schema/mission.schema.json (the source of truth, ADR-002).
//! Execution runtime arrives in Phase 4.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::sync::OnceLock;

pub const SCHEMA: &str = include_str!("../../mission-format/schema/mission.schema.json");

pub const FORMAT_VERSION: &str = "0.1.0";

pub type Params = Map<String, Value>;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Mission {
    pub format_version: String,
    pub id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub game: GameRef,
    pub entities: Vec<Entity>,
    pub objectives: Vec<Objective>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fail_conditions: Option<Vec<Condition>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameRef {
    pub adapter_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub adapter_version: Option<String>,
    /// Adapter-specific settings (ADR-007); opaque to the engine.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub options: Option<Params>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Transform {
    pub position: [f64; 3],
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotation: Option<[f64; 4]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scale: Option<[f64; 3]>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum EntityKind { Player, Npc, Prop, Marker, Zone }

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BehaviourType {
    Idle, Patrol, WalkRoute, Follow, Flee, Investigate, Search, Guard, Escort, Chase, Attack, Defend,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Behaviour {
    #[serde(rename = "type")]
    pub kind: BehaviourType,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub params: Option<Params>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Entity {
    pub id: String,
    pub kind: EntityKind,
    pub asset_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub transform: Transform,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub behaviour: Option<Behaviour>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ObjectiveType {
    ReachLocation, FindObject, CollectItem, Interact, FollowNpc,
    EliminateTarget, EscortNpc, Survive, SearchArea, Escape,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Objective {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: ObjectiveType,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub params: Option<Params>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub depends_on: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub optional: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ConditionType { PlayerDies, TargetDies, Detected, TimerExpires, LeaveArea }

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Condition {
    #[serde(rename = "type")]
    pub kind: ConditionType,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub params: Option<Params>,
}

/// Parse untrusted mission JSON. Validates against the shared JSON schema first (same rules as the
/// TS `validateMission`, ADR-002), then maps onto the typed structs.
pub fn parse_mission(json: &str) -> Result<Mission, String> {
    static VALIDATOR: OnceLock<jsonschema::Validator> = OnceLock::new();
    let validator = VALIDATOR.get_or_init(|| {
        jsonschema::validator_for(&serde_json::from_str(SCHEMA).expect("schema is valid JSON"))
            .expect("schema compiles")
    });
    let value: Value = serde_json::from_str(json).map_err(|e| e.to_string())?;
    let errors: Vec<String> = validator
        .iter_errors(&value)
        .map(|e| format!("{} {}", e.instance_path(), e))
        .collect();
    if !errors.is_empty() {
        return Err(errors.join("; "));
    }
    serde_json::from_value(value).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const EXAMPLE: &str = include_str!("../../mission-format/examples/rooftop-chase.mission.json");

    #[test]
    fn parses_shared_example() {
        let m = parse_mission(EXAMPLE).unwrap();
        assert_eq!(m.objectives.len(), 3);
        assert_eq!(m.objectives[1].kind, ObjectiveType::FollowNpc);
        assert_eq!(m.entities[1].behaviour.as_ref().unwrap().kind, BehaviourType::WalkRoute);
    }

    #[test]
    fn round_trips_without_loss() {
        let m = parse_mission(EXAMPLE).unwrap();
        assert_eq!(parse_mission(&serde_json::to_string(&m).unwrap()).unwrap(), m);
    }

    #[test]
    fn rejects_unknown_objective_type() {
        let bad = EXAMPLE.replace("\"reach-location\"", "\"fly-to-moon\"");
        assert!(parse_mission(&bad).is_err());
    }

    #[test]
    fn rejects_every_shared_invalid_fixture() {
        let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/../mission-format/examples/invalid");
        let mut n = 0;
        for f in std::fs::read_dir(dir).unwrap() {
            let path = f.unwrap().path();
            let json = std::fs::read_to_string(&path).unwrap();
            assert!(parse_mission(&json).is_err(), "accepted {}", path.display());
            n += 1;
        }
        assert!(n >= 5, "fixtures missing");
    }

    #[test]
    fn rejects_other_format_version() {
        let bad = EXAMPLE.replace("\"0.1.0\",\n  \"id\"", "\"9.0.0\",\n  \"id\"");
        assert!(parse_mission(&bad).unwrap_err().contains("formatVersion"));
    }
}
