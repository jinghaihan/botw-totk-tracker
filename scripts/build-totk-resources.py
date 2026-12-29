"""Build TOTK equipment and gathering catalogs from the object map and community data.

Run from the project root with --cache DIR --icons PATH/zelda-totk/assets/item_icons
--text PATH/TotkText/data/chunks/ActorMsg/PouchContent --korean PATH/PouchContent.csv.
Node's sharp package is used to pack local inventory sprites.
"""
import argparse
import csv
import html
import json
import re
import subprocess
import xml.etree.ElementTree as ET
import zipfile
from collections import defaultdict
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
for arg in ['cache', 'icons', 'text', 'korean']:
    parser.add_argument('--' + arg, type=Path, required=True)
args = parser.parse_args()
args.cache.mkdir(exist_ok=True, parents=True)
sheet = 'https://docs.google.com/spreadsheets/d/1fBvQ17WHP3ASgtO8ode_rf1g4DfEHErMrHwwLppNTJM'
radar = 'https://radar-totk.zeldamods.org/objs/'
locales = {'zh-CN': 'CNzh', 'zh-TW': 'TWzh', 'ja-JP': 'JPja', 'ko-KR': 'KRko', 'en-US': 'USen'}


def cached(file, url):
    path = args.cache / file
    if not path.exists():
        path.write_bytes(subprocess.check_output(['curl', '--max-time', '90', '--retry', '2', '-fsSL', url]))
    return path


def read(path):
    return json.loads(Path(path).read_text())


def table(name):
    with zipfile.ZipFile(cached('data.xlsx', sheet + '/export?format=xlsx')) as book:
        def xml(file):
            return ET.fromstring(book.read('xl/' + file + '.xml'))
        strings = [''.join(node.itertext()) for node in xml('sharedStrings')]
        index = next(i for i, t in enumerate(xml('workbook').find('{*}sheets'), 1) if t.get('name') == name)
        rows = []
        for row in xml(f'worksheets/sheet{index}').find('{*}sheetData'):
            cells = {}
            for cell in row.findall('{*}c'):
                value = cell.findtext('{*}v')
                if value:
                    column = cell.get('r').rstrip('0123456789')
                    cells[column] = strings[int(value)] if cell.get('t') == 's' else value
            if cells:
                rows.append(cells)
        return rows[1:]


def objects(query, field='MainAndMinusField'):
    file = query if field == 'MainAndMinusField' else field
    return read(cached(file + '.json', f'{radar}{field}/?q={query}'))


def clean(text):
    return ' '.join(html.unescape(re.sub(r'<[^>]*>', '', text.split('\x0e')[0])).split())


texts = {x['key']: x for file in args.text.glob('*.json') for x in read(file)['rows']}
ko = dict(csv.reader(args.korean.open()))
journal = {}
labels = {}
for lang in locales:
    journal[lang] = {**read(f'public/journal/totk-book-{lang}.json'), **read(f'public/journal/totk-armor-{lang}.json')}
    labels[lang] = read(f'public/labels/totk-{lang}.json')['english'] if lang != 'ko-KR' else {}


def names(actor):
    key = actor + '_Name'
    return {lang: clean(journal[lang][actor][0] if actor in journal[lang] else
                        ko[key] if lang == 'ko-KR' else texts[key][code]) for lang, code in locales.items()}


catalog = {x['id']: x for x in read('public/catalogs/totk.json')}
places = defaultdict(list)
for point in catalog.values():
    if point['category'] in ('location', 'lightroot', 'tower', 'shrine', 'stable', 'village') and point.get('at'):
        places[point['layer']].append(dict(id=point['id'], at=point['at'], names={
            lang: labels[lang].get(point['name'], point['name']) for lang in locales}))


def position(obj):
    x, _, z = obj['pos']
    layer = 'depths' if obj['map_type'] == 'MinusField' else 'sky' if (obj['fieldarea'] or '').startswith('Sky') else 'surface'
    return dict(at=[round(x), round(z)], layer=layer)


def locate(at, layer):
    x, z = at
    return min(places[layer], key=lambda p: (p['at'][0]-x)**2 + (p['at'][1]-z)**2)['id']


