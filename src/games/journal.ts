import type { ProgressRow } from '@/domain/exploration'
import type { GameId, GameMode } from '@/domain/game'
import type { AppLocale } from '@/modules/i18n'
import { dataUrl, readJsonResource } from './data-resource'
import { loadEquipment } from './equipment'

export const bookGroups = ['creatures', 'monsters', 'materials', 'equipment', 'treasure'] as const
export const armorGroups = ['head', 'upper', 'lower'] as const
export type GalleryKind = 'armor' | 'compendium'
type Group = typeof bookGroups[number] | typeof armorGroups[number]
type Labels = Record<string, [string, string]>

const masterOnly = new Set([
  'compendium:Enemy_AirOctarock',
  'compendium:Enemy_Bokoblin_Gold',
  'compendium:Enemy_Moriblin_Gold',
  'compendium:Enemy_Lizalfos_Gold',
  'compendium:Enemy_Lynel_Gold',
])

export function inJournal(id: string, game: GameId, mode: GameMode) {
  return game !== 'botw' || mode !== 'normal' || !masterOnly.has(id)
}

// Sheets contain sixteen items in catalog order, four per row.
function journalSprite(album: string, index: number) {
  const sheet = Math.floor(index / 16)
  return {
    backgroundImage: `url(${dataUrl(`journal/${album}-${sheet}.webp`)})`,
    backgroundSize: '400% 400%',
    backgroundPosition: `${index % 4 * 100 / 3}% ${Math.floor(index / 4) % 4 * 100 / 3}%`,
  }
}

export interface JournalItem {
  id: string
  group: Group
  name: string
  description: string
  defense?: number
  image: ReturnType<typeof journalSprite>
}

// These two catalog flags use a different ID from their equipment icons.
const armorFlags: Record<string, string> = {
  Armor_141_Lower: 'Armor_140_Lower',
  Armor_184_Head: 'Armor_168_Head',
}

function armorGroup(id: string) {
  return id.split('_')[2].toLowerCase() as typeof armorGroups[number]
}

export async function loadJournal(game: GameId, kind: GalleryKind, locale: AppLocale): Promise<JournalItem[]> {
  if (kind === 'armor' && game === 'botw') {
    const { items } = await loadEquipment()
    return items.filter(item => item.kind === 'armor').map(({ id, names, descriptions, defense }, index) => ({
      id: `armor:${armorFlags[id] ?? id}`,
      group: armorGroup(id),
      name: names[locale],
      description: descriptions[locale],
      defense,
      image: journalSprite('botw-armor', index),
    }))
  }

  const album = kind === 'armor' ? 'totk-armor' : `${game}-book`
  const language = game === 'botw' && locale === 'ko-KR' ? 'en-US' : locale
  const [index, labels] = await Promise.all([
    readJsonResource(`journal/${album}.json`, 'error.catalog-load'),
    readJsonResource(`journal/${album}-${language}.json`, 'error.catalog-load') as Promise<Labels>,
  ])
  if (kind === 'armor') {
    return Object.entries(index as Record<string, number>).map(([id, defense], i) => ({
      id: `armor:${id}`,
      group: armorGroup(id),
      defense,
      name: labels[id][0],
      description: labels[id][1],
      image: journalSprite(album, i),
    }))
  }
  const groups = index as Record<typeof bookGroups[number], string[]>
  return bookGroups.flatMap(group => groups[group].map(id => ({ group, id }))).map(({ group, id }, i) => ({
    id: `compendium:${id}`,
    group,
    name: labels[id][0],
    description: labels[id][1],
    image: journalSprite(album, i),
  }))
}

// Assign numbers after mode-specific exclusions, before search or status filters.
export function journalEntries(items: JournalItem[], rows: ProgressRow[]) {
  const byId = new Map(rows.map(row => [row.point.id, row]))
  let number = 0
  return items.flatMap((item) => {
    const row = byId.get(item.id)
    if (!row)
      return []
    const code = item.defense == null ? String(++number).padStart(3, '0') : ''
    const search = [item.name, row.point.name, ...row.point.aliases ?? []].join(' ').normalize('NFKC').toLocaleLowerCase()
    return [{ ...item, row, code, search }]
  })
}

// Hylian set and three photographs from the first sheet of each game.
export function journalPreviews(game: GameId): Record<string, JournalItem['image'][]> {
  return {
    armor: [3, 4, 5].map(i => journalSprite(`${game}-armor`, i)),
    compendium: [0, 3, 11].map(i => journalSprite(`${game}-book`, i)),
  }
}
