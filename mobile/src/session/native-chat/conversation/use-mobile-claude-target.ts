import { useEffect, useMemo, useRef, useState } from 'react'
import { delayUnlessAborted } from '#shared/concurrency/abort-aware-delay'
import { AppState } from 'react-native'
import {
  claudeChatSnapshot,
  type ClaudeChatSnapshot
} from '#shared/agent-hook-listener/providers/claude/view/claude-chat-target'
import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../transport/rpc/rpc-operation-result-reader'
import type { MobileNativeChatSession } from './use-mobile-native-chat-session'

const readClaudeChat = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'terminal.claudeChat',
    method: 'terminal.claudeChat',
    acceptance: 'success-result-or-skip',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('claude-chat', claudeChatSnapshot)
  })
)

type Selection = { scope: string; agentId: string | null }
type Page = ClaudeChatSnapshot & { selection: Selection; client: RpcClient; failed: boolean }
type Rows = NonNullable<Page['history']>

function joinHistory(older: Rows, newer: Rows) {
  const start = older.length - newer.length
  if (
    start >= 0 &&
    newer.every((row, i) => {
      const saved = older[start + i]
      return (
        saved.id === row.id &&
        saved.text === row.text &&
        saved.role === row.role &&
        saved.timestamp === row.timestamp
      )
    })
  ) {
    return older
  }
  const merged = new Map(older.map((row) => [row.id, row]))
  for (const row of newer) {
    merged.set(row.id, row)
  }
  return [...merged.values()]
}

export function useMobileClaudeTarget(
  client: RpcClient | null,
  scope: string,
  terminal: string | null,
  sessionId: string | null,
  connected: boolean
) {
  const [selection, setSelection] = useState<Selection>({ scope, agentId: null })
  const [latest, setLatest] = useState<Page | null>(null)
  const switchRequest = useRef<{
    selection: Selection
    observation: string
    client: RpcClient
  } | null>(null)
  const earlier = useRef<((before: number) => void) | null>(null)
  if (selection.scope !== scope) {
    setSelection({ scope, agentId: null })
  }
  const agentId = selection.scope === scope ? selection.agentId : null
  const page =
    latest?.selection === selection && latest.client === client && selection.scope === scope
      ? latest
      : null
  useEffect(() => {
    if (!client || !terminal || !sessionId || !connected || selection.scope !== scope) {
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    let busy = false
    const refresh = async (before?: number) => {
      if (busy || signal.aborted || AppState.currentState === 'background') {
        return
      }
      busy = true
      const request = switchRequest.current
      switchRequest.current = null
      const switchFrom =
        request?.selection === selection && request.client === client
          ? request.observation
          : undefined
      try {
        const result = readClaudeChat.interpret(
          await readClaudeChat.request(
            client,
            {
              terminal,
              sessionId,
              agentId,
              ...(switchFrom ? { switchFrom } : {}),
              ...(before ? { before } : {})
            },
            { timeoutMs: 8000, failWhenDisconnected: true, signal }
          )
        )
        if (signal.aborted) {
          return
        }
        const data = result.accepted ? result.value : null
        setLatest((old) => {
          const previous = old?.selection === selection && old.client === client ? old : null
          const next: Page = {
            selection,
            client,
            target: data?.target ?? null,
            agents: data?.agents ?? previous?.agents ?? [],
            history: data?.history ?? null,
            before: data?.before ?? null,
            failed: !data
          }
          if (!previous?.history) {
            return next
          }
          if (!next.history) {
            return { ...next, history: previous.history, before: previous.before, failed: true }
          }
          if (before) {
            return { ...next, history: joinHistory(next.history, previous.history) }
          }
          const first = next.history[0]?.id
          if (
            (!first && next.before) ||
            (first && previous.history.some((row) => row.id === first))
          ) {
            const history = joinHistory(previous.history, next.history)
            return { ...next, history, before: previous.before }
          }
          return next
        })
      } catch {
        if (!signal.aborted) {
          setLatest((old) => ({
            selection,
            client,
            agents: [],
            history: null,
            before: null,
            ...(old?.selection === selection && old.client === client ? old : {}),
            target: null,
            failed: true
          }))
        }
      } finally {
        busy = false
      }
    }
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refresh()
      }
    })
    const poll = async () => {
      while (!signal.aborted) {
        await refresh()
        await delayUnlessAborted(3500, signal)
      }
    }
    void poll()
    earlier.current = refresh
    return () => {
      controller.abort()
      subscription.remove()
      earlier.current = null
    }
  }, [client, terminal, sessionId, connected, selection, agentId, scope])
  const rows = page?.history
  const messages = useMemo<MobileNativeChatSession['messages']>(
    () =>
      (rows ?? []).map(({ id, role, text, timestamp }) => ({
        id,
        role,
        timestamp,
        blocks: [{ type: 'text', text }],
        source: 'transcript'
      })),
    [rows]
  )
  if (!sessionId) {
    return null
  }
  const current = connected && page?.target?.sessionId === sessionId ? page.target : null
  const finished = page?.agents.some((agent) => agent.id === agentId && agent.finished) ?? false
  const session: MobileNativeChatSession = {
    messages,
    status: !page ? 'loading' : page.history ? 'ready' : 'error',
    transcriptLoading: !page,
    hasMore: Boolean(page?.before),
    loadEarlier: () => {
      if (page?.before) {
        earlier.current?.(page.before)
      }
    }
  }
  return {
    session,
    terminal,
    agentId,
    current,
    finished,
    agents: page?.agents ?? [],
    loading: !page && connected,
    target:
      !finished && current?.agentId === agentId && (!agentId || (page?.history && !page.failed))
        ? current
        : null,
    select: (id: string | null) => {
      const next = { scope, agentId: id }
      switchRequest.current =
        client &&
        current &&
        current.agentId !== id &&
        !page?.agents.some((agent) => agent.id === id && agent.finished)
          ? { selection: next, client, observation: current.observation }
          : null
      setSelection(next)
    }
  }
}
