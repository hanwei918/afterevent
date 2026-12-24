# 胡不归

散场末班车推演 · 2026 高德空间智能开发者大赛（探图者计划）V2 形式 B 参赛作品

> 式微，式微，胡不归？　《诗经·邶风》

天黑了，怎么还不回家？在北京看完一场演出，常见的答案是：没赶上末班地铁。

「胡不归」替场馆和主办方在开演之前把这一晚走一遍：多少人赶不上，卡在哪一站，早散几分钟、派几辆车能救回多少，最后排成一页能带去开会的协调会单。

[![鸟巢周末 6 万人，22:00 散场。黄点坐地铁到得了家，红点赶不上](docs/figures/home.webp)](https://hanwei918.github.io/afterevent/)

在线打开：<https://hanwei918.github.io/afterevent/>，不用登录，手机也能看。

## 鸟巢 6 万人，22:00 散场

| 什么都不做 | 早散 10 分钟 | 再派 20 辆接驳车 |
|:--:|:--:|:--:|
| [约 4,000 人](https://hanwei918.github.io/afterevent/)赶不上 | [约 2,050 人](https://hanwei918.github.io/afterevent/#end=21:50&was=22:00) | [约 910 人](https://hanwei918.github.io/afterevent/#end=21:50&was=22:00&bus=20)，包车约 3.6 万元 |

- **多数人不是走晚了，是排队排没的。** 约 4,000 人里，约 2,900 人出场时还有车，在站口排过了末班。
- **每拖一分钟，代价不一样。** 22:00 起每分钟约多 110 人，22:10 起每分钟约多 420 人。
- **换个场馆差近三倍。** 同样 6 万人、22:30 散，鸟巢约 12,600 人赶不上，工体约 4,350 人。

以上是仿真估算，不是实际人数。换 48 组假设重算，约 4,000 人这个数八成落在约 930 到 6,750 人。

## 高德做什么

| 能力 | 在作品里回答的问题 |
|---|---|
| 千舆客流画像 | 观众散场后回哪个区，站口一分钟放得进多少人。不照它，这一场少算约 520 人 |
| 公交路径规划 | 去每个片区最晚几点走，和我们逐班算的时刻互相核对 |
| 驾车路径规划 | 按此刻路况，哪几班接驳车会接不上末班，怎么改 |
| 步行、周边搜索、地理编码 | 走到站口多远，大巴停哪，小区名对应哪个站 |
| JS API 2.0、静态地图、URI | 夜间底图和三维楼，接驳路线图，司机扫码导航 |
| 官方 MCP Server | 把接驳路线做成专属地图发给车队 |

高德的数据只在网页里现查，不留存。仓库里没有 Key。

## 一页协调会单

谁拍什么板、不批会多剩多少人、当晚几点谁做什么，一张 A4 写完。后面还有现场指挥、广播、引导员、司机各自的一张。

<a href="https://hanwei918.github.io/afterevent/#end=21:50&was=22:00&bus=20&tab=sheet"><img src="docs/figures/sheet.webp" width="480" alt="鸟巢 21:50 散场的协调会单"></a>

## 参赛文档

| 文档 | 内容 |
|---|---|
| [作品方案](docs/proposal.md)，[排版 PDF](docs/proposal.pdf) | 选题背景、项目介绍、能力清单、商业价值 |
| [赛事对照](docs/contest.md) | 形式 B 要求交什么，五个评审维度各看哪里 |
| [方法与核对](docs/method.md) | 人数怎么算的，对过什么，没对过什么 |
| [Agent Skill](skill/after-event/SKILL.md) | 17 个工具，既是 Skill 也是 MCP Server |

## 运行

需要 Node 22.12 以上。

```bash
npm ci
npm run dev       # 本地打开
npm run build     # 打包到 dist/
npm test
```

不填 Key 就能推演。要看高德的实时复核，有两种填法：

- 在网页「依据」页填自己的 Key，只存在你的浏览器里。
- 把 [.env.example](.env.example) 复制成 `.env` 填好，由本机的小服务转发，Key 不进浏览器：

```bash
npm run build && node --env-file=.env server.mjs
```

给 AI 助手用，不用装依赖：

```bash
node skill/after-event/scripts/afterevent.mjs "鸟巢 6 万人 22:00 散场；住回龙观最晚几点走"
```

## 目录

```text
src/      engine 推演引擎 · app 网页 · amap 高德接口 · agent 问答和工具 · node 命令行和 MCP
data/     地铁时刻、车站、人口、场馆，逐项写明来源
skill/    打包好的 Skill 和 MCP Server
docs/     作品方案、赛事对照、方法与核对
tests/    引擎和接口的测试
```

## 许可

保留权利，源码只供查看和评审，见 [LICENSE](LICENSE)。第三方数据、字体和代码见 [NOTICE.md](NOTICE.md)，数据来源见 [data](data/README.md)，地图数据 © OpenStreetMap 贡献者。
