import { useEffect, useEffectEvent, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Bookmark, MessageSquare } from 'lucide-react'
import { useCommentLibrary } from '@/components/quick-comments/comment-library'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { createDomTextSearchHighlights } from '@/lib/text-search/dom-text-search-highlights'
import { quickComments, type CommentLocation, type QuickComment } from '#shared/quick-comments'
import './native-chat-quick-comments.css'

export type CommentAnchor = { range: Range; originalText: string }

const highlights = createDomTextSearchHighlights({
  match: 'native-chat-comment',
  active: 'native-chat-comment-active'
})

export function liveAnchor(anchor: CommentAnchor | undefined): Range | null {
  return anchor &&
    anchor.range.startContainer.isConnected &&
    !anchor.range.collapsed &&
    anchor.originalText === anchor.range.toString()
    ? anchor.range
    : null
}

const messageSelector = '[data-native-chat-find-entry], [data-native-chat-message-id]'

function anchorElement(range: Range): Element | null {
  const start = range.startContainer
  const root = start.getRootNode()
  return root instanceof ShadowRoot
    ? root.host
    : start instanceof Element
      ? start
      : start.parentElement
}

export function commentLocation(range: Range, quote: string): CommentLocation | undefined {
  const source = anchorElement(range)?.closest(messageSelector)
  const messageId =
    source?.getAttribute('data-native-chat-find-entry') ||
    source?.getAttribute('data-native-chat-message-id')
  if (!source || !messageId) {
    return undefined
  }
  if (!source.contains(range.endContainer)) {
    return { kind: 'chat', messageId }
  }
  const prefix = document.createRange()
  prefix.selectNodeContents(source)
  prefix.setEnd(range.startContainer, range.startOffset)
  const text = range.toString()
  return {
    kind: 'chat',
    messageId,
    offset: prefix.toString().length,
    ...(text !== quote.trim() ? { text } : {})
  }
}

function restoreAnchor(root: HTMLElement, item: QuickComment): CommentAnchor | undefined {
  const at = item.location
  if (at?.kind !== 'chat') {
    return
  }
  const id = CSS.escape(at.messageId)
  const source =
    root.querySelector(`[data-native-chat-find-entry="${id}"]`) ??
    [...root.querySelectorAll(`[data-native-chat-message-id="${id}"]`)].at(-1)
  if (!source) {
    return
  }
  const text = at.text ?? item.quote
  const content = source.textContent
  if (!text || !content) {
    return
  }
  let offset = at.offset
  if (offset === undefined || !content.startsWith(text, offset)) {
    offset = content.indexOf(text)
    // An ambiguous quote is safer left in the list than attached to the wrong occurrence.
    if (offset < 0 || content.includes(text, offset + 1)) {
      return
    }
  }
  const walker = document.createTreeWalker(source, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let pos = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const end = pos + (node.textContent?.length ?? 0)
    if (pos <= offset && offset < end) {
      range.setStart(node, offset - pos)
    }
    if (end >= offset + text.length) {
      range.setEnd(node, offset + text.length - pos)
      return { range, originalText: text }
    }
    pos = end
  }
  return undefined
}

type Mark = { host: HTMLElement; top: number; id: string; shared: boolean }

