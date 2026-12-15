use redstone_core::{
    Action, BlockPos, BlockStateId, ExecutionMode, Simulation, SimulationConfig, TraceKind,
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
    fn complete_state_properties(
        &mut self,
        n: &str,
        p: &BTreeMap<String, String>,
    ) -> Result<BTreeMap<String, String>, Self::Error> {
        self.0.complete_state_properties(n, p)
    }
}
fn state_string(r: &Java26Registry, id: BlockStateId) -> String {
    let s = r.state(id).unwrap();
    if s.properties.is_empty() {
        s.name.to_string()
    } else {
        format!(
            "{}[{}]",
            s.name,
            s.properties
                .iter()
                .map(|(k, v)| format!("{k}={v}"))
                .collect::<Vec<_>>()
                .join(",")
        )
    }
}
fn frame(s: &mut Simulation<Java26Rules>) -> Value {
    let trace = s.take_trace();
    let changes=trace.into_iter().filter_map(|t|if let TraceKind::BlockChanged{pos,old_state,new_state,cause} =t.kind {Some(json!({"x":pos.x,"y":pos.y,"z":pos.z,"previousState":state_string(s.rules().registry(),old_state),"state":state_string(s.rules().registry(),new_state),"microStep":t.micro_step.0,"cause":cause}))}else{None}).collect::<Vec<_>>();
    json!({"tick":s.current_tick().0,"changes":changes,"pendingScheduledTicks":s.pending_scheduled_ticks()})
}
fn main() {
    let args = std::env::args().collect::<Vec<_>>();
    let c: Value = serde_json::from_slice(&std::fs::read(&args[1]).unwrap()).unwrap();
    let mut r = Resolver(Java26Registry::new());
    eprintln!("Loading full computer");
    let source = StructureLoader::load_bytes(
        &std::fs::read(c["originalFile"].as_str().unwrap()).unwrap(),
        StructureFormat::Litematic,
        StructureTransform::default(),
        &mut r,
    )
    .unwrap();
    let program = StructureLoader::load_bytes(
        &std::fs::read(c["program"].as_str().unwrap()).unwrap(),
        StructureFormat::SpongeSchematic,
        StructureTransform {
            origin: BlockPos::new(222, 58, 110),
            ..Default::default()
        },
        &mut r,
    )
    .unwrap();
    let info = json!({"blocks":source.world.iter_blocks().count(),"min":[source.min.x,source.min.y,source.min.z],"max":[source.max.x,source.max.y,source.max.z],"dataVersion":source.data_version,"regionMin":[source.region_min.x,source.region_min.y,source.region_min.z]});
    let mut sim = Simulation::load(
        Java26Rules::new(r.0),
        source.world,
        SimulationConfig {
            trace: true,
            record_events: false,
            execution_mode: ExecutionMode::Interpreted,
            ..Default::default()
        },
    )
    .unwrap();
    sim.initialize_loaded().unwrap();
    sim.paste_world(
        &program.world,
        program.region_min,
        program.region_max,
        true,
        false,
    )
    .unwrap();
    sim.update_region(program.region_min, program.region_max)
        .unwrap();
    let mut frames = vec![frame(&mut sim)];
    let mut lampchanges = Vec::new();
    let ticks = c["ticks"].as_u64().unwrap();
    for tick in 1..=ticks {
        let actions = if tick == 1 {
            vec![Action::PressButton {
                pos: BlockPos::new(51, 58, 102),
            }]
        } else {
            vec![]
        };
        sim.step_with_actions(&actions).unwrap();
        let f = frame(&mut sim);
        for b in f["changes"].as_array().unwrap() {
            if b["state"]
                .as_str()
                .unwrap()
                .starts_with("minecraft:redstone_lamp[")
            {
                lampchanges.push(json!({"tick":tick,"change":b}));
            }
        }
        frames.push(f);
        if tick % 50 == 0 {
            eprintln!("tick {tick}, lamps {}", lampchanges.len());
        }
    }
    let result = json!({"id":c["id"],"info":info,"frames":frames,"lampChanges":lampchanges,"program":{"file":c["program"],"origin":[222,58,110],"blocks":program.world.iter_blocks().count()},"ticks":ticks});
    std::fs::write(&args[2], serde_json::to_vec(&result).unwrap()).unwrap();
}
