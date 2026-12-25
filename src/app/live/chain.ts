/** 千舆数到的人，怎么变成多派的车和司机手里的地图。每一步都真跑过，写明哪天、用的什么。
 *  网页「依据」页和方案文档共用；鸟巢周末 6 万人、提前 10 分钟散，目标是把赶不上的压到约 1,200 人 */
import { CARS_FIRST } from '../analysis/cars.ts'
import { TUNED } from '../analysis/proof.ts'

export const CHAIN: { who: string; tool: string; say: string; day: string }[] = [
  {
    who: '高德千舆',
    tool: '圈四个站口问到访',
    say: TUNED.rows.map((x) => `${x.station} ${x.seen}%`).join('，'),
    day: '12 月 24 日查，是 11 月 7 日那场',
  },
  {
    who: '我们的 MCP',
    tool: 'calibrate_gates',
    say: '奥体中心每分钟只放得进约 105 人，一般车站约 170 人；定标后差最多 2 个百分点',
    day: '12 月 25 日问',
  },
  {
    who: '我们的 MCP',
    tool: 'recommend',
    say: `同样要压到 ${CARS_FIRST.target.toLocaleString('zh-CN')} 人以内，从 ${CARS_FIRST.buses} 辆车改成 ${CARS_FIRST.need!.buses} 辆；真只派 ${CARS_FIRST.buses} 辆，会多剩约 ${CARS_FIRST.real - CARS_FIRST.need!.left} 人`,
    day: '默认假设下算的',
  },
  {
    who: '高德官方 MCP',
    tool: '专属地图',
    say: '接驳线做成一张地图，车队用手机上的高德打开',
    day: '12 月 25 日 05:38 跑通，20 辆车、4 条线',
  },
]
