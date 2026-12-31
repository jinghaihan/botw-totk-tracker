import type { MaybeRefOrGetter } from 'vue'
import type { CatalogPoint, GameId } from '@/domain/game'
import type { MessageKey } from '@/modules/i18n'
import { AppError } from '@/domain/errors'
import { isExChest } from '@/games/chests'
import { readJsonResource } from '@/games/data-resource'
import { questDetails } from '@/games/quest-details'
import { currentLocale, tr } from '@/modules/i18n'
import en from '../../i18n/en-US.json'

interface Labels {
  ids: Record<string, string>
  english: Record<string, string>
}

function parseLabels(raw: unknown): Labels {
  if (!raw || typeof raw !== 'object')
    throw new AppError('error.game-labels-load')
  const data = raw as Partial<Labels>
  if (!data.ids || typeof data.ids !== 'object' || Array.isArray(data.ids) || !data.english || typeof data.english !== 'object' || Array.isArray(data.english))
    throw new AppError('error.game-labels-load')
  return data as Labels
}
const chineseCatalogTerms = new Map<string, MessageKey>([
  ['Korok', 'category.korok'],
  ['Lynel', 'category.lynel'],
  ['Blue-Maned Lynel', 'monster.blue-maned-lynel'],
  ['White-Maned Lynel', 'monster.white-maned-lynel'],
  ['Silver Lynel', 'monster.silver-lynel'],
  ['Hinox', 'category.hinox'],
  ['Stone Talus', 'category.talus'],
  ['Molduga', 'category.molduga'],
  ['Flux Construct', 'category.flux'],
  ['Frox', 'category.frox'],
  ['Gleeok', 'category.gleeok'],
  ['Old Map', 'category.old-map'],
  ['Zonai Device Dispenser', 'category.dispenser'],
])
const cache = new Map<string, Promise<Labels>>()
const resolvedCache = new Map<string, Labels>()
function labelKey(game: GameId, locale: string) {
  // The current game-text source has no Korean records; use its English names.
  return `${game}-${locale === 'ko-KR' ? 'en-US' : locale}`
}
function loadGameLabels(game: GameId, locale: string) {
  const key = labelKey(game, locale)
  if (!cache.has(key)) {
    const request = readJsonResource(`labels/${key}.json`, 'error.game-labels-load').then((data) => {
      const parsed = parseLabels(data)
      resolvedCache.set(key, parsed)
      return parsed
    }).catch((error) => {
      cache.delete(key)
      throw error
    })
    cache.set(key, request)
  }
  return cache.get(key)!
}

// Message values are compiled at build time. Resolve the catalog's English labels by key.
function termKey(group: 'puzzle' | 'attachment', text: string) {
  const key = text.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, '')
  return Object.hasOwn(en[group], key) ? `${group}.${key}` as MessageKey : undefined
}

function itemNames(value: string, labels: Labels) {
  const separator = currentLocale.value.startsWith('zh') || currentLocale.value === 'ja-JP' ? '、' : ', '
  return value.split(', ').map((entry) => {
    const item = entry.replace(/ x\d+$/, '')
    const part = termKey('attachment', item)
    const name = labels.english[item] ?? labels.english[item.replaceAll('\'', '’')] ?? (part ? tr(part) : item)
    return item.length === entry.length ? name : `${name} ×${entry.slice(item.length + 2)}`
  }).join(separator)
}

export function catalogPointDetail(point: CatalogPoint, labels: Labels) {
  if (!point.detail)
    return
  if (point.category === 'dispenser')
    return itemNames(point.detail, labels)
  const key = point.category === 'korok' && termKey('puzzle', point.detail)
  return key ? tr(key) : labels.english[point.detail] ?? point.detail
}

export function catalogPointName(game: GameId, point: CatalogPoint, labels: Labels) {
  const quest = questDetails(game, point.id)
  if (quest)
    return tr(quest.title)
  if (point.category === 'rematch') {
    const boss = game === 'botw' ? point.name.replace(/^Illusory /, '') : point.name
    const label = labels.english[boss]
    return label && label !== boss ? label : point.name
  }

  // These catalog IDs identify the associated challenge in the game text.
  if (game === 'totk' && (point.category === 'temple' || point.id === 'quest:Circuit_Ichikara'))
    return labels.english[point.name] ?? point.name

  if (point.category === 'chest' && (point.name.includes(', ') || / x\d+$/.test(point.name)))
    return itemNames(point.name, labels)
  const id = point.id.split(':').slice(1).join(':')
  return labels.ids[id] ?? labels.english[point.name] ?? labels.english[point.name.replaceAll('\'', '’')] ?? point.name
}

export function catalogEquipmentLabels(point: CatalogPoint, labels: Labels) {
  if (!point.equipment)
    return undefined
  return {
    weapon: tr(`equipment.${point.equipment.weaponType}`),
    arrow: labels.ids[point.equipment.arrow] ?? point.equipment.arrow,
  }
}

export function useGameLabels(game: MaybeRefOrGetter<GameId>) {
  const initialKey = labelKey(toValue(game), currentLocale.value)
  const labels = shallowRef<Labels>(resolvedCache.get(initialKey) ?? { ids: {}, english: {} })
  let generation = 0
  watch(() => [toValue(game), currentLocale.value] as const, async ([gameId, locale]) => {
    const revision = ++generation
    const key = labelKey(gameId, locale)
    const cached = resolvedCache.get(key)
    if (cached) {
      labels.value = cached
      return
    }
    labels.value = { ids: {}, english: {} }
    try {
      const data = await loadGameLabels(gameId, locale)
      if (revision === generation)
        labels.value = data
    }
    catch { /* The catalog names serve as the fallback. */ }
  }, { immediate: true })
  const text = (fallback: string) => labels.value.english[fallback] ?? fallback
  function localize(point: CatalogPoint): CatalogPoint {
    const equipmentLabel = catalogEquipmentLabels(point, labels.value)
    let title = catalogPointName(toValue(game), point, labels.value)
    if (title === point.name && currentLocale.value.startsWith('zh')) {
      // The community catalog appends its own identifiers to generic point names.
      const term = point.name.replace(/ [A-Z]*\d+$/, '')
      const sourceLabel = chineseCatalogTerms.get(term)
      if (sourceLabel)
        title = tr(sourceLabel) + point.name.slice(term.length)
    }
    const detail = catalogPointDetail(point, labels.value)
    return { ...point, name: title, aliases: [point.name, ...point.detail && point.detail !== detail ? [point.detail] : [], ...isExChest(toValue(game), point) ? [tr('category.ex-chest')] : [], ...equipmentLabel ? [equipmentLabel.weapon, equipmentLabel.arrow] : []], equipmentLabel, regionLabel: point.region ? text(point.region) : undefined, detail }
  }
  return { localize }
}
