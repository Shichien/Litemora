# 失败门原版对照

Algi6×6和双联7×8期望状态来自官方Minecraft26.1.2 GameTest。均采样200刻，Algi第41刻命中(1,1,4)靶心；双联第41刻在(3,11,2)施加实体压力、第81刻离开。取样覆盖初始主动元件及本次轨迹变化坐标，非全世界或所有实体状态。

期望数据不由待测WASM生成。原文件分别是public/door-benchmark-100/existing-algi-fast6.litematic和phantom-double-7x8-reds-bo932jgi.litematic。相同原版表现只排除该区间的模拟分歧，不证明该入口正确或整门成功。
