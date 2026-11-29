//! Named, validated actions at the browser boundary. Official numeric state IDs
//! stay internal; every action in a batch is decoded before a simulation tick.
use std::collections::BTreeMap;

use redstone_core::{Action, BlockEntityData, BlockPos};
use redstone_io::StructureStateResolver;
use redstone_java_26::Java26Registry;
use serde::Deserialize;

use super::{Core, RegistryResolver};

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
enum BrowserAction {
    #[serde(alias = "set_block")]
    Place {
        pos: [i32; 3],
        name: String,
        #[serde(default)]
        properties: BTreeMap<String, String>,
    },
    #[serde(alias = "break_block")]
    Remove {
        pos: [i32; 3],
    },
    #[serde(alias = "use_block")]
    Use {
        pos: [i32; 3],
    },
    #[serde(alias = "pull_lever")]
    Lever {
        pos: [i32; 3],
    },
    #[serde(alias = "press_button")]
    Button {
        pos: [i32; 3],
    },
    PlateOn {
        pos: [i32; 3],
    },
    PlateOff,
    SetBlockEntity {
        pos: [i32; 3],
        data: BlockEntityData,
    },
}

pub(super) fn position([x, y, z]: [i32; 3]) -> Result<BlockPos, String> {
    // Leave room for neighbor/piston calculations inside the engine's i32 coordinates.
    const LIMIT: i32 = 30_000_000;
    if [x, y, z]
        .into_iter()
        .any(|value| !(-LIMIT..=LIMIT).contains(&value))
    {
        return Err(format!(
            "action position must be within -{LIMIT}..={LIMIT} on every axis"
        ));
    }
    Ok(BlockPos::new(x, y, z))
}

pub(super) fn parse(json: &str) -> Result<Vec<Action>, String> {
    let input: Vec<BrowserAction> = serde_json::from_str(json).map_err(|e| e.to_string())?;
    let mut resolver = RegistryResolver(Java26Registry::new());
    input
        .into_iter()
        .map(|action| {
            Ok(match action {
                BrowserAction::Place {
                    pos,
                    name,
                    properties,
                } => Action::SetBlock {
                    pos: position(pos)?,
                    state: resolver
                        .resolve_state(&name, &properties)
                        .map_err(|e| e.to_string())?,
                },
                BrowserAction::Remove { pos } => Action::BreakBlock {
                    pos: position(pos)?,
                },
                BrowserAction::SetBlockEntity { pos, data } => Action::SetBlockEntity {
                    pos: position(pos)?,
                    data,
                },
                BrowserAction::Use { pos } => Core::action(position(pos)?, "use")?,
                BrowserAction::Lever { pos } => Core::action(position(pos)?, "lever")?,
                BrowserAction::Button { pos } => Core::action(position(pos)?, "button")?,
                BrowserAction::PlateOn { pos } => Core::action(position(pos)?, "plate_on")?,
                BrowserAction::PlateOff => Core::action(BlockPos::ZERO, "plate_off")?,
            })
        })
        .collect()
}
