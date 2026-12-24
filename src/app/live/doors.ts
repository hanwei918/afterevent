/** 请高德找到的真站口：每个站离场馆检票口走得最近的口，和第二近的口。
 *  只在接上高德以后才有，只留在内存里；名字可以写在单子上，坐标不写。没有公告时，当晚开哪几个要请地铁定 */
import { signal } from '@preact/signals'

export interface Door {
  /** 走得最近的口，照高德的写法去掉站名，例如「D 东南口」 */
  main: string
  /** 第二近的口，分流用 */
  next?: string
}
/** 哪个场馆的，每个站（不带「站」字）是哪个口；几点查的。没接高德、没查到是 null */
export const doors = signal<{ venue: string; at: number; of: Record<string, Door> } | null>(null)
