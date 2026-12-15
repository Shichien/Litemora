use redstone_core::{
    Action, BlockPos, BlockStateId, EntityData, EntityId, Simulation, SimulationConfig,
};
use redstone_io::{StructureFormat, StructureLoader, StructureStateResolver, StructureTransform};
use redstone_java_26::{Java26Registry, Java26Rules, StateResolveError, StateResolver};
use serde_json::{Value, json};
use std::collections::BTreeMap;
struct Resolver(Java26Registry);
impl StructureStateResolver for Resolver {
    type Error = StateResolveError;
    fn air_state(&self) -> BlockStateId {
        self.0.air_state()
    }
    fn resolve_state(
        &mut self,
        n: &str,
        p: &BTreeMap<String, String>,
    ) -> Result<BlockStateId, Self::Error> {
        let p = self.0.complete_state_properties(n, p)?;
        self.0.resolve_state(n, &p)
    }
}
fn main() {
    let args = std::env::args().collect::<Vec<_>>();
    let file = std::path::Path::new(&args[1]);
    let config: Value = serde_json::from_slice(&std::fs::read(file).unwrap()).unwrap();
    let min = config["min"].as_array().unwrap();
    let mut resolver = Resolver(Java26Registry::new());
    let loaded = StructureLoader::load_bytes(
        &std::fs::read(file.with_extension("nbt")).unwrap(),
        StructureFormat::VanillaStructure,
        StructureTransform {
            origin: BlockPos::new(
                min[0].as_i64().unwrap() as i32,
                min[1].as_i64().unwrap() as i32,
                min[2].as_i64().unwrap() as i32,
            ),
            ..Default::default()
        },
        &mut resolver,
    )
    .unwrap();
    let source = resolver
        .0
        .state_by_name(
            "minecraft:redstone_block",
            BTreeMap::<String, String>::new(),
        )
        .unwrap();
    let mut sim = Simulation::load(
        Java26Rules::new(resolver.0),
        loaded.world,
        SimulationConfig::default(),
    )
    .unwrap();
    sim.initialize_loaded().unwrap();
    let mut frames = Vec::new();
    for tick in 1..=20 {
        let mut actions = vec![];
        if tick == 1 {
            let mut fields: BTreeMap<String, Value> =
                serde_json::from_value(config["fields"].clone()).unwrap();
            if let Some(v) = fields.remove("no_gravity") {
                fields.insert("NoGravity".into(), v);
            }
            actions.push(Action::SpawnEntity {
                id: Some(EntityId(42)),
                data: EntityData {
                    kind: format!("minecraft:{}", config["entity"].as_str().unwrap()),
                    position: serde_json::from_value(config["position"].clone()).unwrap(),
                    fields,
                },
            });
        }
        if tick == 3 && config["piston"] == true {
            actions.push(Action::SetBlock {
                pos: BlockPos::new(-1, 1, 0),
                state: source,
            });
        }
        if tick == 7 && config["retract"] == true {
            actions.push(Action::BreakBlock {
                pos: BlockPos::new(-1, 1, 0),
            });
        }
        sim.step_with_actions(&actions).unwrap();
        let entity = sim.world().entity(EntityId(42)).unwrap();
        frames.push(
            json!({"tick":tick,"position":entity.position,"motion":entity.fields.get("Motion")}),
        );
    }
    std::fs::write(&args[2], serde_json::to_vec_pretty(&frames).unwrap()).unwrap();
}
