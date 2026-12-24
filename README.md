# 胡不归 · 散场末班车推演

> **2026 高德空间智能开发者大赛（探图者计划）· V2 图师 · 形式 B 参赛作品**
>
> 面向大型活动主办方和场馆的散场交通推演系统。输入场馆、到场人数和散场时刻，计算有多少观众赶不上末班地铁、在哪一步错过、要回哪些片区，比较提前散场、接驳车和地铁延时三类措施，并生成当晚可执行的协调会单。
>
> - **在线演示**：<https://hanwei918.github.io/afterevent/>，免登录，免 Key，支持手机
> - **作品方案**：[PDF](docs/proposal.pdf) · [在线阅读](docs/proposal.md)

[![鸟巢周末 6 万人，22:00 散场：黄点坐地铁到得了家，红点赶不上末班](docs/figures/home.webp)](https://hanwei918.github.io/afterevent/)

---

## 核心能力

- **末班可达性计算**：基于 28 条线、425 个车站的逐班时刻表，从末班车反向搜索，得到去往每个车站的最晚离场时刻。
- **散场人流仿真**：以 1 分钟为步长，模拟离场、步行、进站排队、候车和换乘，定位观众在哪一步错过末班。
- **措施比选**：提前散场、接驳车、地铁延时可单独或组合设置，每次调整都重新仿真全程，并用 48 组参数检验结论是否稳定。
- **高德实时复核**：调用路径规划，用当前路况复核每一班接驳车，标出接不上末班的班次，并给出调整建议。
- **协调会单**：自动生成 A4 单据，包含决策事项、时间表、接驳线路和岗位分工，可直接打印。
- **全城选址对比**：把同一场活动放到北京 425 个地铁站旁，比较各自最晚可以几点散场。
- **Agent 接入**：同一套引擎封装为 17 个工具，可作为 Skill、MCP Server 或命令行使用。

### 示例结果

鸟巢，周末，6 万人，原定 22:00 散场：

| 方案 | 赶不上末班 | 额外成本 |
|---|--:|---|
| 不采取措施 | [约 4,000 人](https://hanwei918.github.io/afterevent/) | 无 |
| 提前 10 分钟散场 | [约 2,050 人](https://hanwei918.github.io/afterevent/#end=21:50&was=22:00) | 不需要包车 |
| 提前 10 分钟，加 20 辆接驳车 | [约 910 人](https://hanwei918.github.io/afterevent/#end=21:50&was=22:00&bus=20) | 包车约 3.6 万元 |

结果为仿真估算。48 组参数下，「不采取措施」一项有八成落在约 930 到 6,750 人。

---

## 系统架构

| 层 | 组成 | 实现 |
|---|---|---|
| 展示层 | 城市点云、场馆近景、时间轴、协调会单 | TypeScript、Preact、WebGL 2、Canvas；计算在 Web Worker 中运行 |
| 引擎层 | 末班反向搜索、人流仿真、措施比选 | 纯 TypeScript，不依赖网络，浏览器和 Node 共用 |
| 接入层 | 高德 Web 服务、JS API 2.0、URI、官方 MCP | 实时查询，只留在内存；没有 Key 或查询失败时退回离线结果 |
| 工具层 | 问答、命令行、MCP Server、Skill | 17 个工具，与网页共用同一引擎 |
| 数据层 | 逐班时刻、车站、人口、酒店、场馆 | 静态 JSON，GCJ-02 坐标，[逐项标注来源和许可](data/README.md) |

---

## 高德开放平台能力

| 能力 | 接口 | 用途 | 代码 |
|---|---|---|---|
| 千舆客流画像 | 千舆平台 | 推算观众散场后的去向，标定站口放行速度 | [origin.json](data/app/origin.json) |
| 公交路径规划 | `v3/direction/transit/integrated` | 核对各片区的最晚离场时刻 | [verify.ts](src/amap/verify.ts) |
| 公交线路查询 | `v3/bus` | 核对 28 条线首末站的末班，数据制作时使用 | [核对结果](docs/method.md#对过什么没对过什么) |
| 驾车路径规划 | `v5/direction/driving` | 用当前路况复核接驳车 | [recheck.ts](src/amap/recheck.ts) |
| 步行路径规划 | `v5/direction/walking` | 测量场馆到车站的步行距离 | [rest.ts](src/amap/rest.ts) |
| 周边搜索 | `v5/place/around` | 查找接驳车上客点 | [parking.ts](src/amap/parking.ts) |
| 关键词搜索 | `v5/place/text` | 识别场馆和地点名称 | [poi.ts](src/amap/poi.ts) |
| 地理编码 | `v3/geocode/geo` | 识别小区和道路地址 | [places.ts](src/agent/places.ts) |
| JS API 2.0 | `AMap.Map` | 夜间底图和三维建筑 | [jsapi.ts](src/amap/jsapi.ts) |
| 静态地图 | `v3/staticmap` | 绘制接驳线路图 | [still.ts](src/amap/still.ts) |
| URI API | `uri.amap.com/navigation` | 生成司机扫码导航 | [uri.ts](src/amap/uri.ts) |
| 官方 MCP Server | `mcp.amap.com/mcp` | 生成车队专属地图 | [share.ts](src/amap/share.ts) |

---

## 快速开始

### 1. 运行网页

需要 Node.js 22.12 或更高版本。

```bash
git clone https://github.com/hanwei918/afterevent.git
cd afterevent
npm ci
npm run dev
```

打开终端里显示的地址。打包和测试：

```bash
npm run build          # 输出到 dist/，可部署到任意静态网站
npm run build:single   # 输出到 dist-single/，单个 HTML，双击即可打开
npm test               # 引擎、高德接口和本机服务的测试
```

### 2. 接入高德（可选）

不填 Key 也能完成全部推演。需要实时复核时，在[高德开放平台控制台](https://console.amap.com/dev/key/app)申请 Key，任选一种方式：

- **网页填写**：在「依据」页填入，只保存在当前浏览器。
- **本机转发**：Key 写入 `.env`，由本机服务转发，Web 服务 Key 和安全密钥不进入浏览器。

```bash
cp .env.example .env   # 填入自己的 Key，不要提交到仓库
npm run build
node --env-file=.env server.mjs
```

浏览器打开 `http://127.0.0.1:8787`。

### 3. Skill、命令行和 MCP Server

已打包，不需要安装依赖，Node.js 18 或更高版本即可运行：

```bash
# 自然语言提问
node skill/after-event/scripts/afterevent.mjs "鸟巢 6 万人 22:00 散场；住回龙观最晚几点走"

# 列出全部工具和参数
node skill/after-event/scripts/afterevent.mjs tools
```

在支持 MCP 的客户端中加入以下配置，可与高德官方 MCP Server 同时使用：

```json
{
  "mcpServers": {
    "afterevent": {
      "command": "node",
      "args": ["/绝对路径/afterevent/skill/after-event/scripts/afterevent-mcp.mjs"]
    }
  }
}
```

---

## 目录结构

```text
afterevent/
├── src/
│   ├── engine/                 # 推演引擎
│   │   ├── scan.ts             #   末班反向搜索
│   │   ├── crowd.ts            #   散场人流仿真
│   │   └── levers.ts           #   提前散场、接驳车、地铁延时
│   ├── amap/                   # 高德接入层
│   │   ├── rest.ts             #   Web 服务
│   │   ├── jsapi.ts            #   JS API 2.0
│   │   ├── mcp.ts              #   官方 MCP 客户端
│   │   ├── verify.ts           #   末班核对
│   │   └── recheck.ts          #   接驳车复核
│   ├── agent/                  # 问答和 17 个工具
│   ├── node/                   # 命令行和 MCP Server 入口
│   └── app/                    # 网页：地图、时间轴、协调会单
├── data/                       # 时刻表、车站、人口、酒店、场馆
├── skill/after-event/          # Agent Skill 和 MCP Server 成品
├── docs/                       # 作品方案、赛事对照、方法与核对
├── tests/                      # 测试
├── tools/                      # Skill 打包脚本
└── server.mjs                  # 本机转发服务
```

---

## 验证与适用范围

| 验证项 | 方法 | 结果 |
|---|---|---|
| 最晚离场时刻 | 独立编写第二套程序重算 | 4,240 个中 4,236 个一致 |
| 赶不上末班的人数 | 逐人仿真对比，10 种情形 | 最大相差 1.2% |
| 末班时刻 | 对照京港地铁官网，4 条线 251 个末班 | 全部一致 |
| 首末站末班 | 对照高德线路信息，28 条线 55 个方向 | 最大相差 1 分钟 |

当晚真实进站量没有公开数据，人数尚未经过实测验证，适合比较方案，不适合作为准确人数。当前覆盖北京，五个场馆经过逐项核对。完整说明见[方法与核对](docs/method.md)。

---

## 赛事相关文档

- 形式 B《作品方案文档》：[proposal.md](docs/proposal.md)，[proposal.pdf](docs/proposal.pdf)
- 提交材料与评审维度对照：[contest.md](docs/contest.md)
- 推演方法、验证结果与局限：[method.md](docs/method.md)
- Agent Skill 定义：[SKILL.md](skill/after-event/SKILL.md)

## 许可

版权所有，源码仅供查看和评审，见 [LICENSE](LICENSE)。第三方代码、字体和数据的许可见 [NOTICE.md](NOTICE.md)。地图数据 © OpenStreetMap 贡献者。

<sub>作品名出自《诗经·邶风·式微》：「式微，式微，胡不归？」天色已晚，为何还不回家。</sub>
