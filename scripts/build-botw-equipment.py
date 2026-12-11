"""Build equipment definitions and evidenced sources from the material source cache.

Run: uv run --with pyyaml python scripts/build-botw-equipment.py --source-dir PATH
The private source cache is not part of the application bundle.
"""
import argparse
import hashlib
import json
import re
import shutil
import zlib
from pathlib import Path
import yaml

parser = argparse.ArgumentParser()
parser.add_argument('--source-dir', type=Path, required=True)
cache = parser.parse_args().source_dir
root = Path(__file__).resolve().parents[1]
out = root / 'public/equipment'
(out / 'icons').mkdir(parents=True, exist_ok=True)
locales = {'zh-CN': 'CNzh', 'zh-TW': 'TWzh', 'ja-JP': 'JPja', 'ko-KR': 'KRko', 'en-US': 'USen'}

SafeLoader = getattr(yaml, 'CSafeLoader', yaml.SafeLoader)

class GameYaml(SafeLoader):
    pass

def tagged(loader, suffix, node):
    if isinstance(node, yaml.ScalarNode):
        return loader.construct_scalar(node)
    if isinstance(node, yaml.SequenceNode):
        return loader.construct_sequence(node)
    return loader.construct_mapping(node)

GameYaml.add_multi_constructor('!', tagged)

def plain(entry):
    parts = []
    reading = 0
    for part in entry.get('contents', []):
        if 'text' in part:
            text = part['text']
            if reading:
                text = text.encode('utf-16-le')[reading:].decode('utf-16-le')
                reading = 0
            parts.append(text)
        else:
            control = part.get('control', {}).get('zero', {}).get('zero', {})
            if 'field_2' in control and 'field_3' in control:
                reading = control['field_3']
    return ''.join(parts).replace('\n', ' ').strip()

texts = {}
for locale, lang in locales.items():
    entries = {}
    for file in sorted((cache / 'text').glob(f'{lang}-*.yml')):
        if file.stem.split('-', 1)[1] == 'NPC':
            continue
        entries.update({key: plain(value) for key, value in yaml.load(file.read_text(), Loader=SafeLoader)['entries'].items()})
    texts[locale] = entries

def names(id):
    aliases = [id, id.replace('Item_Plant_', 'Item_PlantGet_').replace('Item_Mushroom_', 'Item_MushroomGet_'), id.replace('Item_MushroomGet_', 'Item_Mushroom_').replace('Item_PlantGet_', 'Item_Plant_'), id.replace('Item_InsectGet_', 'Animal_Insect_'), id.replace('Animal_Fish_', 'Item_FishGet_'), id.replace('Animal_Insect_', 'Item_InsectGet_')]
    result = {locale: next((text.get(key + '_Name', text.get(key, '')) for key in aliases if text.get(key + '_Name', text.get(key))), '') for locale, text in texts.items()}
    if not all(result.values()):
        raise ValueError('Missing localized name: ' + id)
    return result

actors = {a['name']: a for a in json.loads((cache / 'source/content-ActorInfo.product.json').read_text())['Actors']}
levels = yaml.load((cache / 'source/LevelSensor.yml').read_text(), Loader=SafeLoader)['weapon']
sheets = {}
for name, values in re.findall(r'(Weapon_(?:Sword|Lsword|Spear|Bow|Shield)|Armor_(?:Head|Upper|Lower)):\[([^\]]*)\]', (cache / 'editor-icons.txt').read_text()):
    sheets[name] = re.findall(r"'([^']+)'", values)
