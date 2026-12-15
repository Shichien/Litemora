# Browser simulation bindings

`redstone-wasm` runs the existing interpreted Java 26.1.2 rules in a Web Worker. It uses the current Litemora engine patches, including the supported entity devices and vibration behavior. Source DataVersions 4903 (26.2) and 5023 (26.3) are accepted alongside versions through 4790; they still run Java 26.1.2 rules. Other newer DataVersions are rejected.

## Build and verify

Apply all thirteen patches and generate the official registry, crafting, physics, falling-block, contextual-state and redstone-state-trait data using `docs/redstone-archive.md` in Litemora first. Run the commands below from that prepared engine checkout:

```sh
rustup target add wasm32-unknown-unknown
cargo test -p redstone-wasm
cargo test -p redstone-io --test structure_bytes
cargo build -p redstone-wasm --release --target wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.126 --locked
wasm-bindgen target/wasm32-unknown-unknown/release/redstone_wasm.wasm --target web --out-dir crates/redstone-wasm/pkg
node crates/redstone-wasm/tests/smoke.mjs
```

The generated package and compiled WASM are build outputs, not source files for this PR. `wasm-bindgen-cli` must match the pinned dependency.

## API

```js
import init, { RedstoneSim } from './pkg/redstone_wasm.js'
await init()
const sim = new RedstoneSim(new Uint8Array(source), 'litematic', false)
const initialChanges = JSON.parse(sim.initialize())
const frame = JSON.parse(sim.step_with_actions(JSON.stringify([
  { type: 'place', pos: [2, 3, 4], name: 'minecraft:redstone_block' },
  { type: 'remove', pos: [2, 3, 4] },
])))
console.log(frame[0].tick) // 1: both actions execute in this tick, in order
sim.free()
```

Construction loads saved block/entity data and restores serialized moving pistons without refreshing the circuit. `initialize()` explicitly refreshes once, returns the initialization frame at the current tick and does not advance time. Subsequent calls return `[]`. Retain its changes when building a replay. `initialize_saved()` resumes saved circuitry and schedules physical lifecycles without fabricating neighbor updates across all redstone blocks. Door recordings use it; active machine demonstrations retain `initialize()`. Both calls share the once-only initialization guard. `activity_fingerprint()` excludes stationary item age and pickup delay for rest detection; `fingerprint()` and `auxiliary_fingerprint()` retain those fields for strict cycle checks.

`step(ticks)` returns one frame per game tick. `interact(x,y,z,kind)` remains a one-action, one-tick convenience method. `step_with_actions(json)` accepts a JSON **array**, resolves all names/properties and validates the entire batch before advancing **one** tick. An empty array advances one tick. Execution still uses `Simulation::step_with_actions`; rule errors during execution are **not** transactional.

| type | fields | operation |
| --- | --- | --- |
| `place` / `set_block` | `pos`, `name`, optional string-map `properties` | Set a named block, with official defaults for omitted properties. This is the simulator set-block action, not a complete player placement interaction. |
| `remove` / `break_block` | `pos` | Break a block through the rules. |
| `use` / `use_block` | `pos` | Use a block, including note blocks. |
| `lever` / `pull_lever` | `pos` | Toggle a lever. |
| `button` / `press_button` | `pos` | Press a button. |
| `plate_on` | `pos` | Add the existing single synthetic collision entity above a plate. |
| `plate_off` | none | Remove that synthetic entity. |
| `set_block_entity` | `pos`, `data: { kind, fields }` | Replace native block-entity data, for controlled inventory inputs. |

Action positions are three integers within **-30,000,000 to +30,000,000 on every axis**, including the legacy `interact` method; this leaves room for neighbor arithmetic in the engine's signed 32-bit coordinates. This is an API input bound, not Minecraft's build-height or world-border simulation. Unknown actions or action-level fields, invalid coordinates, unknown block names and invalid property values reject the batch without changing the world or tick. `set_block_entity` takes **native canonical fields**, not raw NBT, and does not infer/fix inconsistent aggregate fields. For example, a one-item dropper inventory uses:

```json
{"type":"set_block_entity","pos":[1,1,0],"data":{"kind":"minecraft:dropper","fields":{"inventory":[{"slot":0,"item_id":"minecraft:stone","count":1}],"item_count":1,"slot_count":9,"capacity":576}}}
```

`info()`, `blocks()`, `block_at(x,y,z)`, `block_entities()` and `tick()` inspect current state. `block_entities()` exposes canonical runtime inventories rather than stale input `Items` aliases. `fingerprint()` covers blocks plus `auxiliary_fingerprint()` (persistent block entities, entities and live comparator outputs). Neither is a complete save state: queues, RNG and private rule caches are omitted, so equal fingerprints cannot certify all machines are idle or reversible.

Frames contain `tick`, `changes` (position, state, previousState, microStep, cause), `unsupported` and `pendingScheduledTicks`. The pending count includes scheduled ticks and pending vibrations, but does not include all inventory/entity activity. UI callers should use a Worker, bound the ticks they request and terminate it when no longer needed. These bindings do not implement a renderer, an upload UI, automatic switch discovery or a continuous-machine player.

## Litemora integration

The existing `interact` entry point also keeps Litemora's target, step, lightning and minecart actions. The batch API above exposes only its listed named actions. Existing version compatibility, sensor fingerprint normalization and vibration scheduling remain in place.

`examples/compat_diagnose.rs` is the recovered native compatibility diagnostic. Run it from the prepared engine checkout with `cargo run -p redstone-wasm --example compat_diagnose -- CONFIG.json OUTPUT.json`. It records block, inventory, entity and scheduling state; the reported fingerprints are not full simulation-state equivalence proofs.

Entity motion uses the official 26.1.2 piston sweep, honey carry and slime impulse rules, off-track cart gravity and item movement. The entity-motion suite compares nine 20-tick official GameTest traces. Activity fingerprints ignore ground-sleep vertical velocity only for stationary grounded items; strict fingerprints continue to include the full entity state. Rendering moving entities is separate from these simulation rules.

Frames retain `pendingScheduledTicks` and add `pendingBlockingTicks`: powered detector polls with a stationary intersecting cart are still scheduled but do not prevent rest detection. Cart removal leaves a blocking release transition. The real-entity-circuits suite covers an unmodified item-key filter and a BlackM copy with an explicitly external lever harness; all original entities are preserved.
