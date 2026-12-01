"""Generates behavior-pack data (effect entities, items, recipe) plus the
resource-pack item atlas and language files."""
from __future__ import annotations

import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
BP = os.path.join(ROOT, 'packs', 'behavior_packs', 'elemental_arts_bp')
RP = os.path.join(ROOT, 'packs', 'resource_packs', 'elemental_arts_rp')


def dump(base, path, data):
    full = os.path.join(base, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, 'w') as f:
        json.dump(data, f, indent=1)


# Effect entities: (id suffix, failsafe lifetime seconds, extra properties, display name)
FX = [
    ('boulder', 10, {}, 'Cannon Boulder'),
    ('meteor', 12, {}, 'Collapse Meteor'),
    ('rupture_spike', 8, {}, 'Rupture Spire'),
    ('earthen_grasp', 12, {}, 'Earthen Grasp'),
    ('lithic_armor', 40, {'elemarts:integrity': {'type': 'int', 'range': [0, 3], 'default': 3, 'client_sync': True}}, 'Lithic Armor'),
    ('tectonic_plate', 14, {}, 'Tectonic Plate'),
    ('fissure', 10, {}, 'Fault Line'),
    # Water
    ('water_jet', 8, {'elemarts:length': {'type': 'float', 'range': [0.0, 16.0], 'default': 0.0, 'client_sync': True},
                      'elemarts:pitch': {'type': 'float', 'range': [-90.0, 90.0], 'default': 0.0, 'client_sync': True}}, 'Water Jet'),
    ('tidal_wave', 8, {}, 'Tidal Wave'),
    ('great_wave', 12, {}, 'Great Wave'),
    ('riptide', 6, {}, 'Riptide Current'),
    ('aqua_prison', 10, {}, 'Aqua Prison'),
    ('maelstrom', 12, {}, 'Maelstrom'),
    ('geyser', 12, {}, 'Geyser'),
]


def fx_entity(name, lifetime, extra_props):
    props = {'elemarts:phase': {'type': 'int', 'range': [0, 3], 'default': 0, 'client_sync': True}}
    props.update(extra_props)
    return {
        'format_version': '1.21.0',
        'minecraft:entity': {
            'description': {
                'identifier': f'elemarts:{name}',
                'is_spawnable': False,
                'is_summonable': True,
                'properties': props,
            },
            'component_groups': {
                'elemarts:expired': {'minecraft:instant_despawn': {}},
            },
            'components': {
                'minecraft:type_family': {'family': ['elemarts_fx', 'inanimate']},
                'minecraft:collision_box': {'width': 0.1, 'height': 0.1},
                'minecraft:physics': {'has_gravity': False, 'has_collision': False},
                'minecraft:pushable': {'is_pushable': False, 'is_pushable_by_piston': False},
                'minecraft:damage_sensor': {'triggers': [{'cause': 'all', 'deals_damage': 'no'}]},
                'minecraft:health': {'value': 100, 'max': 100},
                'minecraft:knockback_resistance': {'value': 1.0},
                'minecraft:fire_immune': True,
                'minecraft:timer': {'looping': False, 'time': lifetime, 'time_down_event': {'event': 'elemarts:expire'}},
                'minecraft:conditional_bandwidth_optimization': {
                    'default_values': {'max_optimized_distance': 0.0, 'max_dropped_ticks': 0, 'use_motion_prediction_hints': True}},
            },
            'events': {
                'elemarts:expire': {'add': {'component_groups': ['elemarts:expired']}},
            },
        },
    }


