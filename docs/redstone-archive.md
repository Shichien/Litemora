# 红石档案回放

Litemora 使用 redstone-rs 负责确定性红石模拟，浏览器继续使用现有原理图渲染、人物移动、碰撞和方块查看能力。

也可以在管理页直接导入 ReplayMod 原始 `.mcpr` 录像，播放录制中的方块与实体变化。支持版本、上传方式和画面范围见 [ReplayMod 原始录像播放](replaymod.md)。

## 数据链路

1. redstone-rs 读取场景和 Litematic，运行 Java 版红石规则并输出逐事件轨迹。
2. `scripts/generate-redstone-archive-replay.mjs` 读取初始结构、轨迹和对应版本的官方方块状态表。
3. 转换结果只保留初始状态、实际发生变化的方块和场景动作，写成 `litemora-redstone-replay-v1`。
4. 投影世界通过 `settings.redstoneArchive.replayUrl` 载入回放，时间线控制器把每刻变化批量写入现有运行时原理图。

## 生成官方状态表

Minecraft 26.1.2 的数据生成器需要 Java 25 或更新版本。

```powershell
pnpm redstone:registry -- --version 26.1.2 --output output/redstone-registry/26.1.2 --java D:\path\to\java.exe
```

生成结果位于 `output/redstone-registry/26.1.2/reports/blocks.json`。

## 生成回放

```powershell
pnpm redstone:replay -- `
  --redstone C:\path\to\redstone.exe `
  --scenario C:\path\to\scenario.toml `
  --structure C:\path\to\machine.litematic `
  --registry output\redstone-registry\26.1.2\reports\blocks.json `
  --output public\redstone-archive\machine.replay.json.gz `
  --minecraft-version 26.1.2 `
  --title 作品名称
