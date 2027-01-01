import { z } from 'zod'

export const claudeChildId = z.string().regex(/^[\w-]{1,64}$/)
export const claudeChatTarget = z.object({
  sessionId: z.string().min(1).max(256),
  agentId: claudeChildId.nullable(),
  observation: z.string().uuid()
})
export type ClaudeChatTarget = z.infer<typeof claudeChatTarget>

export const claudeChatSnapshot = z.object({
  target: claudeChatTarget.nullable(),
  agents: z
    .array(
      z.object({
        id: claudeChildId,
        name: z.string().max(120),
        finished: z.literal(true).optional()
      })
    )
    .max(64),
  history: z
    .array(
      z.object({
        id: z.string().max(256),
        role: z.enum(['assistant', 'user']),
        text: z.string().max(65536),
        timestamp: z.number().nullable()
      })
    )
    .max(60)
    .nullable(),
  before: z.number().int().positive().nullable()
})
export type ClaudeChatSnapshot = z.infer<typeof claudeChatSnapshot>
