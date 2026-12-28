import { useMemo, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import {
  committedTransaction,
  indexedDbConnection,
  settledRequest
} from '@/app-shell/storage/indexeddb-connection'
import { createNonSecureContextUuid } from '#shared/identifiers/non-secure-context-uuid'
import { quickComments, type CommentLocation, type QuickComment } from '#shared/quick-comments'

export type SavedComment = {
  scope: string
  item: QuickComment
  time: number
  pinned: boolean
  state: 'draft' | 'sent' | 'bookmark' | 'unconfirmed'
}

const entries = new Map<string, SavedComment>()
const listeners = new Set<() => void>()
const empty: readonly SavedComment[] = []
const snapshots = new Map<string, readonly SavedComment[]>()
let persist: ((id: string, entry?: SavedComment) => void) | undefined

function notify(scope?: string): void {
  if (scope) {
    snapshots.delete(scope)
  } else {
    snapshots.clear()
  }
  for (const listener of listeners) {
    listener()
  }
}

function update(id: string, entry?: SavedComment): void {
  const scope = entry?.scope ?? entries.get(id)?.scope
  if (entry) {
    entries.set(id, entry)
  } else {
    entries.delete(id)
  }
  persist?.(id, entry)
  notify(scope)
}

export function forgetComment(entry: SavedComment): void {
  if (quickComments.list(entry.scope).some((item) => item.id === entry.item.id)) {
    quickComments.remove(entry.scope, entry.item.id)
  } else {
    update(entry.item.id)
  }
}

export function toggleBookmark(id: string): void {
  const entry = entries.get(id)
  if (entry) {
    update(id, { ...entry, pinned: !entry.pinned })
  }
}

export function bookmarkQuote(scope: string, quote: string, location?: CommentLocation): void {
  const item = { id: createNonSecureContextUuid(), quote, body: '', revision: 0, location }
  update(item.id, { item, scope, time: Date.now(), state: 'bookmark', pinned: true })
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function workspace(scope: string): string | null {
  try {
    const [worktree, host] = JSON.parse(scope.slice(scope.indexOf(':') + 1))
    return worktree ? JSON.stringify([worktree, host]) : null
  } catch {
    return null
  }
}

function sessionRecords(scope: string): readonly SavedComment[] {
  const cached = snapshots.get(scope)
  if (cached) {
    return cached
  }
  const records = Array.from(entries.values()).filter((entry) => entry.scope === scope)
  if (!records.length) {
    return empty
  }
  snapshots.set(scope, records)
  return records
}

export function useHasCommentHistory(scope: string): boolean {
  return useSyncExternalStore(subscribe, () =>
    sessionRecords(scope).some((entry) => entry.state !== 'draft')
  )
}

export function useCommentLibrary(scope: string) {
  const records = useSyncExternalStore(subscribe, () => sessionRecords(scope))
  const drafts = useSyncExternalStore(quickComments.subscribe, () => quickComments.list(scope))
  return useMemo(() => {
    const active = new Set(drafts.map((item) => item.id))
    const history = records
      .filter((entry) => entry.state !== 'draft' && !active.has(entry.item.id))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.time - a.time)
    const pinned = new Set(records.filter((entry) => entry.pinned).map((entry) => entry.item.id))
    return { history, pinned }
  }, [records, drafts])
}

function restore(id: string, entry: SavedComment | undefined): void {
  const previous = entries.get(id)
  if (entry) {
    if (
      typeof entry.scope !== 'string' ||
      entry.item?.id !== id ||
      typeof entry.item.quote !== 'string' ||
      typeof entry.item.body !== 'string' ||
      !Number.isFinite(entry.time)
    ) {
      return
    }
    entries.set(id, entry)
  } else {
    entries.delete(id)
  }
  const scope = entry?.scope ?? previous?.scope
  if (!scope) {
    return
  }
  const current = quickComments.list(scope).find((item) => item.id === id)
  const draft = entry?.state === 'draft' && !scope.startsWith('selection:') ? entry.item : undefined
  if (current && draft && current.revision === draft.revision && current.body === draft.body) {
    return
  }
  quickComments.restore(scope, id, draft)
}

export function startCommentLibrary(): void {
  if (persist) {
    return
  }
  const store = 'comments'
  const name = 'orca-quick-comments'
  const db = indexedDbConnection(indexedDB, name, 1, (database) =>
    database.createObjectStore(store)
  )
  const channel = new BroadcastChannel(name)
  const writing = new Set<string>()
  let errorShown = false
  const failed = (): void => {
    if (!errorShown) {
      toast.error(
        translate('quickComments.storageError', 'Could not save comments on this device.')
      )
    }
    errorShown = true
  }
  const load = async (id?: string): Promise<void> => {
    const table = (await db()).transaction(store, 'readonly').objectStore(store)
    if (id) {
      const row = await settledRequest(table.get(id))
      if (!writing.has(id)) {
        restore(id, row)
      }
    } else {
      const rows: SavedComment[] = await settledRequest(table.getAll())
      for (const row of rows.sort((a, b) => a.time - b.time)) {
        const key = row?.item?.id
        if (typeof key === 'string' && !entries.has(key) && !writing.has(key)) {
          restore(key, row)
        }
      }
    }
    notify()
  }
  channel.onmessage = ({ data }) => {
    if (typeof data === 'string') {
      void load(data).catch(failed)
    }
  }
  void load().catch(failed)
  const write = async (id: string, entry?: SavedComment): Promise<void> => {
    const transaction = (await db()).transaction(store, 'readwrite')
    const done = committedTransaction(transaction)
    const table = transaction.objectStore(store)
    if (entry) {
      table.put(entry, id)
    } else {
      table.delete(id)
    }
    transaction.commit?.()
    await done
    channel.postMessage(id)
  }
  persist = (id, entry) => {
    writing.add(id)
    void write(id, entry)
      .catch(failed)
      .finally(() => {
        if (entries.get(id) === entry) {
          writing.delete(id)
        }
      })
  }
  quickComments.observeChanges((scope, item, state) => {
    if (!workspace(scope) && !scope.startsWith('chat:')) {
      return
    }
    const previous = entries.get(item.id)
    if (state === 'removed') {
      update(item.id)
      return
    }
    // A shell selection has no verified delivery target. Keep it out of the send queue on restore.
    if (scope.startsWith('selection:')) {
      state = 'unconfirmed'
    }
    update(item.id, {
      scope,
      item,
      state,
      time: state === 'sent' ? Date.now() : (previous?.time ?? Date.now()),
      pinned: previous?.pinned ?? false
    })
  })
}
