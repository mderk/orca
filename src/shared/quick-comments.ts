export type QuickComment = Readonly<{
  id: string
  quote: string
  body: string
  revision: number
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
  let sequence = 0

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

  function add(scope: string, quote: string, body: string): QuickComment {
    const text = plainText(body)
    const source = plainText(quote)
    if (!scope.trim() || !text || !source) {
      throw new RangeError('Missing comment, quote or session')
    }
    const item = Object.freeze({ id: String(++sequence), quote: source, body: text, revision: 0 })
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
    publish(
      scope,
      items.map((item) => (item === current ? replacement : item))
    )
  }

  function remove(scope: string, id: string): void {
    const items = list(scope)
    const kept = items.filter((item) => item.id !== id)
    if (kept.length !== items.length) {
      publish(scope, kept)
    }
  }

  function clear(scope: string): void {
    if (drafts.has(scope)) {
      publish(scope, empty)
    }
  }

  function prepare(scope: string, prompt: string, pending?: ReadonlySet<QuickComment>) {
    const items = pending ? list(scope).filter((item) => !pending.has(item)) : list(scope)
    if (!items.length || prompt.trimStart().startsWith('/')) {
      return { text: prompt, acknowledge: () => {} }
    }
    const parts = items.map(formatComment)
    if (prompt.trim()) {
      parts.unshift(prompt.trimEnd())
    }
    const sent = new Set(items)
    return {
      text: parts.join('\n\n'),
      acknowledge() {
        // Immutable object identity retains edits and additions made during delivery.
        const current = list(scope)
        const remaining = current.filter((item) => !sent.has(item))
        if (remaining.length !== current.length) {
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

  return { list, subscribe, add, edit, remove, clear, prepare }
}

export const quickComments = createQuickComments()
