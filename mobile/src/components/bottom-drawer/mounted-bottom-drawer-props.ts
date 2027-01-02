import type { ReactNode } from 'react'
import type { DrawerPosition } from './use-bottom-drawer-drag'

export type MountedBottomDrawerProps = {
  visible: boolean
  onClose: () => void
  /** A user dismissal starts or the drawer reopens by drag or request. */
  onDismissChange?: (dismissing: boolean) => void
  /** Runs as the sheet starts to leave, by any way out, so the field it took the focus from can have it
   *  back and the keyboard rises as the sheet goes. A native Modal holds the focus until it is gone. */
  onLeave?: () => void
  onHidden: () => void
  children: ReactNode
  dragContentToDismiss?: boolean
  contentScrollable?: boolean
  fillAvailable?: boolean
  // Pinned-under sheet preserves size but must not receive touches, backdrop or keyboard lift.
  interactive?: boolean
  /** False holds the sheet up while it works: Back, the backdrop and drags leave it in place. */
  dismissible?: boolean
  /** Told of a close `dismissible` held back; a pulled sheet springs back as it is. */
  onDismissBlocked?: () => void
  /** Consulted by Back before it closes: true means it went somewhere else (up a level) and the sheet stays. */
  onBack?: () => boolean
  zIndex?: number
  /** When this changes to a non-null value the content scrolls back to its top, e.g. a new page. */
  scrollResetKey?: string | null
  /** The content runs to the sheet's edges and under its grabber, e.g. a picture across the top. */
  edgeToEdge?: boolean
  /** The whole width on a tablet too, for content that wants the room, e.g. a chart. */
  fullWidth?: boolean
  /** False leaves the screen behind undimmed, for a sheet whose changes show there. */
  dimsBackground?: boolean
  /** With fillAvailable, the share of the screen's height the sheet takes; unset fills to the status bar. */
  fillRatio?: number
  /** 'chat' paints the chat canvas edge to edge, for a sheet that shows a transcript. */
  surface?: 'sheet' | 'chat'
  /** Floats over the sheet's foot and stays put as it slides (within horizontal safe areas); it pads the bottom safe area itself. */
  footer?: ReactNode
  /** Shared by drawers that take each other's place, so the next one carries on from where the last was. */
  position?: DrawerPosition
}
