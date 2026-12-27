import fs from 'node:fs'
import path from 'node:path'
import { createApplication } from '../server/application.js'
import { Store } from '../server/store.js'
import { PreferenceFile } from '../server/preferences.js'
import { blankProfile, defaultDashboard, dashboardSchema, profileSchema } from '../shared/preferences.js'

// A disposable loopback fixture for fast browser tests. Production only boots with PostgreSQL.
fs.mkdirSync('.tmp', { recursive: true })
const dir = fs.mkdtempSync(path.resolve('.tmp/ui-'))
const store = new Store(path.join(dir, 'store'))
const prefs = {
  profile: new PreferenceFile(store.dir, 'profile', profileSchema, blankProfile),
  overview: new PreferenceFile(store.dir, 'overview', dashboardSchema, defaultDashboard),
}
const port = 45491
const { app } = createApplication({
  port,
  bridge: path.join(dir, 'disabled-bridge'),
  fixture: {
    read: async () => store.db,
    status: async () => ({ rev: store.db.rev, lastSync: store.db.lastSync }),
    commit: async (rev, change, reason) => store.commit(rev ?? store.db.rev, change, reason),
    preference: async (kind) => prefs[kind].read(),
    savePreference: async (kind, rev, data) => prefs[kind].write(rev, data),
  },
})
app.listen(port, '127.0.0.1')
