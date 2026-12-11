import type { GameId } from '@/domain/game'
import type { MessageKey } from '@/modules/i18n'

interface QuestDetails {
  title: MessageKey
  fields: { label: MessageKey, text: MessageKey }[]
  guide: string
  sources: string[]
}

export const botwQuestDetails = {
  'quest:by-fireflys-light': {
    title: 'quest.fireflies-title',
    fields: [
      { label: 'quest.prerequisites', text: 'quest.fireflies-prerequisites' },
      { label: 'quest.start', text: 'quest.fireflies-start' },
      { label: 'quest.time', text: 'quest.fireflies-time' },
      { label: 'quest.items', text: 'quest.fireflies-items' },
    ],
    guide: 'https://www.zeldadungeon.net/wiki/By_Firefly\'s_Light',
    sources: ['https://www.zeldadungeon.net/wiki/By_Firefly\'s_Light', 'https://zeldawiki.wiki/wiki/Lasli'],
  },
  'shrine-quest:the-stolen-heirloom': {
    title: 'quest.heirloom-title',
    fields: [
      { label: 'quest.prerequisites', text: 'quest.heirloom-prerequisites' },
      { label: 'quest.start', text: 'quest.heirloom-start' },
      { label: 'quest.followup', text: 'quest.heirloom-followup' },
    ],
    guide: 'https://zeldawiki.wiki/wiki/The_Stolen_Heirloom',
    sources: ['https://zeldawiki.wiki/wiki/The_Stolen_Heirloom', 'https://zeldawiki.wiki/wiki/Sheikah_Heirloom'],
  },
  'quest:the-weapon-connoisseur': {
    title: 'quest.weapons-title',
    fields: [
      { label: 'quest.start', text: 'quest.weapons-start' },
      { label: 'quest.time', text: 'quest.weapons-time' },
      { label: 'quest.weapon-order', text: 'quest.weapons-order' },
      { label: 'quest.note', text: 'quest.weapons-note' },
    ],
    guide: 'https://www.zeldadungeon.net/wiki/The_Weapon_Connoisseur',
    sources: ['https://www.zeldadungeon.net/wiki/The_Weapon_Connoisseur', 'https://zeldawiki.wiki/wiki/The_Weapon_Connoisseur'],
  },
  'quest:playtime-with-cottla': {
    title: 'quest.cottla-title',
    fields: [
      { label: 'quest.start', text: 'quest.cottla-start' },
      { label: 'quest.time', text: 'quest.cottla-time' },
    ],
    guide: 'https://www.zeldadungeon.net/wiki/Playtime_with_Cottla',
    sources: ['https://www.zeldadungeon.net/wiki/Playtime_with_Cottla', 'https://zeldawiki.wiki/wiki/Cottla'],
  },
  'quest:flown-the-coop': {
    title: 'quest.cuccos-title',
    fields: [
      { label: 'quest.start', text: 'quest.cuccos-start' },
      { label: 'quest.time', text: 'quest.cuccos-time' },
      { label: 'quest.note', text: 'quest.cuccos-note' },
    ],
    guide: 'https://www.zeldadungeon.net/wiki/Flown_the_Coop',
    sources: ['https://www.zeldadungeon.net/wiki/Flown_the_Coop'],
  },
} satisfies Record<string, QuestDetails>

export function questDetails(game: GameId, pointId: string): QuestDetails | undefined {
  return game === 'botw' && Object.hasOwn(botwQuestDetails, pointId) ? botwQuestDetails[pointId as keyof typeof botwQuestDetails] : undefined
}
