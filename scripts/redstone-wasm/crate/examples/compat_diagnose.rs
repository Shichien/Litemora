//! Isolated compatibility diagnostic. Does not change the product binding.
//! Usage: compat_diagnose CONFIG.json OUTPUT.json
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use redstone_core::{
    Action, BlockPos, BlockStateId, EntityData, EntityId, ExecutionMode, Simulation,
    SimulationConfig, SparseWorld, TraceEvent, TraceKind, WorldEvent,
};
use redstone_io::{StructureFormat, StructureLoader, StructureStateResolver, StructureTransform};
use redstone_java_26::{
    BlockBehavior, JAVA_DATA_VERSION, JAVA_VERSION, Java26Registry, Java26Rules, StateResolveError, StateResolver,
};
use serde_json::{Value, json};

const PLATE_ENTITY: EntityId = EntityId(0x4c49_5445);
struct Resolver(Java26Registry);
impl StructureStateResolver for Resolver {
    type Error = StateResolveError;
    fn resolve_state(&mut self, name: &str, properties: &BTreeMap<String, String>) -> Result<BlockStateId, Self::Error> {
        let properties = self.0.complete_state_properties(name, properties)?;
        self.0.resolve_state(name, &properties)
    }
    fn complete_state_properties(&mut self, name: &str, properties: &BTreeMap<String, String>) -> Result<BTreeMap<String, String>, Self::Error> {
        self.0.complete_state_properties(name, properties)
    }
    fn air_state(&self) -> BlockStateId { self.0.air_state() }
}

