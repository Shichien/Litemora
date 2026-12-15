# 大型投影功能回归

结构文件位于public/entity-circuit-tests/large。两份8×4源文件来自之前收集的公开作者附件，avogaado大型样本保持从作者世界提取的原世界坐标。cases.json记录原始输入和门洞范围，未修改源文件。

clock-checks.json与clock-probes.json提取自redstone-rs上游assets/scenarios/digital-clock.toml，固定保存其明确的期望值和探针位置，不以当前模拟输出生成期望值。库存断言和方块属性断言分别读取。

计算机仅为加载与持续传播试验，未纳入宣称程序输出正确的测试。
