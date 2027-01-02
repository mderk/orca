import { useEffect } from 'react'
import type { MobileStructuredSessionStates } from './mobile-structured-session-states'
import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import {
  markStructuredStatePartial,
  noteChatTranscript,
  storedStructuredCopy
} from '../transcript/persistence/mobile-native-chat-transcript-writer'
import { cachedHostSubscribeCapabilities } from './mobile-structured-subscribe-capabilities'

/** Keeps the phone's copy of a live structured chat, with whether the host sent every agent's rows.
 *  The copy is written when a turn settles, on hidden and when the chat closes; never per frame. */
export function useNoteStructuredChatTranscript(
  client: RpcClient | null,
  /** The chat's identity while its live read is ready; null otherwise. */
  liveSessionKey: string | null,
  states: MobileStructuredSessionStates,
  /** The read asked for every agent's rows. */
  asked: boolean
): void {
  useEffect(() => {
    if (!liveSessionKey) {
      return
    }
    const note = () => {
      const state = states.read(liveSessionKey)
      if (state.status !== 'ready') {
        return
      }
      const isLive = () => client?.getState() === 'connected'
      const allAgentRows =
        asked && !!client && cachedHostSubscribeCapabilities(client)?.subagentRows === true
      if (!allAgentRows) {
        // Read without every agent's rows: a reconnect to a host that sends them must reload whole.
        markStructuredStatePartial(state)
      }
      noteChatTranscript(liveSessionKey, state, isLive, (at) =>
        storedStructuredCopy(state, at, allAgentRows)
      )
    }
    note()
    return states.subscribe(note)
  }, [asked, client, liveSessionKey, states])
}
