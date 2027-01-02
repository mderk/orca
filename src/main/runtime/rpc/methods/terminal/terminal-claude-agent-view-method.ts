import type { z } from 'zod'
import type { RpcContext } from '../../core'
import type { ClaudeChatSnapshot } from '#shared/agent-hook-listener/providers/claude/view/claude-chat-target'
import { claudeMobileHistory } from '../../../../claude/subagents/claude-mobile-history'
import { isPersonRpcCaller } from '../../callers/rpc-caller-identity'
import {
  isTerminalInputPaused,
  TerminalInputPausedError
} from '../../../terminal/input/terminal-input-admission'
import { defineMethod, defineStreamingMethod } from '../../core'
import { bindStructuredAgentSessionStream } from '../structured-sessions/subscriptions/structured-agent-session-status-stream'
import {
  TerminalClaudeChat,
  TerminalViewClaudeAgent
} from '#shared/rpc-contract/terminal/terminal-unary-params'
import { agentHookServer } from '../../../../agent-hooks/server/agent-hook-server'
import { expandHomePrefix } from '#shared/shell/command-resolution/node-cli-command-resolution'
import { isClaudeSideloadingRefused } from '../../../../claude/configuration/claude-sideload-policy'
import { assertTerminalAgentSendable } from '../../terminal/terminal-agent-send-guard'
import {
  assertTerminalSendExactPtyBinding,
  terminalInputSourceForClient
} from './terminal-input-delivery'
import type { ClaudeAgentViewResult } from '#shared/agent-hook-listener/providers/claude/view/claude-agent-view'

export const TERMINAL_CLAUDE_AGENT_VIEW_METHODS = [
  defineStreamingMethod({
    name: 'terminal.subscribeClaudeAgentViews',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: null,
    handler: async (_params, ctx, emit) => {
      let dispose = () => {}
      const id = `claude-agent-views:${ctx.connectionId ?? 'local'}:${ctx.requestId ?? ''}`
      const stream = bindStructuredAgentSessionStream(ctx, id, () => dispose())
      if (stream.isClosed()) {
        return
      }
      dispose = agentHookServer.claudeAgentViews.subscribe(emit)
      if (stream.isClosed()) {
        dispose()
      }
    }
  }),
  defineMethod({
    name: 'terminal.viewClaudeAgent',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: { class: 'scoped', hostWindow: 'none' } },
    params: TerminalViewClaudeAgent,
    handler: async (params, ctx) => switchView(params, ctx)
  }),
  defineMethod({
    name: 'terminal.claudeChat',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'execution-host', teammate: 'refused' },
    params: TerminalClaudeChat,
    handler: async (params, ctx): Promise<ClaudeChatSnapshot> => {
      const empty = { target: null, agents: [], history: null, before: null }
      if (!isPersonRpcCaller(ctx)) {
        return empty
      }
      const { terminal, sessionId, agentId, switchFrom, before } = params
      const { records } = ctx.runtime.parts
      const paneKey = records.getLiveTerminalPaneKey(terminal)
      const ptyId = records.resolveLiveLeafForHandle(terminal)?.ptyId
      if (!paneKey || !ptyId) {
        return empty
      }
      const row = agentHookServer
        .getStatusSnapshotForPane(paneKey)
        .find(
          (item) =>
            item.agentType === 'claude' &&
            !item.agentEnded &&
            item.providerSession?.id === sessionId
        )
      if (!row) {
        return empty
      }
      const current = () => agentHookServer.claudeAgentViews.chatTarget(paneKey, sessionId)
      const live = new Map((row.subagents ?? []).map((agent) => [agent.id, agent]))
      const parent = row.providerSession?.transcriptPath
      const page =
        parent && !row.connectionId
          ? await claudeMobileHistory(parent, sessionId, agentId, before).catch(() => null)
          : null
      if (
        ctx.signal?.aborted ||
        records.getLiveTerminalPaneKey(terminal) !== paneKey ||
        records.resolveLiveLeafForHandle(terminal)?.ptyId !== ptyId
      ) {
        return empty
      }
      const target = current()
      const ids = new Set([
        ...(target?.agentId ? [target.agentId] : []),
        ...live.keys(),
        ...(page?.ids ?? [])
      ])
      const finished = (id: string) => !live.has(id) && page?.info.get(id)?.finished === true
      if (
        switchFrom &&
        target?.observation === switchFrom &&
        (!agentId || (page?.history && ids.has(agentId) && !finished(agentId)))
      ) {
        await switchView(
          {
            terminal,
            sessionId,
            agentId: agentId ?? undefined,
            client: { id: ctx.pairedDeviceId ?? 'mobile', type: 'mobile' }
          },
          ctx,
          switchFrom
        )
      }
      return {
        target: current(),
        agents: [...ids]
          .filter((id) => /^[\w-]{1,64}$/.test(id))
          .slice(0, 64)
          .map((id) => {
            const child = live.get(id)
            const name = child?.description || page?.info.get(id)?.name || child?.agentType || id
            return {
              id,
              name: name.slice(0, 120),
              state:
                child?.state === 'working' || child?.state === 'idle' ? child.state : undefined,
              ...(finished(id) ? { finished: true as const } : {})
            }
          }),
        history: page?.history ?? null,
        before: page?.before ?? null
      }
    }
  })
]

