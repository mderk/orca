import { useEffect, useMemo, useState } from 'react'
import { Platform } from 'react-native'
import type { QuickComment } from '../../../src/shared/quick-comments'
import type {
  MobileSessionItemOutcome,
  MobileSessionItemTarget
} from '../session/mobile-session-item-target'

type Jump = { target: MobileSessionItemTarget; passage: QuickComment }

export function useMobileCommentNavigation(
  comments: readonly QuickComment[],
  sessionId: string | null
) {
  const [jump, setJump] = useState<Jump | null>(null)
  const [notice, setNotice] = useState<{ id: string; missing: boolean }>()
  useEffect(() => {
    if (!notice) {
      return
    }
    const timer = setTimeout(() => setNotice(undefined), notice.missing ? 4000 : 1600)
    return () => clearTimeout(timer)
  }, [notice])
  const active = notice?.missing ? undefined : notice?.id
  const marks = useMemo(() => ({ comments, active }), [comments, active])
  const navigation = useMemo(() => {
    if (
      !jump ||
      jump.target.sessionId !== sessionId ||
      !comments.some((c) => c.id === jump.passage.id)
    ) {
      return null
    }
    return {
      ...jump,
      complete(outcome: MobileSessionItemOutcome) {
        setJump((current) => (current === jump ? null : current))
        if (outcome !== 'aborted') {
          setNotice({ id: jump.passage.id, missing: outcome === 'missing' })
        }
      }
    }
  }, [comments, jump, sessionId])
  function goTo(passage: QuickComment) {
    if (sessionId && passage.location?.kind === 'chat') {
      setNotice(undefined)
      setJump({ target: { sessionId, itemId: passage.location.messageId }, passage })
    }
  }
  return {
    marks,
    navigation,
    onJump: Platform.OS === 'web' && sessionId ? goTo : undefined,
    missing: notice?.missing && comments.some((c) => c.id === notice.id)
  }
}
