"""Cross-checks identifiers between the scripts and the packs.

Validation tools check each JSON file on its own; this catches broken links
between them (a typo in a particle id, an animation targeting a bone that does
not exist, an icon path with no PNG...)."""
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BP = os.path.join(ROOT, 'packs', 'behavior_packs', 'elemental_arts_bp')
RP = os.path.join(ROOT, 'packs', 'resource_packs', 'elemental_arts_rp')
SRC = os.path.join(ROOT, 'src')
errors = []


def load(p):
    return json.load(open(p))


src = '\n'.join(open(p).read() for p in glob.glob(os.path.join(SRC, '**', '*.ts'), recursive=True))

particles = {load(p)['particle_effect']['description']['identifier'] for p in glob.glob(os.path.join(RP, 'particles', '*.json'))}
sounds = set(load(os.path.join(RP, 'sounds', 'sound_definitions.json'))['sound_definitions'])
bp_entities = {load(p)['minecraft:entity']['description']['identifier']: load(p) for p in glob.glob(os.path.join(BP, 'entities', '*.json'))}
rp_entities = {load(p)['minecraft:client_entity']['description']['identifier']: load(p) for p in glob.glob(os.path.join(RP, 'entity', '*.json'))}
items = {load(p)['minecraft:item']['description']['identifier']: load(p) for p in glob.glob(os.path.join(BP, 'items', '*.json'))}
geos = {}
for p in glob.glob(os.path.join(RP, 'models', 'entity', '*.geo.json')):
    for g in load(p)['minecraft:geometry']:
        geos[g['description']['identifier']] = {b['name'] for b in g['bones']}
anims = {}
for p in glob.glob(os.path.join(RP, 'animations', '*.json')):
    anims.update(load(p)['animations'])
ctrls = {}
for p in glob.glob(os.path.join(RP, 'animation_controllers', '*.json')):
    ctrls.update(load(p)['animation_controllers'])
rcs = {}
for p in glob.glob(os.path.join(RP, 'render_controllers', '*.json')):
    rcs.update(load(p)['render_controllers'])

# Bedrock rejects bare numbers/strings for vector channels inside keyframes
# ("unknown child schema option type. Allowed types: 'array' 'object'").
for aid, a in anims.items():
    for bone, chans in a.get('bones', {}).items():
        for ch, val in chans.items():
            vals = list(val.values()) if isinstance(val, dict) else [val]
            for k in vals:
                if isinstance(k, dict):
                    k = k.get('post', k.get('pre'))
                if not (isinstance(k, list) and len(k) == 3):
                    errors.append(f'{aid}: {bone}.{ch} has a non-[x,y,z] value {k!r}')
item_tex = load(os.path.join(RP, 'textures', 'item_texture.json'))['texture_data']
lang = open(os.path.join(RP, 'texts', 'en_US.lang')).read()
sound_files = {os.path.splitext(os.path.relpath(p, RP))[0] for p in glob.glob(os.path.join(RP, 'sounds', '**', '*.ogg'), recursive=True)}

props_known = set()
for e in bp_entities.values():
    props_known |= set(e['minecraft:entity']['description'].get('properties', {}))
for pid in set(re.findall(r'"(elemarts:[a-z_0-9]+)"', src)):
    if pid in ('elemarts:codex', 'elemarts:player_data', 'elemarts:arts') or pid in items or pid in particles or pid in bp_entities or pid in props_known:
        continue
    errors.append(f'script references unknown id {pid}')
for sid in set(re.findall(r'"(elemarts\.[a-z_.]+)"', src)):
    if sid not in sounds:
        errors.append(f'unknown sound {sid}')
for ent in set(re.findall(r'"(elemarts:[a-z_]+)"', src)) & (set(bp_entities) | set(rp_entities)):
    if ent not in bp_entities:
        errors.append(f'entity {ent} missing in behavior pack')
    if ent not in rp_entities:
        errors.append(f'entity {ent} missing in resource pack')
for path in set(re.findall(r'"(textures/[a-z_/]+)"', src)):
    if not os.path.exists(os.path.join(RP, path + '.png')):
        errors.append(f'missing texture {path}.png')
