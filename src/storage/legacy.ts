// Only used to read older browser data and exported backups.
export const legacyName = 'wilds-atlas'

export function migratePreferences(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  for (const suffix of ['language', 'active-profile', 'browse-game', 'panel-width', 'route-landmarks', 'equipment-landmarks', 'material-landmarks']) {
    const oldKey = `${legacyName}:${suffix}`
    const key = `zelda-notes:${suffix}`
    const value = storage.getItem(oldKey)
    if (value === null)
      continue
    const existing = storage.getItem(key)
    if (existing === null)
      storage.setItem(key, value)
    if (storage.getItem(key) === (existing ?? value))
      storage.removeItem(oldKey)
  }
}