def compact_json(value):
    encoded = json.dumps(value, ensure_ascii=False)
    # Match JSON string tokens before braces so game text is left intact.
    def format_token(match):
        token = match.group()
        if token == '{':
            return '{' if encoded[match.end():match.end() + 1] == '}' else '{ '
        if token == '}':
            return '}' if encoded[match.start() - 1:match.start()] == '{' else ' }'
        return token
    formatted = re.sub(r'"(?:[^"\\]|\\.)*"|[{}]', format_token, encoded)
    # Keep official whitespace in parsed strings without literal irregular spaces.
    return re.sub(r'[\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]', lambda match: f'\\u{ord(match.group()):04x}', formatted)


def output(section, items, locations, **extra):
    used = {loc['place'] for loc in locations}
    folder = Path('public') / section
    data = dict(version=1, locations=locations, places=[p for group in places.values() for p in group if p['id'] in used], **extra)
    data['items' if section == 'equipment' else 'materials'] = list(items.values())
    icons = {file.stem: str(file) for file in args.icons.glob('*/*.png')}
    for start in range(0, len(items), 64):
        batch = list(items)[start:start+64]
        sheet = f'totk-{start // 64}'
        rows = (len(batch)+7)//8
        for i, actor in enumerate(batch):
            items[actor]['icon'] = dict(sheet=sheet, columns=8, rows=rows, index=i)
        subprocess.run(['node', '-e', """
const sharp = require('sharp')
const files = JSON.parse(process.argv[1])
const size = 80
Promise.all(files.map(async (file, i) => ({
  input: await sharp(file).resize(size, size, {fit:'contain', background:'#0000'}).png().toBuffer(),
  left: i % 8 * size, top: Math.floor(i / 8) * size,
}))).then(images => sharp({create:{width:size*8,height:size*Math.ceil(files.length/8),channels:4,background:'#0000'}})
  .composite(images).png({palette:true,quality:95}).toFile(process.argv[2]))
""", json.dumps([icons[k] for k in batch]), str(folder / 'icons' / (sheet + '.png'))], check=True)
    (folder / 'totk.json').write_text(compact_json(data) + '\n')
    print(section, len(items), len(locations), flush=True)


def number(value):
    return int(float(value))