fn pos_json(pos: BlockPos) -> Value { json!([pos.x, pos.y, pos.z]) }
fn parse_pos(value: &Value) -> Result<BlockPos, String> {
    let coordinates = if let Some(array) = value.as_array() {
        if array.len() != 3 { return Err("pos must have three coordinates".to_owned()); }
        [array[0].as_i64(), array[1].as_i64(), array[2].as_i64()]
    } else {
        [value["x"].as_i64(), value["y"].as_i64(), value["z"].as_i64()]
    };
    let mut result = [0i32; 3];
    for (index, value) in coordinates.into_iter().enumerate() {
        result[index] = value.and_then(|value| i32::try_from(value).ok()).ok_or("invalid pos coordinate")?;
    }
    Ok(BlockPos::new(result[0], result[1], result[2]))
}
fn properties(value: &Value) -> Result<BTreeMap<String, String>, String> {
    if value.is_null() { return Ok(BTreeMap::new()); }
    value.as_object().ok_or("properties must be an object")?.iter().map(|(key, value)| {
        value.as_str().map(|value| (key.clone(), value.to_owned())).ok_or_else(|| format!("property {key} must be a string"))
    }).collect()
}
fn state_string(registry: &Java26Registry, id: BlockStateId) -> String {
    match registry.state(id) {
        Some(state) if state.properties.is_empty() => state.name.to_string(),
        Some(state) => format!("{}[{}]", state.name, state.properties.iter().map(|(key, value)| format!("{key}={value}")).collect::<Vec<_>>().join(",")),
        None => format!("unknown:state_{}", id.0),
    }
}
fn block_fingerprint(world: &SparseWorld) -> String {
    let (mut sum, mut xor) = (0u64, 0u64);
    for (pos, state) in world.iter_blocks() {
        let mut hash = 0xcbf2_9ce4_8422_2325u64;
        for value in [pos.x as u32, pos.y as u32, pos.z as u32, state.0] {
            for byte in value.to_le_bytes() { hash = (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3); }
        }
        sum = sum.wrapping_add(hash);
        xor ^= hash.rotate_left(23);
    }
    format!("{sum:016x}{xor:016x}")
}
fn json_fingerprint(value: &Value) -> String {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;
    for byte in value.to_string().bytes() { hash = (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3); }
    format!("{hash:016x}")
}
fn snapshot(sim: &Simulation<Java26Rules>) -> Value {
    let world = sim.world();
    let registry = sim.rules().registry();
    let sorted_blocks = world.iter_blocks().collect::<BTreeMap<_, _>>();
    let blocks = sorted_blocks.iter().map(|(pos, state)| json!({"pos":pos_json(*pos), "state":state_string(registry, *state)})).collect::<Vec<_>>();
    let block_entities = world.block_entities().map(|(pos, data)| json!({"pos":pos_json(*pos), "block":state_string(registry, world.get_block(*pos)), "data":data})).collect::<Vec<_>>();
    let inventories = world.block_entities().filter(|(_, data)| data.fields.contains_key("inventory") || data.fields.contains_key("item_count") || matches!(data.kind.as_str(), "minecraft:hopper" | "minecraft:dropper" | "minecraft:dispenser" | "minecraft:chest" | "minecraft:barrel"))
        .map(|(pos, data)| json!({"pos":pos_json(*pos), "kind":data.kind, "inventory":data.fields.get("inventory"), "itemCount":data.fields.get("item_count"), "slotCount":data.fields.get("slot_count"), "cooldown":data.fields.get("cooldown")})).collect::<Vec<_>>();
    let comparators = sorted_blocks.iter().filter(|(_, state)| registry.state(**state).is_some_and(|state| matches!(state.behavior, BlockBehavior::Comparator)))
        .map(|(pos, state)| json!({"pos":pos_json(*pos), "state":state_string(registry, *state), "cachedOutput":sim.rules().comparator_output_cache().get(pos).copied().unwrap_or(0), "hasCache":sim.rules().comparator_output_cache().contains_key(pos), "blockEntity":world.block_entity(*pos)})).collect::<Vec<_>>();
    let entities = world.entities().map(|(id, data)| json!({"id":id.0, "data":data})).collect::<Vec<_>>();
    let min = sorted_blocks.keys().fold(None::<BlockPos>, |old, pos| Some(old.map_or(*pos, |old| BlockPos::new(old.x.min(pos.x), old.y.min(pos.y), old.z.min(pos.z)))));
    let max = sorted_blocks.keys().fold(None::<BlockPos>, |old, pos| Some(old.map_or(*pos, |old| BlockPos::new(old.x.max(pos.x), old.y.max(pos.y), old.z.max(pos.z)))));
    let scheduled = sim.pending_scheduled_tick_entries();
    let observable = json!({"blocks":blocks, "blockEntities":block_entities, "comparators":comparators, "entities":entities, "scheduledTickEntries":scheduled});
    json!({
        "tick":sim.current_tick().0, "bounds":{"min":min.map(pos_json), "max":max.map(pos_json)},
        "blockCount":blocks.len(), "blocks":blocks, "blockEntities":block_entities, "inventories":inventories,
        "comparators":comparators, "entities":entities, "pendingScheduledTicks":sim.pending_scheduled_ticks(),
        "scheduledTickEntries":scheduled, "fingerprint":block_fingerprint(world),
        "observableFingerprint":json_fingerprint(&observable),
        "observableFingerprintScope":"blocks + block entities + comparator outputs + entities + absolute scheduled ticks; excludes private block-event queue, random state and some rule caches; not complete state equivalence",
        "ruleCacheFingerprint":format!("{:?}", sim.rules().semantic_cache_fingerprint()),
        "environment":sim.environment(),
    })
}
fn parse_action(value: &Value, resolver: &mut Resolver) -> Result<Action, String> {
    let kind = value["type"].as_str().ok_or("action needs type")?;
    if kind == "plate_off" { return Ok(Action::RemoveEntity { id: PLATE_ENTITY }); }
    if kind=="spawn_entity" {return Ok(Action::SpawnEntity{id:Some(EntityId(value["id"].as_u64().ok_or("missing entity id")?)),data:EntityData{kind:value["kind"].as_str().ok_or("missing kind")?.to_owned(),position:serde_json::from_value(value["position"].clone()).map_err(|e|e.to_string())?,fields:serde_json::from_value(value["fields"].clone()).map_err(|e|e.to_string())?}});}

    let pos = parse_pos(&value["pos"])?;
    Ok(match kind {
        "use" | "use_block" => Action::UseBlock { pos },
        "lever" | "pull_lever" => Action::PullLever { pos },
        "button" | "press_button" => Action::PressButton { pos },
        "target" => Action::HitTarget {pos,face:redstone_core::Direction::Up,arrow:true,location:[pos.x as f64+0.5,pos.y as f64+1.0,pos.z as f64+0.5]},
        "plate_on" => Action::SpawnEntity { id: Some(PLATE_ENTITY), data: EntityData { kind:"minecraft:generic_collision".to_owned(), position:[f64::from(pos.x)+0.5, f64::from(pos.y)+0.1, f64::from(pos.z)+0.5], fields:BTreeMap::new() } },
        "place" | "set_block" => {
            let name = value["name"].as_str().ok_or("place needs name")?;
            let state = resolver.resolve_state(name, &properties(&value["properties"])?).map_err(|error| error.to_string())?;
            Action::SetBlock { pos, state }
        }
        "remove" | "break_block" => Action::BreakBlock { pos },
        "set_block_entity" => Action::SetBlockEntity { pos, data:serde_json::from_value(value["data"].clone()).map_err(|error| error.to_string())? },
        _ => return Err(format!("unsupported action type: {kind}")),
    })
}
fn frame(sim: &Simulation<Java26Rules>, trace: Vec<TraceEvent>, events: Vec<WorldEvent>, include_all: bool) -> Value {
    let mut changes = Vec::new();
    let mut unsupported = Vec::new();
    let mut diagnostics = Vec::new();
    for event in trace {
        match &event.kind {
            TraceKind::BlockChanged { pos, old_state, new_state, cause } => changes.push(json!({"tick":event.tick.0, "microStep":event.micro_step.0, "phase":event.phase, "pos":pos_json(*pos), "previousState":state_string(sim.rules().registry(), *old_state), "state":state_string(sim.rules().registry(), *new_state), "cause":cause})),
            TraceKind::UnsupportedTrigger { pos, behavior } => unsupported.push(json!({"tick":event.tick.0, "pos":pos_json(*pos), "behavior":behavior})),
            _ => {}
        }
        if include_all || !matches!(event.kind, TraceKind::NeighborUpdate { .. } | TraceKind::BlockChanged { .. }) { diagnostics.push(json!(event)); }
    }
    let block_entity_changes = events.into_iter().filter(|event| matches!(event, WorldEvent::BlockEntity { .. })).collect::<Vec<_>>();
    json!({"tick":sim.current_tick().0, "changes":changes, "blockEntityChanges":block_entity_changes, "unsupported":unsupported, "diagnostics":diagnostics, "pendingScheduledTicks":sim.pending_scheduled_ticks(), "scheduledTickEntries":sim.pending_scheduled_tick_entries(), "fingerprint":block_fingerprint(sim.world())})
}
fn run(config: &Value, config_path: &Path) -> Result<Value, String> {
    let raw_path = config["file"].as_str().ok_or("config.file is required")?;
    let path = PathBuf::from(raw_path);
    let path = if path.is_absolute() { path } else { config_path.parent().unwrap_or(Path::new(".")).join(path) };
    let format_name = config["format"].as_str().or_else(|| path.extension().and_then(|value| value.to_str())).unwrap_or("litematic");
    let format = match format_name { "litematic" => StructureFormat::Litematic, "nbt" | "structure" => StructureFormat::VanillaStructure, "schem" => StructureFormat::SpongeSchematic, _ => return Err(format!("unsupported format: {format_name}")) };
    let mut resolver = Resolver(Java26Registry::new());
    let bytes = std::fs::read(&path).map_err(|error| error.to_string())?;
    let loaded = StructureLoader::load_bytes(&bytes, format, StructureTransform::default(), &mut resolver).map_err(|error| error.to_string())?;
    if loaded.data_version.is_some_and(|version| version > JAVA_DATA_VERSION) { return Err(format!("DataVersion {:?} is newer than {JAVA_DATA_VERSION}", loaded.data_version)); }
    let ticks = config["ticks"].as_u64().unwrap_or(240);
    let mut actions = BTreeMap::<u64, Vec<Action>>::new();
    for value in config["actions"].as_array().into_iter().flatten() {
        let tick = value["tick"].as_u64().ok_or("action needs unsigned tick")?;
        if tick == 0 || tick > ticks { return Err(format!("action tick {tick} must be in 1..={ticks}")); }
        actions.entry(tick).or_default().push(parse_action(value, &mut resolver)?);
    }
    let source = json!({"file":path.to_string_lossy(), "format":format_name, "dataVersion":loaded.data_version, "bounds":{"min":pos_json(loaded.min),"max":pos_json(loaded.max)}, "regionBounds":{"min":pos_json(loaded.region_min),"max":pos_json(loaded.region_max)}, "blockCounts":loaded.block_counts, "rawBlockEntities":loaded.block_entity_nbt.iter().map(|(pos, nbt)| json!({"pos":pos_json(*pos),"nbt":nbt})).collect::<Vec<_>>()});
    let mut sim = Simulation::load(Java26Rules::new(resolver.0), loaded.world, SimulationConfig {
        strict:config["strict"].as_bool().unwrap_or(false), trace:true, record_events:true,
        execution_mode:ExecutionMode::Interpreted, seed:config["seed"].as_u64().unwrap_or(0), ..SimulationConfig::default()
    }).map_err(|error| error.to_string())?;
    sim.prepare_execution().map_err(|error| error.to_string())?;
    let initial = snapshot(&sim);
    let mut execution_error = None;
    if config["initialize"].as_bool().unwrap_or(false) {
        if let Err(error) = sim.initialize() { execution_error = Some(error.to_string()); }
    }
    let after_initialization = snapshot(&sim);
    let include_all = config["traceAll"].as_bool().unwrap_or(false);
    let init_trace = sim.take_trace();
    let initialization_frame = frame(&sim, init_trace, Vec::new(), include_all);
    let mut frames = Vec::new();
    let mut checkpoints=Vec::new();
    if execution_error.is_none() {
        for tick in 1..=ticks {
            let tick_actions = actions.get(&tick).map(Vec::as_slice).unwrap_or(&[]);
            match sim.step_with_actions(tick_actions) {
                Ok(delta) => {
                    let trace = sim.take_trace();
                    frames.push(frame(&sim, trace, delta.events, include_all));
                    if config["checkpoints"].as_array().is_some_and(|ticks|ticks.iter().any(|v|v.as_u64()==Some(tick))) {checkpoints.push(snapshot(&sim));}
                }
                Err(error) => {
                    execution_error = Some(error.to_string());
                    let trace = sim.take_trace();
                    frames.push(frame(&sim, trace, Vec::new(), include_all));
                    break;
                }
            }
        }
    }
    let final_state = snapshot(&sim);
    let change_count = frames.iter().map(|frame| frame["changes"].as_array().map_or(0, Vec::len)).sum::<usize>();
    let unsupported_count = frames.iter().map(|frame| frame["unsupported"].as_array().map_or(0, Vec::len)).sum::<usize>();
    Ok(json!({"schemaVersion":1, "status":if execution_error.is_some(){"error"}else{"ok"}, "error":execution_error,
        "engine":{"packageVersion":env!("CARGO_PKG_VERSION"),"javaVersion":JAVA_VERSION,"javaDataVersion":JAVA_DATA_VERSION,"executionMode":"interpreted","trace":true,"recordEvents":true},
        "config":config,"source":source,"initial":initial,"afterInitialization":after_initialization,"initializationFrame":initialization_frame,
        "frames":frames,"checkpoints":checkpoints,"final":final_state,"summary":{"executedTicks":sim.current_tick().0,"blockChanges":change_count,"unsupportedTriggers":unsupported_count,"sameBlockFingerprint":initial["fingerprint"]==final_state["fingerprint"],"sameObservableFingerprint":initial["observableFingerprint"]==final_state["observableFingerprint"]}}))
}
fn main() {
    let args = std::env::args().collect::<Vec<_>>();
    if args.len() != 3 { eprintln!("usage: compat_diagnose CONFIG.json OUTPUT.json"); std::process::exit(2); }
    let config_path = Path::new(&args[1]);
    let result = std::fs::read_to_string(config_path).map_err(|error| error.to_string())
        .and_then(|text| serde_json::from_str::<Value>(text.trim_start_matches('\u{feff}')).map_err(|error| error.to_string()))
        .and_then(|config| run(&config, config_path));
    let output = result.unwrap_or_else(|error| json!({"schemaVersion":1,"status":"error","error":error}));
    let output_path = Path::new(&args[2]);
    if let Some(parent) = output_path.parent().filter(|parent| !parent.as_os_str().is_empty()) { std::fs::create_dir_all(parent).expect("create output directory"); }
    std::fs::write(output_path, serde_json::to_vec_pretty(&output).expect("serialize diagnostic")).expect("write diagnostic");
    println!("{}", json!({"output":args[2],"status":output["status"],"summary":output["summary"],"error":output["error"]}));
    if output["status"] == "error" { std::process::exit(1); }
}
