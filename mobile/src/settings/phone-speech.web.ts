import * as z from 'zod'
import {
  askApp,
  askAppFor,
  readAppSettings
} from '../mobile-web-shell/bridge/app-page/page-app-settings'
import {
  DICTATION_ENGINE_PREFERENCES,
  type DictationEnginePreference
} from '../mobile-web-shell/bridge/native-capabilities/bridge-speech-verbs'
import { readPageComputers } from '../mobile-web-shell/bridge/app-page/page-computers'
import { PHONE_SPEECH_STATUSES, type PhoneSpeechStatus } from './phone-speech-status'

const PROGRESS_POLL_MS = 500

const statusSchema = z.object({
  status: z.enum(PHONE_SPEECH_STATUSES),
  downloaded: z.number().min(0).max(1).nullable()
})
const preferenceSchema = z.enum(DICTATION_ENGINE_PREFERENCES)

export const hasPhoneSpeech = (): boolean => readAppSettings()?.phoneSpeech === true

const ask = async (locale: string) =>
  statusSchema.parse(await askAppFor({ action: 'phone-speech', locale }))

export const readPhoneSpeech = async (locale: string): Promise<PhoneSpeechStatus> =>
  (await ask(locale)).status

export async function downloadPhoneSpeech(
  locale: string,
  onProgress: (fraction: number) => void
): Promise<boolean> {
  const poll = setInterval(() => {
    void ask(locale).then(
      ({ downloaded }) => downloaded !== null && onProgress(downloaded),
      () => {}
    )
  }, PROGRESS_POLL_MS)
  try {
    return await askApp({ action: 'phone-speech-download', locale })
  } finally {
    clearInterval(poll)
  }
}

async function confirmedPreference(
  value?: DictationEnginePreference
): Promise<DictationEnginePreference> {
  const reply = await readPageComputers()?.act({ action: 'speech-preference', value })
  if (!reply?.done) {
    throw new Error('Phone did not confirm the dictation preference')
  }
  return preferenceSchema.parse(reply.value)
}

export const loadSpeechPreference = (): Promise<DictationEnginePreference> => confirmedPreference()

export async function saveSpeechPreference(value: DictationEnginePreference): Promise<void> {
  if ((await confirmedPreference(value)) !== value) {
    throw new Error('Phone returned a different dictation preference')
  }
}
