/** 和已有做法差在哪：每一段都有人做过，强在哪照实写。原页 2026-12-24 都打开核过 */
import { Fold } from './Fold.tsx'
import '../styles/ahead.css'

interface Other {
  id: string
  name: string
  /** 它做什么，一句 */ short: string
  /** 我们管的是哪一段，一句 */ ours: string
  does: string
  good: string
  more: string
  src: [string, string]
}
export const OTHERS: Other[] = [
  {
    id: 'amap',
    name: '高德打车「散场疏导」',
    short: '散场以后，帮观众更快打到车',
    ours: '我们管开演以前：几点散，哪几个片区要备车。',
    does: '用交通大数据挑出疏导上车点，引导散场的观众走过去打车。2023 年 11 月报道时，已经用在 21 个城市的 41 个场馆。',
    good: '真的在这么多场馆用过，能直接带着每个观众走。我们还没有在真的散场里用过。',
    more: '帮主办方在开演以前定几点散、哪几个片区要备车。两件事接得上：我们算出来的片区和人数，正好给它当备车单。',
    src: ['新华网，2023-11-24', 'https://www.news.cn/tech/20231124/9bb985d594c24d96af03a35d25ad8da5/c.html'],
  },
  {
    id: 'mtr',
    name: '港铁和香港科技大学，启德站客流模型',
    short: '散场以前，先算列车能不能把人疏导走',
    ours: '我们管末班车开走以后：谁赶不上，延哪条线，车往哪开。',
    does: '活动以前先模拟散场的人怎么坐车，看列车能不能在短时间里把人疏导走，帮港铁调班次、管车站里的人潮。',
    good: '它有真实客流，港铁说预测准确率有 90%。我们没有各站真实的进站量，这一点不如它。',
    more: '报道里没有提到末班车以后的人。我们算的是末班车开走以后还剩多少人、要去哪，请哪条线延时、派几辆车能少多少。',
    src: ['unwire.hk，2025-08-02', 'https://unwire.hk/2025/08/02/kai_tak_ai_traffic_model/ai/'],
  },
  {
    id: 'paper',
    name: '末班车和接驳公交一起优化的论文',
    short: '给整张地铁网，排每天的末班',
    ours: '我们只管一场活动，方法比它简单。',
    does: '把各条线的末班时刻和接驳公交放进一个数学模型里一起排，让接得上的换乘最多，改坐公交的人等得最短。案例是维也纳地铁。',
    good: '整张网一起排，还证明了求得到这个模型里最好的那一种。我们是一样一样试出来的，不保证找到最好的。',
    more: '一场活动散场，上万人同时走出来，要先排队进站，再赶末班。我们把这一段算出来，给主办方一张能照着做的单子。论文摘要没有提到大型活动。',
    src: [
      'Kang 等，Omega 第 84 卷',
      'https://publications.ait.ac.at/en/publications/last-train-timetabling-optimization-and-bus-bridging-service-mana/',
    ],
  },
]

export function Others() {
  return (
    <Fold title="和已有做法差在哪" say="散场和末班车都早就有人在做，这里写清各管哪一段。">
      <p>粗字是他们做的，灰字是我们管的那一段。</p>
      <div class="ah-list">
        {OTHERS.map((x) => (
          <details key={x.id} class="bs-item">
            <summary>
              <b>
                {x.name}
                <br />
                {x.short}
              </b>
              <span>{x.ours}</span>
            </summary>
            <dl class="src">
              <div>
                <dt>它做什么</dt>
                <dd>{x.does}</dd>
              </div>
              <div>
                <dt>强在哪</dt>
                <dd>{x.good}</dd>
              </div>
              <div>
                <dt>我们管哪一段</dt>
                <dd>{x.more}</dd>
              </div>
            </dl>
            <p class="bs-src">
              <a href={x.src[1]} target="_blank" rel="noreferrer">
                {x.src[0]}
              </a>
            </p>
          </details>
        ))}
      </div>
    </Fold>
  )
}
