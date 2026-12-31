import manifest from './plugins/quick-comments/orca-plugin.json'

// Phones cannot query plugins.list. Bundle the same declarative contribution without running plugin code.
export const quickCommentsEnabled = manifest.contributes.quickComments.some(
  (item) => item.id === 'selection'
)
