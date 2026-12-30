import type { CommentLocation } from '../../../../../../src/shared/quick-comments'
import type { RefObject } from 'react'

export type MobileSelectedPassage = { text: string; location?: CommentLocation }
export function useMobileSelectedPassage(): MobileSelectedPassage | null {
  return null
}

// Native screens draw no DOM selection; only the page offers a quote.
export function useMobileNativeChatSelectionQuote(): string | null {
  return null
}

export function useMobileNativeChatSelectedTextIn(
  _body: RefObject<unknown>
): { text: string; offset: number } | null {
  return null
}

export function clearMobileChatSelection(): void {}
