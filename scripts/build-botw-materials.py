"""Build sourced BOTW material locations and original inventory sprites.

Run with: uv run --with pyyaml python scripts/build-botw-materials.py --source-dir PATH
Source cache is intentionally separate from the application and is not published.
"""
import argparse
import collections
import hashlib
import json
import math
from pathlib import Path
import re
import shutil
import urllib.request
import yaml
import zlib

parser = argparse.ArgumentParser()
parser.add_argument("--source-dir", type=Path, required=True)
args = parser.parse_args()
cache = args.source_dir
root = Path(__file__).resolve().parents[1]
out = root / "public/materials"
(out / "icons").mkdir(parents=True, exist_ok=True)
locales = {"zh-CN": "CNzh", "zh-TW": "TWzh", "ja-JP": "JPja", "ko-KR": "KRko", "en-US": "USen"}

class GameYaml(yaml.SafeLoader):
    pass

def tagged(loader, suffix, node):
    if isinstance(node, yaml.ScalarNode):
        return loader.construct_scalar(node)
    if isinstance(node, yaml.SequenceNode):
        return loader.construct_sequence(node)
    return loader.construct_mapping(node)

GameYaml.add_multi_constructor("!", tagged)

def plain(entry):
    result = ""
    reading = 0
    for part in entry.get("contents", []):
        if "text" in part:
            text = part["text"]
            if reading:
                text = text.encode("utf-16-le")[reading:].decode("utf-16-le")
                reading = 0
            result += text
        else:
            ruby = part.get("control", {}).get("zero", {}).get("zero", {})
            if "field_2" in ruby and "field_3" in ruby:
                reading = ruby["field_3"]
    return result.replace("\\n", " ").strip()

texts = {}
for locale, lang in locales.items():
    labels = {}
    for path in sorted((cache / "text").glob(f"{lang}-*.yml")):
        for key, entry in yaml.safe_load(path.read_text())["entries"].items():
            if key.endswith("_Name"):
                labels[key[:-5]] = plain(entry)
            elif path.stem.endswith(("LocationMarker", "Dungeon")):
                labels[key] = plain(entry)
    texts[locale] = labels

info = json.loads((cache / "source/content-ActorInfo.product.json").read_text())["Actors"]
actors = {a["name"]: a for a in info}
icons_text = (cache / "editor-icons.txt").read_text()
sheets = {}
for name, values in re.findall(r"(Item_(?:FishGet|Fruit|InsectGet|MushroomGet|Ore|PlantGet|Material|Meat)|Other):\[([^\]]*)\]", icons_text):
    sheets[name] = re.findall(r"'([^']+)'", values)

def canonical(name):
    name = name.replace("Item_Plant_", "Item_PlantGet_").replace("Item_Mushroom_", "Item_MushroomGet_")
    if name.startswith("Animal_Fish_"):
        name = name.replace("Animal_Fish_", "Item_FishGet_")
    return name

materials = {}
for sheet, values in sheets.items():
    for index, suffix in enumerate(values):
        if suffix.startswith("Normal"):
            continue
        if sheet == "Other" and suffix not in ["BeeHome", "Obj_FireWoodBundle"]:
            continue
        mid = suffix if sheet == "Other" else f"{sheet}_{suffix}"
        if mid == "Item_Ore_J":
            continue  # Star fragments are outside the requested gathering scope.
        mid = mid.replace("Item_InsectGet_", "Animal_Insect_")
        if sheet == "Item_InsectGet" and suffix in ["K", "O", "Z"]:
            index = values.index("Normal" + suffix)
        names = {loc: data.get(mid) or data.get(mid.replace("Animal_Insect_", "Item_InsectGet_")) or data.get(mid.replace("MushroomGet_", "Mushroom_").replace("PlantGet_", "Plant_")) for loc, data in texts.items()}
        if not all(names.values()):
            raise ValueError(f"Missing official localized name: {mid}: {names}")
        group = "plants" if sheet in ["Item_Fruit", "Item_MushroomGet", "Item_PlantGet"] else "fish" if sheet == "Item_FishGet" else "insects" if sheet == "Item_InsectGet" else "ore" if sheet == "Item_Ore" else "other"
        materials[mid] = {"id": mid, "names": names, "group": group,
            "icon": {"sheet": sheet, "index": index, "columns": min(16, len(values)), "rows": math.ceil(len(values) / 16)}, "locations": []}

