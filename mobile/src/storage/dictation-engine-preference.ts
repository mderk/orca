import AsyncStorage from '@react-native-async-storage/async-storage'
import { speechPreferenceStore } from '@orca/expo-two-way-audio'
import {
  DICTATION_ENGINE_PREFERENCES,
  type DictationEnginePreference
} from '../mobile-web-shell/bridge/native-capabilities/bridge-speech-verbs'

const KEY = 'orca:dictationEngine'
let saved: DictationEnginePreference | undefined
let pending: Promise<void> = Promise.resolve()

// A settings remount or microphone start must see the result of earlier writes, including migration.
function enqueue<T>(operation: () => Promise<T>): Promise<T> {
  const result = pending.then(operation)
  pending = result.then(
    () => {},
    () => {}
  )
  return result
}

async function persist(preference: DictationEnginePreference): Promise<void> {
  if (speechPreferenceStore) {
    await speechPreferenceStore.write(preference)
  } else {
    await AsyncStorage.setItem(KEY, preference)
    if ((await AsyncStorage.getItem(KEY)) !== preference) {
      throw new Error('Dictation preference was not saved')
    }
  }
}

async function read(): Promise<DictationEnginePreference> {
  const native = await speechPreferenceStore?.read()
  const raw = native ?? (await AsyncStorage.getItem(KEY))
  if (raw === null) {
    return 'automatic'
  }
  const value = DICTATION_ENGINE_PREFERENCES.find((choice) => choice === raw)
  if (!value) {
    throw new Error('Invalid dictation preference')
  }
  if (speechPreferenceStore && native === null) {
    // The existing setting is still durable if migration has to wait until the next launch.
    await persist(value).catch(() => {})
  }
  return value
}

export function loadDictationEnginePreference(): Promise<DictationEnginePreference> {
  return enqueue(async () => {
    saved ??= await read().catch(() => read())
    return saved
  })
}

export function saveDictationEnginePreference(
  preference: DictationEnginePreference
): Promise<void> {
  return enqueue(async () => {
    await persist(preference)
    saved = preference
  })
}
