"""Renders docs/showcase.png: every Earth model in key animation poses, plus icons."""
import json
import os
import sys
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from preview import render  # noqa: E402

ROOT = os.path.dirname(HERE)
RP = os.path.join(ROOT, 'packs', 'resource_packs', 'elemental_arts_rp')
M = os.path.join(RP, 'models', 'entity')
A = os.path.join(RP, 'textures', 'entity', 'elemarts', 'earth_atlas.png')
TMP = os.path.join(ROOT, 'docs', '.render')
os.makedirs(TMP, exist_ok=True)

OPEN = {1: 18, 2: 10, 3: 6}
CLENCH = {1: -66, 2: -62, 3: -52}


def hand_pose(kind):
    pose = {}
    vals = OPEN if kind == 'open' else CLENCH
    for f in range(1, 5):
        for s in range(1, 4):
            pose[f'finger{f}_{s}'] = {'rot': [vals[s], 0, 0]}
    pose['thumb_1'] = {'rot': [0, 0, -8 if kind == 'open' else 72]}
    pose['thumb_2'] = {'rot': [0, 0, 0 if kind == 'open' else 38]}
    if kind == 'slam':
        pose['arm'] = {'rot': [87, 0, 0]}
    return pose


def armor_with_dummy():
    g = json.load(open(os.path.join(M, 'elemarts_lithic_armor.geo.json')))
    uv = {f: {'uv': [0, 192], 'uv_size': [16, 16]} for f in ['north', 'south', 'east', 'west', 'up', 'down']}
    cubes = [([-4, 24, -4], [8, 8, 8]), ([-4, 12, -2], [8, 12, 4]), ([4, 12, -2], [4, 12, 4]), ([-8, 12, -2], [4, 12, 4]),
             ([-4, 0, -2], [4, 12, 4]), ([0, 0, -2], [4, 12, 4])]
    g['minecraft:geometry'][0]['bones'].append({'name': 'player', 'pivot': [0, 0, 0],
                                                'cubes': [{'origin': o, 'size': s, 'uv': uv} for o, s in cubes]})
    p = os.path.join(TMP, 'armor_dummy.geo.json')
    json.dump(g, open(p, 'w'))
    return p


TILES = [
    ('Boulder Cannon - boulder', os.path.join(M, 'elemarts_boulder.geo.json'), {}, 145, 24),
    ('Tectonic Rupture - spire', os.path.join(M, 'elemarts_rupture_spike.geo.json'), {}, 145, 18),
    ('Tectonic Rupture - fault line', os.path.join(M, 'elemarts_fissure.geo.json'), {}, 150, 40),
    ('Lithic Armor (on a player)', None, {}, 150, 18),
    ('Earthen Grasp - open', os.path.join(M, 'elemarts_earthen_grasp.geo.json'), hand_pose('open'), 130, 18),
    ('Earthen Grasp - clench', os.path.join(M, 'elemarts_earthen_grasp.geo.json'), hand_pose('fist'), 130, 18),
    ('Earthen Grasp - slam', os.path.join(M, 'elemarts_earthen_grasp.geo.json'), hand_pose('slam'), 75, 20),
    ('Collapse - tectonic plate', os.path.join(M, 'elemarts_tectonic_plate.geo.json'), {'slab': {'rot': [-32, 0, 6]}}, 120, 22),
    ('Collapse - molten meteor', os.path.join(M, 'elemarts_meteor.geo.json'), {}, 145, 24),
]


