import type { RefObject } from 'react'
import { copySelectedTextFromUserInput } from '@/lib/clipboard/copy-selected-text-from-user-input'
import { useAppStore } from '../../../store/index'
import type { NativeChatComposerHandle } from '@/store/native-chat/mounted-composers/native-chat-composer-handle'
import {
  formatNativeChatQuote,
  readNativeChatQuotableSelection
} from '../../../../../shared/native-chat/input/quotes/native-chat-quote-selection'
import { readNativeChatTranscriptSelection } from './native-chat-transcript-selection'
import { SelectionAddToChatPopover, type QuotableSelection } from './SelectionAddToChatPopover'

function copyTranscriptSelectionOnSelect(root: HTMLElement): void {
  if (!useAppStore.getState().settings?.terminalClipboardOnSelect) {
    return
  }
  // Swallowed like the terminal's copy on select: a failed copy leaves the selection to retry.
  void copySelectedTextFromUserInput({
    text: readNativeChatTranscriptSelection(root),
    writeClipboardText: window.api.ui.writeClipboardText
  }).catch(() => {})
}

/** A box a selection is quoted into: chat's composer, or an item's comment box. */
export type NativeChatQuoteTarget = Pick<NativeChatComposerHandle, 'acceptsText' | 'appendText'>

export type NativeChatCommentSelection = QuotableSelection & { addToChat: () => boolean }

/** The quote target of a box built on chat's composer. */
export function composerQuoteTarget(
  composer: RefObject<NativeChatComposerHandle | null>
): NativeChatQuoteTarget {
  return {
    acceptsText: () => composer.current?.acceptsText() === true,
    appendText: (text, options) => composer.current?.appendText(text, options)
  }
}

export function NativeChatSelectionQuote({
  rootRef,
  composerRef,
  enabled,
  onComment
}: {
  rootRef: RefObject<HTMLElement | null>
  composerRef: RefObject<NativeChatQuoteTarget | null>
  enabled: boolean
  onComment?: (selection: NativeChatCommentSelection) => boolean
}): React.JSX.Element {
  function addToChat(text: string): boolean {
    const composer = composerRef.current
    if (!composer?.acceptsText()) {
      return false
    }
    composer.appendText(formatNativeChatQuote(text))
    return true
  }

  return (
    <SelectionAddToChatPopover
      rootRef={rootRef}
      enabled={enabled}
      readQuotable={(root) =>
        composerRef.current?.acceptsText() ? readNativeChatQuotableSelection(root) : null
      }
      onSelectionSettled={copyTranscriptSelectionOnSelect}
      onComment={(selection) =>
        onComment?.({ ...selection, addToChat: () => addToChat(selection.text) }) ?? false
      }
      onAdd={addToChat}
    />
  )
}