async function switchView(
  params: Omit<z.infer<typeof TerminalViewClaudeAgent>, 'client'> & {
    client: { id: string; type: 'mobile' | 'desktop' }
  },
  { runtime, signal }: RpcContext,
  expected?: string
): Promise<{ view: ClaudeAgentViewResult }> {
  const inputSource = terminalInputSourceForClient(params.client)
  const leaf = runtime.parts.records.resolveLiveLeafForHandle(params.terminal)
  const ptyId = leaf?.ptyId
  const paneKey = runtime.parts.records.getLiveTerminalPaneKey(params.terminal)
  if (!ptyId || !paneKey || isTerminalInputPaused(runtime.parts.views, ptyId, inputSource)) {
    return { view: { status: 'unavailable' } }
  }
  if (
    expected &&
    agentHookServer.claudeAgentViews.chatTarget(paneKey, params.sessionId)?.observation !== expected
  ) {
    return { view: { status: 'unavailable' } }
  }
  const rows = agentHookServer.getStatusSnapshotForPane(paneKey)
  const matchedRow = rows.find(
    (row) => row.agentType === 'claude' && row.providerSession?.id === params.sessionId
  )
  if (!matchedRow) {
    return { view: { status: 'unsupported' } }
  }
  const assertWritable = () => {
    assertTerminalSendExactPtyBinding(runtime, params.terminal, ptyId)
  }
  try {
    const view = await agentHookServer.claudeAgentViews.view({
      paneKey,
      sessionId: params.sessionId,
      agentId: params.agentId,
      signal,
      expectedObservation: expected,
      trigger: async (input, isCurrent) => {
        const assertCurrent = () => {
          assertWritable()
          if (
            !isCurrent() ||
            !agentHookServer
              .getStatusSnapshotForPane(paneKey)
              .some(
                (row) => row.agentType === 'claude' && row.providerSession?.id === params.sessionId
              )
          ) {
            throw new Error('terminal_guard_not_writable')
          }
        }
        await assertTerminalAgentSendable({
          runtime,
          handle: params.terminal,
          assertWritable: assertCurrent
        })
        if (!(await agentHookServer.agentAcceptsInput(paneKey))) {
          throw new Error('terminal_guard_not_writable')
        }
        const status = await runtime.parts.agents.getTerminalAgentStatus(params.terminal)
        if (status.status === 'permission') {
          throw new Error('terminal_guard_permission')
        }
        const result = await runtime.parts.input.sendTerminal(
          params.terminal,
          { text: input },
          {
            inputKind: 'driving',
            inputSource,
            signal,
            beforeWrite: async () => {
              await assertTerminalAgentSendable({
                runtime,
                handle: params.terminal,
                assertWritable: assertCurrent
              })
            }
          }
        )
        return result.accepted
      }
    })
    if (view.status === 'unsupported' && matchedRow.connectionId == null) {
      const configDir = expandHomePrefix(
        runtime.parts.host.requireStore().getSettings().agentDefaultEnv?.claude
          ?.CLAUDE_CONFIG_DIR ?? ''
      )
      if (await isClaudeSideloadingRefused({ configDir })) {
        return { view: { status: 'unsupported', reason: 'policy-blocked' } }
      }
    }
    return { view }
  } catch (error) {
    if (error instanceof Error && error.message === 'terminal_guard_permission') {
      return { view: { status: 'permission' } }
    }
    if (
      error instanceof TerminalInputPausedError ||
      (error instanceof Error &&
        ['terminal_guard_not_writable', 'terminal_guard_no_agent'].includes(error.message))
    ) {
      return { view: { status: 'unavailable' } }
    }
    throw error
  }
}
