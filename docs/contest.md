# 赛事对照

2026 高德空间智能开发者大赛（探图者计划），V2 图师，形式 B。规则以[官方赛事页](https://lbsai.amap.com/contests/tantuzhe?view=rules)为准，截止时间是北京时间 2026 年 12 月 27 日 24:00。

## 形式 B 要交的

| 要求 | 对应 |
|---|---|
| 可运行的作品 | [网页](https://hanwei918.github.io/afterevent/)，手机和电脑都能打开，不用登录。源码就在这个仓库 |
| 作品方案文档，800 字以上 | [作品方案](proposal.md)，[排版 PDF](proposal.pdf) |
| 5 分钟以内的录屏 | 随作品提交 |
| 本人签字的符合性声明 | 随作品提交，不放进仓库 |

## 五个评审维度，各看哪里

| 维度 | 先看 | 再看 |
|---|---|---|
| 平台熟练度 | 网页「[依据](https://hanwei918.github.io/afterevent/#tab=basis)」页：高德用在 12 处，每次查询的时刻、用时和结果 | [src/amap](../src/amap) 各接口的实现，和 [17 个工具的 MCP Server](../skill/after-event/SKILL.md) |
| 分析深度 | [方法与核对](method.md)：两套程序互相重算，48 组假设 | [src/engine](../src/engine) |
| 场景创新 | [全城散场时刻图](https://hanwei918.github.io/afterevent/#page=city)：425 个地铁站旁边，各自最晚几点散 | [和同类做法的差别](proposal.md#和同类做法的差别) |
| 业务价值 | [一页协调会单](https://hanwei918.github.io/afterevent/#end=21:50&was=22:00&bus=20&tab=sheet)，能直接打印带去开会 | [商业价值](proposal.md#商业价值) |
| 表达质量 | 打开网页，点「播放这一夜」 | |

## 三分钟走一遍

1. 打开[鸟巢这一场](https://hanwei918.github.io/afterevent/)，看左上角一句话的结论，红点是赶不上的人住在哪。
2. 点「返场再唱一首」，看多唱一首的代价。
3. 点「看站口」，看站外的队伍怎么排起来。
4. 打开「[怎么办](https://hanwei918.github.io/afterevent/#tab=how)」，比一比早散、派车和请地铁晚收。
5. 点「排协调会单」，拿到能带走的那一页。

## 边界

- 人数是仿真估算。没有当晚真实的进站记录可以核对，网页和文档里都写明了。
- 高德的数据只在使用时现查，不存储，不随仓库分发。仓库里没有任何 Key。
- 千舆客流画像只在本届大赛作品内使用和展示。
