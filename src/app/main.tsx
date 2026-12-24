import './old.ts'
import { render } from 'preact'
import './styles.css'
import './mobile.css'
import './map.css'
import './timeline.css'
import weekday from '../../data/packs/network-weekday.json'
import weekend from '../../data/packs/network-weekend.json'
import basemap from '../../data/app/backdrop.json'
import tracks from '../../data/geo/tracks.json'
import venues from '../../data/app/venues.json'
import places from '../../data/app/places.json'
import people from '../../data/app/people.json'
import { App } from './ui/App.tsx'
import './head.css'
import './city.css'
import { boot } from './store.ts'
import { followHash } from './address.ts'
import { fromHash } from './link.ts'
import { acceptPass, startLive } from './live.ts'
import { readHome } from './home.ts'
import type { Packs } from './scenario.ts'
import './ui/who.css'
// 这一份排在最后：只管保障单和依据两页，不动前面的规则
import './ui/doc.css'
import './ui/basis.css'
import './songs.css'
import './finale.css'
import './ui/poi.css'
import './ui/talk.css'
import './ui/after.css'
import './tour.ts'
import { startOpening } from './opening.ts'

const packs = {
  networks: { weekday, weekend },
  venues,
  places: places.list,
  population: people.population,
  hotels: people.hotels,
  district: people.district,
} as unknown as Packs
// 先取走评委专用链接里的 Key，再读网址里的场次；网页开着时又贴来一条，也一样
acceptPass()
addEventListener('hashchange', acceptPass)
startOpening(location.hash)
void boot(packs, fromHash(location.hash, packs))
followHash(packs)
readHome(location.hash)
addEventListener('hashchange', () => readHome(location.hash))
startLive()
render(<App data={{ basemap: basemap as any, tracks: (tracks as any).seg }} />, document.getElementById('app')!)
