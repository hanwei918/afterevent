import './state/old.ts'
import { render } from 'preact'
import './styles/styles.css'
import './styles/mobile.css'
import './styles/map.css'
import './styles/timeline.css'
import weekday from '../../data/packs/network-weekday.json'
import weekend from '../../data/packs/network-weekend.json'
import basemap from '../../data/app/backdrop.json'
import tracks from '../../data/geo/tracks.json'
import venues from '../../data/app/venues.json'
import places from '../../data/app/places.json'
import people from '../../data/app/people.json'
import { App } from './ui/App.tsx'
import './styles/head.css'
import './styles/city.css'
import { boot } from './state/store.ts'
import { followHash } from './state/address.ts'
import { fromHash } from './state/link.ts'
import { acceptPass, startLive } from './live/live.ts'
import { readHome } from './state/home.ts'
import type { Packs } from './state/scenario.ts'
import './styles/who.css'
// 这一份排在最后：只管协调会单和依据两页，不动前面的规则
import './styles/doc.css'
import './styles/basis.css'
import './styles/songs.css'
import './styles/finale.css'
import './styles/poi.css'
import './styles/talk.css'
import './styles/after.css'
import './styles/dark.css'
import './state/tour.ts'
import { startOpening } from './state/opening.ts'

const packs = {
  networks: { weekday, weekend },
  venues,
  places: places.list,
  population: people.population,
  hotels: people.hotels,
  district: people.district,
} as unknown as Packs
// 先取走专用链接里的 Key，再读网址里的场次；网页开着时又贴来一条，也一样
acceptPass()
addEventListener('hashchange', acceptPass)
startOpening(location.hash)
void boot(packs, fromHash(location.hash, packs))
followHash(packs)
readHome(location.hash)
addEventListener('hashchange', () => readHome(location.hash))
startLive()
render(<App data={{ basemap: basemap as any, tracks: (tracks as any).seg }} />, document.getElementById('app')!)
