# 美国空军战术指挥系统

以虚构行动为背景的浏览器战术游戏系列。系列入口模拟由美国空军运营的指挥终端，海军陆战队航空分队可参加其中的联合行动。

| 篇章 | 玩家管理的主要决策 | 当前状态 |
| --- | --- | --- |
| [F-117](apps/f117/README.md) | 在有限情报下规划单机航线，完成打击与撤离 | 现有完整游戏 |
| [F-35A](.agentdocs/workflow/REQ-20261204180049-usaf-monorepo/README.md) | 从同一主基地配置出动数量，跨多轮分配目标与安排整备 | 可玩探索版 |
| [F-35B](.agentdocs/workflow/REQ-20261204180049-usaf-monorepo/README.md) | 选择起降基地，调拨当地补给，决定如何维持分散部署 | 可玩探索版 |

F-35A 可从「信号调查」开始。勾选本轮出动机组，起飞后可为各机调整后续目标与再出动指令。完成两项情报行动会把准确度推进至 100%，开启全景图层。

F-35B 可从「东区启用」或「西区启用」开始。打开行动窗口后选一架待命飞机，指定任务目标和回收基地。基地启用行动允许预订即将开放的回收位。基地保障线开通后，可在规划时预拨库存，下一次行动结算后到货。

## 在线游玩

- [系列入口](https://lep-ton.github.io/US-Air-Force-Tactical-Command-System/)
- [F-117](https://lep-ton.github.io/US-Air-Force-Tactical-Command-System/f117/) · [F-35A](https://lep-ton.github.io/US-Air-Force-Tactical-Command-System/f35a/) · [F-35B](https://lep-ton.github.io/US-Air-Force-Tactical-Command-System/f35b/)

## 本地运行

```bash
npm ci
npm run dev
```

开发服务器提供系列入口和三个篇章。也可用 `npm run dev:f117`、`npm run dev:f35a` 或 `npm run dev:f35b` 独立打开单篇章。

```bash
npm run typecheck
npm run test
npm run build
npm run preview
```

构建会将三个独立篇章和系列入口装配为根目录的静态产物 `dist/`。GitHub Pages 使用该产物，资源和篇章链接支持仓库子路径。F-117 保留原浏览器存档键并继续读取既有版本。

## 代码和规则入口

- `portal/` 为系列首页。
- `apps/f117/`、`apps/f35a/` 和 `apps/f35b/` 各自负责篇章规则、界面和存档。
- `packages/sim-core/` 提供可复现的随机数与抽象航段运算。
- `packages/terminal/` 提供 F-35A 与 F-35B 共用的地图绘制、界面组件和本地存档封装。
- [F-117 机制手册](docs/game-mechanics.md)和[需求索引](.agentdocs/index.md)记录现行规则及设计历史。
