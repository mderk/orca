import { createNonSecureContextUuid } from './identifiers/non-secure-context-uuid'

export type CommentLocation =
  | { kind: 'chat'; messageId: string; offset?: number; text?: string }
  | {
      kind: 'terminal'
      buffer: 'normal' | 'alternate'
      row: number
      logicalRow: number
      offset: number
      line: string
      before: string | null
      after: string | null
    }

export type CommentChange = 'draft' | 'sent' | 'unconfirmed' | 'removed'
type Observer = (scope: string, item: QuickComment, change: CommentChange) => void

export type QuickComment = Readonly<{
  id: string
  quote: string
  body: string
  revision: number
  location?: CommentLocation
}>

const empty: readonly QuickComment[] = Object.freeze([])

function plainText(value: string): string {
  return (
    value
      .replace(/\r\n?|[\u2028\u2029]/g, '\n')
      // oxlint-disable-next-line no-control-regex -- terminal control bytes must not leave the draft.
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]+/g, ' ')
      .trim()
  )
}

function formatComment(comment: QuickComment): string {
  const quote = comment.quote
    .split('\n')
    .map((line) => (line.trim() ? `> ${line}` : '>'))
    .join('\n')
  return `${quote}\n\n${comment.body}`
}

export function createQuickComments() {
  const drafts = new Map<string, readonly QuickComment[]>()
  const listeners = new Set<() => void>()
  let observe: Observer | undefined

  function list(scope: string): readonly QuickComment[] {
    return drafts.get(scope) ?? empty
  }

  function publish(scope: string, next: readonly QuickComment[]): void {
    if (next.length) {
      drafts.set(scope, Object.freeze(next))
    } else {
      drafts.delete(scope)
    }
    for (const listener of listeners) {
      listener()
    }
  }

  function add(
    scope: string,
    quote: string,
    body: string,
    location?: CommentLocation
  ): QuickComment {
    const text = plainText(body)
    const source = plainText(quote)
    if (!scope.trim() || !text || !source) {
      throw new RangeError('Missing comment, quote or session')
    }
    const item = Object.freeze({
      id: createNonSecureContextUuid(),
      ...(location ? { location } : {}),
      quote: source,
      body: text,
      revision: 0
    })
    observe?.(scope, item, 'draft')
    publish(scope, [...list(scope), item])
    return item
  }

  function edit(scope: string, id: string, body: string): void {
    const text = plainText(body)
    const items = list(scope)
    const current = items.find((item) => item.id === id)
    if (!current || !text || current.body === text) {
      return
    }
    const replacement = Object.freeze({ ...current, body: text, revision: current.revision + 1 })
    observe?.(scope, replacement, 'draft')
    publish(
      scope,
      items.map((item) => (item === current ? replacement : item))
    )
  }

  function remove(scope: string, id: string): void {
    const items = list(scope)
    const kept = items.filter((item) => item.id !== id)
    if (kept.length !== items.length) {
      for (const item of items) {
        if (item.id === id) {
          observe?.(scope, item, 'removed')
        }
      }
      publish(scope, kept)
    }
  }

  function clear(scope: string): void {
    if (drafts.has(scope)) {
      for (const item of list(scope)) {
        observe?.(scope, item, 'removed')
      }
      publish(scope, empty)
    }
  }

  function prepare(scope: string, prompt: string, pending?: ReadonlySet<QuickComment>) {
    const items = pending ? list(scope).filter((item) => !pending.has(item)) : list(scope)
    if (!items.length || prompt.trimStart().startsWith('/')) {
      return { text: prompt, acknowledge: () => {}, pending: (_value: boolean) => {} }
    }
    const parts = items.map(formatComment)
    if (prompt.trim()) {
      parts.unshift(prompt.trimEnd())
    }
    const sent = new Set(items)
    return {
      text: parts.join('\n\n'),
      pending(value: boolean) {
        for (const item of list(scope)) {
          if (sent.has(item)) {
            observe?.(scope, item, value ? 'unconfirmed' : 'draft')
          }
        }
      },
      acknowledge() {
        // Immutable object identity retains edits and additions made during delivery.
        const current = list(scope)
        const remaining = current.filter((item) => !sent.has(item))
        if (remaining.length !== current.length) {
          for (const item of current) {
            if (sent.has(item)) {
              observe?.(scope, item, 'sent')
            }
          }
          publish(scope, remaining)
        }
      }
    }
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  function restore(scope: string, id: string, item?: QuickComment): void {
    const current = list(scope)
    const next = current.filter((entry) => entry.id !== id)
    if (item) {
      if (
        !item.id ||
        item.id !== id ||
        typeof item.quote !== 'string' ||
        typeof item.body !== 'string' ||
        !plainText(item.quote) ||
        !plainText(item.body) ||
        !Number.isSafeInteger(item.revision)
      ) {
        return
      }
      next.push(
        Object.freeze({ ...item, quote: plainText(item.quote), body: plainText(item.body) })
      )
    }
    if (item || current.length !== next.length) {
      publish(scope, next)
    }
  }

  return {
    list,
    subscribe,
    add,
    edit,
    remove,
    clear,
    prepare,
    restore,
    observeChanges(listener: Observer) {
      observe = listener
    }
  }
}

export const quickComments = createQuickComments()
