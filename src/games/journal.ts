import type { ProgressRow } from '@/domain/exploration'
import type { GameId, GameMode } from '@/domain/game'
import type { AppLocale } from '@/modules/i18n'
import { dataUrl, readJsonResource } from './data-resource'
import { loadEquipment } from './equipment'

export const bookGroups = ['creatures', 'monsters', 'materials', 'equipment', 'treasure'] as const
export const armorGroups = ['head', 'upper', 'lower'] as const
export const galleryGroups = {
  'armor': armorGroups,
  'compendium': bookGroups,
  'recipe': ['meal', 'roasted', 'boiled', 'frozen', 'elixir'],
  'fabric': ['adventure', 'amiibo'],
  'weapon-unlock': ['one-hand', 'two-hand', 'spear'],
} as const
export type GalleryKind = keyof typeof galleryGroups
type Group = typeof galleryGroups[GalleryKind][number]
type ExtraKind = Exclude<GalleryKind, 'armor' | 'compendium'>
interface CollectionIndex {
  'recipe': { id: string, group: Group, ingredients: string[] }[]
  'fabric': { id: string, group: Group }[]
  'weapon-unlock': { id: string, group: Group, pristine: string }[]
  'materials': string[]
}

export function isGalleryKind(category: string): category is GalleryKind {
  return Object.hasOwn(galleryGroups, category)
}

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
  ingredients?: { name: string, image: ReturnType<typeof journalSprite> }[]
  decayed?: ReturnType<typeof journalSprite>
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

async function loadTotkCollection(kind: ExtraKind, locale: AppLocale): Promise<JournalItem[]> {
  const [index, labels] = await Promise.all([
    readJsonResource('journal/totk-collections.json', 'error.catalog-load') as Promise<CollectionIndex>,
    readJsonResource(`journal/totk-collections-${locale}.json`, 'error.catalog-load') as Promise<Record<string, [string, string?]>>,
  ])
  const ingredients = new Map(index.materials.map((id, i) => [id, {
    name: labels[id][0],
    image: journalSprite('totk-ingredients', i),
  }]))
  return index[kind].map((entry, i) => {
    // Each weapon pair shares the break flag of the decayed weapon.
    const pair = 'pristine' in entry
    const [name, description] = labels[pair ? entry.pristine : entry.id]
    return {
      id: `${kind}:${entry.id}`,
      group: entry.group,
      name,
      description: description ?? '',
      image: journalSprite(`totk-${kind}`, pair ? i * 2 + 1 : i),
      decayed: pair ? journalSprite('totk-weapon-unlock', i * 2) : undefined,
      ingredients: 'ingredients' in entry ? entry.ingredients.map(id => ingredients.get(id)!) : undefined,
    }
  })
}

export async function loadJournal(game: GameId, kind: GalleryKind, locale: AppLocale): Promise<JournalItem[]> {
  if (kind !== 'armor' && kind !== 'compendium')
    return loadTotkCollection(kind, locale)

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
    const code = row.point.category === 'compendium' || row.point.category === 'recipe' ? String(++number).padStart(3, '0') : ''
    const search = [item.name, row.point.name, ...row.point.aliases ?? [], ...item.ingredients?.map(part => part.name) ?? []].join(' ').normalize('NFKC').toLocaleLowerCase()
    return [{ ...item, row, code, search }]
  })
}

// Only load the first sheet of each collection for the overview.
export function journalPreviews(game: GameId): Record<string, JournalItem['image'][]> {
  return {
    armor: [3, 4, 5].map(i => journalSprite(`${game}-armor`, i)),
    compendium: [0, 3, 11].map(i => journalSprite(`${game}-book`, i)),
    ...game === 'totk' && {
      'recipe': [2, 7, 9].map(i => journalSprite('totk-recipe', i)),
      'fabric': [1, 2, 5].map(i => journalSprite('totk-fabric', i)),
      'weapon-unlock': [1, 5, 13].map(i => journalSprite('totk-weapon-unlock', i)),
    },
  }
}
