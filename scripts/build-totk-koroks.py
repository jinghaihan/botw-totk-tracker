"""Refresh TOTK Korok evidence from the repository root. Pass a cache directory as argument."""
import hashlib
import json
import subprocess
import sys
from math import dist
from pathlib import Path
from urllib.parse import quote

cache = Path(sys.argv[1])
cache.mkdir(parents=True, exist_ok=True)
radar = 'https://radar-totk.zeldamods.org'
markers = 'https://raw.githubusercontent.com/zeldadungeon/maps/1b7423d6ddd74958dc832ecdaad1c50e917c347b/public/totk/markers'
sources = []


def fetch(file, url, note=None):
    path = cache / file
    if not path.exists():
        path.write_bytes(subprocess.check_output(['curl', '-fsSL', '--retry', '2', '--max-time', '30', url]))
    data = path.read_bytes()
    if note:
        sources.append(dict(game='totk', source=url, sha256=hashlib.sha256(data).hexdigest(), note=note))
    return json.loads(data)


def unique(items, label):
    result = list(items)
    if len(result) != 1:
        raise ValueError(f'{label}: expected one match, got {len(result)}')
    return result[0]


def world(coords):
    return [coords[1], -coords[0]]


actors = fetch('actors.json', radar + '/objs/MainField/?q=Korok', 'Korok puzzle types, passenger, camp and flower positions.')
plants = {int(o['hash_id'], 16): o['pos'][::2] for o in actors if o['name'] == 'Obj_Plant_Korok_A_01'}
layers = {}
for layer in ['surface', 'sky']:
    groups = fetch(layer + '.json', f'{markers}/{layer}/koroks.json', 'Single-marker guide IDs and paired puzzle endpoints.')
    layers[layer] = [m for g in groups for section in g['layers'] for m in section['markers']]

# TrackingFlower logic instance suffixes in activation order, documented by ZeldaMods.
sources.append(dict(game='totk', source='https://github.com/zeldamods/objmap-totk/blob/271ecbd3a95fdf4c75a20df26b8562b6027e0bb7/src/components/AppMapDetailsObj.ts#L734-L764',
                    note='TrackingFlower module order. Per-puzzle AI group references are resolved by actor hash.'))
order = {5: ['37f6', 'cb2f', 'c822', '9cde', '0732'],
         10: ['d827', '3435', '994b', '95b8', '7ed8', '5af9', 'a1d9', '68c7', 'd26c', 'e9c4']}


def trail(actor):
    code = actor['korok_id']
    obj = fetch(code + '-actor.json', f"{radar}/obj/{actor['objid']}")
    if obj['hash_id'] != actor['hash_id']:
        raise ValueError(code)
    url = f"{radar}/obj/MainField/{quote(obj['map_name'])}/{obj['hash_id']}/ai_groups"
    logic = unique(fetch(code + '-group.json', url), code)['data']
    refs = logic['References']
    flowers = {r['Path'].split('/')[0]: plants[int(r['Reference'], 16)]
               for r in refs if r['Id'].startswith('Obj_Plant_Korok')}
    path = []
    visited = set()
    for suffix in order[len(flowers)]:
        group = unique((r for r in refs if r.get('InstanceName', '').endswith('_' + suffix)), code)
        part = group['Path'].split('/')[0]
        visited.add(part)
        path.append(flowers[part])
    # HF29 returns to the first position with a different flower actor.
    if len(visited) != len(flowers):
        raise ValueError(code)
    return path


def placement(name, coords):
    return unique((a['pos'][::2] for a in actors if a['name'] == name and dist(a['pos'][::2], coords) < .02), name)


points = {}
for point in json.loads(Path('public/catalogs/totk.json').read_text()):
    if point['category'] != 'korok':
        continue
    code = point['name'].removeprefix('Korok ')
    actor = unique((a for a in actors if a['korok_id'] == code), code)
    kind = actor['korok_type']
    at = actor['pos'][::2]
    carry = kind == 'Korok Friends'
    # Delivery markers are at the camp. Match the passenger in the same pair, never the progress keeper.
    candidates = layers[point['layer']]
    if carry:
        if point.get('korokPath'):
            goal = point['korokPath']['points'][-1]
        else:
            x, y = map(int, point['detail'].removeprefix('Deliver to ').split(', '))
            goal = [x, -y]
        marker = unique((m for m in candidates if dist(world(m['coords']), goal) < 1), code)
    else:
        marker = unique((m for m in candidates if dist(world(m['coords']), at) < .02), code)
    entry = dict(code=code, marker=marker['id'], detail=kind)
    if kind == 'Flower Trail':
        entry['path'] = trail(actor)
    elif carry:
        entry['path'] = [placement('KorokCarryPassenger_Pair', world(marker['path'][-1])),
                         placement('KorokCarry_Destination', world(marker['coords']))]
    elif kind in ('Goal Ring (Race)', 'Land on Target'):
        entry['path'] = [[round(v, 2) for v in world(pair)] for pair in reversed(marker['path'])]
    start = entry['path'][0] if 'path' in entry else at
    if dist(point['at'], start) > (1.1 if kind == 'Flower Trail' else 1) and not (carry and dist(point['at'], at) < 1):
        raise ValueError(f'{code}: catalog start mismatch')
    points[point['id']] = entry
if len(points) != 900 or len({x['marker'] for x in points.values()}) != 900:
    raise ValueError('Incomplete Korok coverage')
Path('scripts/totk-koroks.json').write_text(json.dumps(dict(sources=sources, points=points), indent=2) + '\n')