```

输出路径以 `.gz` 结尾时，转换器写出 gzip 压缩文件，浏览器按文件头自动解压。Cloudflare Pages 单个静态文件上限为 25 MiB，长回放必须使用压缩格式。未压缩的 `.replay.json` 仍可正常载入。

场景和结构必须描述同一个初始世界。转换器会校验回放中出现的每个状态编号，版本不匹配时直接失败。

转换器会在场景设定的 `max_ticks` 之后继续模拟一小段尾部，只等待截止时已经开始运动的活塞写出真实稳定状态，之后新启动的周期不会混入回放。这样连续运行的飞行器也能在完整运动边界封口，不会由浏览器猜测缺失终态；若持续扩展仍找不到完整边界，生成会明确失败。

## 投影配置

在投影的世界设置中填写回放文件地址，例如：

```json
{
  "player": {
    "spawnPoint": { "x": 4, "y": 2, "z": -8 },
    "view": { "yaw": 180, "pitch": -10 }
  },
  "settings": {
    "redstoneArchive": {
      "replayUrl": "/redstone-archive/machine.replay.json.gz"
    }
  }
}
```

`player.view` 使用角度制。`yaw` 控制水平朝向，`pitch` 控制上下视角，负值向下看。这样每个馆藏可以把初始画面稳定对准结构，同时仍允许访客进入后自由转动和漫游。

进入已配置回放的投影后，底部面板明确标为「预计算红石回放」。点击「一键运行」从第 0 刻重新播放完整流程，K 播放 / 暂停；仍可逐刻前后、倍速和拖动跳转。预计算回放不会在浏览器里重新计算电路；没有配置回放、也没有配置机器或开关（见下文「上传原理图并运行红石」）的普通原理图不会出现这个面板。

展开「真实开关」可查看拉杆 / 按钮数量与世界坐标（已加投影放置偏移）。仅列出时间线动作目标中，初始状态确为 `minecraft:lever` 或 `minecraft:*_button` 的位置。动作目标也含 `set_block`，例如飞行器脚本放置方块的位置不是拉杆。走近登记的真实开关并右键，可重播完整流程；面板不传送玩家。

### 单开关门的已验证正向片段

可选的投影条目字段 `redstoneControl` 指定真实回放内的稳定开 / 关段，不能凭视觉猜测端点。当前已验证的 3×3 门使用下面配置（开关坐标是回放局部坐标）：

```json
{
  "redstoneControl": {
    "type": "door",
    "switchPosition": { "x": 3, "y": 1, "z": 0 },
    "initialState": "open",
    "segments": {
      "close": { "fromTick": 99, "toTick": 122 },
      "open": { "fromTick": 499, "toTick": 536 }
    }
  }
}
```

这两个方向都来自 Rust 的正向模拟轨迹。面板显示「关门 / 开门」，右键登记的门拉杆执行相同操作；到第 122 / 536 刻暂停保持，下一次操作从对应片段开始，不倒放动画。运行中的重复开关被忽略；K 可暂停与续播。拖动到其他进度会标记「自定义进度」，先点「恢复初始状态」再操作。无效元数据（非拉杆位置、越界或倒序片段）不会启用门模式。

## 上传原理图并运行红石

在创建投影的预览里选择红石模拟模式。

- **开关门**适合能复位的机关。点击标记开关，再双击原理图中的输入元件。
- **运行机器**适合时钟、飞行器、合成、装盒或一次性机关。选择 10、30、60 或 120 秒，标记输入元件，或点击从原始状态启动。进入投影后，点击一键运行即可播放。同一段可以反复播放，每次都从上传时的状态开始。

标靶的标记动作是箭中靶心，感测体是脚步，避雷针是雷击。元件也会响应电路本身的动作，例如发射器的箭可以命中远处的标靶。各模块及已验证的用途见[红石元件支持表](./redstone-components.md)。

门在条目中保存开关的局部坐标和初始门状态。

```json
{
  "redstoneSwitch": {
    "position": { "x": 3, "y": 1, "z": 0 },
    "initialState": "open"
  }
}
```

机器模式保存 `recording: "machine"`，从原始状态启动时 `position` 为 `null`。非默认时长保存在 `durationTicks`，每秒 20 游戏刻。访客进入投影后用浏览器里的 redstone-rs 模拟原文件。门模式还会检查以下步骤。

1. 刷新新导入结构的初始红石状态，保留初始化产生的变化，再空跑到机器停稳。停稳检查同时观察方块与容器等辅助状态，记下方块、规范化容器库存、实体与比较器实际输出的指纹。
2. 操作一次开关，跑到再次停稳。指纹回到起点的是**脉冲**（一段，播完自动复位）；没回到起点就再操作一次，这次回到起点的是**开 / 关**（两段，按钮也可能控制这种门）。旧格式转换有时缺少红石线连接信息；只有往返差异完全限于红石线的四个连接方向、所有电量与门板位置都恢复、容器等辅助状态也未变化时，才丢弃这次预热、从稳定状态重新录制一次，仍要求完整指纹精确往返。
3. 检查存在开关以外的门板或活塞运动；只亮红石线或只有开关自身动作会被拒绝。往返检查没有门洞范围信息，不能证明门洞完全打开，上传者仍需进入投影检查。
4. 结果转成 `litemora-redstone-replay-v1` 和一份等价于 `redstoneControl` 的门控制，交给同一个时间线控制器播放。面板标为「浏览器内红石模拟」。

压力板按「踩上去，等机器停稳，再离开」模拟。

门模式标记时会当场跑一遍同样的模拟，下面这些情况不会记录开关，并说明原因：选中的方块没有可模拟的输入动作、不操作时机器也停不下来（时钟电路）、操作后 2400 刻内停不下来、操作开关没有任何反应、只有开关/接线变化而没有门板运动、操作两次后回不到初始状态。

动态门板使用独立的逻辑方块覆盖层参与单点与批量碰撞查询；开门、关门、跳转和重置会同步碰撞状态。活塞动画使用终态体素形状，不模拟移动过程中的连续碰撞或推玩家。

限制：

- 浏览器采用 Java 26.1.2 的红石规则。26.2 和 26.3 正式版的原理图（DataVersion 4903 和 5023）也能导入，上传试运行会显示原理图版本和模拟规则版本。其他高于 4790 的数据版本尚未验证。
- 只支持 `.litematic` 和 `.schem`，旧版 `.schematic` 不支持。文件中缺省的方块属性按官方默认值补齐，非法属性值和未知方块仍然报错。未压缩的 NBT 在传给预览和世界渲染器时包装为 gzip；源文件、NBT 内容和版本号保持不变，模拟的版本检查仍然生效。
- 开关动作能往返不等于门洞完全让开：电路内部的活塞也可能往返，而门板不动。上传者需检查实际门洞；只有开关坐标无法自动判定门洞范围。
- 门板碰撞随播放同步；移动活塞不会推玩家。
- 沙子、红沙、沙砾、16 色混凝土粉末、三级铁砧、龙蛋、可疑沙子/沙砾、脚手架和滴水石锥支持下落、碰撞与落位更新；粉末遇水凝固，可疑方块落地摔碎，脚手架按距离判断破坏或下落。回放暂不绘制空中的下落实体，起落方块和后续红石变化正常记录。此项不包含滴水石生长、滴水、刷取考古物品或龙蛋传送。
- 灵魂沙和岩浆块能在连续水源中形成气泡柱，盔甲架会随柱上升或下沉。水平水流传播、生物生成和作物生长尚未模拟。红石矿石支持亮起后由随机刻熄灭。
- 上传试运行会列出模拟器报告的未知行为。回放只呈现方块和活塞变化，依赖实体画面的机构可用探测铁轨、压力板或红石灯观察输出。
- 原理图中的容器物品会导入并参与模拟；没有保存物品的文件无法恢复原作者的库存。库存检查使用模拟器规范化后的有效字段，不能只看载入时保留的原始 `Items`。
- 门模式使用保存状态续接，恢复文件中的移动活塞，避免全量刷新提前触发零刻电路；机器演示仍使用主动初始化。Litematic 的 `PendingBlockTicks` / `PendingFluidTicks` 未恢复，不能声称完全续接任意运行中保存的世界。
- 红石线供电按当前邻居连接实时判断；移动活塞的动态支撑供火把、铁轨和脚手架共用。树叶距离、楼梯转角、墙高、钟挂接及音符盒音色随邻居变化更新。投掷器使用与漏斗相同的容器查找，堆肥桶等虚拟容器拒收时保留物品。
- 停稳检查忽略静止掉落物的年龄和拾取延时变化，但完整循环比较仍保留实体、库存和比较器状态，不能以此掩盖真实消耗。
- 往返指纹包含方块、容器、实体与比较器输出，不包含全部私有调度状态或随机数状态，不能当作原版 Minecraft 全状态等价证明。
- 连续飞行器适合运行机器模式。选择真实启动开关，或从文件保存的状态启动。到达所选时长时，已开始的活塞运动会继续到落位。
- 模拟的是原理图源文件；访客之后在世界里改动的方块不参与模拟。
- 条目同时配置了预计算回放时，使用预计算回放，不做模拟。

WASM 文件按需在后台线程加载，静态投影无需下载。

### 重新构建 WASM

下面的 PowerShell 命令从 Litemora 根目录运行。将 `$engine` 指向干净的 redstone-rs v0.2.0 检出，将 `$client` 指向 Java 26.1.2 官方客户端 JAR。配方、碰撞和爆炸抗性由固定版本的数据生成。需要 Python 3.9 或更高版本、Rust 的 `wasm32-unknown-unknown` 目标、wasm-bindgen-cli 0.2.126，以及本项目的 pnpm 依赖。

```powershell
$engine = (Resolve-Path ../redstone-rs).Path
$client = (Resolve-Path ../client-26.1.2.jar).Path
$patches = (Resolve-Path scripts/redstone-wasm).Path
$data = Join-Path $engine 'crates/redstone-java-26/data/26.1.2'
foreach ($patch in @('redstone-rs-v0.2.0-wasm.patch', 'shulker-lifecycle.patch', 'rail-scheduled-updates.patch', 'redstone-components.patch', 'redstone-entity-devices.patch', 'browser-actions-tests.patch', 'falling-blocks.patch', 'zero-tick-compatibility.patch', 'neighbor-updates.patch', 'entity-motion.patch', 'entity-circuit-compatibility.patch', 'imported-machine-tests.patch', 'unsupported-active-blocks.patch')) {
    git -C $engine apply --ignore-space-change --whitespace=nowarn (Join-Path $patches $patch)
    if ($LASTEXITCODE -ne 0) { throw "git apply failed for $patch" }
}
Copy-Item -Recurse -LiteralPath "$patches/crate" -Destination "$engine/crates/redstone-wasm"
pnpm redstone:registry --version 26.1.2
$reports = (Resolve-Path output/redstone-registry/26.1.2/reports).Path
New-Item -Force -ItemType Directory "$data/reports/minecraft/components" | Out-Null
Copy-Item -Recurse -LiteralPath "$reports/minecraft/components/item" -Destination "$data/reports/minecraft/components"
python scripts/redstone-wasm/crafting-data.py $client "$data/crafting.json"
python scripts/redstone-wasm/physics-data.py "$reports/blocks.json" "$data/physics.json"
# JAVA 25+，runtimeLibraries 指向官方 26.1.2 运行库 JAR 所在目录（扁平目录）。
$java = 'D:\path\to\java.exe'
$runtimeLibraries = 'D:\path\to\26.1.2-libraries'
& $java --class-path "$client;$runtimeLibraries/*" scripts/redstone-wasm/FallingBlockData.java "$data/falling.json"
if ($LASTEXITCODE -ne 0) { throw 'falling block data generation failed' }
# StateUpdateData 使用同目录的 FallingBlockData 读取官方标签。
$generatorClasses = Join-Path $engine 'target/data-generators'
New-Item -Force -ItemType Directory $generatorClasses | Out-Null
$javac = Join-Path (Split-Path $java) 'javac.exe'
& $javac --release 25 -encoding UTF-8 -cp "$client;$runtimeLibraries/*" -d $generatorClasses scripts/redstone-wasm/FallingBlockData.java scripts/redstone-wasm/StateUpdateData.java scripts/redstone-wasm/RedstoneStateData.java
if ($LASTEXITCODE -ne 0) { throw 'state update generator compilation failed' }
& $java --class-path "$generatorClasses;$client;$runtimeLibraries/*" StateUpdateData "$data/state_updates.json"
if ($LASTEXITCODE -ne 0) { throw 'state update data generation failed' }
& $java --class-path "$generatorClasses;$client;$runtimeLibraries/*" RedstoneStateData "$data/redstone_state_traits.json"
if ($LASTEXITCODE -ne 0) { throw 'redstone state trait generation failed' }
cargo build --manifest-path "$engine/Cargo.toml" -p redstone-wasm --release --target wasm32-unknown-unknown
wasm-bindgen "$engine/target/wasm32-unknown-unknown/release/redstone_wasm.wasm" --target web --no-typescript --out-dir src/js/world/redstone-sim/pkg
```

补齐默认资源包中的陈列架、各氧化程度的避雷针和铜箱模型，可执行 `python scripts/redstone-wasm/component-assets.py $client public`。两个数据生成器、模型来源和复现实验都对应 26.1.2。

要单独验证矿车和盔甲架，在按上面步骤准备好的 redstone-rs 源码目录运行 `cargo test -p redstone-java-26 --test suite entity_devices`。这些用例直接运行 Rust 引擎，检查货车到站、盔甲架触线、气泡柱升降和探测铁轨读数。

## 红石门

`scripts/generate-redstone-door-litematics.mjs` 一次生成一批可点击开合的红石门，包含结构和场景；`scripts/verify-redstone-doors.mjs` 在回放上逐刻重放，校验门洞确实打开再封上；`scripts/verify-door-click-targets.mjs` 确认每个可点目标都落在真实的拉杆方块上；`scripts/install-redstone-doors.mjs` 把结果装进 `public/redstone-archive`、dev gallery 和投影世界配置。

```powershell
pnpm redstone:doors           # 生成结构与场景
pnpm redstone:doors:verify    # 逐刻校验门洞开合
pnpm redstone:doors:install   # 装进站点
```

目前提供两种结构：

- **回拉式活塞门**（`piston-pull-door-2x2` / `2x3` / `2x4`）：门口左右各一台粘性活塞，初始伸出顶着门板。拨动拉杆断电后活塞收回，把门板拉进侧墙暗格，门口整片让开。
- **地面闸门**（`piston-lift-gate-3` / `piston-lift-gate-5`）：门洞正上方一排朝下的粘性活塞，把门板压在地面那格。拨动拉杆后活塞收回，门板被提上去一格，通道让开。

这些旧门示例由场景脚本按时间操作多个拉杆，演示完整开合序列，并不是玩家只拨一次总开关就能驱动的单开关电路。右键任一登记拉杆重播整段脚本，不等于独立控制该活塞。

旧地面闸门示例的门板只上下移动一格，所以该结构的净通道高度为 1 格；这不是“活塞只能带动一格”的通用规则。红石粉和中继器可以为活塞供电，是否触发取决于供电方向、连接、方块更新与具体布局；此前“红石粉指向活塞或中继器对准活塞都不会供电”的说法错误。旧生成器采用拉杆直接供电，是该示例的布局选择，不能据此断言其他供电方式无效。

## 邻居更新回归验证

`neighbor-updates.patch` 修正活板门通知、红石线的相邻及间接形状传播、悬空电路元件检查，并使用 `RedstoneStateData.java` 从官方客户端导出全部方块状态的活塞反应与信号源类别。旧炼药锅迁移按 Mojang 数据版本 2679 处理，不对现代非法状态做容错。

`node --test tests/redstone-neighbor-updates.test.mjs` 对十五份结构的 160 刻原版记录逐位置比较，另测旧炼药锅导入和现代非法状态拒绝。样本来源保存在 `tests/fixtures/redstone-neighbor-updates/sources.json`。原版期望轨迹不由待测模拟器生成；Sponge 对照保留容器库存和比较器输出。

`mcbuild-595` 的原版记录在第 55 刻把一格泥土随机变成草方块，当前红石模拟器不运行草地随机生长；该样本的电路与门板状态一致，不将它记为全方块逐刻通过。

## 音符盒作为门输入

右键音符盒会改变音高。门录制只允许选中音符盒的 note 属性在一轮操作后不同，仍要求其他全部方块属性、库存、实体和比较器输出恢复。音高真实变化保留在回放里，不重置音符盒，也不改写模拟器的完整状态指纹。输入无辅助状态指纹时仍执行原有严格比较。

`tests/redstone-note-door.test.mjs` 用两份真实结构验证 50 次物理操作后完整状态复位，并检查 Minim 5×5 无痕活板门的 25 格门洞完整关闭再打开。任意其他音符盒、输入音色或库存变化仍会拒绝录制。

## 实体运动模拟

在 `neighbor-updates.patch` 后应用 `entity-motion.patch`。它补齐离轨矿车、掉落物运动与合并、移动活塞实体推动、黏液弹射、蜂蜜携带以及动态碰撞查询。浏览器包需按前述步骤重新编译，不能只改 JavaScript 胶水。

准备好的引擎运行 `cargo test -p redstone-java-26 --test suite entity_motion`，会对九个官方 26.1.2 小场景比较二十刻的位置、适用阶段的速度和探测铁轨状态。期望数据来自官方 GameTest，不由待测 Rust 引擎生成。原掉落物悬空测试改为使用实际接住被推落物品的漏斗布局。

`scripts/redstone-wasm/entity-motion-oracle/prepare.mjs` 生成原版场景。配套 `position-probes.patch` 给 vanilla-oracle 增加实际实体位置和速度探针；应用后重建 oracle，逐个运行生成的 TOML。`entity_motion_audit.rs` 可读取相同 JSON 与 NBT，输出 Rust 轨迹供对照。物品休眠相位依赖原版实际实体编号，因此落地后仍比较位置，但不强求内部竖直速度的休眠相位相同。

模拟计算现已处理上述实体运动；回放画面仍主要绘制方块和活塞，尚未增加矿车与掉落物的逐帧显示。完整船运动、水平水流、载人和物品受困脱困规则不在本轮范围。

## 真实实体机关验证

最后应用 `entity-circuit-compatibility.patch`，修复探测铁轨落位的即时检测，并区分探测铁轨的静止周期检查和未完成电路延时。完整计划任务队列继续执行，没有清空任务来制造停稳。

运行 `cargo test -p redstone-java-26 --test suite real_entity_circuits` 验证两个真实文件。BlackM 的副本保留原实体，在结构外加单拉杆控制器，二十次门洞完整开闭；秘密入口按投放黄绿色羊毛的真实物品分拣方式验证十次，错误钥匙不触发。BlackM 的官方对照包含六个实体；秘密入口对照保留漏斗矿车与库存。

BlackM 内部铜灯的完整状态周期为四次开关，且掉落物年龄随时间增长。因此提供的是连续实测回放，不强行接入只接受一至两次完整复位的门录制器。源文件与二十次回放位于 `public/entity-circuit-tests`；独立本地测试空间为 `entitycircuits`，未替换旧图库失败记录。

## 扩展机器投影

`imported-machine-tests.patch` 只补充真实机器的功能回归与样本，不增加模拟兜底。准备好引擎后运行 `cargo test -p redstone-java-26 --test suite eight_real_imported`。浏览器对应 `node --test tests/redstone-imported-machines.test.mjs`。

当前 `entitycircuits` 本地空间包含十份投影，新八份的原始来源和运行条件见 `public/entity-circuit-tests/batch2/README.md`，工作负载固定在 `tests/fixtures/imported-machines/workloads.json`。装盒测试向原图提供近满盒和明确数量的输入货物；只向一个输入漏斗塞一件货物不等于模拟完整连续供料。

## 大型投影试验

`entitycircuits` 本地空间新增两份8×4门、复杂瞬时门、两份未通过的诊断门、六位数字钟、组合飞行机构和479721方块的八位计算机。完整来源、运行条件与有限结论在 `public/entity-circuit-tests/large/README.md`。源CPU与程序原件分别保存，不重写CPU版本或内部接线。

`tests/redstone-large-machines.test.mjs` 回归验证三份门的20次往返、两份8×4全厚度32列门洞及上游数字钟显示/库存断言。大型CPU的稀疏诊断示例是 `scripts/redstone-wasm/crate/examples/large_machine_probe.rs`；它按上游 cpu-8bit-dvd 场景加载程序并驱动600刻，只能证明启动和传播，尚未认证DVD画面。双联7×8和Algi6×6当前操作试验仍未通过，卡片明确保留原因。

## 百门兼容性矩阵

新增 `unsupported-active-blocks.patch` 将命令方块、连锁命令方块和循环命令方块明确标记为尚未实现的主动方块。严格引擎载入拒绝这些结构；非严格诊断载入会列出缺失行为，门录制拒绝将其静态演示认证为成功。仍可读取保存的 SuccessCount 作比较器读数测试，不等于支持执行命令。

本地 `doorlab100` 空间保留109份去重门结构，来源、原始文件、入口试探、20次往返结果和特性缺口在 `public/door-benchmark-100`。结构含水/岩浆不自动判引擎错误，需核对是否依赖未实现的流体传播。四种水平方向和平移等价的结构去重；完整门洞另行检查，往返通过不等于门洞通过。

原始下载中另有旧 chain、旧墙体布尔连接、grass 等状态不兼容。这些被独立列为导入错误，不修改版本号或用空气替换后混入成功数。Algi6×6与双联7×8当前输入的200刻对照共940800个位置，与官方26.1.2一致，尚不能归因为缺失元件行为；入口和旧版本机制仍需独立核验。

## 活塞门的一次开关验收

门的本次验收标准改为一次完整开门、一次完整关门，不再要求连续二十次操作。`public/piston-door-once/manifest.json` 记录筛选后的101份独立活塞门结构，其中35份已确认声明门洞打开为空、关闭封满，并在浏览器逐份点击两个方向完成验证；66份仍待核对，未登记成功。

门模式面板仅显示开门和关门按钮，已处于目标状态的按钮禁用。已验证预计算门段的按钮、压力板和音符盒输入，需要在载入时再次从真实时间线核对声明门洞的开闭端点，不能仅凭元数据布尔标记放行。没有命令/流体模拟兜底，也没有回放倒放。

双联7×8在本轮完整厚度 x=20..26、y=11..18、z=2..8 的56列检查中能打开再关闭，尽管其完整内部状态不满足旧循环判据。这里展示的是一次开、关的正向模拟片段。其他仅找到局部活动矩形、无法确认它是主门洞的结构仍为待验证。

门集合、来源与排除项位于 `public/piston-door-once`；旧 `public/door-benchmark-100` 保留历史诊断数据，不能继续把其中的循环统计当成当前门洞成功数。