def column(n):
    return (chr(64+(n-1)//26) if n > 26 else '') + chr(65+(n-1)%26)


materials = table('Materials')
material_ids = {m['B']: m['A'] for m in materials}
stats = {x['A']: x for group in ['Weapons', 'Bows', 'Shields', 'Armor'] for x in table(group)}
pairs = read('public/journal/totk-collections.json')['weapon-unlock']
variants = {p['id']: 'decayed' for p in pairs} | {p['pristine']: 'pristine' for p in pairs}
# Traveler weapons are available without a journal unlock flag.
for subtype in ['Sword', 'Lsword', 'Spear']:
    variants[f'Weapon_{subtype}_106'] = 'decayed'
    variants[f'Weapon_{subtype}_001'] = 'pristine'
gear = {}
for actor, row in stats.items():
    if actor == 'Weapon_Sword_070_Broken':
        continue
    subtype = actor.split('_')[1]
    kind = 'armor' if actor.startswith('Armor_') else {'Bow': 'bow', 'Shield': 'shield'}.get(subtype, 'weapon')
    # The journal uses upgraded IDs for these sets, while treasure chests use base IDs.
    journal_id = actor.replace('Armor_179_', 'Armor_1146_').replace('Armor_184_', 'Armor_168_')
    item = dict(id=actor, kind=kind, subtype=subtype, locations=[], names=names(actor),
                descriptions={lang: clean(journal[lang][journal_id][1]) for lang in locales})
    if actor in variants:
        item['variant'] = variants[actor]
        if any(p['pristine'] == actor for p in pairs):
            item['requiresBreak'] = True
    if kind == 'armor':
        item.update(defense=number(row['X']), upgrades=[])
        for i, key in enumerate(['Y', 'Z', 'AA', 'AB']):
            if row.get(key, '-') == '-':
                continue
            costs = []
            for col in range(29+6*i, 35+6*i, 2):
                name = row[column(col)]
                if name != '-':
                    mid = material_ids[name]
                    costs.append(dict(id=mid, names=names(mid), count=number(row[column(col+1)])))
            item['upgrades'].append(dict(stars=i+1, defense=number(row[key]), materials=costs))
    elif kind == 'bow':
        item.update(attack=row['H'].replace(' - ', '–') if ' - ' in row['H'] else number(row['H']),
                    arrows=number(row['K']), durability=number(row['M']))
    elif kind == 'shield':
        item.update(guard=number(row['G']), durability=number(row['J']))
    else:
        item.update(attack=number(row['K'] if row['L']=='-' else row['L']), durability=number(row['Q']))
    gear[actor] = item

equipment_locations = []
material_locations = {}
gather = {}
for row in materials:
    actor = row['A']
    group = 'other'
    if actor.startswith('Item_FishGet'):
        group = 'fish'
    elif actor.startswith(('Animal_Insect', 'Item_InsectGet')):
        group = 'insects'
    elif actor.startswith('Item_Ore'):
        group = 'ore'
    elif actor.startswith(('Item_Fruit', 'Item_Plant', 'Item_Mushroom')) or 'Fruit' in actor or 'LightBall' in actor:
        group = 'plants'
    gather[actor] = dict(id=actor, names=names(actor), group=group, locations=[])


def equipment_source(actor, kind, pos, source, hash_id, map_name, **extra):
    uid = f'{kind}:{hash_id}:{actor}'
    location = dict(id=uid, kind=kind, actor=source, baseItem=actor, items=[actor], map=map_name,
                    hash=hash_id, modifier='unknown', scaling=False, place=locate(**pos), **pos)
    location.update(extra)
    equipment_locations.append(location)
    gear[actor]['locations'].append(uid)


def material_source(actor, kind, pos, source, uid, **extra):
    if uid not in material_locations:
        material_locations[uid] = dict(id=uid, kind=kind, actor=source, place=locate(**pos), **pos, **extra)
    gather[actor]['locations'].append(uid)


for obj in objects('Weapon_'):
    source = obj['name']
    if source.startswith('Enemy_'):
        kind, items = 'enemy', obj['equip'] or []
    elif source == 'Npc_MinusFieldGhost_000':
        kind, items = 'ghost', obj['equip'] or []
    elif source.startswith('Weapon_'):
        kind, items = 'ground', [source]
    else:
        continue
    enemy = re.sub('_(Guard|Armor|NoSleep)(?=_)', '', source)
    enemy = next((k for k in sorted(journal['en-US'], key=len, reverse=True)
                  if enemy == k or enemy.startswith(k + '_')), None) if kind == 'enemy' else None
    for actor in sorted(set(items).intersection(gear)):
        equipment_source(actor, kind, position(obj), source, obj['hash_id'], obj['map_type'], scaling=bool(obj['scale']),
                         **(dict(actorNames=names(enemy)) if enemy else {}))

for obj in objects('TBox') + objects('TBox', 'SmallDungeon'):
    chest = catalog.get('chest:' + str(int(obj['hash_id'], 16)))
    if not chest or not obj.get('drop') or obj['drop']['type'] != 'Actor':
        continue
    actor = obj['drop']['value'][0]
    if actor not in gear:
        continue
    pos = dict(at=chest['at'], layer=chest['layer'])
    extra = {}
    if chest.get('interior'):
        parent = catalog[chest['parentId']]
        extra['parentNames'] = {lang: labels[lang].get(parent['name'], parent['name']) for lang in locales}
    equipment_source(actor, 'interior' if chest.get('interior') else 'chest', pos, obj['name'],
                     obj['hash_id'], obj['map_type'], legendaryChest=chest.get('legendaryChest', False),
                     scaling=bool(obj['scale']), **extra)

# Use actual actor names, including the game's spelling of SmokeFuit_Static.
aliases = {a.replace('Item_PlantGet_', 'Item_Plant_').replace('Item_MushroomGet_', 'Item_Mushroom_')
           .replace('Item_FishGet_', 'Animal_Fish_').replace('Item_InsectGet_', 'Animal_Insect_'): a for a in gather}
aliases.update(SmokeFuit_Static='SmokeFruit', ConfusionFruit_Static='ConfusionFruit')
deposits = {}
for row in table('Drop Tables'):
    if row['A'].startswith('Obj_Mineral_'):
        deposits[row['A'], row.get('C', 'Default')] = [material_ids[row[column(c)]] for c in range(8, 90, 5)
            if row.get(column(c)) in material_ids and float(row[column(c+1)]) > 0]

queries = ['Fruit', 'BombFruit', 'ConfusionFruit', 'LightFruit', 'SmokeFuit_Static', 'LightBall', 'Item_Mushroom',
           'Item_Plant', 'Animal_Fish', 'Animal_Insect', 'BeeHome', 'FldObj_Pinecone', 'Item_Ore', 'Item_Material',
           'Item_FishGet', 'InsectGet', 'Obj_Mineral']
for query in queries:
    for obj in objects(query):
        uid, source = obj['hash_id'], obj['name']
        if uid in material_locations:
            continue
        if source.startswith('Obj_Mineral_'):
            for actor in dict.fromkeys(deposits[source, obj['drop']['value'][0]]):
                material_source(actor, 'ore', position(obj), source, uid)
        elif source in aliases or source in gather:
            actor = aliases.get(source, source)
            material_source(actor, 'animal' if source.startswith('Animal_') else 'gather', position(obj), source, uid)

shops = {p['key'].split('.')[-1]: p for p in catalog.values() if p['category'] == 'shop' and p.get('key')}
# The secret club has a merchant but no separate shop marker.
greta = next(obj for obj in objects('Npc_oasis005') if obj['name'] == 'Npc_oasis005')
shops['Npc_oasis005'] = dict(id='shop:Npc_oasis005', **position(greta))
shop_goods = defaultdict(dict)
for row in table('Shops'):
    shop_key = row['B'] if row['A'] == '-' else row['A']
    if shop_key in shops:
        for c in range(9, 210, 3):
            name = row.get(column(c))
            stock = row.get(column(c+2), '-')
            if name and name != '-':
                shop_goods[shop_key][name] = number(stock) if stock.replace('.', '').isdigit() else 0
for key, goods in shop_goods.items():
    shop = shops[key]
    pos = dict(at=shop['at'], layer=shop['layer'])
    stock = {material_ids[k]: dict(stock=v) for k,v in goods.items() if k in material_ids}
    for actor in stock:
        material_source(actor, 'shop', pos, key, shop['id'], stock=stock)
    for actor, row in stats.items():
        if row['B'] in goods and actor in gear:
            equipment_source(actor, 'shop', pos, key, shop['id'], 'MainField', stock=goods[row['B']])

# Mark a quest's starting point or a challenge host, never an invented pickup.
rewards = {
    'quest:RepairArmor': ['Armor_006_Upper'],
    'quest:NewsPaper_Mitsuba': ['Armor_1046_Head', 'Armor_1046_Upper', 'Armor_1046_Lower'],
    'minigame:DiveValor': ['Armor_1006_Head'],
    'minigame:DiveCourage': ['Armor_1006_Upper'],
    'minigame:DiveBravery': ['Armor_1006_Lower'],
    'minigame:YigaClanTraining': ['Armor_115_Head'],
    'quest:Rito_RevaliWeapon': ['Weapon_Bow_028'],
    'quest:GeniusWeapon_Zora': ['Weapon_Spear_050'],
    'quest:Gerudo_UrbosaWeapon': ['Weapon_Sword_052', 'Weapon_Shield_037'],
    'quest:Raise_GoddesStatue': ['Weapon_Sword_057'],
}
for key, actors in rewards.items():
    point = catalog[key]
    title = point['name'].split(' · ')[-1]
    for actor in actors:
        equipment_source(actor, 'reward', dict(at=point['at'], layer=point['layer']), key, key, 'MainField',
                         category=point['category'], guide=point.get('guide'),
                         parentNames={lang: labels[lang].get(title, title) for lang in locales})

for point in catalog.values():
    if point['category'] != 'bargainer':
        continue
    for actor, row in stats.items():
        if row.get('H', '').startswith('Bargainer Statue Shop'):
            equipment_source(actor, 'bargainer', dict(at=point['at'], layer=point['layer']), point['id'],
                             point['id'], 'MainField', category='bargainer')

output('equipment', gear, equipment_locations)
output('materials', {k:v for k,v in gather.items() if v['locations']}, list(material_locations.values()), conditions={})