WA = os.path.join(RP, 'textures', 'entity', 'elemarts', 'water_atlas.png')
WATER_TILES = [
    ('Water Jet - stream (side)', 'elemarts_water_jet.geo.json', {'root': {'rot': [90, 0, 0]}}, 95, 12),
    ('Tidal Push - wave profile', 'elemarts_tidal_wave.geo.json', {}, 90, 6),
    ('Tidal Push - wave front', 'elemarts_tidal_wave.geo.json', {}, 205, 18),
    ('Flow Step - riptide current', 'elemarts_riptide.geo.json', {}, 140, 28),
    ('Aqua Prison - sphere', 'elemarts_aqua_prison.geo.json', {}, 145, 20),
    ('Ocean Dominion - maelstrom', 'elemarts_maelstrom.geo.json', {}, 150, 48),
    ('Ocean Dominion - great wave crashing', 'elemarts_tidal_wave.geo.json',
     {f'lip_{i}': {'rot': [70, 0, 0]} for i in range(8)}, 120, 14),
    ('Ocean Dominion - geyser', 'elemarts_geyser.geo.json', {}, 145, 10),
    ('Ocean Dominion - geyser crown (top)', 'elemarts_geyser.geo.json', {}, 150, 62),
]


def water_sheet():
    T = 300
    cols = 3
    rows = 3
    W, H = cols * T, rows * (T + 22) + 110
    sheet = Image.new('RGB', (W, H), (18, 32, 44))
    d = ImageDraw.Draw(sheet)
    font = ImageFont.load_default()
    for i, (label, geo, pose, yaw, pitch) in enumerate(WATER_TILES):
        out = os.path.join(TMP, f'wtile{i}.png')
        render(os.path.join(M, geo), WA, out, pose=pose, yaw=yaw, pitch=pitch, size=T, bg=(64, 86, 58), translucent=True)
        x, y = (i % cols) * T, (i // cols) * (T + 22)
        sheet.paste(Image.open(out), (x, y))
        d.text((x + 8, y + T + 5), label, fill=(150, 220, 255), font=font)
    y0 = rows * (T + 22) + 10
    d.text((8, y0), 'Water arts', fill=(150, 220, 255), font=font)
    for k, name in enumerate(['water_jet', 'water_tidal_push', 'water_flow_step', 'water_aqua_prison', 'water_ocean_dominion']):
        icon = Image.open(os.path.join(RP, 'textures', 'items', 'elemarts', f'{name}.png')).resize((64, 64), Image.NEAREST)
        sheet.paste(icon, (12 + k * 76, y0 + 20), icon)
    sheet.save(os.path.join(ROOT, 'docs', 'showcase_water.png'))
    print('wrote docs/showcase_water.png')


def main():
    os.makedirs(TMP, exist_ok=True)
    water_sheet()
    T = 300
    cols = 3
    rows = (len(TILES) + cols - 1) // cols
    W, H = cols * T, rows * (T + 22) + 110
    sheet = Image.new('RGB', (W, H), (34, 30, 28))
    d = ImageDraw.Draw(sheet)
    font = ImageFont.load_default()
    for i, (label, geo, pose, yaw, pitch) in enumerate(TILES):
        geo = geo or armor_with_dummy()
        out = os.path.join(TMP, f'tile{i}.png')
        render(geo, A, out, pose=pose, yaw=yaw, pitch=pitch, size=T, bg=(46, 42, 40))
        x, y = (i % cols) * T, (i // cols) * (T + 22)
        sheet.paste(Image.open(out), (x, y))
        d.text((x + 8, y + T + 5), label, fill=(255, 196, 110), font=font)
    icons = ['codex', 'earth_boulder_cannon', 'earth_tectonic_rupture', 'earth_lithic_armor', 'earth_earthen_grasp',
             'earth_continental_collapse']
    y0 = rows * (T + 22) + 10
    d.text((8, y0), 'Hotbar arts & Codex', fill=(255, 196, 110), font=font)
    for k, name in enumerate(icons):
        icon = Image.open(os.path.join(RP, 'textures', 'items', 'elemarts', f'{name}.png')).resize((64, 64), Image.NEAREST)
        sheet.paste(icon, (12 + k * 76, y0 + 20), icon)
    sheet.save(os.path.join(ROOT, 'docs', 'showcase.png'))
    for f in os.listdir(TMP):
        os.remove(os.path.join(TMP, f))
    os.rmdir(TMP)
    print('wrote docs/showcase.png')


if __name__ == '__main__':
    main()