equipment = {}
for sheet, values in sheets.items():
    for index, suffix in enumerate(values):
        if '_Dye' in suffix:
            continue
        id = f'Armor_{suffix}_{sheet[6:]}' if sheet.startswith('Armor') else f'{sheet}_{suffix}'
        if id not in actors:
            continue
        if not any(id + '_Name' in text for text in texts.values()):
            continue  # Unused prototype actors do not have inventory names.
        a = actors[id]
        item = {'id': id, 'kind': 'armor' if sheet.startswith('Armor') else 'bow' if sheet.endswith('Bow') else 'shield' if sheet.endswith('Shield') else 'weapon',
                'subtype': sheet.split('_')[1].lower(), 'names': names(id),
                'descriptions': {locale: text.get(id + '_Desc', '') for locale, text in texts.items()},
                'icon': {'sheet': sheet, 'index': index, 'columns': 16, 'rows': (len(values) + 15) // 16},
                'order': a.get('sortKey', 999999), 'locations': []}
        if item['kind'] == 'armor':
            upgrades = []
            current = a
            visited = set()
            while current['name'] not in visited:
                visited.add(current['name'])
                requirements = []
                for n in range(1, current.get('normal0StuffNum', 0) + 1):
                    rid = current[f'normal0ItemName{n:02d}']
                    if rid.startswith('Armor_'):
                        continue
                    requirements.append({'id': rid, 'names': names(rid), 'count': current[f'normal0ItemNum{n:02d}']})
                upgrades.append({'stars': max(0, current.get('armorStarNum', 1) - 1), 'defense': current.get('armorDefenceAddLevel', 0), 'materials': requirements})
                if current.get('armorNextRankName') not in actors:
                    break
                current = actors[current['armorNextRankName']]
            item['upgrades'] = upgrades
            item['defense'] = a.get('armorDefenceAddLevel', 0)
        else:
            item['attack'] = a.get('attackPower', 0)
            item['durability'] = a.get('generalLife', 0)
            if item['kind'] == 'shield':
                item['guard'] = a.get('weaponCommonGuardPower', 0)
            if item['kind'] == 'bow':
                item['arrows'] = a.get('bowLeadShotNum', 1) if a.get('bowIsLeadShot') else 1
            item['bonuses'] = {tier: {
                'attack': [a.get(prefix + 'AddAtkMin', 0), a.get(prefix + 'AddAtkMax', 0)],
                'durability': [a.get(prefix + 'AddLifeMin', 0), a.get(prefix + 'AddLifeMax', 0)],
                'guard': [a.get(prefix + ('WeaponAddGuardMin' if tier == 'yellow' else 'AddGuardMin'), 0), a.get(prefix + ('WeaponAddGuardMax' if tier == 'yellow' else 'AddGuardMax'), 0)],
            } for tier, prefix in [('blue', 'weaponCommonSharpWeapon'), ('yellow', 'weaponCommonPoweredSharp')]}
        equipment[id] = item

places = json.loads((root / 'public/materials/botw.json').read_text())['places']
def nearby(at):
    return min(places, key=lambda p: (p['at'][0] - at[0]) ** 2 + (p['at'][1] - at[1]) ** 2)['id']

def variants(id, scaling):
    result = [id]
    if scaling:
        for table in levels:
            entries = table['actors']
            start = next((i for i, a in enumerate(entries) if a['name'] == id), None)
            if start is None:
                continue
            result += [a['name'] for a in entries[start:] if not table.get('not_rank_up') or a['name'] == id]
    return list(dict.fromkeys(x for x in result if x in equipment))

locations = []
seen = set()
source_files = []
def add(id, loc, scaling=False):
    if id not in equipment or loc['id'] in seen:
        return
    loc['baseItem'] = id
    loc['scaling'] = scaling
    loc['items'] = variants(id, scaling)
    tiers = {item: set() for item in loc['items']}
    initial = 2 if loc['modifier'] == 'yellow' else 1 if loc['modifier'] == 'blue' else 0
    if initial:
        tiers[id].add(initial)
    if loc['modifier'] in ['none', 'scaling'] or loc.get('randomBlue'):
        tiers[id].add(0)
    if scaling:
        minimum = 0 if loc.get('randomBlue') else initial
        for table in levels:
            entries = table['actors']
            start = next((i for i, a in enumerate(entries) if a['name'] == id), None)
            if start is None:
                continue
            for entry in entries[start:]:
                tier = entry['plus'] + 1
                if entry['name'] in tiers and tier >= minimum:
                    tiers[entry['name']].add(tier)
    loc['modifierOutcomes'] = {item: [['none', 'blue', 'yellow'][tier] for tier in sorted(values)] for item, values in tiers.items()}
    loc['bonusTiers'] = {item: ['blue' if tier == 1 else 'yellow' for tier in sorted(values) if tier > 0] for item, values in tiers.items()}
    locations.append(loc)
    seen.add(loc['id'])
    for item in loc['items']:
        equipment[item]['locations'].append(loc['id'])

shops = {}
for file in sorted((cache / 'source').glob('*.shop.yml')):
    if file.name.startswith(('Npc_Road_', 'Npc_Attacked_')):
        continue
    obj = yaml.load(file.read_text(), Loader=GameYaml)['param_root']['objects']
    stock = {}
    for table in obj.values():
        for key, value in table.items():
            if key.startswith('ItemName') and value in equipment:
                quantity = int(table.get('ItemNum' + key[8:], 0))
                if quantity > 0 or quantity == -1 or file.name == 'TwnObj_AncientOven_A_01.shop.yml':
                    stock[value] = -1 if file.name == 'TwnObj_AncientOven_A_01.shop.yml' else quantity
    if stock:
        shops[file.name.removesuffix('.shop.yml')] = stock
if 'Npc_MamonoShop_A' in shops:
    shops['Npc_MamonoShop'] = shops['Npc_MamonoShop_A']

for file in sorted((cache / 'source').glob('content-map-MainField-*.json')):
    match = re.search(r'MainField-([A-J]-[1-8])-\1_(Dynamic|Static)\.json$', file.name)
    if not match:
        continue
    data = json.loads(file.read_text())
    if not isinstance(data, dict) or 'Objs' not in data:
        continue
    field, maptype = match.groups()
    source_files.append({'file': f'{field}/{field}_{maptype}.json', 'sha256': hashlib.sha256(file.read_bytes()).hexdigest()})
    sale_stock = {}
    sale_displays = set()
    for obj in data['Objs']:
        id = obj.get('!Parameters', {}).get('EquipArmorName1') if obj['UnitConfigName'].startswith('Mannequin_') else obj['UnitConfigName']
        if id not in equipment:
            continue
        for link in obj.get('LinksToObj', []):
            if link['DefinitionName'] == 'ForSale':
                sale_displays.add(obj['HashId'])
                stock = sale_stock.setdefault(link['DestUnitHashId'], {})
                stock[id] = stock.get(id, 0) + 1
    for obj in data['Objs']:
        actor = obj['UnitConfigName']
        ps = obj.get('!Parameters', {})
        at = [round(obj['Translate'][0], 2), round(obj['Translate'][2], 2)]
        base = {'at': at, 'place': nearby(at), 'actor': actor, 'map': 'MainField', 'hash': obj['HashId']}
        if ps.get('IsHardModeActor'):
            base['mode'] = 'master'
        if ps.get('IsIchigekiActor') or obj['HashId'] in sale_displays:
            continue
        if all(actor + '_Name' in text for text in texts.values()):
            base['actorNames'] = names(actor)
        candidates = []
        if actor in equipment:
            candidates = [(actor, 'ground', 0)]
        elif 'TBox' in actor and ps.get('DropActor') in equipment:
            candidates = [(ps['DropActor'], 'chest', 0)]
        elif actor.startswith('Enemy_'):
            candidates = [(v, 'enemy', int(k[9:])) for k, v in ps.items() if k.startswith('EquipItem') and v in equipment]
        for id, kind, slot in candidates:
            judge = ps.get('SharpWeaponJudgeType', 0)
            scaling = judge != 4 if kind == 'chest' else ps.get('LevelSensorMode', 0) > 1 or (kind == 'enemy' and actor.startswith(('Enemy_Giant', 'Enemy_Guardian_Mini')))
            scaling = scaling and len(variants(id, True)) > 0 and any(a['name'] == id for table in levels for a in table['actors'])
            loc = {**base, 'id': f'{field}:{obj["HashId"]}:{slot}', 'kind': kind,
                   'modifier': 'none' if kind == 'chest' and judge == 4 else 'yellow' if judge == 3 else 'blue' if judge in [1, 2] else 'scaling' if scaling else 'unknown' if ps.get('LevelSensorMode') == 1 else 'none',
                   'randomBlue': judge == 1}
            if kind == 'chest':
                loc['revival'] = bool(ps.get('EnableRevival', False))
            elif kind == 'enemy' or zlib.crc32(b'RevivalBloodyMoon') in actors.get(actor, {}).get('tags', {}).values():
                loc['revival'] = True
            add(id, loc, scaling)
        for id, quantity in {**shops.get(actor, {}), **sale_stock.get(obj['HashId'], {})}.items():
            if actor == 'Npc_MamonoShop' and field == 'I-1':
                continue
            add(id, {**base, 'id': f'{field}:{obj["HashId"]}:{id}', 'kind': 'shop', 'stock': quantity, 'modifier': 'none'})

# Shrine chests are anchored at their entrance, not invented world placements.
catalog = json.loads((root / 'public/catalogs/botw.json').read_text())
byid = {p['id']: p for p in catalog}
english = {item['names']['en-US']: id for id, item in equipment.items()}
for point in catalog:
    parent = byid.get(point.get('parentId'))
    id = english.get(point['name'])
    if point['category'] != 'chest' or not parent or id is None or not parent.get('at'):
        continue
    add(id, {'id': point['id'], 'kind': 'interior', 'at': parent['at'], 'place': nearby(parent['at']),
             'parent': parent['id'], 'parentNames': {locale: text.get(parent['id'].split(':')[-1], parent['name']) for locale, text in texts.items()},
             'modifier': 'unknown', 'map': point['id'].split(':')[1], 'hash': int(point['id'].split(':')[-1])})

for file in sorted((cache / 'source').glob('Item_Amiibo_DropTable_*.drop.yml')):
    for id in set(re.findall(r'\b(?:Weapon_(?:Sword|Lsword|Spear|Bow|Shield)_\d+|Armor_\d+_(?:Head|Upper|Lower))\b', file.read_text())):
        if id in equipment:
            equipment[id].setdefault('amiiboSources', []).append(file.name)

for sheet in sheets:
    shutil.copyfile(cache / 'icons' / f'{sheet}.png', out / 'icons' / f'{sheet}.png')
payload = {'version': 1, 'items': sorted(equipment.values(), key=lambda x: x['order']), 'locations': locations, 'places': places}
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

(out / 'botw.json').write_text(compact_json(payload) + '\n')
manifest = {'game': 'botw', 'items': len(equipment), 'locations': len(locations),
            'scope': 'Base equipment, five localized names, raw stats, armor upgrades, MainField ground items, equipped enemy weapons, explicit chest drops, fixed shops, and existing catalog interior chests anchored at their entrance. Scaling variants are possible outcomes, not a prediction of current hidden XP. Unresolved modifier rules remain unknown.',
            'sources': ['https://github.com/zeldamods/radar', 'https://github.com/leoetlino/botw', 'https://github.com/marcrobledo/savegame-editors', 'https://zeldamods.org/wiki/Difficulty_scaling'],
            'copyright': 'Game artwork and names belong to Nintendo; source code licenses do not relicense them.', 'mapFiles': source_files}
(out / 'sources.json').write_text(json.dumps(manifest, indent=2) + '\n')
print(f'Built {len(equipment)} equipment definitions and {len(locations)} evidenced sources.')
