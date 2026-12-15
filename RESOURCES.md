https://github.com/misode/deepslate/

https://github.com/EndingCredits/litematic-viewer

https://schemat.io/

## 首页活塞门的主世界

`public/homepage/overlook.glb` 取自 Minecraft Java 版 1.12.2 的默认主世界，种子为 7，关闭结构生成。取景中心为方块 `(-29, 71, -4)`。为便于绕门观察，清理了附近的树木，整平门前地面并铺了小路。场景中的 X 轴指向原世界的南方，Z 轴指向西方，门底中心位于 `(0, 0, 3)`。

地形保留了半径约 113 格的可见方块表面。方块纹理和云层形状取自项目的 `public/minecraft-default-pack/`。地形按区域拆分，用 gltfpack 0.23 的 `-cc -kn -vp 16` 压缩。天空、黄昏光照和雾由网页实时渲染。

## 探索空间的天空

`public/homepage/skies/` 中的六张背景均截自原版客户端，使用默认资源包。主世界取景于晴天的平原虚空超平坦世界，种子为 7，视距为 12 个区块。取景时关闭昼夜循环和游戏界面，月夜另关闭了云。方块作品在网页中叠加到这些截图上。[Minecraft Java 版 1.12.2](https://www.minecraft.net/en-us/article/minecraft-1122-released)

| 画面 | 游戏时间（刻） | 维度 | 取景命令 |
| --- | ---: | --- | --- |
| 正午 | 6000 | 主世界 | `/tp @p 48 90 64 35 -11` |
| 黄昏 | 12350 | 主世界 | `/tp @p 18 94 132 125 1` |
| 黎明 | 23850 | 主世界 | `/tp @p -35 74 165 -128 -4` |
| 月夜 | 15000 | 主世界 | `/tp @p 190 100 25 -55 -13` |
| 主世界虚空 | 6000 | 主世界 | `/tp @p 120 -12 120 25 6` |
| 末地虚空 | — | 末地 | `/tp @p 2400 230 1200 32 -54` |

