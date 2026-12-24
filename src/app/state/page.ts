/** 现在看的是哪一页：这一场，还是全城散场时刻图；全城图上怎么看、选中了哪几个站。这些都写进网址，见 address.ts */
import { signal } from '@preact/signals'
import type { Service } from './scenario.ts'

export const PAGES = ['show', 'mine', 'city'] as const
export type Page = (typeof PAGES)[number]
export const page = signal<Page>('show')

export interface City {
  service: Service
  /** 那一场来多少人，只有算好的几档 */
  people: number
  /** 全网末班都延 30 分钟，只有周末 1 万人算过 */
  extended: boolean
  /** 拖到几点散场，分钟；null 是看全部时刻 */
  at: number | null
  /** 选中的站，最多两个；用路网包里的站名 */
  stations: string[]
}
export const CITY: City = { service: 'weekend', people: 10000, extended: false, at: null, stations: [] }
export const city = signal<City>(CITY)
/** 算过的几档人数 */
export const SIZES = [5000, 10000, 30000, 60000]
/** 时刻能拖到的头一档、平时的最后一档、所有线路末班都延了的最后一档，5 分钟一档 */
export const EARLIEST = 19.5 * 60,
  LATEST = 22.5 * 60,
  LATEST_LATE = 23 * 60
/** 所有线路一起延，只算过周末 1 万人 */
export const canExtend = (c: Pick<City, 'service' | 'people'>): boolean => c.service === 'weekend' && c.people === 10000
