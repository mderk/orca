import { useMemo, type ReactNode } from 'react'
import { MobileNativeChatLongPressContent } from './MobileNativeChatLongPressContent'
import { nativeChatProseToMarkdown } from '../../../../../../src/shared/native-chat/transcript/row-content/native-chat-prose'
import {
  isTextBlock,
  type NativeChatBlock
} from '../../../../../../src/shared/native-chat/native-chat-types'
import {
  useMobileNativeChatPacedText,
  type MobileNativeChatPacedText
} from './use-mobile-native-chat-paced-text'
import { stylesSheet } from '../messages/mobile-native-chat-message-styles'
import { useThemedStyles } from '../../../../theme/themed-styles'

// Keep frame-driven reveal renders inside this message’s prose subtree.
export function MobileNativeChatPacedProse({
  rowKey,
  blocks,
  growingBlock,
  paced,
  quotable,
  children
}: {
  rowKey: string
  blocks: NativeChatBlock[]
  growingBlock: NativeChatBlock | undefined
  paced: boolean
  quotable: boolean
  children: (block: NativeChatBlock, index: number, shown: MobileNativeChatPacedText) => ReactNode
}): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
  const source = useMemo(() => nativeChatProseToMarkdown(blocks), [blocks])
  const shown = useMobileNativeChatPacedText(rowKey, source, growingBlock?.type === 'text', paced)
  let end = 0
  const rows = blocks.map((block, index) => {
    const text = isTextBlock(block) ? block.text : ''
    // Match the canonical join while preserving independently parsed blocks and attachment order.
    const start = end + (end > 0 && text.length > 0 ? 2 : 0)
    end = start + text.length
    const content = shown.text.slice(start, end)
    return children(block, index, {
      text: content,
      revealing: shown.revealing && (block === growingBlock || content.length < text.length)
    })
  })
  // Narration is selectable like an answer but does not use paced reveal.
  return quotable && blocks.length > 0 ? (
    <MobileNativeChatLongPressContent style={styles.lead} quoteMessageId={rowKey}>
      {rows}
    </MobileNativeChatLongPressContent>
  ) : (
    <>{rows}</>
  )
}
