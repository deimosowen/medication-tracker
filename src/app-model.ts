import { createContext, useContext } from 'react'
import { type SyncStatus } from '../shared/contracts'
import {
  type Change,
  type Db,
  type Drug,
  type Entry,
  type Lab,
  type Lot,
  type Note,
  type Pack,
  type Visit,
} from '../shared/model'
import { type StockInfo } from '../shared/stock'
import { type Indicator } from '../shared/labs'

export type Status = SyncStatus
export type ModalState =
  | {
      type: 'entry'
      entry?: Entry
      date?: string
      drugId?: string
      action?: 'done' | 'skip'
      repeat?: boolean
      presetId?: string
      copyIds?: string[]
      pickDay?: boolean
    }
  | { type: 'stock'; drugId?: string; lot?: Lot }
  | { type: 'drug'; drug?: Drug }
  | { type: 'pack'; drugId: string; pack?: Pack }
  | { type: 'dispose'; lot: Lot }
  | { type: 'calc'; drugId: string }
  | { type: 'lab'; lab?: Lab; date?: string; indicator?: Indicator }
  | { type: 'pdf' }
  | { type: 'visit'; visit?: Visit; date?: string }
  | { type: 'note'; note?: Note; date?: string }
  | { type: 'sync' }
  | { type: 'help' }
  | { type: 'find' }
  | { type: 'confirm'; title: string; description: string; submit: string; action: () => Promise<void> }
export type Model = {
  db: Db
  day: string
  setDay: (s: string) => void
  nav: (page: string) => void
  page: string
  sub: string
  at: string
  byId: Map<string, Drug>
  stocks: StockInfo[]
  groups: Indicator[]
  status: Status | null
  open: (x: ModalState | null) => void
  close: () => void
  sync: () => Promise<void>
  cancel: () => Promise<void>
  saving: boolean
  save: (changes: Change, notification?: string, reverse?: Change) => Promise<void>
  accept: (data: Db, notification?: string) => void
  toast: (s: string) => void
  reload: () => Promise<void>
}
export const AppContext = createContext<Model | null>(null)
export function useApp() {
  const model = useContext(AppContext)
  if (!model) throw Error('AppContext.Provider is required')
  return model
}
export function useConfirm() {
  const { open } = useApp()
  return (title: string, description: string, action: () => Promise<void>, submit = 'Удалить') =>
    open({ type: 'confirm', title, description, submit, action })
}
