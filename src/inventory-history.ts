import type { StockInfo } from '../shared/stock'
import { latestFirst } from '../shared/dates'
import { fmt } from './format'
import type { Disposal } from '../shared/model'

export function movementHistory(list: StockInfo[], disposals: Disposal[]) {
  const notes = new Map(disposals.map((item) => [item.id, item.note]))
  return list
    .flatMap((s) => {
      const batches = new Map(s.balances.map((batch) => [batch.lot.id, batch]))
      return [
        ...s.balances.map((b) => ({
          id: b.lot.id,
          date: b.lot.date,
          name: s.drug.name,
          item: s.drug,
          action: 'Поступление',
          value: '+' + fmt(b.initial.toNumber()),
          desc: b.lot.note,
          batch: b,
          disposalId: '',
        })),
        ...s.debits.map((u, i) => ({
          id: u.lotId + '-' + i,
          date: u.date,
          name: s.drug.name,
          item: s.drug,
          action: u.entryId ? 'Приём' : 'Списание',
          value: '−' + fmt(u.amount + u.waste),
          desc: u.entryId
            ? u.waste
              ? `Включая ${fmt(u.waste)} ${s.drug.unit} остатка ампулы`
              : 'По записи в календаре'
            : (notes.get(u.disposalId ?? '') ?? ''),
          batch: batches.get(u.lotId)!,
          disposalId: u.disposalId ?? '',
        })),
      ]
    })
    .sort(latestFirst)
}