export function NativeChatCommentMarks({
  scope,
  rootRef,
  anchors,
  preview,
  onEdit,
  showList
}: {
  scope: string
  rootRef: RefObject<HTMLElement | null>
  anchors: RefObject<Map<string, CommentAnchor>>
  preview?: CommentAnchor
  onEdit: (comment: QuickComment) => void
  showList: (historyId?: string) => void
}) {
  const t = useTranslate()
  const { history } = useCommentLibrary(scope)
  const [marks, setMarks] = useState<Mark[]>([])
  const open = (id: string, shared = false) => {
    const item = quickComments.list(scope).find((comment) => comment.id === id)
    if (item && !shared) {
      onEdit(item)
    } else {
      showList(item ? undefined : id)
    }
  }
  const edit = useEffectEvent(open)
  useEffect(() => {
    const root = rootRef.current
    if (!root) {
      return
    }
    const instance = {}
    const cache = anchors.current
    let frame = 0
    const schedule = () => {
      if (!frame) {
        frame = requestAnimationFrame(refresh)
      }
    }
    const resize = new ResizeObserver(schedule)
    let observed: HTMLElement | null = null
    function refresh() {
      frame = 0
      if (!root) {
        return
      }
      const transcript = root.querySelector<HTMLElement>('[data-native-chat-window]')
      if (transcript !== observed) {
        resize.disconnect()
        if (transcript) {
          resize.observe(transcript)
        }
        observed = transcript
      }
      const rows: Mark[] = []
      const ranges: Range[] = []
      const comments = [...quickComments.list(scope), ...history.map((entry) => entry.item)]
      const ids = new Set(comments.map((item) => item.id))
      for (const [id, anchor] of cache) {
        if (!ids.has(id) || !liveAnchor(anchor) || !root.contains(anchorElement(anchor.range))) {
          cache.delete(id)
        }
      }
      for (const item of comments) {
        const anchor = cache.get(item.id) ?? restoreAnchor(root, item)
        if (!anchor) {
          continue
        }
        cache.set(item.id, anchor)
        const { range } = anchor
        ranges.push(range)
        const host = anchorElement(range)?.closest<HTMLElement>(
          '[data-native-chat-window], [data-native-chat-scroll]'
        )
        if (!host || !root.contains(host)) {
          continue
        }
        const rect = [...range.getClientRects()].find((box) => box.width && box.height)
        if (!rect) {
          continue
        }
        const top = rect.top + rect.height / 2 - host.getBoundingClientRect().top + host.scrollTop
        const sameRow = rows.find(
          (row) => row.host === host && Math.abs(row.top - top) < rect.height * 0.8
        )
        if (sameRow) {
          sameRow.shared = true
        } else {
          rows.push({ host, top, id: item.id, shared: false })
        }
      }
      const selected = liveAnchor(preview)
      if (selected && root.contains(anchorElement(selected)) && !ranges.includes(selected)) {
        ranges.push(selected)
      }
      highlights.setMatches(instance, ranges)
      setMarks((previous) =>
        previous.length === rows.length &&
        previous.every(
          (row, i) =>
            row.id === rows[i].id &&
            row.top === rows[i].top &&
            row.host === rows[i].host &&
            row.shared === rows[i].shared
        )
          ? previous
          : rows
      )
    }
    function click(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button ||
        event.detail !== 1 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !window.getSelection()?.isCollapsed ||
        !(event.target instanceof Element) ||
        event.target.closest('a,button,input,textarea,[role="button"],[contenteditable]')
      ) {
        return
      }
      for (const [id, anchor] of cache) {
        const range = liveAnchor(anchor)
        if (
          range &&
          [...range.getClientRects()].some(
            (r) =>
              event.clientX >= r.left &&
              event.clientX < r.right &&
              event.clientY >= r.top &&
              event.clientY < r.bottom
          )
        ) {
          edit(id)
          return
        }
      }
    }
    const observer = new MutationObserver(schedule)
    observer.observe(root, { subtree: true, childList: true, characterData: true })
    root.addEventListener('click', click)
    const unsubscribe = quickComments.subscribe(schedule)
    refresh()
    return () => {
      unsubscribe()
      observer.disconnect()
      resize.disconnect()
      cancelAnimationFrame(frame)
      root.removeEventListener('click', click)
      // The editor and the next render still use these live ranges.
      highlights.clear(instance, [])
    }
  }, [scope, rootRef, anchors, history, preview])

  return marks.map(({ host, top, id, shared }) =>
    createPortal(
      <Button
        type="button"
        variant="chat-ghost"
        size="icon-xs"
        data-native-chat-comment-mark=""
        className={cn(
          'absolute z-10 size-4 -translate-y-1/2 rounded-sm bg-chat-unread/20 text-chat-unread hover:bg-chat-unread/30',
          host.hasAttribute('data-native-chat-scroll') ? 'left-1' : 'right-full mr-1'
        )}
        style={{ top }}
        aria-label={
          shared || history.some((entry) => entry.item.id === id)
            ? t('quickComments.title', 'Quick Comments')
            : t('quickComments.edit', 'Edit comment')
        }
        onClick={() => open(id, shared)}
      >
        {history.some((entry) => entry.item.id === id && entry.state === 'bookmark') ? (
          <Bookmark className="size-3.5" />
        ) : (
          <MessageSquare className="size-3.5" />
        )}
      </Button>,
      host,
      id
    )
  )
}
