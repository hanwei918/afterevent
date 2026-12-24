# 胡不归 · 散场末班车推演

> **2026 高德空间智能开发者大赛（探图者计划）· V2 图师 · 形式 B 参赛作品**
>
> 面向大型活动主办方和场馆的散场交通推演系统：计算散场后有多少观众赶不上末班地铁、在哪一步错过，比较提前散场、接驳车和地铁延时，生成当晚可执行的协调会单。
>
> - **在线演示**：<https://hanwei918.github.io/afterevent/>，免登录，免 Key，支持手机
> - **作品方案**：[PDF](docs/proposal.pdf) · [在线阅读](docs/proposal.md)

[![鸟巢周末 6 万人，22:00 散场：黄点坐地铁到得了家，红点赶不上末班](docs/figures/home.webp)](https://hanwei918.github.io/afterevent/)

## 核心能力

- **末班可达性计算**：由 28 条线、425 个车站的逐班时刻表反向搜索，得到各站的最晚离场时刻。
- **散场人流仿真**：以 1 分钟为步长，模拟离场、步行、排队、候车和换乘。
- **措施比选**：提前散场、接驳车、地铁延时可任意组合，用 48 组参数检验稳定性。
- **高德实时复核**：按当前路况核对接驳班次，标出接不上末班的车次。
- **协调会单**：生成 A4 单据，列明决策事项、时间表、接驳线路和岗位分工。
- **全城选址对比**：同一场活动放在 425 个车站旁，比较各自的最晚散场时刻。
- **Agent 接入**：17 个工具，支持 Skill、MCP Server 和命令行。

示例：鸟巢，周末 6 万人，原定 22:00 散场。

| 方案 | 赶不上末班 | 包车费用 |
|---|--:|--:|
| 不采取措施 | [约 4,000 人](https://hanwei918.github.io/afterevent/) | 0 |
| 提前 10 分钟散场 | [约 2,050 人](https://hanwei918.github.io/afterevent/#end=21:50&was=22:00) | 0 |
| 提前 10 分钟，加 20 辆接驳车 | [约 910 人](https://hanwei918.github.io/afterevent/#end=21:50&was=22:00&bus=20) | 约 3.6 万元 |

人数为仿真估算，尚无当晚实际进站数据可供验证，误差范围和核对结果见[计算方法与验证](docs/method.md)。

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
│   ├── engine/            # 推演引擎：末班反向搜索、人流仿真、措施比选
│   ├── amap/              # 高德接口：路径规划、搜索、地图、MCP
│   ├── agent/             # 问答和 17 个工具
│   ├── node/              # 命令行和 MCP Server 入口
│   └── app/               # 网页
│       ├── main.tsx       # 入口
│       ├── state/         # 页面状态和场次设定
│       ├── live/          # 高德实时查询
│       ├── analysis/      # 方案对比、误差范围、散场曲线
│       ├── sheet/         # 协调会单和岗位单
│       ├── map/           # 城市点云、场馆近景、高德图层
│       ├── ui/            # 界面组件
│       ├── text/          # 文案和配色
│       ├── styles/        # 样式
│       └── fonts/         # 字体
├── data/                  # 时刻表、车站、人口、场馆，附来源和许可
├── skill/after-event/     # Agent Skill 和 MCP Server 成品
├── docs/                  # 作品方案、赛事对照、计算方法与验证
├── tests/                 # 引擎、高德接口和本机服务的测试
├── tools/                 # Skill 打包脚本
└── server.mjs             # 本机服务，转发高德请求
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

### 3. Skill、命令行和 MCP Server

不需要安装依赖，MCP 客户端的配置见 [SKILL.md](skill/after-event/SKILL.md)。

```bash
node skill/after-event/scripts/afterevent.mjs "鸟巢 6 万人 22:00 散场；住回龙观最晚几点走"
```

## 赛事相关文档

- 形式 B《作品方案文档》：[proposal.pdf](docs/proposal.pdf)，[proposal.md](docs/proposal.md)
- 提交材料与评审维度对照：[contest.md](docs/contest.md)
- 计算方法与验证：[method.md](docs/method.md)
- Agent Skill 定义：[SKILL.md](skill/after-event/SKILL.md)

## 许可

源码仅供查看和评审，见 [LICENSE](LICENSE)。第三方代码、字体和数据见 [NOTICE.md](NOTICE.md)。地图数据 © OpenStreetMap 贡献者。

<sub>作品名出自《诗经·邶风·式微》：「式微，式微，胡不归？」</sub>
