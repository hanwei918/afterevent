# MCP Server

散场末班车推演的 MCP Server，stdio 传输，提供 17 个工具。推演在本机完成，不需要 Key，不需要安装依赖，Node.js 18 或更高版本即可运行。

高德官方 MCP Server 的公交工具不支持指定出发时刻，也不返回末班时间。本服务补充末班可达性和散场人流两项能力，两者可同时接入。

## 接入

客户端配置见 [mcp-config.json](mcp-config.json)：

```json
{
  "mcpServers": {
    "afterevent": {
      "command": "node",
      "args": ["skill/after-event/scripts/afterevent-mcp.mjs"]
    },
    "amap": {
      "url": "https://mcp.amap.com/mcp?key=YOUR_AMAP_WEB_KEY"
    }
  }
}
```

- 路径相对于仓库根目录。客户端从别处启动时，换成绝对路径。
- `amap` 是高德官方 MCP Server，填入自己的 Web 服务 Key；没有 Key 时删去这一项。
- 需要本服务查询高德时，在 `afterevent` 中加入 `"env": { "AMAP_WEB_KEY": "自己的 Key" }`。

## 自检

```bash
npm run mcp:check
```

启动服务，核对工具清单，并推演一场鸟巢 6 万人、22:00 散场的活动。

## 工具

| 分类 | 工具 | 用途 |
|---|---|---|
| 推演 | `simulate_event` | 推演一场散场，返回赶不上末班的人数、原因和片区 |
| | `delay_curve` | 比较不同散场时刻 |
| | `uncertainty` | 随机改变多项假设，给出人数范围 |
| | `latest_end` | 比较各地铁站周边的最晚散场时刻 |
| 末班 | `last_exit` | 查询去往某片区的最晚离场时刻 |
| | `venue_last_trains` | 列出场馆周边各站、各方向的末班 |
| 措施 | `rank_lines` | 逐条线路比较延时效果 |
| | `apply_measures` | 推演指定的一组措施 |
| | `recommend` | 按目标人数自动配置方案 |
| 交付 | `runsheet` | 生成协调会单和岗位单 |
| | `announcement` | 生成现场广播或短信 |
| | `driver_map` | 生成接驳线路的高德导航链接 |
| 高德查询 | `check_with_amap` | 用公交路径规划核对末班 |
| | `find_pickup` | 查找接驳车上客点 |
| | `drive_time` | 查询当前行车时间 |
| | `after_last_train` | 查询夜班公交和打车费 |
| | `weather` | 查询天气预报 |

「高德查询」一类需要 Key。没有 Key 时，`weather` 不可用，其余四个返回高德网页链接。

## 代码

| 文件 | 内容 |
|---|---|
| [server.ts](server.ts) | stdio 入口 |
| [rpc.ts](rpc.ts) | JSON-RPC 协议处理 |
| [check.mjs](check.mjs) | 自检 |
| [../src/agent/tools.ts](../src/agent/tools.ts) | 17 个工具的定义和实现 |

`npm run skill` 把本服务和命令行打包为免安装的单文件，输出到 [skill/after-event/scripts](../skill/after-event/scripts)。
