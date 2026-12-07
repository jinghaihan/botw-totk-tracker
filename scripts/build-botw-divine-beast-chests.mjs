import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import CRC32 from 'crc-32'

const source = 'https://radar.zeldamods.org/objs/MainFieldDungeon/?q=actor%3A%5E%22TBox_%22&withMapNames=true&limit=-1'
const flagSource = 'https://raw.githubusercontent.com/leoetlino/botw/master/GameData/Flag/revival_bool_data.yml'
const [response, flagResponse] = await Promise.all([fetch(source), fetch(flagSource)])
if (!response.ok || !flagResponse.ok)
  throw new Error(`Divine Beast chest sources returned ${response.status}/${flagResponse.status}`)
const text = await response.text()
const flagText = await flagResponse.text()
const objects = JSON.parse(text)
const labels = JSON.parse(await readFile('public/labels/botw-en-US.json', 'utf8')).ids
const catalog = JSON.parse(await readFile('public/catalogs/botw.json', 'utf8'))
const entrance = catalog.find(point => point.id === 'location:Location_StartPoint')
if (!entrance?.at)
  throw new Error('Missing Shrine of Resurrection entrance')
const parents = [{ id: 'temple:FinalTrial', category: 'temple', name: labels.FinalTrial, at: entrance.at, key: 'Clear_FinalTrial', rule: 'boolean', guide: 'https://zeldawiki.wiki/wiki/Final_Trial' }]
const beasts = [
  ['RemainsWater', 'Water_Relic', 'ruta', [703988891, 3527163403, 3875439170, 4271575548, 456917981, 1261793201, 3777321501]],
  ['RemainsWind', 'Wind_Relic', 'medoh', [404901059, 3937043794, 388540865, 1515121245, 1346994567, 3992374850, 1716309953, 1407963741]],
  ['RemainsFire', 'Fire_Relic', 'rudania', [654620011, 421030062, 551066994, 1739313242, 3877021021, 142838264, 935051534, 2574653140, 80984099, 572020553, 4082461528]],
  ['RemainsElectric', 'Electric_Relic', 'naboris', [3029802873, 3535181875, 1107920290, 2502766660, 2024040400, 890156340, 543487524, 1439251665, 583928903]],
  ['FinalTrial', 'FinalTrial', 'final-trial', [3964443978, 3768423375, 1443111722, 3675721223, 2364301542, 1773704879, 2495386238]],
]
const points = beasts.flatMap(([map, parent, guide, order]) => {
  const chests = objects.filter(object => object.map_name === map)
  if (chests.length !== order.length || chests.some(object => !order.includes(object.hash_id)))
    throw new Error(`Unexpected chest placements in ${map}`)
  return order.map((hash) => {
    const object = chests.find(object => object.hash_id === hash)
    const name = labels[object.drop?.[1]]
    const key = `MainFieldDungeon_${object.name}_${hash}`
    const flag = flagText.match(new RegExp(`DataName: ${key},[\\s\\S]*?HashValue: (-?\\d+)`))
    if (!name || !flag || (Number(flag[1]) >>> 0) !== (CRC32.str(key) >>> 0))
      throw new Error(`Unverified Divine Beast chest: ${map}/${hash}`)
    return {
      id: `chest:${map}:${hash}`,
      category: 'chest',
      name,
      key,
      interior: true,
      parentId: `temple:${parent}`,
      rule: 'boolean',
      guide: guide === 'final-trial' ? 'https://zeldawiki.wiki/wiki/Final_Trial' : `https://www.zeldadungeon.net/breath-of-the-wild-walkthrough/vah-${guide}-dungeon/`,
    }
  })
})
if (new Set(points.map(point => point.id)).size !== 42)
  throw new Error('Incomplete or duplicated Divine Beast chest data')
await writeFile('scripts/botw-divine-beast-chests.json', `${JSON.stringify({ source, sha256: createHash('sha256').update(text).digest('hex'), flagSource, flagSha256: createHash('sha256').update(flagText).digest('hex'), parents, points }, null, 2)}\n`)
console.log('42 chests in four Divine Beasts and the Final Trial; individual opening flags verified')
