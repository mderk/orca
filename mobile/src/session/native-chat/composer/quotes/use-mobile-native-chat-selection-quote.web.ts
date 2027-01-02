import type { MobileSelectedPassage } from './use-mobile-native-chat-selection-quote'
import { useSyncExternalStore, useState, useEffect, type RefObject } from 'react'
import {
  nativeChatRangeText,
  readNativeChatQuotableSelection
} from '#shared/native-chat/input/quotes/native-chat-quote-selection'
import { clampRangeTo } from '#shared/native-chat/input/quotes/selection-edge-walker'

// Read only when the selection changes, not per render: the text depends on layout, and the tab's
// own mount can squeeze the transcript to zero height, which blanks it and unmounts the tab again.
let quote: MobileSelectedPassage | null = null
const subscribers = new Set<() => void>()

function updateQuote() {
  const next = readQuote()
  const previous = quote?.location
  const location = next?.location
  if (
    next?.text === quote?.text &&
    next?.replyId === quote?.replyId &&
    previous?.kind === 'chat' &&
    location?.kind === 'chat' &&
    previous.messageId === location.messageId &&
    previous.offset === location.offset &&
    previous.text === location.text
  ) {
    return
  }
  quote = next
  for (const notify of subscribers) {
    notify()
  }
}

function subscribe(onChange: () => void): () => void {
  if (!subscribers.size) {
    quote = readQuote()
    document.addEventListener('selectionchange', updateQuote)
  }
  subscribers.add(onChange)
  return () => {
    subscribers.delete(onChange)
    if (!subscribers.size) {
      document.removeEventListener('selectionchange', updateQuote)
      quote = null
    }
  }
}

function readQuote(): MobileSelectedPassage | null {
  const match = readNativeChatQuotableSelection(document.body)
  if (!match) {
    return null
  }
  const { text, range } = match
  const replyId = match.source.getAttribute('data-native-chat-reply-id')
  const start = range.startContainer
  const element = start instanceof Element ? start : start.parentElement
  const source = element?.closest('[data-comment-message]')
  const messageId = source?.getAttribute('data-comment-message')
  if (!source || !messageId || !source.contains(range.endContainer)) {
    return { text, replyId }
  }
  if (
    Array.from(source.querySelectorAll('[data-native-chat-secret]')).some((node) =>
      range.intersectsNode(node)
    )
  ) {
    return { text, replyId }
  }
  const prefix = document.createRange()
  prefix.selectNodeContents(source)
  prefix.setEnd(start, range.startOffset)
  return {
    text,
    replyId,
    location: { kind: 'chat', messageId, offset: prefix.toString().length, text: range.toString() }
  }
}

export function useMobileSelectedPassage(): MobileSelectedPassage | null {
  return useSyncExternalStore(subscribe, () => quote)
}

/** The agent-reply passage the page's selection holds, as desktop's Add to chat reads it; null otherwise. */
export function useMobileNativeChatSelectionQuote(): MobileSelectedPassage | null {
  return useSyncExternalStore(subscribe, () => quote)
}

/** Once a passage is acted on, its handles and the selection bar go. */
export function clearMobileNativeChatSelection(): void {
  document.getSelection()?.removeAllRanges()
}

/** Whether anything inside `body` is selected: only that, since a dragged handle fires this constantly. */
export function useMobileNativeChatHasSelectionIn(body: RefObject<unknown>): boolean {
  return useSyncExternalStore(subscribeToSelection, () => selectedRangeIn(body.current) !== null)
}

/** What is selected inside `body`, as a quote of a drawn reply reads. */
export function readMobileNativeChatSelectionIn(body: unknown): string {
  const range = selectedRangeIn(body)
  return range && body instanceof Element ? nativeChatRangeText(range, body) : ''
}

function subscribeToSelection(onChange: () => void): () => void {
  document.addEventListener('selectionchange', onChange)
  return () => document.removeEventListener('selectionchange', onChange)
}

/** What is selected inside `body`'s plain text. It reads only that text: a dragged handle fires this
 *  constantly, and the quotable reader above scans the whole page. */
export function useMobileNativeChatSelectedTextIn(body: RefObject<unknown>) {
  const [picked, setPicked] = useState<{ text: string; offset: number } | null>(null)
  useEffect(() => {
    const update = () => setPicked(selectedTextIn(body.current))
    document.addEventListener('selectionchange', update)
    return () => document.removeEventListener('selectionchange', update)
  }, [body])
  return picked
}

function selectedRangeIn(body: unknown): Range | null {
  const selection = document.getSelection()
  if (!(body instanceof Element) || !selection || selection.rangeCount === 0) {
    return null
  }
  const range = selection.getRangeAt(0)
  return !range.collapsed && range.intersectsNode(body) ? range : null
}

function selectedTextIn(body: unknown) {
  const range = selectedRangeIn(body)
  if (!range || !(body instanceof Element)) {
    return null
  }
  const bounded = clampRangeTo(range, body)
  const raw = bounded.toString()
  const text = raw.trim()
  if (!text) {
    return null
  }
  const before = document.createRange()
  before.selectNodeContents(body)
  before.setEnd(bounded.startContainer, bounded.startOffset)
  return { text, offset: before.toString().length + raw.length - raw.trimStart().length }
}

export function clearMobileChatSelection(): void {
  if (readQuote() !== null) {
    document.getSelection()?.removeAllRanges()
  }
}
