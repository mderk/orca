const { app } = require('electron')
const { homedir } = require('node:os')
const { join } = require('node:path')

if (
  app?.isPackaged &&
  process.platform === 'darwin' &&
  !app.commandLine.hasSwitch('user-data-dir') &&
  !process.env.ORCA_E2E_USER_DATA_DIR
) {
  const profile = join(homedir(), 'Library', 'Application Support', 'orca')
  app.commandLine.appendSwitch('user-data-dir', profile)
  app.setPath('userData', profile)
  app.setPath('sessionData', profile)
}

module.exports = require('./index.js')
