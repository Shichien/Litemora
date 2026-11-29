# 下落方块回归样本

falling-blocks.nbt 与 falling-blocks-oracle.json 覆盖 27 类方块、35 个场景。预期状态由官方 Java 26.1.2 GameTest 运行 80 刻采集；测试点为每列 y=0..27。使用 scripts/redstone-wasm/prepare-falling-cases.mjs 重建输入场景。铁砧使用足以保证磨损的落差，避免随机磨损造成不稳定测试。

zero-tick-vault-5x5.litematic 是用于检验沙子驱动电路的原始投影，文件 Metadata.Author 为 griffoen，来源：https://www.mediafire.com/file/jno7w8x5xv6ehta/0t_5x5_vault_door.litematic/file 。样本仅用于兼容性回归，测试要求开关一轮后门洞重新清空，并不宣称该设计在所有版本中都能完整闭合。
