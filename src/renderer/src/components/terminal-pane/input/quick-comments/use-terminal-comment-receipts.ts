import { useCallback, useEffect, useState } from 'react'
import { delayUnlessAborted } from '#shared/concurrency/abort-aware-delay'
import type { QuickComment } from '#shared/quick-comments'
import {
  verifyTerminalCommentDelivery,
  type TerminalCommentDelivery
} from './terminal-quick-comment-delivery'

type Receipt = {
  delivery: TerminalCommentDelivery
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
    const latest = byScope.get(scope)
    const confirmed = current.filter(
      (item) => delivered.includes(item.delivery) && latest?.includes(item)
    )
    if (latest && confirmed.length) {
      update(latest.filter((item) => !confirmed.includes(item)))
      for (const receipt of confirmed) {
        receipt.acknowledge()
      }
      onAcknowledged()
    }
  }, [scope, onAcknowledged, update])

  useEffect(() => {
    if (!receipts.length) {
      return
    }
    const controller = new AbortController()
    const poll = async (): Promise<void> => {
      for (const delay of [350, 800, 1600, 3200, 6400]) {
        await delayUnlessAborted(delay, controller.signal)
        if (controller.signal.aborted) {
          return
        }
        await check().catch(() => {})
      }
    }
    void poll()
    return () => controller.abort()
  }, [receipts, updatedAt, check])

  const pending = new Set(receipts.flatMap((receipt) => receipt.items))
  const fresh = comments.filter((item) => !pending.has(item))
  return {
    fresh,
    pending,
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
