import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import process from 'node:process'
import murmur from 'murmurhash3js'
import { linkTotkChests } from './totk-chests.mjs'

const totkGroups = JSON.parse(await readFile('src/games/totk/completion-flags.json', 'utf8'))
const mapLocations = new Set(totkGroups.LOCATIONS_VISITED)
const botwNames = JSON.parse(await readFile('public/labels/botw-en-US.json', 'utf8')).ids
const lynelEquipment = JSON.parse(await readFile(new URL('./lynel-equipment.json', import.meta.url), 'utf8'))
const korokGuides = JSON.parse(await readFile(new URL('./botw-korok-guides.json', import.meta.url), 'utf8'))
const korokPaths = JSON.parse(await readFile(new URL('./botw-korok-paths.json', import.meta.url), 'utf8'))
const totkKoroks = JSON.parse(await readFile(new URL('./totk-koroks.json', import.meta.url), 'utf8'))
const pathKinds = new Map([['Goal Ring (Race)', 'race'], ['Flower Trail', 'flowers'], ['Land on Target', 'landing'], ['Korok Friends', 'carry']])
const guideOverrides = JSON.parse(await readFile(new URL('./guide-overrides.json', import.meta.url), 'utf8'))
const guardians = JSON.parse(await readFile(new URL('./botw-guardians.json', import.meta.url), 'utf8'))
const botwDiscoveries = JSON.parse(await readFile(new URL('./botw-discoveries.json', import.meta.url), 'utf8'))
const botwMasterChests = JSON.parse(await readFile(new URL('./botw-master-chests.json', import.meta.url), 'utf8'))
const botwDivineBeastChests = JSON.parse(await readFile(new URL('./botw-divine-beast-chests.json', import.meta.url), 'utf8'))
const villageKeys = new Set(['Cokiri', 'Gerudo', 'Goron', 'Hateno', 'Kakariko', 'Rito', 'Taura', 'UMiiVillage', 'WhiteZora']
  .flatMap(id => [`Location_${id}`, `IsVisitLocation.${id}`]))
villageKeys.add('IsVisitLocation.City_BaseCamp')
const bubbulPlacements = JSON.parse(await readFile(new URL('./totk-bubbul-placements.json', import.meta.url), 'utf8'))
const bubbulByFlag = new Map(Object.entries(bubbulPlacements.points).map(([cave, placement]) => [
  murmur.x86.hash32(`IsGetCaveMasterMedal.${cave}`),
  placement,
]))
const landmarkIds = new Set([
  'location:Location_CastleTownMark',
  'location:Location_WiseFountain',
  'location:IsVisitLocation.StartPoint_WakeupAltar',
  'location:IsVisitLocation.PlayerHouse',
  'location:IsVisitLocation.MaronSpring',
  'location:IsVisitLocation.HatenoSchool',
  'location:IsVisitLocation.InvestigatingGroupBase',
])
const botwQuestIds = new Map(Object.entries(botwNames).filter(([id]) => id.startsWith('QL_')).map(([id, name]) => [name, id.slice(3)]))

// Quest text IDs do not always use the same suffix as the game's completion flags.
// https://github.com/MrCheeze/botw-tools/blob/master/gamedata.json
const botwQuestFlagOverrides = new Map([
  ['quest:tools-of-the-trade', 'GerudoMiniJewel_Finished'],
  ['quest:the-sheep-rustlers', 'HatenoMini_GoatThief_Finished'],
  ['quest:xenoblade-chronicles-2', 'bf2_collabo_Finish'],
  ['shrine-quest:the-perfect-drink', 'Gerudo_CarryIce_Finished'],
  ['shrine-quest:secret-of-the-cedars', 'HatenoMini_ThreeTree_Finished'],
  ['shrine-quest:a-landscape-of-a-stable', 'MtMotelMini_Landscape_Finished'],
  ['shrine-quest:the-ancient-rito-song', 'RitoSongMystery_Finished'],
])

// Alternative actors at a single encounter site, selected by game flags.
// Coliseum: BattleArena_Level1–4. Ploymus Mountain: Water_Relic_Step1_1.
// https://radar.zeldamods.org/obj/MainField/D-6/4200912374/gen_group
// https://radar.zeldamods.org/obj/MainField/I-4/1396251553/gen_group
const botwLynelGroups = [
  ['lynel:4200912374', 'lynel:237760997', 'lynel:1544805954', 'lynel:1578404536'],
  ['lynel:1396251553', 'lynel:2291678401'],
]

