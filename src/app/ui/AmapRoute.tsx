import { stationUri } from '../../amap/uri.ts'
import { model } from '../state/store.ts'
import { placeText } from '../text/text.ts'
import type { View } from '../state/view.ts'

/** 在高德地图里看从场馆到这个片区怎么坐车。不用 Key，新窗口打开；点它不算点中这一行 */
export function AmapRoute({ v, d }: { v: View; d: number }) {
  const at = model.venue(v.scenario.venue),
    st = model.packs.networks[v.scenario.service].stations[d],
    url = stationUri({ name: at.name, lng: at.lng, lat: at.lat }, st)
  return url ? (
    <a
      class="to-amap"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`在高德地图看从${at.name}到${placeText(st.n)}的路线`}
      onClick={(e) => e.stopPropagation()}
    >
      在高德地图看路线
    </a>
  ) : null
}