cats = set(re.findall(r'category: "([a-z_0-9]+)"', src))
for ident, it in items.items():
    c = it['minecraft:item']['components']
    icon = c['minecraft:icon']['textures']['default']
    if icon not in item_tex:
        errors.append(f'item {ident} icon {icon} not in item_texture.json')
    elif not os.path.exists(os.path.join(RP, item_tex[icon]['textures'] + '.png')):
        errors.append(f'item {ident} texture file missing')
    if 'minecraft:cooldown' in c and c['minecraft:cooldown']['category'] not in cats:
        errors.append(f'item {ident} cooldown category not used by scripts')
    if f'item.{ident}=' not in lang:
        errors.append(f'no display name for {ident}')
    if ident != 'elemarts:codex' and f'"{ident}"' not in src:
        errors.append(f'item {ident} not referenced by scripts')
for ev, d in load(os.path.join(RP, 'sounds', 'sound_definitions.json'))['sound_definitions'].items():
    for s in d['sounds']:
        if s['name'] not in sound_files:
            errors.append(f'sound {ev} -> missing file {s["name"]}.ogg')
for ident, ce in rp_entities.items():
    d = ce['minecraft:client_entity']['description']
    geo = d['geometry']['default']
    bones = geos.get(geo)
    if bones is None:
        errors.append(f'{ident}: geometry {geo} not found')
        continue
    if ident not in bp_entities:
        errors.append(f'{ident}: no behavior entity')
    if f'entity.{ident}.name=' not in lang:
        errors.append(f'{ident}: no lang name')
    for tex in d['textures'].values():
        if not os.path.exists(os.path.join(RP, tex + '.png')):
            errors.append(f'{ident}: texture {tex} missing')
    for rc in d['render_controllers']:
        rc = rc if isinstance(rc, str) else list(rc)[0]
        if rc not in rcs:
            errors.append(f'{ident}: render controller {rc} missing')
    for key, aid in d['animations'].items():
        if aid.startswith('controller.'):
            c = ctrls.get(aid)
            if not c:
                errors.append(f'{ident}: controller {aid} missing')
                continue
            for sname, s in c['states'].items():
                for a in s.get('animations', []):
                    a = a if isinstance(a, str) else list(a)[0]
                    if a not in d['animations']:
                        errors.append(f'{ident}: state {sname} plays unknown animation key {a}')
                for pe in s.get('particle_effects', []):
                    if pe['effect'] not in d.get('particle_effects', {}):
                        errors.append(f'{ident}: state {sname} uses unknown particle key {pe["effect"]}')
            continue
        a = anims.get(aid)
        if not a:
            errors.append(f'{ident}: animation {aid} missing')
            continue
        for b in a.get('bones', {}):
            if b not in bones:
                errors.append(f'{ident}: animation {aid} targets missing bone {b}')
    for pk, pid in d.get('particle_effects', {}).items():
        if pid not in particles:
            errors.append(f'{ident}: particle {pid} missing')
    props = bp_entities.get(ident, {}).get('minecraft:entity', {}).get('description', {}).get('properties', {})
    blob = json.dumps(ce) + json.dumps(anims) + json.dumps(ctrls)
    for prop in set(re.findall(r"q\.property\('([a-z_:]+)'\)", blob)):
        if prop not in props and any(prop in json.dumps(anims[x]) for x in d['animations'].values() if x in anims) :
            errors.append(f'{ident}: reads property {prop} it does not define')

# The manifest must declare exactly the script API versions the code was
# type-checked against (some tools silently bump them to the newest release).
pkg = json.load(open(os.path.join(ROOT, 'package.json')))['devDependencies']
for dep in load(os.path.join(BP, 'manifest.json'))['dependencies']:
    mod = dep.get('module_name')
    if mod in pkg and dep['version'] != pkg[mod]:
        errors.append(f'manifest declares {mod} {dep["version"]} but the code is type-checked against {pkg[mod]}')

print(f'checked: {len(particles)} particles, {len(sounds)} sounds, {len(bp_entities)} entities, {len(items)} items, '
      f'{len(anims)} animations, {len(ctrls)} controllers, {len(rcs)} render controllers')
if errors:
    print('\n'.join('ERROR ' + e for e in sorted(set(errors))))
    sys.exit(1)
print('all cross-references resolve')