// Rito Village uses alternate buried/snow-free actors for the same chests.
// https://radar-totk.zeldamods.org/obj/MainField/B-3/0x2926f12da31ed609/ai_groups
const totkChestGroups = [
  ['chest:2965322582982579721', 'chest:14206830692871046248'],
  ['chest:7002424106020750548', 'chest:2254980747752752286'],
  ['chest:2771758154124150084', 'chest:4600689941932319976'],
]
// Sky island placements in the ZeldaMods object map are labeled as surface upstream.
const skyDispensers = new Set([
  'dispenser:RecycleBoxData.12031291170945200222.IsVisit',
  'dispenser:RecycleBoxData.1356218468874614116.IsVisit',
  'dispenser:RecycleBoxData.6574360356613525746.IsVisit',
])
const actorGroups = { botw: botwLynelGroups, totk: totkChestGroups }
// TBox_Field_Stone_CanNotOpen actors have no obtainable contents.
// https://radar-totk.zeldamods.org/obj/MainField/B-7/0x4603f0f14049c6cf
const unobtainableChests = new Set(['chest:5045140926541448911', 'chest:16602421995595943199'])

const upstream = 'https://raw.githubusercontent.com/jv-prado/hyrule-tracker/master/'
const local = process.argv.indexOf('--source-dir')
const sourceDir = local >= 0 ? process.argv[local + 1] : undefined
await mkdir('public/catalogs', { recursive: true })
const manifest = []
for (const game of ['botw', 'totk']) {
  const path = `data/${game}-world.json`
  const url = upstream + path
  const text = sourceDir ? await readFile(resolve(sourceDir, `${game}-world.json`), 'utf8') : await (await fetch(url)).text()
  const source = JSON.parse(text)
  if (!Array.isArray(source))
    throw new Error(`Invalid upstream catalog: ${game}`)
  const shrines = new Map(source.filter(p => ['shrine', 'dlc-shrine'].includes(p.category)).map(p => [p.name, p.id]))
  const rows = []
  const regionNames = new Map(source.filter(p => p.category === 'tower').map(p => [p.id, p.name]))
  for (const original of source) {
    if (game === 'totk' && original.category === 'recipe')
      continue
    if (game === 'totk' && unobtainableChests.has(original.id))
      continue
    const group = actorGroups[game].find(ids => ids.includes(original.id))
    if (group && original.id !== group[0])
      continue
    const p = { ...original }
    if (group) {
      p.alternateIds = group.slice(1)
      if (p.category === 'chest')
        p.alternateKeys = group.slice(1).map(id => `guid:${id.slice('chest:'.length)}`)
    }
    if (p.category === 'lynel') {
      p.equipment = lynelEquipment.actors[game][p.id]
      if (!p.equipment || group?.some(id => JSON.stringify(lynelEquipment.actors[game][id]) !== JSON.stringify(p.equipment)))
        throw new Error(`Missing or inconsistent Lynel equipment: ${p.id}`)
    }
    delete p.found
    if (p.region)
      p.region = regionNames.get(p.region) ?? p.region
    if (p.edition === 'switch2' && p.category !== 'voice')
      continue
    if (!p.id || !p.name || !p.category)
      throw new Error('Invalid point')
    if (p.category === 'dlc-shrine')
      p.category = 'shrine'
    p.rule = p.values ? 'enum' : 'boolean'
    if (p.key === undefined)
      p.rule = 'manual'
    if (game === 'botw') {
      if (p.category === 'korok') {
        const path = korokPaths.points[p.id]
        if (!path && ['Goal Ring (Race)', 'Flower Trail', 'Roll a Boulder'].includes(p.detail))
          throw new Error(`Missing BOTW Korok path: ${p.id}`)
        if (path) {
          p.korokPath = { kind: path.kind, points: path.points, otherStarts: path.otherStarts }
          p.detail ??= path.kind === 'race' ? 'Goal Ring (Race)' : path.kind === 'flowers' ? 'Flower Trail' : 'Roll a Boulder'
        }
        const marker = korokGuides.markers[p.id]
        if (korokGuides.unresolved[p.id]) {
          delete p.guide
        }
        else if (!marker) {
          throw new Error(`Missing BOTW Korok guide marker: ${p.id}`)
        }
        else {
          const article = korokGuides.articles[p.id]
          if (!article)
            throw new Error(`Missing BOTW Korok wiki article: ${p.id}`)
          p.guide = `https://www.zeldadungeon.net/wiki/${encodeURIComponent(article.replaceAll(' ', '_'))}#${marker}`
        }
      }
      if (p.category === 'lynel' && p.detail === 'Master Mode') {
        p.mode = 'master'
        delete p.detail
      }
      const questFlag = botwQuestFlagOverrides.get(p.id)
      if (questFlag) {
        p.key = questFlag
        p.rule = 'boolean'
      }
      else if (!p.key && ['quest', 'shrine-quest', 'dlc-quest'].includes(p.category) && botwQuestIds.has(p.name)) {
        p.key = `${botwQuestIds.get(p.name)}_Finish`
        p.rule = 'boolean'
      }
      if (['hinox', 'talus', 'molduga'].includes(p.category) && typeof p.key === 'string')
        p.key = p.key.replace('MainField_Enemy_', 'MainField_IsDefeat_Enemy_')
      if (['location', 'stable', 'lab', 'tower', 'shop'].includes(p.category) && p.key)
        p.rule = 'positive'
      if (p.id === 'armor:Armor_168_Head')
        p.key = 'IsGet_Armor_184_Head'
      if (p.id === 'quest:GanonQuest') {
        p.key = 'Defeated_Enemy_GanonBeast_Num'
        p.rule = 'positive'
      }
      if (typeof p.key === 'string' && ['Location_AnoleTunnel', 'Location_BlindForest', 'Location_LakeFloria'].includes(p.key))
        p.rule = 'manual'
    }
    else {
      if (p.category === 'korok') {
        const puzzle = totkKoroks.points[p.id]
        if (!puzzle || p.name !== `Korok ${puzzle.code}` || (p.seeds === 2) !== (puzzle.detail === 'Korok Friends'))
          throw new Error(`Mismatched TOTK Korok: ${p.id}`)
        p.detail = puzzle.detail
        p.guide = `https://www.zeldadungeon.net/tears-of-the-kingdom-interactive-map/?m=${puzzle.marker}`
        const kind = pathKinds.get(p.detail)
        if (kind) {
          // The marker follows the puzzle start, including the passenger rather than the save actor.
          p.korokPath = { kind, points: puzzle.path }
          p.at = puzzle.path[0]
        }
      }
      if (p.category === 'bubbul') {
        const placement = bubbulByFlag.get(p.key)
        if (!placement)
          throw new Error(`Missing Bubbulfrog placement for ${p.id}`)
        Object.assign(p, placement)
      }
      if (skyDispensers.has(p.id))
        p.layer = 'sky'
      if (typeof p.key === 'string' && p.key.startsWith('guid:'))
        p.rule = 'guid'
      if (p.category === 'chest' && p.interior) {
        p.key = `IsTreasureBoxOpen.${String(p.key).replace('guid:', '')}`
        p.rule = 'boolean'
        if (shrines.has(p.detail))
          p.parentId = shrines.get(p.detail)
      }
      if (p.category === 'location' && (!p.key || !mapLocations.has(murmur.x86.hash32(String(p.key)) >>> 0)))
        p.rule = 'manual'
      if (p.category === 'shop' || p.id === 'stable:IsVisitLocation.HorseStableBranchOffice_BaseCamp')
        p.rule = 'manual'
      if (['lynel', 'gloom'].includes(p.category))
        p.rule = 'manual'
      if (p.category === 'armor') {
        if (/unused/i.test(p.name))
          continue
        if (typeof p.key === 'string')
          p.key = p.key.replace('Armor_1146_', 'Armor_046_').replace('Armor_168_Head', 'Armor_178_Head').replace('Armor_1152_Head', 'Armor_001_Head')
      }
      if (p.category === 'tablet') {
        p.key = 'Step_ZonauReliefSearch'
        p.values = ['Complete']
        p.rule = 'enum'
      }
      if (p.category === 'bargainer' && typeof p.key === 'string') {
        const match = p.key.match(/DemonStatue_(\d+)$/)
        p.key = match ? `HaveKnownDemonStatue_${match[1]}` : 'DemonStatue_CompleteTutorial'
      }
    }
    if (p.category === 'location' && villageKeys.has(p.key))
      p.category = 'village'
    if (landmarkIds.has(p.id))
      p.category = 'landmark'
    if (game === 'botw' && botwDiscoveries.corrections[p.id])
      Object.assign(p, botwDiscoveries.corrections[p.id])
    rows.push(p)
  }
  if (game === 'totk') {
    rows.push(...JSON.parse(await readFile(new URL('./totk-supplements.json', import.meta.url), 'utf8')))
    linkTotkChests(rows)
  }
  if (game === 'botw')
    rows.push(...JSON.parse(await readFile(new URL('./botw-shrine-chests.json', import.meta.url), 'utf8')).points)
  if (game === 'botw')
    rows.push(...botwDivineBeastChests.parents, ...botwDivineBeastChests.points)
  if (game === 'botw')
    rows.push(...guardians.points)
  if (game === 'botw')
    rows.push(...botwMasterChests.points)
  const guideTargets = new Map(rows.map(point => [point.id, point]))
  for (const [id, guide] of Object.entries(guideOverrides.guides[game])) {
    const point = guideTargets.get(id)
    if (!point)
      throw new Error(`Missing guide override target: ${game}/${id}`)
    point.guide = guide
  }
  for (const point of rows) {
    if (!point.guide)
      continue
    if (game === 'totk' && !point.guide.startsWith('https://'))
      point.guide = `https://www.zeldadungeon.net/wiki/${encodeURIComponent(point.guide.replaceAll(' ', '_'))}`
    const guide = new URL(point.guide)
    if (guide.protocol !== 'https:' || guide.username || guide.password)
      throw new Error(`Invalid guide URL: ${game}/${point.id}`)
  }
  if (new Set(rows.map(p => p.id)).size !== rows.length)
    throw new Error(`Duplicate IDs in ${game}`)
  await writeFile(`public/catalogs/${game}.json`, JSON.stringify(rows))
  manifest.push({ game, source: url, sha256: createHash('sha256').update(text).digest('hex'), points: rows.length, note: 'Normalized flag semantics and shrine/chest relationships. Catalog coverage differs from official map percentage.' })
  console.log(game, rows.length, 'points;', rows.filter(p => p.category === 'shrine').length, 'shrines')
}
const { source, sha256, points } = JSON.parse(await readFile(new URL('./botw-shrine-chests.json', import.meta.url), 'utf8'))
await writeFile('public/catalogs/sources.json', `${JSON.stringify({ sourceLicense: 'MIT', upstream, catalogs: manifest, supplements: [{ game: 'botw', source: botwDivineBeastChests.source, sha256: botwDivineBeastChests.sha256, flagSource: botwDivineBeastChests.flagSource, flagSha256: botwDivineBeastChests.flagSha256, points: botwDivineBeastChests.points.length + botwDivineBeastChests.parents.length, note: 'Four Divine Beast interiors and the Final Trial, chest contents, verified individual opening flags and parent IDs.' }, { game: 'botw', source, sha256, points: points.length, note: 'CDungeon chest contents, individual opening flags and parent shrine IDs.' }, { game: 'totk', source: bubbulPlacements.source, points: bubbulByFlag.size, note: 'Bubbulfrog actor coordinates matched by cave medal flag.' }, { game: 'totk', source: 'https://radar-totk.zeldamods.org/objs/MainAndMinusField/?q=data%3ASmeltShopGolem', points: 11, note: 'Forge Construct shop markers and MapPct flags from the individual placement records.' }, { game: 'totk', source: 'https://radar-totk.zeldamods.org/objs/MainAndMinusField/?q=data%3AFigureGallery', points: 1, note: 'Monster Gallery location marker.' }, { game: 'botw', source: guardians.source, revision: guardians.revision, points: guardians.points.length, note: 'MainField Guardian actors, grouped by variant; excludes scenery and shrine interiors. Manual completion only.' }, { game: 'botw', source: botwDiscoveries.source, points: botwDiscoveries.coverage.length, note: 'Discovery flag mapping and collection-route coverage; this count is not the map percentage denominator.' }, ...lynelEquipment.sources, ...korokGuides.sources, ...korokPaths.sources, ...totkKoroks.sources, ...guideOverrides.sources, { game: 'botw', source: botwMasterChests.source, revision: botwMasterChests.revision, towerMap: botwMasterChests.towerMap, points: botwMasterChests.points.length, note: botwMasterChests.selection }] }, null, 2)}\n`)