ARTS = [
    ('earth_boulder_cannon', 'Boulder Cannon', 'rare', 'elemarts_earth_1'),
    ('earth_tectonic_rupture', 'Tectonic Rupture', 'rare', 'elemarts_earth_2'),
    ('earth_lithic_armor', 'Lithic Armor', 'rare', 'elemarts_earth_3'),
    ('earth_earthen_grasp', 'Earthen Grasp', 'rare', 'elemarts_earth_4'),
    ('earth_continental_collapse', 'Continental Collapse', 'epic', 'elemarts_earth_ult'),
    ('water_jet', 'Water Jet', 'rare', 'elemarts_water_1'),
    ('water_tidal_push', 'Tidal Push', 'rare', 'elemarts_water_2'),
    ('water_flow_step', 'Flow Step', 'rare', 'elemarts_water_3'),
    ('water_aqua_prison', 'Aqua Prison', 'rare', 'elemarts_water_4'),
    ('water_ocean_dominion', 'Ocean Dominion', 'epic', 'elemarts_water_ult'),
]


def item(ident, icon, rarity, extra=None):
    comps = {
        'minecraft:icon': {'textures': {'default': icon}},
        'minecraft:max_stack_size': 1,
        'minecraft:rarity': {'value': rarity},
        'minecraft:can_destroy_in_creative': False,
        'minecraft:allow_off_hand': False,
        'minecraft:hand_equipped': True,
    }
    comps.update(extra or {})
    return {'format_version': '1.21.60', 'minecraft:item': {
        'description': {'identifier': ident, 'menu_category': {'category': 'equipment'}},
        'components': comps}}


def clean(d):
    if isinstance(d, dict):
        return {k: clean(v) for k, v in d.items() if v is not None}
    return d


def main():
    for name, life, props, _ in FX:
        dump(BP, f'entities/elemarts_{name}.json', fx_entity(name, life, props))
    dump(BP, 'items/elemarts_codex.json', clean(item('elemarts:codex', 'elemarts_codex', 'uncommon', {'minecraft:glint': True})))
    for ident, _, rarity, cat in ARTS:
        extra = {'minecraft:cooldown': {'category': cat, 'duration': 0.25}}
        if rarity == 'epic':
            extra['minecraft:glint'] = True
        dump(BP, f'items/elemarts_{ident}.json', clean(item(f'elemarts:{ident}', f'elemarts_{ident}', rarity, extra)))
    dump(BP, 'recipes/elemarts_codex.json', {
        'format_version': '1.20.10',
        'minecraft:recipe_shapeless': {
            'description': {'identifier': 'elemarts:codex_recipe'},
            'tags': ['crafting_table'],
            'ingredients': [{'item': 'minecraft:book'}, {'item': 'minecraft:cobblestone'}],
            'result': {'item': 'elemarts:codex', 'count': 1},
        },
    })
    tex = {'elemarts_codex': {'textures': 'textures/items/elemarts/codex'}}
    for ident, *_ in ARTS:
        tex[f'elemarts_{ident}'] = {'textures': f'textures/items/elemarts/{ident}'}
    dump(RP, 'textures/item_texture.json', {'resource_pack_name': 'elemental_arts', 'texture_name': 'atlas.items', 'texture_data': tex})
    lang = ['## Elemental Arts', 'pack.name=Elemental Arts', 'pack.description=Master the elements. Awakened: Earth and Water.',
            'item.elemarts:codex=§6Elemental Codex']
    for ident, nm, rarity, _ in ARTS:
        color = '§6' if rarity == 'epic' else ('§b' if ident.startswith('water') else '§e')
        lang.append(f'item.elemarts:{ident}={color}{nm}')
    for name, _, _, disp in FX:
        lang.append(f'entity.elemarts:{name}.name={disp}')
    text = '\n'.join(lang) + '\n'
    for base in (RP, BP):
        os.makedirs(os.path.join(base, 'texts'), exist_ok=True)
        with open(os.path.join(base, 'texts', 'en_US.lang'), 'w') as f:
            f.write(text if base == RP else '\n'.join(lang[:3]) + '\n')
        with open(os.path.join(base, 'texts', 'languages.json'), 'w') as f:
            json.dump(['en_US'], f)
    print('behavior ok:', len(FX), 'entities,', len(ARTS) + 1, 'items')


if __name__ == '__main__':
    main()
