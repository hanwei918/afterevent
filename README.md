# 胡不归 · 散场末班车推演

> **2026 高德空间智能开发者大赛（探图者计划）· V2 图师 · 形式 B 参赛作品**
>
> 面向大型活动主办方和场馆的散场交通推演系统：计算散场后有多少观众赶不上末班地铁、在哪一步错过，比较提前散场、接驳车和地铁延时，生成当晚可执行的协调会单。
>
> 接入 AI 助手后，由大模型听懂问题、挑选工具：地点和路线查高德官方 MCP，人数、时刻和车辆数由本项目 18 个工具背后的推演引擎计算，不由大模型给出。
>
> - **在线演示**：<https://hanwei918.github.io/afterevent/>，免登录，免 Key，支持手机
> - **作品方案**：[PDF](docs/proposal.pdf) · [在线阅读](docs/proposal.md)

[![鸟巢周末 6 万人，22:00 散场，22:40 的立体近景：奥林匹克公园站外约 5,600 人在排队](docs/figures/home.webp)](https://hanwei918.github.io/afterevent/)

## 核心能力

- **末班可达性计算**：由 28 条线、425 个车站的逐班时刻表扫描（Connection Scan），得到各站的最晚离场时刻。
- **散场人流仿真**：以 1 分钟为步长，模拟离场、步行、排队、候车和换乘。
- **措施比选**：提前散场、接驳车、地铁延时可任意组合，用 48 组参数检验稳定性。
- **高德实时复核**：按当前路况核对接驳班次，标出接不上末班的车次。
- **协调会单**：生成 A4 单据，列明决策事项、时间表、接驳线路和岗位分工。
- **全城选址对比**：同一场活动放在 425 个车站旁，比较各自的最晚散场时刻。
- **场次管理**：整月排期可从表格粘贴，逐场推演，多种安排并排比较，散场后回填实际人数。
- **AI 助手接入**：18 个工具，支持 Skill、MCP Server 和命令行，与高德官方 MCP Server 配合使用。

示例：鸟巢，周末 6 万人，原定 22:00 散场。

| 方案                         |                                                                      赶不上末班 | 48 组假设正中 |    包车费用 |
| ---------------------------- | ------------------------------------------------------------------------------: | ------------: | ----------: |
| 不采取措施                   |                          [约 4,000 人](https://hanwei918.github.io/afterevent/) |   约 2,950 人 |           0 |
| 提前 10 分钟散场             |      [约 2,050 人](https://hanwei918.github.io/afterevent/#end=21:50&was=22:00) |   约 1,650 人 |           0 |
| 提前 10 分钟，加 20 辆接驳车 | [约 910 人](https://hanwei918.github.io/afterevent/#end=21:50&was=22:00&bus=20) |     约 930 人 | 约 3.6 万元 |

人数为仿真估算，尚无当晚实际进站数据可供验证。「约 4,000 人」对应的八成范围是 930 到 6,750 人。不做安排时，**21:20 前散场较稳妥**，48 组假设里有 47 组，赶不上的不到地铁乘客的一成；**22:20 是底线**，此后每一组都超过一成。核对结果见[计算方法与验证](docs/method.md)。

## 系统架构

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/architecture-dark.svg">
  <img alt="系统架构：使用入口、应用层、推演引擎、数据层，右侧为高德开放平台，底部为部署方式" src="docs/figures/architecture-light.svg">
</picture>

## 高德开放平台能力

| 能力                 | 方式       | 用途                                                                           | 位置                                |
| -------------------- | ---------- | ------------------------------------------------------------------------------ | ----------------------------------- |
| 公交路径规划         | 现查       | 核对各片区的最晚离场时刻                                                       | [verify.ts](src/amap/verify.ts)     |
| 驾车路径规划         | 现查       | 按当前路况复核接驳车，再试排一次：同样的车数能多送多少人，由使用者决定采不采用 | [recheck.ts](src/amap/recheck.ts)   |
| 步行路径规划         | 现查       | 测量场馆到车站的步行距离                                                       | [rest.ts](src/amap/rest.ts)         |
| 周边搜索             | 现查       | 查找接驳车上客点                                                               | [parking.ts](src/amap/parking.ts)   |
| 关键词搜索、地理编码 | 现查       | 识别场馆、小区和道路                                                           | [poi.ts](src/amap/poi.ts)           |
| JS API 2.0           | 现查       | 夜间底图和三维建筑                                                             | [jsapi.ts](src/amap/jsapi.ts)       |
| 千舆客流画像         | 已核对     | 推算观众去向，标定站口放行速度                                                 | [origin.json](data/app/origin.json) |
| 公交线路查询         | 已核对     | 核对 28 条线首末站的末班                                                       | [验证结果](docs/method.md#验证结果) |
| URI API              | 链接或另配 | 司机扫码导航                                                                   | [uri.ts](src/amap/uri.ts)           |
| 静态地图             | 链接或另配 | 协调会单旁的接驳线路图，需填写 Web 服务 Key                                    | [still.ts](src/amap/still.ts)       |
| 官方 MCP Server      | 链接或另配 | 生成车队专属地图                                                               | [share.ts](src/amap/share.ts)       |

现查：接上高德后每次打开实时调用。已核对：2026 年 12 月 24 日查询一次，结论用于标定和核对。

## 目录结构

```text
afterevent/
├── src/
│   ├── engine/                    # 推演引擎，不依赖网页和高德
│   │   ├── scan.ts                # 逐班扫描（Connection Scan）
│   │   ├── plans.ts               # 每站、每分钟的行程表和最晚离场时刻
│   │   ├── crowd.ts               # 散场人流仿真，1 分钟步长
│   │   └── levers.ts              # 接驳车、延时、加开列车
│   ├── amap/                      # 高德开放平台接口
│   │   ├── rest.ts                # 路径规划、搜索、地理编码、天气
│   │   ├── jsapi.ts               # JS API 2.0 加载
│   │   ├── mcp.ts                 # 官方 MCP Server 客户端
│   │   ├── verify.ts              # 末班核对
│   │   └── recheck.ts             # 接驳班次按路况复核
│   ├── agent/                     # 问答和 18 个工具的实现
│   ├── node/                      # 命令行和 MCP 协议
│   └── app/                       # 网页：状态、地图、方案分析、协调会单、界面
├── mcp/
│   ├── server.mjs                 # MCP Server 入口，--self-test 自检
│   ├── mcp-config.json            # 接入配置，和高德官方 MCP Server 并用
│   └── README.md                  # 工具清单
├── cli/afterevent.mjs             # 命令行入口
├── skill/after-event/SKILL.md     # Agent Skill，文件夹可单独拷走
├── data/                          # 时刻表、车站、人口、场馆，附来源和许可
├── docs/
│   ├── proposal.md · .pdf         # 作品方案文档
│   ├── contest.md                 # 赛事对照
│   ├── method.md                  # 计算方法与验证
│   └── deployment.md              # 部署说明
├── tests/                         # 引擎、高德接口、本机服务
├── .github/workflows/             # 自动检查和部署
└── server.mjs                     # 本机服务，安全密钥留在服务端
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

### 3. MCP Server、Skill 和命令行

不需要安装依赖，不填 Key 也能推演。

```bash
node mcp/server.mjs --self-test                                   # MCP Server 自检
node cli/afterevent.mjs "鸟巢 6 万人 22:00 散场；住回龙观最晚几点走"   # 命令行
```

接入 AI 助手见 [mcp/README.md](mcp/README.md)，Agent Skill 见 [SKILL.md](skill/after-event/SKILL.md)。

### 4. 部署

| 方式         | 命令                              | 说明                                                                |
| ------------ | --------------------------------- | ------------------------------------------------------------------- |
| GitHub Pages | 推送到 `main`                     | 自动测试、构建、部署，见 [deploy.yml](.github/workflows/deploy.yml) |
| 单文件 HTML  | `npm run build:single`            | 输出一个文件，断网可用                                              |
| 本机服务     | `node --env-file=.env server.mjs` | Key 留在服务端，带次数上限                                          |

详见[部署说明](docs/deployment.md)。

## 赛事相关文档

- 形式 B《作品方案文档》：[proposal.pdf](docs/proposal.pdf)，[proposal.md](docs/proposal.md)
- 提交材料与评审维度对照：[contest.md](docs/contest.md)
- 计算方法与验证：[method.md](docs/method.md)
- Agent Skill 定义：[SKILL.md](skill/after-event/SKILL.md)
- MCP Server 接入说明与工具清单：[mcp/README.md](mcp/README.md)

## 许可

源码仅供查看和评审，见 [LICENSE](LICENSE)。第三方代码、字体和数据见 [NOTICE.md](NOTICE.md)。地图数据 © OpenStreetMap 贡献者。

<sub>作品名出自《诗经·邶风·式微》：「式微，式微，胡不归？」</sub>
