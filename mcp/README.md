# MCP Server

标准输入输出（stdio）方式的 MCP Server，在本机推演，不需要 Key，不需要安装依赖。和高德官方 MCP Server 装进同一个 AI 助手：官方的负责找地点、算路线，这里的负责末班和人流。

## 接入

```bash
node mcp/server.mjs --self-test   # 自检
```

把 [mcp-config.json](mcp-config.json) 的内容并进 AI 助手的 MCP 配置，路径换成完整路径。没有高德「Web 服务」Key 时，删掉 `amap` 一项和 `env` 一项，`weather` 不可用，其余标「需要」的工具改为返回高德网页链接，推演不受影响。

## 工具

| 分组     | 工具                | 用途                                                                          | 高德 Key         |
| -------- | ------------------- | ----------------------------------------------------------------------------- | ---------------- |
| 推演     | `simulate_event`    | 设定一场活动，推演赶不上末班的人数和片区                                      |                  |
|          | `delay_curve`       | 比较不同散场时刻                                                              |                  |
|          | `last_exit`         | 某个片区最晚几点离场                                                          | 认小区地址时需要 |
|          | `venue_last_trains` | 场馆周边各站的末班                                                            |                  |
|          | `latest_end`        | 同一场活动办在哪里能散得更晚                                                  |                  |
|          | `uncertainty`       | 换 48 组假设，给出人数范围                                                    |                  |
|          | `calibrate_gates`   | 按客流画像的站口占比，标定各站口放行速度                                      |                  |
| 措施     | `rank_lines`        | 比较延长哪条线最有效                                                          |                  |
|          | `apply_measures`    | 试算一套自选措施                                                              |                  |
|          | `recommend`         | 按目标人数配方案；有 Key 时按当前路况复核接驳车，赶不上末班就给出换去处的排法 | 可选             |
| 执行     | `runsheet`          | 生成协调会单和岗位单                                                          |                  |
|          | `announcement`      | 生成现场广播词                                                                |                  |
|          | `driver_map`        | 接驳车司机的高德导航链接，有 Key 时另出专属地图                               | 可选             |
| 高德实时 | `check_with_amap`   | 用公交路径规划核对末班                                                        | 需要             |
|          | `drive_time`        | 接驳车行车时间                                                                | 需要             |
|          | `find_pickup`       | 找停车场，并定下上客点；派车、行车时间、司机导航都从那里起步                  | 需要             |
|          | `after_last_train`  | 末班以后的夜班公交和打车费                                                    | 需要             |
|          | `weather`           | 散场当天的天气                                                                | 需要             |

每个工具的参数说明用 `node cli/afterevent.mjs tools` 查看。工具实现在 [src/agent/tools.ts](../src/agent/tools.ts)，协议部分在 [src/node/rpc.ts](../src/node/rpc.ts)。

## 和高德官方 MCP 怎么接力

| 要办的事                   | 先用                                | 再用                                                      | 注意                                            |
| -------------------------- | ----------------------------------- | --------------------------------------------------------- | ----------------------------------------------- |
| 场地不在五个核对过的场馆里 | 官方 `maps_geo` 查坐标              | `simulate_event`，坐标写进 `venue`                        | 车站和路程是自动估的，以工具提示为准            |
| 坐地铁怎么回、最晚几点走   | `last_exit` 定几点前要走            | 官方 `maps_direction_transit_integrated` 给出怎么换乘     | 官方工具不收出发时刻，几点走以 `last_exit` 为准 |
| 接驳车往哪派，发给司机     | `recommend` 配方案，再 `driver_map` | 官方 `maps_schema_personal_map`，把各方向放进一张专属地图 | 站名、坐标照 `driver_map` 给的写                |
| 手里有千舆的站口占比       | `calibrate_gates`，加 `apply: true` | `recommend` 照它派车                                      | 两步放在同一条命令或同一个 Server 里            |