catalog = json.loads((root / "public/catalogs/botw.json").read_text())
places = []
for point in catalog:
    if point["category"] not in ["location", "landmark", "village", "stable", "shrine", "tower"] or not point.get("at"):
        continue
    key = str(point.get("key", point["id"].split(":", 1)[1])).removeprefix("Location_")
    if point["category"] == "shrine":
        key = point["id"].split(":", 1)[1]
    names = {loc: data.get(key) for loc, data in texts.items()}
    if not all(names.values()):
        continue
    places.append({"id": key, "at": point["at"], "names": names})
# Use the nearest named map landmark only as a nearby reference, never as a replacement coordinate.
place_ids = set()
def nearby(at):
    if not places:
        raise ValueError("No localized map landmarks")
    place = min(places, key=lambda p: math.dist(p["at"], at))
    place_ids.add(place["id"])
    return place["id"]

shops = {}
for path in sorted((cache / "source").glob("*.shop.yml")):
    if path.name.startswith(("Npc_Road_", "Npc_Attacked_")):
        continue  # Moving merchant spawn anchors are not fixed shops.
    obj = yaml.load(path.read_text(), Loader=GameYaml)["param_root"]["objects"]
    stock = {}
    for table in obj.values():
        for key, value in table.items():
            if key.startswith("ItemName") and value in materials:
                suffix = key[len("ItemName"):]
                quantity = int(table.get("ItemNum" + suffix, 0))
                if quantity > 0 or quantity == -1:
                    stock[value] = {"stock": quantity}
    if stock:
        shops[path.name.removesuffix(".shop.yml")] = stock
if "Npc_MamonoShop_A" in shops:
    shops["Npc_MamonoShop"] = shops["Npc_MamonoShop_A"]

locations = []
seen = set()
conditions = {}
source_files = []
for path in sorted((cache / "source").glob("content-map-MainField-*.json")):
    data = json.loads(path.read_bytes())
    if not isinstance(data, dict) or "Objs" not in data:
        continue
    match = re.search(r"MainField-([A-J]-[1-8])-\1_(Dynamic|Static)\.json$", path.name)
    if not match:
        continue
    field, map_type = match.groups()
    source_files.append({"file": f"{field}/{field}_{map_type}.json", "sha256": hashlib.sha256(path.read_bytes()).hexdigest()})
    sale_stock = {}
    sale_displays = set()
    for placed in data["Objs"]:
        item = canonical(placed["UnitConfigName"])
        if item not in materials:
            continue
        for link in placed.get("LinksToObj", []):
            if link["DefinitionName"] != "ForSale":
                continue
            sale_displays.add(placed["HashId"])
            stock = sale_stock.setdefault(link["DestUnitHashId"], {})
            stock[item] = {"stock": stock.get(item, {"stock": 0})["stock"] + 1}
    for obj in data["Objs"]:
        actor = obj["UnitConfigName"]
        params = obj.get("!Parameters", {})
        a = actors.get(actor, {})
        if obj["HashId"] in sale_displays or actor.startswith("Npc_Assassin_"):
            continue
        if actor == "Npc_MamonoShop" and field == "I-1":
            continue  # Skull Lake is the first meeting, not a functioning shop.
        shop_stock = {**shops.get(actor, {}), **sale_stock.get(obj["HashId"], {})}
        kind = "gather"
        item_ids = []
        mid = canonical(actor)
        if mid in materials:
            item_ids = [mid]
            kind = "animal" if actor.startswith(("Animal_Fish_", "Animal_Insect_")) else "gather"
        elif actor.startswith("Obj_Mineral_") and actor in ["Obj_Mineral_A_01", "Obj_Mineral_B_01", "Obj_Mineral_C_01"]:
            item_ids = [m for m in a.get("drops", {}).get("Normal", []) if m in materials]
            kind = "ore"
        elif actor.startswith("Obj_Tree"):
            item_ids = ["Obj_FireWoodBundle"] if "Obj_FireWoodBundle" in a.get("drops", {}).get("Normal", []) else []
        elif shop_stock:
            item_ids = list(shop_stock)
            kind = "shop"
        if not item_ids or obj["HashId"] in seen:
            continue
        # Explicit story/event spawns and one-off placed item rewards are not farming guarantees.
        if any(key in params for key in ["AppearGameDataName", "IsCreateInWater", "GamedataFlag"]):
            continue
        at = [round(obj["Translate"][0], 2), round(obj["Translate"][2], 2)]
        lid = f"{field}:{obj['HashId']}"
        loc = {"id": lid, "at": at, "actor": actor, "kind": kind, "place": nearby(at)}
        times = a.get("invalidTimes", [])
        weathers = a.get("invalidWeathers", [])
        tags = set(a.get("tags", {}).values())
        if zlib.crc32(b"RevivalRandom") in tags:
            loc["revival"] = "random"
        elif zlib.crc32(b"RevivalBloodyMoon") in tags:
            loc["revival"] = "blood-moon"
        if times or weathers:
            conditions[actor] = {"invalidTimes": times, "invalidWeathers": weathers}
        if kind == "shop":
            loc["stock"] = shop_stock
            if actor == "Npc_MamonoShop":
                loc["note"] = "kilton"
        locations.append(loc)
        seen.add(obj["HashId"])
        for item_id in item_ids:
            materials[item_id]["locations"].append(lid)

