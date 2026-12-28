import { useCallback, useEffect, useState } from 'react'
import type { QuickComment } from '#shared/quick-comments'
import {
  verifyTerminalCommentDelivery,
  type TerminalCommentDelivery
} from './terminal-quick-comment-delivery'

type Receipt = {
  delivery: TerminalCommentDelivery
  submitted: boolean
  items: readonly QuickComment[]
  reset: () => void
  acknowledge: () => void
}

const byScope = new Map<string, readonly Receipt[]>()

export function useTerminalCommentReceipts(
  scope: string,
  comments: readonly QuickComment[],
  updatedAt: number,
  onAcknowledged: () => void
) {
  const [receipts, setReceipts] = useState<readonly Receipt[]>(() => byScope.get(scope) ?? [])
  const update = useCallback(
    (next: readonly Receipt[]) => {
      if (next.length) {
        byScope.set(scope, next)
      } else {
        byScope.delete(scope)
      }
      setReceipts(next)
    },
    [scope]
  )

  useEffect(() => {
    const current = byScope.get(scope)
    if (!current) {
      return
    }
    const retained = current.filter((receipt) =>
      receipt.items.some((item) => comments.includes(item))
    )
    if (retained.length !== current.length) {
      update(retained)
    }
  }, [comments, scope, update])

  const check = useCallback(async () => {
    const current = byScope.get(scope)
    if (!current?.length) {
      return
    }
    const delivered = await verifyTerminalCommentDelivery(
      current.map((receipt) => receipt.delivery)
    )
    const receipt = current.find((item) => item.delivery === delivered)
    const latest = byScope.get(scope)
    if (receipt && latest?.includes(receipt)) {
      update(latest.filter((item) => item !== receipt))
      receipt.acknowledge()
      onAcknowledged()
    }
  }, [scope, onAcknowledged, update])

  useEffect(() => {
    if (!receipts.length) {
      return
    }
    const timer = window.setTimeout(() => void check().catch(() => {}), 600)
    return () => window.clearTimeout(timer)
  }, [receipts, updatedAt, check])

  const pending = new Set(receipts.flatMap((receipt) => receipt.items))
  const fresh = comments.filter((item) => !pending.has(item))
  return {
    fresh,
    pending,
    submitted: receipts.at(-1)?.submitted === true,
    check,
    reset: () => {
      for (const receipt of receipts) {
        receipt.reset()
      }
      update([])
    },
    track: (receipt: Receipt) => update([...(byScope.get(scope) ?? []), receipt])
  }
}
