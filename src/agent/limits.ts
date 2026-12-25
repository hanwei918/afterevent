/** 主办方带着难处来问：「只批了 5 万块，又不想提前散场，怎么排」。认出哪几招用不了，用剩下的去配 */
import { busFee } from '../app/state/scenario.ts'
import { cnNumber, N, type Call } from './local.ts'
import { rest } from './sayings.ts'
import type { Ctx } from './tools.ts'

/** 不能早散、不能删返场 */
export const STAY_LATE =
    /(?:不能|不许|没法|没办法|不可以|不让|不准|不肯|不想|不愿意?|不同意|不答应|别|不)(?:再)?(?:提前|提早|早)(?:点|一点)?[^，。]{0,2}(?:散|结束|收)|(?:提前|提早|早)(?:点)?(?:散场?|结束)[^，。]{0,4}(?:不行|没戏|不可能|不同意|不肯|谈不拢)|(?:不肯|不能|不让|不准|不许|不同意|不愿意?|没法|不想)[^，。]{0,3}(?:删|砍|减|取消|去掉|不唱)[^，。]{0,3}(?:返场|安可|加演|节目|歌)|(?:返场|安可)[^，。]{0,4}(?:不能|不肯|不让|不许|不准|没法|不)(?:删|砍|减|取消|动|少)|散场(?:时间|时刻)?[^，。]{0,2}(?:不能|不许|没法|不可以|动不了)(?:再)?(?:动|改|变|提前)?/,
  /** 没钱包车 */
  NO_CARS =
    /(?:没有?|没得|拿不出|批不下来?)[^，。]{0,3}(?:预算|经费|钱)[^，。]{0,4}(?:包|租|派|请|叫|找|雇)[^，。]{0,3}(?:车|大巴|接驳)|(?:包|租|派|接驳)[^，。]{0,3}车?的?(?:预算|经费|钱)[^，。]{0,3}(?:没有|没批|批不下来|不批)|(?:包|租|派)不(?:起|了)(?:接驳)?(?:车|大巴)/,
  NO_METRO =
    /地铁[^，。]{0,4}(?:不|没法|不能|没)(?:肯|让|能|会|给|同意|答应|批准?)*(?:配合|延|动)|(?:不能|不许|不准|没法|不让|不肯)(?:再)?(?:延长|延时|延|动)(?:地铁|末班)/,
  WET = /(?:下|有)(?:大|暴|小|中|阵)*[雨雪]|[雨雪]天/,
  /** 是在要办法，不是在问自己怎么回家 */
  ASKS =
    /怎么(?!去|回|走|坐|换乘)|咋|如何|办法|方案|还能|还有(?:什么|啥|哪)|能(?:做|干)(?:什么|啥|点)|划算|安排|给[^，。]{0,3}(?:一套|出)|配|能少|能不能/,
  SELF = /(?:^|[，。])(?:我|俺|咱)(?!们)[^，。]{0,4}(?:住|家|去|回|要去|赶)|几点走|来得及|几点(?:前)?(?:得|要|出)/
/** 「只批了 5 万块」「领导给了三万」「手上就 4 万块钱」 */
const PURSE = () =>
  new RegExp(
    `(?:批|拨|给|凑|剩|手上|手里|手头|只有|就|只|花|拿|预算|经费)[^，。\\d一二两三四五六七八九十人辆]{0,5}(${N.slice(1, -1)})(?:多)?(?:元|块钱?|人民币|(?=[，。]|$))(?!人|辆)`,
  )

export function limits(c: Ctx, said: string): Call[] | null {
  // 「能不能往后挪」是在问，不是说不能
  const q = said.replace(/能不能|可不可以|肯不肯|让不让/g, '能否')
  if (!ASKS.test(q) || SELF.test(q)) return null
  const ks = q.split(/[，。]/).filter(Boolean),
    late = STAY_LATE.test(q),
    broke = NO_CARS.test(q),
    metro = NO_METRO.test(q),
    wet = WET.test(q),
    k = ks.find((x) => PURSE().test(x)),
    cash = k ? (cnNumber(PURSE().exec(k)![1]) ?? 0) : 0,
    purse = cash >= 1000 ? cash : 0
  if (
    !broke &&
    !purse &&
    !(late && (wet || metro || /返场|安可|加演|还能|还有|散场(?:时间|时刻)?[^，。]{0,2}(?:不能|没法|动)/.test(q)))
  )
    return null
  // 只说了预算、没说别的难处的旧问法，照旧把早散和派车比给他看
  if (purse && !late && !broke && !metro && /预算|经费/.test(k!)) return null
  const fee = busFee(c.event),
    n = purse ? Math.min(300, Math.floor(purse / fee)) : 0,
    money = purse >= 1e4 ? `${Number((purse / 1e4).toFixed(2))} 万元` : `${purse.toLocaleString('zh-CN')} 元`,
    given = [
      late ? '不提前散' : '',
      metro ? '地铁不延时' : '',
      broke || (purse && !n)
        ? '不包车'
        : purse
          ? `包车最多花 ${money}（按每辆约 ${fee.toLocaleString('zh-CN')} 元，${n} 辆）`
          : '',
      wet ? '下雨走得慢' : '',
    ].filter(Boolean),
    /** 说难处、要办法的话前面还带着场馆、人数的，留下来照样改设定 */
    front = (x: string) =>
      x.slice(
        0,
        Math.min(
          x.length,
          ...[PURSE(), STAY_LATE, NO_CARS, NO_METRO, WET, ASKS].map((re) => re.exec(x)?.index ?? x.length),
        ),
      )
  return [
    ...rest(c, ks.map(front)),
    ...(wet && c.event.pace > 46 ? [{ name: 'simulate_event', args: { walk_speed: 46 }, quiet: true } as Call] : []),
    {
      name: 'recommend',
      args: {
        ...(late && { allow_early: false }),
        ...(metro && { allow_metro: false }),
        ...((broke || (purse && !n)) && { allow_buses: false }),
        ...(n && !broke && { max_buses: n }),
      },
    },
    { name: 'say', args: { text: `照你说的来配：${given.join('，')}。` } },
  ]
}