# These two lakes are documented dynamic spawn areas, not invented fixed fish placements.
for key in ["FeoreRiver", "NutsLake"]:
    place = next(p for p in places if p["id"] == key)
    lid = "area:" + key
    locations.append({"id": lid, "at": place["at"], "actor": "Animal_Fish_X", "kind": "area", "place": key,
        "note": "stealthfin", "source": "https://www.zeldadungeon.net/wiki/Stealthfin_Trout"})
    materials["Item_FishGet_X"]["locations"].append(lid)
    place_ids.add(key)
# Only display materials with verified obtainable placement or shop records.
missing = [m["names"]["en-US"] for m in materials.values() if not m["locations"]]
print("No fixed source in this extraction:", missing)
materials = [m for m in materials.values() if m["locations"]]
materials.sort(key=lambda m: actors.get(m["id"], {}).get("sortKey", 999999))
for sheet in set(m["icon"]["sheet"] for m in materials):
    dest = out / "icons" / f"{sheet}.png"
    if not dest.exists():
        url = f"https://raw.githubusercontent.com/marcrobledo/savegame-editors/master/zelda-botw/assets/{sheet}.png"
        dest.write_bytes(urllib.request.urlopen(url, timeout=25).read())

payload = {"version": 1, "materials": materials, "locations": locations,
    "places": [p for p in places if p["id"] in place_ids], "conditions": conditions}
(out / "botw.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n")
manifest = {"game": "botw", "scope": "MainField gathering, wildlife spawn placements, ore deposits and fixed shops. Enemy drops, dragon parts and star fragments are excluded. Long-distance traveling merchant anchors and items without verified sources are omitted. Beedle locations are his stable spawn anchors. The two Stealthfin Trout lakes are explicitly regional, not exact spawns.",
 "sources": ["https://github.com/zeldamods/radar/tree/master/content/map/MainField", "https://github.com/zeldamods/radar/blob/master/content/ActorInfo.product.json", "https://github.com/leoetlino/botw/tree/master/Message", "https://github.com/leoetlino/botw/tree/master/Actor/ShopData", "https://github.com/marcrobledo/savegame-editors/tree/master/zelda-botw/assets", "https://www.spriters-resource.com/wii_u/thelegendofzeldabreathofthewild/", "https://zeldamods.org/wiki/WorldMgr"],
 "copyright": "Original game names and inventory sprites belong to Nintendo. Source code licenses do not relicense the game artwork.",
 "materials": len(materials), "locations": len(locations), "notMapped": missing, "mapFiles": source_files}
(out / "sources.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
print(f"Built {len(materials)} materials, {len(locations)} placements, {len(conditions)} conditional actors and {len(place_ids)} localized nearby landmarks")
