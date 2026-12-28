import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { quickComments } from '#shared/quick-comments'
import { makePaneKey } from '#shared/workspace-layout/stable-pane-id'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { useAppStore } from '@/store/index'
import {
  pasteQuickCommentsToTerminal,
  verifyTerminalCommentDelivery,
  type TerminalCommentDelivery
} from './terminal-quick-comment-delivery'

type PendingPaste = {
  delivery: TerminalCommentDelivery
  acknowledge: () => void
  updatedAt: number
}

const pendingPastes = new Map<string, PendingPaste>()
const pasteAttempts = new Set<string>()

async function runPasteAttempt(
  scope: string,
  paste: () => Promise<void>,
  onSettled: () => void
): Promise<void> {
  pasteAttempts.add(scope)
  try {
    await paste()
  } finally {
    pasteAttempts.delete(scope)
    onSettled()
  }
}

export function useTerminalQuickCommentPaste({
  pane,
  tabId,
  worktreeId,
  scope,
  sessionId,
  status,
  show,
  getPtyId,
  onAcknowledged,
  onPasted
}: {
  pane: ManagedPane
  tabId: string
  worktreeId: string
  scope: string
  sessionId: string
  status: { updatedAt: number }
  show: boolean
  getPtyId: () => string | null
  onAcknowledged: () => void
  onPasted: () => void
}) {
  const [prompt, setPrompt] = useState('')
  const [pasting, setPasting] = useState(false)
  const [pending, setPending] = useState<PendingPaste | null>(
    () => pendingPastes.get(scope) ?? null
  )
  const [pasteStatus, setPasteStatus] = useState<'pasted' | 'refused' | 'unknown' | null>(null)
  const visibleRef = useRef(show)
  useLayoutEffect(() => {
    visibleRef.current = show
    return () => {
      visibleRef.current = false
    }
  }, [show])

  const checkDelivery = useCallback(
    async (receipt: PendingPaste): Promise<void> => {
      if (
        (await verifyTerminalCommentDelivery(receipt.delivery)) &&
        pendingPastes.get(scope) === receipt
      ) {
        receipt.acknowledge()
        onAcknowledged()
        pendingPastes.delete(scope)
        setPending(null)
        setPasteStatus(null)
        setPrompt('')
      }
    },
    [onAcknowledged, scope]
  )
  useEffect(() => {
    if (!pending || status.updatedAt <= pending.updatedAt) {
      return
    }
    const timer = window.setTimeout(() => void checkDelivery(pending).catch(() => {}), 600)
    return () => window.clearTimeout(timer)
  }, [pending, status.updatedAt, checkDelivery])

  const paste = async (): Promise<void> => {
    const ptyId = getPtyId()
    if (
      !ptyId ||
      prompt.trimStart().startsWith('/') ||
      pasteAttempts.has(scope) ||
      pendingPastes.has(scope)
    ) {
      return
    }
    const prepared = quickComments.prepare(scope, prompt)
    if (!prepared.text.trim()) {
      return
    }
    const paneKey = makePaneKey(tabId, pane.leafId)
    setPasting(true)
    setPasteStatus(null)
    const getCurrent = (): boolean => {
      const state = useAppStore.getState()
      const current = state.agentStatusByPaneKey.get(paneKey)
      return (
        visibleRef.current &&
        pane.container.isConnected &&
        getPtyId() === ptyId &&
        pane.terminal.modes.bracketedPasteMode &&
        !!current &&
        (current.orcaSessionId === sessionId || (!current.orcaSessionId && current === status)) &&
        !current.restoredUnconfirmed &&
        current.state === 'done' &&
        !state.paneForegroundAgentByPaneKey[paneKey]?.shellForeground
      )
    }
    await runPasteAttempt(
      scope,
      async () => {
        const result = await pasteQuickCommentsToTerminal(
          { worktreeId, tabId, leafId: pane.leafId, ptyId, sessionId, getCurrent },
          prepared.text,
          (delivery) => {
            const receipt = delivery
              ? { delivery, acknowledge: prepared.acknowledge, updatedAt: status.updatedAt }
              : null
            if (receipt) {
              pendingPastes.set(scope, receipt)
            } else {
              pendingPastes.delete(scope)
            }
            setPending(receipt)
          }
        )
        setPasteStatus(result)
        if (result === 'pasted' && getCurrent()) {
          onPasted()
        }
      },
      () => setPasting(false)
    )
  }

  const releasePendingPaste = (): void => {
    if (pendingPastes.get(scope) === pending) {
      pendingPastes.delete(scope)
    }
    setPending(null)
    setPasteStatus(null)
  }

  return {
    prompt,
    setPrompt,
    pasting,
    waitingForHistory: pending !== null,
    pasteStatus,
    onCheck: () => (pending ? checkDelivery(pending) : Promise.resolve()),
    onPaste: () => void paste(),
    onReset: releasePendingPaste
  }
}
