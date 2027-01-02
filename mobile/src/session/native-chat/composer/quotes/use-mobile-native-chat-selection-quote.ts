import type { CommentLocation } from '#shared/quick-comments'
import type { RefObject } from 'react'

export type MobileNativeChatSelectionQuote = {
  text: string
  /** The reply it is from, whose actions sheet the selection bar opens. */
  replyId: string | null
}
export type MobileSelectedPassage = MobileNativeChatSelectionQuote & { location?: CommentLocation }
export function useMobileSelectedPassage(): MobileSelectedPassage | null {
  return null
}

// Native screens draw no DOM selection; only the page offers a quote.
export function useMobileNativeChatSelectionQuote(): MobileNativeChatSelectionQuote | null {
  return null
}

export function clearMobileNativeChatSelection(): void {}

export function useMobileNativeChatHasSelectionIn(_body: RefObject<unknown>): boolean {
  return false
}

export function readMobileNativeChatSelectionIn(_body: unknown): string {
  return ''
}

export function useMobileNativeChatSelectedTextIn(
  _body: RefObject<unknown>
): { text: string; offset: number } | null {
  return null
}

export function clearMobileChatSelection(): void {}
