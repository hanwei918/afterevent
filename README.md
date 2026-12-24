# 胡不归 · 散场末班车推演

> **2026 高德空间智能开发者大赛（探图者计划）· V2 图师 · 形式 B 参赛作品**
>
> 面向大型活动主办方和场馆的散场交通推演系统：计算散场后有多少观众赶不上末班地铁、在哪一步错过，比较提前散场、接驳车和地铁延时，生成当晚可执行的协调会单。
>
> - **在线演示**：<https://hanwei918.github.io/afterevent/>，免登录，免 Key，支持手机
> - **作品方案**：[PDF](docs/proposal.pdf) · [在线阅读](docs/proposal.md)

[![鸟巢周末 6 万人，22:00 散场：黄点坐地铁到得了家，红点赶不上末班](docs/figures/home.webp)](https://hanwei918.github.io/afterevent/)

## 核心能力

- **末班可达性计算**：基于 28 条线、425 个车站的逐班时刻表，用逐班扫描算法（Connection Scan）求出去往各站的最晚离场时刻。
- **散场人流仿真**：以 1 分钟为步长，模拟离场、步行、排队、候车和换乘。
- **措施比选**：提前散场、接驳车、地铁延时可任意组合，用 48 组参数检验稳定性。
- **高德实时复核**：按当前路况核对接驳班次，标出接不上末班的车次。
- **协调会单**：生成 A4 单据，列明决策事项、时间表、接驳线路和岗位分工。
- **全城选址对比**：同一场活动放在 425 个车站旁，比较各自的最晚散场时刻。
- **MCP Server**：17 个工具，可与高德官方 MCP Server 同时接入 AI 助手。

示例：鸟巢，周末 6 万人，原定 22:00 散场。

| 方案 | 赶不上末班 | 包车费用 |
|---|--:|--:|
| 不采取措施 | [约 4,000 人](https://hanwei918.github.io/afterevent/) | 0 |
| 提前 10 分钟散场 | [约 2,050 人](https://hanwei918.github.io/afterevent/#end=21:50&was=22:00) | 0 |
| 提前 10 分钟，加 20 辆接驳车 | [约 910 人](https://hanwei918.github.io/afterevent/#end=21:50&was=22:00&bus=20) | 约 3.6 万元 |

人数为仿真估算，尚无当晚实际进站数据可供验证，误差范围和核对结果见[计算方法与验证](docs/method.md)。

## 项目构成

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/architecture-dark.svg">
  <img alt="网页、MCP Server、Agent Skill 和命令行共用 17 个工具和同一个推演引擎，数据来自离线数据集和高德开放平台" src="docs/figures/architecture-light.svg">
</picture>

| 组成 | 目录 | 启动 |
|---|---|---|
| 网页 | [src/app](src/app) | `npm run dev` |
| MCP Server | [mcp](mcp/README.md) | `npm run mcp`，自检 `npm run mcp:check` |
| Agent Skill | [skill/after-event](skill/after-event/SKILL.md) | 复制到 AI 助手的 Skill 目录 |
| 命令行 | [cli](cli/afterevent.ts) | `npm run cli -- "鸟巢 6 万人 22:00 散场"` |

## 高德开放平台能力

| 能力 | 用途 | 位置 |
|---|---|---|
| 千舆客流画像 | 推算观众去向，标定站口放行速度 | [origin.json](data/app/origin.json) |
| 公交路径规划 | 核对各片区的最晚离场时刻 | [verify.ts](src/amap/verify.ts) |
| 公交线路查询 | 核对 28 条线首末站的末班 | [验证结果](docs/method.md#验证结果) |
| 驾车路径规划 | 按当前路况复核接驳车 | [recheck.ts](src/amap/recheck.ts) |
| 步行路径规划 | 测量场馆到车站的步行距离 | [rest.ts](src/amap/rest.ts) |
| 周边搜索 | 查找接驳车上客点 | [parking.ts](src/amap/parking.ts) |
| 关键词搜索、地理编码 | 识别场馆、小区和道路 | [poi.ts](src/amap/poi.ts) |
| JS API 2.0 | 夜间底图和三维建筑 | [jsapi.ts](src/amap/jsapi.ts) |
| 静态地图、URI API | 接驳线路图，司机扫码导航 | [still.ts](src/amap/still.ts)、[uri.ts](src/amap/uri.ts) |
| 官方 MCP Server | 生成车队专属地图 | [share.ts](src/amap/share.ts) |

## 目录结构

```text
afterevent/
├── src/
│   ├── app/                      # 网页：城市点云、场馆近景、方案对比、协调会单
│   ├── engine/
│   │   ├── scan.ts               # 逐班扫描（Connection Scan），计算末班可达性
│   │   ├── crowd.ts              # 分钟级人流仿真：离场、排队、上车、换乘
│   │   └── levers.ts             # 措施模型：提前散场、接驳车、地铁延时
│   ├── amap/
│   │   ├── rest.ts               # Web 服务：路径规划、搜索、地理编码、静态地图
│   │   ├── jsapi.ts              # JS API 2.0：夜间底图、三维建筑
│   │   ├── mcp.ts                # 官方 MCP Server 客户端
│   │   ├── verify.ts             # 用公交路径规划核对末班
│   │   └── recheck.ts            # 按实时路况复核接驳车
│   └── agent/tools.ts            # 17 个工具的定义和实现
├── mcp/
│   ├── server.ts                 # MCP Server（stdio）
│   ├── mcp-config.json           # 客户端配置，含高德官方 MCP
│   └── check.mjs                 # 自检：工具清单和一次推演
├── cli/afterevent.ts             # 命令行
├── skill/after-event/SKILL.md    # Agent Skill 定义，附免安装脚本
├── data/                         # 时刻表、车站、人口、场馆，GCJ-02 坐标，附来源和许可
├── docs/
│   ├── proposal.pdf              # 形式 B《作品方案文档》
│   ├── contest.md                # 提交材料与评审维度对照
│   └── method.md                 # 计算方法与验证
├── tests/                        # 引擎、高德接口和本机服务的测试
└── server.mjs                    # 本机服务，转发高德请求，Web 服务 Key 不进浏览器
```

## 快速开始

### 1. 运行网页

需要 Node.js 22.12 或更高版本。

```bash
npm ci
npm run dev
```

### 2. 接入高德（可选）

不填 Key 也能完成全部推演。需要实时复核时，在网页「依据」页填入自己的 Key，或由本机服务转发：

```bash
cp .env.example .env   # 填入自己的 Key，不要提交到仓库
npm run build
node --env-file=.env server.mjs
```

### 3. MCP Server 和命令行

不需要安装依赖，Node.js 18 或更高版本即可运行。客户端配置和工具清单见 [MCP Server](mcp/README.md)。

```bash
npm run mcp:check
npm run cli -- "鸟巢 6 万人 22:00 散场；住回龙观最晚几点走"
```

## 赛事相关文档

- 形式 B《作品方案文档》：[proposal.pdf](docs/proposal.pdf)，[proposal.md](docs/proposal.md)
- 提交材料与评审维度对照：[contest.md](docs/contest.md)
- 计算方法与验证：[method.md](docs/method.md)
- MCP Server 接入说明与工具清单：[mcp/README.md](mcp/README.md)
- Agent Skill 定义：[SKILL.md](skill/after-event/SKILL.md)

## 许可

源码仅供查看和评审，见 [LICENSE](LICENSE)。第三方代码、字体和数据见 [NOTICE.md](NOTICE.md)。地图数据 © OpenStreetMap 贡献者。

<sub>作品名出自《诗经·邶风·式微》：「式微，式微，胡不归？」</sub>
