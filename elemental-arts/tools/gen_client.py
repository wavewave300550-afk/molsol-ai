"""Generates client-side resources: particle effects, animations, animation
controllers, render controllers and client entity definitions for Earth.

Rotation reminder (see preview.py): +rx tips a bone's top toward -Z (model
front), +rz tips it toward +X.
"""
from __future__ import annotations

import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RP = os.path.join(ROOT, 'packs', 'resource_packs', 'elemental_arts_rp')
PREG = json.load(open(os.path.join(HERE, 'build', 'atlas_regions.json')))['particle']
PTEX = 'textures/particle/elemarts/earth_particles'
AGE = 'v.particle_age / v.particle_lifetime'


def dump(path, data):
    full = os.path.join(RP, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, 'w') as f:
        json.dump(data, f, indent=1)


# ----------------------------------------------------------------------------
# Particles
# ----------------------------------------------------------------------------

def particle(ident, material, comps):
    return {
        'format_version': '1.10.0',
        'particle_effect': {
            'description': {
                'identifier': ident,
                'basic_render_parameters': {'material': material, 'texture': PTEX},
            },
            'components': comps,
        },
    }


def instant(n):
    return {'minecraft:emitter_rate_instant': {'num_particles': n},
            'minecraft:emitter_lifetime_once': {'active_time': 0.05}}


def steady(rate, maxp):
    return {'minecraft:emitter_rate_steady': {'spawn_rate': rate, 'max_particles': maxp},
            'minecraft:emitter_lifetime_looping': {'active_time': 1}}


def uv_static(name, u=None, v=None):
    x, y, w, h = PREG[name]
    return {'texture_width': 256, 'texture_height': 256, 'uv': [u if u is not None else x, v if v is not None else y], 'uv_size': [w, h]}


def uv_variants(name, count, step_x):
    x, y, w, h = PREG[name]
    return uv_static(name, f'{x} + math.floor(v.particle_random_2 * {count}) * {step_x}', y)


def uv_flip(name, frames, fps=8):
    x, y, w, h = PREG[name]
    return {'texture_width': 256, 'texture_height': 256,
            'flipbook': {'base_UV': [x, y], 'size_UV': [w, h], 'step_UV': [w, 0], 'frames_per_second': fps,
                         'max_frame': frames, 'stretch_to_lifetime': True, 'loop': False}}


def billboard(size, uv, facing='rotate_xyz'):
    s = size if isinstance(size, list) else [size, size]
    return {'minecraft:particle_appearance_billboard': {'size': s, 'facing_camera_mode': facing, 'uv': uv}}


def gradient(stops):
    return {'minecraft:particle_appearance_tinting': {'color': {'interpolant': AGE, 'gradient': {str(k): v for k, v in stops}}}}


def spin(rate='math.random(-720, 720)', rot='math.random(0, 360)'):
    return {'minecraft:particle_initial_spin': {'rotation': rot, 'rotation_rate': rate}}


LIT = {'minecraft:particle_appearance_lighting': {}}
SHRINK_END = f'(1 - math.clamp(({AGE} - 0.78) * 4.5, 0, 1))'


def collide(drag=5, bounce=0.3, radius=0.1):
    return {'minecraft:particle_motion_collision': {'collision_drag': drag, 'coefficient_of_restitution': bounce,
                                                     'collision_radius': radius, 'expire_on_contact': False}}


DUST_TINT = gradient([(0.0, [0.8, 0.73, 0.64, 0.0]), (0.08, [0.8, 0.73, 0.64, 0.92]), (0.55, [0.72, 0.65, 0.57, 0.65]),
                      (1.0, [0.62, 0.57, 0.52, 0.0])])
EMBER_TINT = gradient([(0.0, [1.0, 0.95, 0.7, 1.0]), (0.4, [1.0, 0.62, 0.18, 0.9]), (1.0, [0.7, 0.18, 0.04, 0.0])])
FIRE_TINT = gradient([(0.0, [1.0, 0.93, 0.6, 1.0]), (0.35, [1.0, 0.55, 0.12, 0.9]), (0.7, [0.75, 0.18, 0.04, 0.6]),
                      (1.0, [0.2, 0.08, 0.05, 0.0])])


def build_particles():
    P = {}
    sc = 'variable.ea_scale'
    P['earth_dust'] = particle('elemarts:earth_dust', 'particles_blend', {
        **instant(f'math.round(math.random(7, 12) * {sc})'),
        'minecraft:emitter_shape_sphere': {'radius': f'0.5 * {sc}', 'direction': 'outwards'},
        'minecraft:particle_initial_speed': f'math.random(1.2, 3.2) * math.sqrt({sc})',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.9, 1.7)'},
        'minecraft:particle_motion_dynamic': {'linear_acceleration': [0, 0.7, 0], 'linear_drag_coefficient': 2.6},
        **spin('math.random(-40, 40)'),
        **billboard(f'(0.45 + {AGE} * 1.2) * (0.7 + v.particle_random_1 * 0.6) * math.sqrt({sc})', uv_flip('dust', 4)),
        **DUST_TINT, **LIT,
    })
    P['earth_dust_column'] = particle('elemarts:earth_dust_column', 'particles_blend', {
        **instant(f'math.round(10 * {sc})'),
        'minecraft:emitter_shape_disc': {'radius': f'0.35 * {sc}', 'plane_normal': 'y',
                                          'direction': ['math.random(-0.25, 0.25)', 1, 'math.random(-0.25, 0.25)']},
        'minecraft:particle_initial_speed': f'math.random(4, 9) * math.sqrt({sc})',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(1.1, 1.8)'},
        'minecraft:particle_motion_dynamic': {'linear_acceleration': [0, -1, 0], 'linear_drag_coefficient': 2.2},
        **spin('math.random(-60, 60)'),
        **billboard(f'(0.35 + {AGE} * 1.3) * math.sqrt({sc})', uv_flip('dust', 4)),
        **DUST_TINT, **LIT,
    })
    debris_common = {
        'minecraft:particle_motion_dynamic': {'linear_acceleration': [0, -20, 0], 'linear_drag_coefficient': 0.4,
                                              'rotation_drag_coefficient': 0.6},
        **collide(5, 0.32, 0.12), **spin('math.random(-900, 900)'), **LIT,
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(1.4, 2.4)'},
    }
    P['earth_debris'] = particle('elemarts:earth_debris', 'particles_alpha', {
        **instant(f'math.round(math.random(6, 10) * {sc})'),
        'minecraft:emitter_shape_sphere': {'radius': 0.35, 'direction': ['math.random(-1, 1)', 'math.random(0.5, 1.6)', 'math.random(-1, 1)']},
        'minecraft:particle_initial_speed': f'math.random(4, 8) * math.sqrt({sc})',
        **debris_common,
        **billboard(f'(0.1 + v.particle_random_1 * 0.17) * {SHRINK_END}', uv_variants('chunk', 4, 16)),
    })
    P['earth_pebbles'] = particle('elemarts:earth_pebbles', 'particles_alpha', {
        **instant(f'math.round(math.random(10, 18) * {sc})'),
        'minecraft:emitter_shape_sphere': {'radius': 0.4, 'direction': ['math.random(-1, 1)', 'math.random(0.4, 1.4)', 'math.random(-1, 1)']},
        'minecraft:particle_initial_speed': f'math.random(3, 6.5) * math.sqrt({sc})',
        **debris_common,
        **billboard(f'(0.05 + v.particle_random_1 * 0.06) * {SHRINK_END}', uv_variants('pebble', 4, 8)),
    })
    P['earth_shards'] = particle('elemarts:earth_shards', 'particles_alpha', {
        **instant(f'math.round(14 * {sc})'),
        'minecraft:emitter_shape_sphere': {'radius': 0.7, 'direction': 'outwards'},
        'minecraft:particle_initial_speed': 'math.random(4, 8)',
        **debris_common,
        **billboard(f'(0.14 + v.particle_random_1 * 0.18) * {SHRINK_END}', uv_variants('chunk', 4, 16)),
    })
    P['earth_magma_debris'] = particle('elemarts:earth_magma_debris', 'particles_alpha', {
        **instant(f'math.round(math.random(6, 10) * {sc})'),
        'minecraft:emitter_shape_sphere': {'radius': 0.5, 'direction': ['math.random(-1, 1)', 'math.random(0.7, 1.8)', 'math.random(-1, 1)']},
        'minecraft:particle_initial_speed': f'math.random(5, 10) * math.sqrt({sc})',
        **debris_common,
        **billboard(f'(0.12 + v.particle_random_1 * 0.2) * {SHRINK_END}', uv_variants('magma_chunk', 4, 16)),
    })
    P['earth_rubble_rain'] = particle('elemarts:earth_rubble_rain', 'particles_alpha', {
        **instant(f'math.round(14 * {sc})'),
        'minecraft:emitter_shape_box': {'offset': [0, 0, 0], 'half_dimensions': ['variable.ea_radius', 0.6, 'variable.ea_radius'],
                                         'direction': [0, -1, 0]},
        'minecraft:particle_initial_speed': 'math.random(1, 4)',
        **debris_common,
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(1.8, 2.6)'},
        **billboard(f'(0.06 + v.particle_random_1 * 0.16) * {SHRINK_END}', uv_variants('chunk', 4, 16)),
    })
    P['earth_shockwave'] = particle('elemarts:earth_shockwave', 'particles_add', {
        **instant(1),
        'minecraft:emitter_shape_point': {},
        'minecraft:particle_initial_speed': 0,
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'variable.ea_life'},
        **billboard(f'variable.ea_radius * (1 - math.pow(1 - {AGE}, 3))', uv_static('shock_ring'), 'emitter_transform_xz'),
        **gradient([(0.0, [1.0, 0.92, 0.7, 1.0]), (0.5, [1.0, 0.6, 0.18, 0.75]), (1.0, [0.8, 0.25, 0.05, 0.0])]),
    })
    P['earth_dust_ring'] = particle('elemarts:earth_dust_ring', 'particles_blend', {
        **instant(1),
        'minecraft:emitter_shape_point': {},
        'minecraft:particle_initial_speed': 0,
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'variable.ea_life * 1.6'},
        **spin('math.random(-30, 30)'),
        **billboard(f'variable.ea_radius * (0.25 + 0.85 * (1 - math.pow(1 - {AGE}, 2)))', uv_static('dust_ring'), 'emitter_transform_xz'),
        **gradient([(0.0, [0.8, 0.72, 0.62, 0.95]), (0.6, [0.7, 0.63, 0.55, 0.55]), (1.0, [0.6, 0.55, 0.5, 0.0])]), **LIT,
    })
    P['earth_crack'] = particle('elemarts:earth_crack', 'particles_blend', {
        **instant(1),
        'minecraft:emitter_shape_point': {},
        'minecraft:particle_initial_speed': 0,
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'variable.ea_life'},
        **spin('0'),
        **billboard(f'variable.ea_size * (0.55 + 0.45 * math.clamp({AGE} * 8, 0, 1))',
                    uv_static('crack', f'{PREG["crack"][0]} + math.floor(v.particle_random_2 * 2) * 64'), 'emitter_transform_xz'),
        **gradient([(0.0, [1, 1, 1, 0.0]), (0.05, [1, 1, 1, 1.0]), (0.65, [1, 1, 1, 0.95]), (1.0, [1, 1, 1, 0.0])]),
    })
    P['earth_ember'] = particle('elemarts:earth_ember', 'particles_add', {
        **instant(f'math.round(math.random(4, 8) * {sc})'),
        'minecraft:emitter_shape_box': {'offset': [0, 0, 0], 'half_dimensions': [f'0.5 * {sc}', 0.1, f'0.5 * {sc}'],
                                         'direction': ['math.random(-0.3, 0.3)', 1, 'math.random(-0.3, 0.3)']},
        'minecraft:particle_initial_speed': 'math.random(1.5, 3.5)',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.7, 1.4)'},
        'minecraft:particle_motion_dynamic': {'linear_acceleration': [0, 1.2, 0], 'linear_drag_coefficient': 1.4},
        **billboard(f'(0.05 + v.particle_random_1 * 0.06) * (1 - {AGE} * 0.6)', uv_variants('ember', 2, 8)),
        **EMBER_TINT,
    })
    P['earth_hit_spark'] = particle('elemarts:earth_hit_spark', 'particles_add', {
        **instant('math.random(7, 11)'),
        'minecraft:emitter_shape_sphere': {'radius': 0.3, 'direction': 'outwards'},
        'minecraft:particle_initial_speed': 'math.random(3, 6)',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.25, 0.45)'},
        'minecraft:particle_motion_dynamic': {'linear_acceleration': [0, -6, 0], 'linear_drag_coefficient': 3},
        **billboard(f'0.08 * (1 - {AGE})', uv_variants('ember', 2, 8)),
        **EMBER_TINT,
    })
    P['earth_flash'] = particle('elemarts:earth_flash', 'particles_add', {
        **instant(1),
        'minecraft:emitter_shape_point': {},
        'minecraft:particle_initial_speed': 0,
        'minecraft:particle_lifetime_expression': {'max_lifetime': 0.22},
        **billboard(f'{sc} * (0.7 + {AGE} * 1.6)', uv_static('flash')),
        **gradient([(0.0, [1, 0.95, 0.8, 1.0]), (0.5, [1, 0.65, 0.25, 0.6]), (1.0, [1, 0.4, 0.1, 0.0])]),
    })
    P['earth_sigil'] = particle('elemarts:earth_sigil', 'particles_add', {
        **instant(1),
        'minecraft:emitter_shape_point': {},
        'minecraft:particle_initial_speed': 0,
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'variable.ea_life'},
        **spin('variable.ea_spin', '0'),
        **billboard('variable.ea_radius * (0.6 + 0.4 * math.clamp(v.particle_age * 3, 0, 1))', uv_static('sigil'), 'emitter_transform_xz'),
        'minecraft:particle_appearance_tinting': {'color': [
            1.0, 0.78, 0.42,
            'math.clamp(v.particle_age * 5, 0, 1) * math.clamp((v.particle_lifetime - v.particle_age) * 3, 0, 1) * (0.72 + 0.28 * math.sin(v.particle_age * 420))']},
    })
    P['earth_converge'] = particle('elemarts:earth_converge', 'particles_alpha', {
        **instant(f'math.round(16 * {sc})'),
        'minecraft:emitter_shape_sphere': {'radius': 'variable.ea_radius', 'surface_only': True, 'direction': 'inwards'},
        'minecraft:particle_initial_speed': 'variable.ea_radius / 0.5',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 0.48},
        **spin('math.random(-600, 600)'), **LIT,
        **billboard(f'(0.06 + v.particle_random_1 * 0.1) * (1 - {AGE} * 0.5)', uv_variants('pebble', 4, 8)),
    })
    P['earth_converge_glow'] = particle('elemarts:earth_converge_glow', 'particles_add', {
        **instant(f'math.round(12 * {sc})'),
        'minecraft:emitter_shape_sphere': {'radius': 'variable.ea_radius', 'surface_only': True, 'direction': 'inwards'},
        'minecraft:particle_initial_speed': 'variable.ea_radius / 0.5',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 0.48},
        **billboard(f'0.07 * (1 - {AGE} * 0.4)', uv_variants('ember', 2, 8)),
        **EMBER_TINT,
    })
    # --- entity-bound loops -------------------------------------------------
    P['boulder_trail_dust'] = particle('elemarts:boulder_trail_dust', 'particles_blend', {
        **steady(26, 40),
        'minecraft:emitter_shape_sphere': {'radius': 0.7, 'direction': 'outwards'},
        'minecraft:particle_initial_speed': 0.4,
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.5, 0.9)'},
        'minecraft:particle_motion_dynamic': {'linear_drag_coefficient': 2},
        **spin('math.random(-90, 90)'),
        **billboard(f'0.3 + {AGE} * 0.55', uv_flip('dust', 4)),
        **gradient([(0.0, [0.8, 0.72, 0.62, 0.7]), (1.0, [0.62, 0.57, 0.52, 0.0])]), **LIT,
    })
    P['boulder_trail_pebbles'] = particle('elemarts:boulder_trail_pebbles', 'particles_alpha', {
        **steady(14, 22),
        'minecraft:emitter_shape_sphere': {'radius': 0.6, 'direction': 'outwards'},
        'minecraft:particle_initial_speed': 0.6,
        'minecraft:particle_lifetime_expression': {'max_lifetime': 0.9},
        'minecraft:particle_motion_dynamic': {'linear_acceleration': [0, -14, 0]},
        **collide(4, 0.25, 0.08), **spin('math.random(-720, 720)'), **LIT,
        **billboard('0.06 + v.particle_random_1 * 0.05', uv_variants('pebble', 4, 8)),
    })
    P['meteor_trail_fire'] = particle('elemarts:meteor_trail_fire', 'particles_add', {
        **steady(55, 60),
        'minecraft:emitter_shape_sphere': {'radius': 1.0, 'direction': 'outwards'},
        'minecraft:particle_initial_speed': 0.4,
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.25, 0.45)'},
        **billboard(f'0.75 - {AGE} * 0.5', uv_static('glow')),
        **FIRE_TINT,
    })
    P['meteor_trail_smoke'] = particle('elemarts:meteor_trail_smoke', 'particles_blend', {
        **steady(24, 40),
        'minecraft:emitter_shape_sphere': {'radius': 0.9, 'direction': 'outwards'},
        'minecraft:particle_initial_speed': 0.3,
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(1.0, 1.6)'},
        'minecraft:particle_motion_dynamic': {'linear_acceleration': [0, 1, 0], 'linear_drag_coefficient': 1},
        **spin('math.random(-60, 60)'),
        **billboard(f'0.5 + {AGE} * 1.2', uv_static('smoke_small', f'{PREG["smoke_small"][0]} + math.mod(math.floor(v.particle_random_2 * 4), 2) * 16',
                                                    'math.floor(math.floor(v.particle_random_2 * 4) / 2) * 16')),
        **gradient([(0.0, [0.35, 0.3, 0.27, 0.0]), (0.1, [0.3, 0.26, 0.24, 0.85]), (1.0, [0.25, 0.23, 0.22, 0.0])]),
    })
    P['armor_aura'] = particle('elemarts:armor_aura', 'particles_add', {
        **steady(9, 18),
        'minecraft:emitter_shape_sphere': {'radius': 0.75, 'direction': [0, 1, 0]},
        'minecraft:particle_initial_speed': 'math.random(0.2, 0.6)',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.9, 1.5)'},
        'minecraft:particle_motion_dynamic': {'linear_drag_coefficient': 0.8},
        **billboard(f'0.045 * (1 - {AGE} * 0.5)', uv_variants('ember', 2, 8)),
        **EMBER_TINT,
    })
    P['grasp_dust'] = particle('elemarts:grasp_dust', 'particles_blend', {
        **steady(18, 30),
        'minecraft:emitter_shape_disc': {'radius': 1.6, 'plane_normal': 'y', 'direction': 'outwards'},
        'minecraft:particle_initial_speed': 'math.random(0.6, 1.6)',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.8, 1.4)'},
        'minecraft:particle_motion_dynamic': {'linear_acceleration': [0, 0.8, 0], 'linear_drag_coefficient': 1.6},
        **spin('math.random(-40, 40)'),
        **billboard(f'0.45 + {AGE} * 0.9', uv_flip('dust', 4)),
        **DUST_TINT, **LIT,
    })
    for name, data in P.items():
        dump(f'particles/elemarts_{name}.particle.json', data)
    return P


# ----------------------------------------------------------------------------
# Animations
# ----------------------------------------------------------------------------

def smooth(d):
    """Turn {time: value} into catmull-rom keyframes."""
    return {str(round(t, 4)): {'post': v, 'lerp_mode': 'catmullrom'} for t, v in d.items()}


def lin(d):
    return {str(round(t, 4)): v for t, v in d.items()}


def anim(length, bones, loop='hold_on_last_frame', **extra):
    a = {'animation_length': length, 'bones': bones}
    if loop:
        a['loop'] = loop if loop != 'loop' else True
    a.update(extra)
    return a


FINGERS = [f'finger{f}_{s}' for f in range(1, 5) for s in range(1, 4)]
CLENCH = {1: -66, 2: -62, 3: -52}
OPEN = {1: 18, 2: 10, 3: 6}


def hand_animations():
    A = {}
    emerge = {
        'root': {'position': smooth({0.0: [0, -105, 0], 0.38: [0, 9, 0], 0.52: [0, -3, 0], 0.64: [0, 1, 0], 0.75: [0, 0, 0]})},
        'arm': {'rotation': smooth({0.0: [-14, 40, 6], 0.38: [6, -6, -3], 0.6: [0, 0, 0], 0.75: [0, 0, 0]})},
        'rubble': {'position': smooth({0.0: [0, -12, 0], 0.3: [0, 3, 0], 0.45: [0, 0, 0], 0.75: [0, 0, 0]}),
                   'scale': lin({0.0: 0.5, 0.3: 1.2, 0.5: 1.0})},
        'thumb_1': {'rotation': smooth({0.0: [0, 0, 70], 0.35: [0, 0, 60], 0.6: [0, 0, -14], 0.75: [0, 0, -8]})},
        'thumb_2': {'rotation': smooth({0.0: [0, 0, 40], 0.35: [0, 0, 36], 0.6: [0, 0, -6], 0.75: [0, 0, 0]})},
    }
    for b in FINGERS:
        s = int(b[-1])
        emerge[b] = {'rotation': smooth({0.0: [CLENCH[s], 0, 0], 0.35: [CLENCH[s] + 10, 0, 0], 0.6: [OPEN[s] + 8, 0, 0], 0.75: [OPEN[s], 0, 0]})}
    A['animation.elemarts.grasp.emerge'] = anim(0.75, emerge)
    idle = {}
    for b in FINGERS:
        f, s = int(b[6]), int(b[-1])
        idle[b] = {'rotation': [f'math.sin(q.anim_time * 180 + {f * 50 + s * 20}) * {5 - s}', 0, 0]}
    idle['thumb_1'] = {'rotation': [0, 0, 'math.sin(q.anim_time * 180) * -4']}
    A['animation.elemarts.grasp.idle'] = anim(2.0, idle, 'loop')
    clench = {
        'wrist': {'rotation': smooth({0.0: [0, 0, 0], 0.12: [-8, 0, 0], 0.32: [0, 0, 0]})},
        'root': {'position': smooth({0.0: [0, 0, 0], 0.12: [0, -3, 0], 0.3: [0, 0, 0], 0.32: [0, 0, 0]})},
        'thumb_1': {'rotation': smooth({0.0: [0, 0, -8], 0.14: [0, 0, 82], 0.32: [0, 0, 72]})},
        'thumb_2': {'rotation': smooth({0.0: [0, 0, 0], 0.16: [0, 0, 45], 0.32: [0, 0, 38]})},
    }
    for b in FINGERS:
        s = int(b[-1])
        clench[b] = {'rotation': smooth({0.0: [OPEN[s], 0, 0], 0.12 + s * 0.015: [CLENCH[s] - 12, 0, 0], 0.32: [CLENCH[s], 0, 0]})}
    A['animation.elemarts.grasp.clench'] = anim(0.32, clench)
    fist = {b: {'rotation': [CLENCH[int(b[-1])], 0, 0]} for b in FINGERS}
    fist['thumb_1'] = {'rotation': [0, 0, 72]}
    fist['thumb_2'] = {'rotation': [0, 0, 38]}
    A['animation.elemarts.grasp.fist'] = anim(1.0, fist, 'loop')
    crush = {b: {'rotation': [f'math.sin(q.anim_time * 720) * {4 - int(b[-1])}', 0, 0]} for b in FINGERS}
    crush['root'] = {'position': ['math.sin(q.anim_time * 2160) * 0.45', 0, 'math.cos(q.anim_time * 2160) * 0.45']}
    crush['palm'] = {'scale': '1 + math.sin(q.anim_time * 720) * 0.02'}
    A['animation.elemarts.grasp.crush'] = anim(0.5, crush, 'loop')
    A['animation.elemarts.grasp.slam'] = anim(0.6, {
        'arm': {'rotation': smooth({0.0: [0, 0, 0], 0.18: [-20, 0, 0], 0.4: [92, 0, 0], 0.48: [84, 0, 0], 0.6: [87, 0, 0]})},
        'root': {'position': smooth({0.0: [0, 0, 0], 0.38: [0, 0, 0], 0.43: [0, -4, 0], 0.6: [0, -2, 0]})},
        'wrist': {'rotation': smooth({0.0: [0, 0, 0], 0.18: [-12, 0, 0], 0.4: [14, 0, 0], 0.6: [6, 0, 0]})},
    })
    A['animation.elemarts.grasp.sink'] = anim(1.0, {
        'arm': {'rotation': lin({0.0: [87, 0, 0], 1.0: [70, 0, 10]})},
        'root': {'position': smooth({0.0: [0, -2, 0], 0.15: [0, -1, 0], 1.0: [0, -72, 0]}),
                 'scale': lin({0.0: 1.0, 1.0: 0.55})},
        'rubble': {'position': lin({0.0: [0, 0, 0], 0.3: [0, 0, 0], 1.0: [0, -14, 0]})},
    })
    return A


def spike_animations():
    A = {}
    A['animation.elemarts.rupture.base'] = anim(1.0, {'root': {'rotation': [0, 'v.yaw', 0], 'scale': 'v.size'}}, 'loop')
    erupt = {
        'spike_main': {'position': smooth({0.0: [0, -62, 0], 0.1: [0, 7, 0], 0.18: [0, -2.5, 0], 0.26: [0, 1, 0], 0.34: [0, 0, 0]}),
                       'rotation': smooth({0.0: [0, 0, 0], 0.1: ['v.lean', 0, '-v.lean * 0.5'], 0.3: [0, 0, 0], 0.34: [0, 0, 0]})},
        'rubble': {'position': smooth({0.0: [0, -8, 0], 0.08: [0, 2.5, 0], 0.2: [0, 0, 0], 0.3: [0, 0, 0]}),
                   'scale': lin({0.0: 0.6, 0.12: 1.15, 0.25: 1.0})},
        'shards': {'position': lin({0.0: [0, -10, 0], 0.1: [0, 12, 0], 0.45: [0, 30, 0]}),
                   'scale': lin({0.0: 0.0, 0.1: 1.2, 0.45: 0.0}),
                   'rotation': lin({0.0: [0, 0, 0], 0.45: [200, 300, 90]})},
    }
    for name, delay in (('spike_a', 0.06), ('spike_b', 0.1), ('spike_c', 0.03), ('spike_d', 0.13)):
        erupt[name] = {'position': smooth({0.0: [0, -50, 0], delay: [0, -50, 0], delay + 0.1: [0, 5, 0], delay + 0.18: [0, -1.5, 0],
                                           delay + 0.26: [0, 0, 0], 0.5: [0, 0, 0]})}
    A['animation.elemarts.rupture.erupt'] = anim(0.5, erupt)
    retract = {
        'spike_main': {'position': smooth({0.0: [0, 0, 0], 0.08: [0, 2, 0], 0.55: [0, -64, 0]}),
                       'rotation': lin({0.0: [0, 0, 0], 0.55: ['v.lean * 2', 0, 6]})},
        'rubble': {'position': lin({0.0: [0, 0, 0], 0.2: [0, 0, 0], 0.55: [0, -9, 0]})},
        'shards': {'scale': 0},
    }
    for i, name in enumerate(('spike_a', 'spike_b', 'spike_c', 'spike_d')):
        retract[name] = {'position': smooth({0.0: [0, 0, 0], 0.05 + i * 0.03: [0, 1.5, 0], 0.5: [0, -52, 0], 0.55: [0, -52, 0]})}
    A['animation.elemarts.rupture.retract'] = anim(0.55, retract)
    return A


def boulder_animations(prefix, spin_rate, orbit_rate):
    A = {}
    A[f'animation.elemarts.{prefix}.form'] = anim(0.5, {
        'root': {'scale': lin({0.0: 0.1, 0.28: 1.15, 0.4: 0.95, 0.5: 1.0}),
                 'rotation': smooth({0.0: [0, -200, 0], 0.25: [0, -40, 0], 0.5: [0, 0, 0]})},
        'core': {'rotation': smooth({0.0: [-40, 0, 30], 0.3: [10, 0, -6], 0.5: [0, 0, 0]})},
        'orbit': {'rotation': lin({0.0: [0, 0, 0], 0.5: [0, 540, 0]}), 'scale': lin({0.0: 2.2, 0.5: 1.0})},
        'crystals': {'scale': lin({0.0: 0.0, 0.3: 0.0, 0.42: 1.3, 0.5: 1.0})},
    })
    A[f'animation.elemarts.{prefix}.fly'] = anim(1.0, {
        'core': {'rotation': [f'q.anim_time * {spin_rate}', 0, f'q.anim_time * {spin_rate // 4}' if prefix == 'meteor' else 0]},
        'orbit': {'rotation': [0, f'q.anim_time * {orbit_rate}', 0]},
        'root': {'rotation': [0, 0, 'math.sin(q.anim_time * 720) * 3']},
    }, 'loop')
    A[f'animation.elemarts.{prefix}.impact'] = anim(0.15, {'root': {'scale': lin({0.0: 1.0, 0.06: 1.35, 0.15: 0.0})}})
    return A


def armor_animations():
    A = {}
    A['animation.elemarts.armor.assemble'] = anim(1.0, {
        'tassets': {'position': smooth({0.0: [0, -14, 0], 0.1: [0, -14, 0], 0.35: [0, 1, 0], 0.45: [0, 0, 0], 1.0: [0, 0, 0]}),
                    'rotation': smooth({0.0: [60, 0, 0], 0.1: [60, 0, 0], 0.35: [0, 0, 0], 1.0: [0, 0, 0]}),
                    'scale': lin({0.0: 0.2, 0.1: 0.2, 0.3: 1.0})},
        'chest': {'position': smooth({0.0: [0, -20, -6], 0.15: [0, -20, -6], 0.5: [0, 1.2, 0], 0.6: [0, 0, 0], 1.0: [0, 0, 0]}),
                  'rotation': smooth({0.0: [-90, 0, 0], 0.15: [-90, 0, 0], 0.5: [0, 0, 0], 1.0: [0, 0, 0]}),
                  'scale': lin({0.0: 0.2, 0.15: 0.2, 0.45: 1.05, 0.6: 1.0})},
        'pauldron_r': {'position': smooth({0.0: [10, -22, 2], 0.3: [10, -22, 2], 0.65: [0, 1.5, 0], 0.75: [0, 0, 0], 1.0: [0, 0, 0]}),
                       'rotation': smooth({0.0: [0, 180, -90], 0.3: [0, 180, -90], 0.65: [0, 0, 0], 1.0: [0, 0, 0]}),
                       'scale': lin({0.0: 0.2, 0.3: 0.2, 0.6: 1.1, 0.75: 1.0})},
        'pauldron_l': {'position': smooth({0.0: [-10, -22, 2], 0.33: [-10, -22, 2], 0.68: [0, 1.5, 0], 0.78: [0, 0, 0], 1.0: [0, 0, 0]}),
                       'rotation': smooth({0.0: [0, -180, 90], 0.33: [0, -180, 90], 0.68: [0, 0, 0], 1.0: [0, 0, 0]}),
                       'scale': lin({0.0: 0.2, 0.33: 0.2, 0.63: 1.1, 0.78: 1.0})},
        'halo': {'scale': lin({0.0: 0.0, 0.6: 0.0, 0.85: 1.25, 1.0: 1.0}), 'rotation': smooth({0.0: [0, 0, -180], 0.6: [0, 0, -180], 1.0: [0, 0, 0]})},
        'orbit': {'scale': lin({0.0: 0.0, 0.55: 0.0, 0.85: 1.15, 1.0: 1.0}), 'rotation': smooth({0.0: [0, -270, 0], 0.55: [0, -270, 0], 1.0: [0, 0, 0]})},
        'body': {'position': smooth({0.0: [0, 0, 0], 0.6: [0, 0, 0], 0.72: [0, -1.2, 0], 0.85: [0, 0, 0], 1.0: [0, 0, 0]})},
    })
    idle = {
        'halo': {'rotation': [0, 0, 'q.anim_time * 90']},
        'orbit': {'rotation': [0, 'q.anim_time * -90', 0]},
        'body': {'position': [0, 'math.sin(q.anim_time * 180) * 0.25', 0]},
    }
    for k in range(1, 4):
        idle[f'ward_{k}'] = {'position': [0, f'math.sin(q.anim_time * 180 + {k * 120}) * 0.7', 0]}
    A['animation.elemarts.armor.idle'] = anim(4.0, idle, 'loop')
    A['animation.elemarts.armor.integrity'] = anim(1.0, {
        f'ward_{k}': {'scale': f"q.property('elemarts:integrity') >= {k} ? 1 : 0"} for k in range(1, 4)}, 'loop')
    A['animation.elemarts.armor.shatter'] = anim(0.45, {
        'chest': {'position': lin({0.0: [0, 0, 0], 0.45: [0, 4, -16]}), 'rotation': lin({0.0: [0, 0, 0], 0.45: [-120, 40, 0]}),
                  'scale': lin({0.0: 1.0, 0.3: 1.0, 0.45: 0.0})},
        'pauldron_r': {'position': lin({0.0: [0, 0, 0], 0.45: [18, 8, 0]}), 'rotation': lin({0.0: [0, 0, 0], 0.45: [0, 90, 140]}),
                       'scale': lin({0.0: 1.0, 0.3: 1.0, 0.45: 0.0})},
        'pauldron_l': {'position': lin({0.0: [0, 0, 0], 0.45: [-18, 8, 0]}), 'rotation': lin({0.0: [0, 0, 0], 0.45: [0, -90, -140]}),
                       'scale': lin({0.0: 1.0, 0.3: 1.0, 0.45: 0.0})},
        'tassets': {'position': lin({0.0: [0, 0, 0], 0.45: [0, -6, -10]}), 'scale': lin({0.0: 1.0, 0.25: 1.0, 0.45: 0.0})},
        'halo': {'scale': lin({0.0: 1.0, 0.15: 1.6, 0.35: 0.0})},
        'orbit': {'scale': lin({0.0: 1.0, 0.2: 1.5, 0.4: 0.0})},
    })
    return A


def plate_animations():
    A = {}
    A['animation.elemarts.plate.base'] = anim(1.0, {'root': {'rotation': [0, 'v.yawj', 0], 'scale': 'v.size'}}, 'loop')
    A['animation.elemarts.plate.thrust'] = anim(0.5, {
        'root': {'position': smooth({0.0: [0, -46, 0], 0.2: [0, 7, 0], 0.32: [0, 2, 0], 0.5: [0, 3, 0]})},
        'slab': {'rotation': smooth({0.0: [0, 0, 0], 0.2: ['-v.tilt - 10', 0, 'v.roll'], 0.35: ['-v.tilt + 3', 0, 'v.roll * 0.5'],
                                     0.5: ['-v.tilt', 0, 'v.roll * 0.6']})},
        'debris': {'position': lin({0.0: [0, -20, 0], 0.2: [0, 6, 0], 0.5: [0, 12, 0]}), 'scale': lin({0.0: 0.0, 0.2: 1.0}),
                   'rotation': lin({0.0: [0, 0, 0], 0.5: [30, 120, 10]})},
    })
    A['animation.elemarts.plate.hover'] = anim(10.0, {
        'root': {'position': [0, 'math.min(q.anim_time, 1.2) * 5 + math.sin(q.anim_time * 180) * 0.8', 0]},
        'slab': {'rotation': ['math.sin(q.anim_time * 1440) * 0.9', 0, 'math.cos(q.anim_time * 1260) * 0.9']},
        'debris': {'rotation': [0, 'q.anim_time * 180', 0], 'position': [0, 'q.anim_time * 2', 0]},
    })
    A['animation.elemarts.plate.collapse'] = anim(0.55, {
        'root': {'position': smooth({0.0: [0, 9, 0], 0.12: [0, 12, 0], 0.3: [0, -4, 0], 0.55: [0, -46, 0]})},
        'slab': {'rotation': smooth({0.0: ['-v.tilt', 0, 'v.roll * 0.6'], 0.25: [12, 0, 'v.roll'], 0.55: [18, 0, 0]}),
                 'scale': lin({0.0: 1.0, 0.3: 1.0, 0.55: 0.6})},
        'debris': {'scale': lin({0.0: 1.0, 0.2: 0.0})},
    })
    return A


def fissure_animations():
    A = {}
    opn = {}
    for i in range(16):
        t0 = round(i * 0.055, 3)
        opn[f'seg_{i}'] = {
            'scale': lin({0.0: 0.0, t0: 0.0, t0 + 0.05: 1.18, t0 + 0.11: 1.0, 1.0: 1.0}) if t0 > 0 else lin({0.0: 0.0, 0.05: 1.18, 0.11: 1.0}),
            'position': lin({0.0: [0, -3, 0], t0: [0, -3, 0], t0 + 0.05: [0, 0.8, 0], t0 + 0.11: [0, 0, 0], 1.0: [0, 0, 0]})
            if t0 > 0 else lin({0.0: [0, -3, 0], 0.05: [0, 0.8, 0], 0.11: [0, 0, 0]}),
        }
    A['animation.elemarts.fissure.open'] = anim(1.0, opn)
    close = {}
    for i in range(16):
        t0 = round((15 - i) * 0.025, 3)
        close[f'seg_{i}'] = {'position': lin({0.0: [0, 0, 0], t0: [0, 0, 0], t0 + 0.3: [0, -4, 0], 0.8: [0, -4, 0]}),
                             'scale': lin({0.0: 1.0, t0: 1.0, t0 + 0.3: 0.3, 0.8: 0.3})}
    A['animation.elemarts.fissure.close'] = anim(0.8, close)
    return A


def vec3(v):
    """Bedrock requires vector channels to be [x, y, z]; a bare number or Molang
    string is rejected inside keyframes ("Allowed types: 'array' 'object'")."""
    return v if isinstance(v, list) else [v, v, v]


def normalize_channels(animations):
    """Expands every uniform scale (top-level or per keyframe, including
    catmull-rom 'pre'/'post' entries) into an explicit [x, y, z] array."""
    for a in animations.values():
        for bone in a.get('bones', {}).values():
            for channel in ('scale', 'position', 'rotation'):
                if channel not in bone:
                    continue
                val = bone[channel]
                if isinstance(val, dict):
                    for t, k in val.items():
                        if isinstance(k, dict):
                            for side in ('pre', 'post'):
                                if side in k:
                                    k[side] = vec3(k[side])
                        else:
                            val[t] = vec3(k)
                else:
                    bone[channel] = vec3(val)
    return animations


def build_animations():
    A = {}
    A.update(boulder_animations('boulder', 1440, 720))
    A.update(boulder_animations('meteor', 720, -1080))
    A.update(spike_animations())
    A.update(hand_animations())
    A.update(armor_animations())
    A.update(plate_animations())
    A.update(fissure_animations())
    dump('animations/elemarts_earth.animation.json', {'format_version': '1.8.0', 'animations': normalize_channels(A)})
    return A


# ----------------------------------------------------------------------------
# Animation controllers
# ----------------------------------------------------------------------------

PH = "q.property('elemarts:phase')"


def state(anims, transitions=None, particles=None, blend=0.08):
    s = {'animations': anims}
    if transitions:
        s['transitions'] = [{k: v} for k, v in transitions]
    if particles:
        s['particle_effects'] = [{'effect': e, 'locator': loc} for e, loc in particles]
    if blend:
        s['blend_transition'] = blend
    return s


def build_controllers():
    C = {
        'controller.animation.elemarts.boulder': {'initial_state': 'form', 'states': {
            'form': state(['form'], [('fly', f'{PH} == 1'), ('impact', f'{PH} == 2')]),
            'fly': state(['fly'], [('impact', f'{PH} == 2')], [('trail_dust', 'center'), ('trail_pebbles', 'center')]),
            'impact': state(['impact']),
        }},
        'controller.animation.elemarts.meteor': {'initial_state': 'fall', 'states': {
            'fall': state(['form', 'fly'], [('impact', f'{PH} == 2')], [('trail_fire', 'center'), ('trail_smoke', 'center')], 0),
            'impact': state(['impact']),
        }},
        'controller.animation.elemarts.rupture': {'initial_state': 'erupt', 'states': {
            'erupt': state(['erupt'], [('retract', f'{PH} == 1')], blend=0),
            'retract': state(['retract'], blend=0.05),
        }},
        'controller.animation.elemarts.grasp': {'initial_state': 'open', 'states': {
            'open': state(['emerge', 'idle'], [('clench', f'{PH} == 1'), ('slam', f'{PH} == 2'), ('sink', f'{PH} == 3')],
                          [('dust', 'base')], 0),
            'clench': state(['clench', 'crush'], [('slam', f'{PH} == 2'), ('sink', f'{PH} == 3')], blend=0.05),
            'slam': state(['fist', 'slam'], [('sink', f'{PH} == 3')], blend=0.05),
            'sink': state(['fist', 'sink'], particles=[('dust', 'base')], blend=0.05),
        }},
        'controller.animation.elemarts.armor': {'initial_state': 'active', 'states': {
            'active': state(['assemble', 'idle', 'integrity'], [('shatter', f'{PH} == 2')], [('aura', 'chest')], 0),
            'shatter': state(['shatter'], blend=0.04),
        }},
        'controller.animation.elemarts.fissure': {'initial_state': 'open', 'states': {
            'open': state(['open'], [('close', f'{PH} == 1')], blend=0),
            'close': state(['close'], blend=0.05),
        }},
        'controller.animation.elemarts.plate': {'initial_state': 'thrust', 'states': {
            'thrust': state(['thrust'], [('hover', f'{PH} == 1'), ('collapse', f'{PH} == 2')], blend=0),
            'hover': state(['hover'], [('collapse', f'{PH} == 2')], blend=0.15),
            'collapse': state(['collapse'], blend=0.06),
        }},
    }
    dump('animation_controllers/elemarts_earth.animation_controllers.json', {'format_version': '1.10.0', 'animation_controllers': C})


# ----------------------------------------------------------------------------
# Render controller + client entities
# ----------------------------------------------------------------------------

def build_render_controllers():
    dump('render_controllers/elemarts.render_controllers.json', {
        'format_version': '1.10.0',
        'render_controllers': {
            'controller.render.elemarts.earth_fx': {
                'geometry': 'Geometry.default',
                'materials': [{'*': 'Material.default'}],
                'textures': ['Texture.default'],
                'overlay_color': {'r': 1.0, 'g': 0.56, 'b': 0.16, 'a': 'v.flare'},
            }
        }
    })


def client_entity(ident, geo, anims, particles=None, init=None, pre=None, scale=None):
    desc = {
        'identifier': ident,
        'materials': {'default': 'entity_emissive_alpha'},
        'textures': {'default': 'textures/entity/elemarts/earth_atlas'},
        'geometry': {'default': geo},
        'animations': anims,
        'scripts': {'animate': [k for k in anims if k.startswith('ctrl') or k == 'base']},
        'render_controllers': ['controller.render.elemarts.earth_fx'],
        'enable_attachables': False,
        'hide_armor': True,
    }
    pre_lines = list(pre or [])
    if not any(l.startswith('v.flare') for l in pre_lines):
        pre_lines.append('v.flare = 0.0;')
    desc['scripts']['pre_animation'] = pre_lines
    if init:
        desc['scripts']['initialize'] = init
    if scale:
        desc['scripts']['scale'] = scale
    if particles:
        desc['particle_effects'] = particles
    return {'format_version': '1.10.0', 'minecraft:client_entity': {'description': desc}}


def build_client_entities():
    E = {}
    E['boulder'] = client_entity('elemarts:boulder', 'geometry.elemarts.boulder', {
        'ctrl': 'controller.animation.elemarts.boulder',
        'form': 'animation.elemarts.boulder.form', 'fly': 'animation.elemarts.boulder.fly', 'impact': 'animation.elemarts.boulder.impact',
    }, {'trail_dust': 'elemarts:boulder_trail_dust', 'trail_pebbles': 'elemarts:boulder_trail_pebbles'})
    E['meteor'] = client_entity('elemarts:meteor', 'geometry.elemarts.meteor', {
        'ctrl': 'controller.animation.elemarts.meteor',
        'form': 'animation.elemarts.meteor.form', 'fly': 'animation.elemarts.meteor.fly', 'impact': 'animation.elemarts.meteor.impact',
    }, {'trail_fire': 'elemarts:meteor_trail_fire', 'trail_smoke': 'elemarts:meteor_trail_smoke'},
        pre=['v.flare = 0.12 + math.sin(q.life_time * 900) * 0.08;'])
    E['rupture_spike'] = client_entity('elemarts:rupture_spike', 'geometry.elemarts.rupture_spike', {
        'base': 'animation.elemarts.rupture.base', 'ctrl': 'controller.animation.elemarts.rupture',
        'erupt': 'animation.elemarts.rupture.erupt', 'retract': 'animation.elemarts.rupture.retract',
    }, init=['v.yaw = math.random(0, 360);', 'v.size = math.random(0.85, 1.2);', 'v.lean = math.random(-9, 9);'],
        pre=['v.flare = q.life_time < 0.25 ? (0.25 - q.life_time) * 1.6 : 0.0;'])
    E['earthen_grasp'] = client_entity('elemarts:earthen_grasp', 'geometry.elemarts.earthen_grasp', {
        'ctrl': 'controller.animation.elemarts.grasp',
        'emerge': 'animation.elemarts.grasp.emerge', 'idle': 'animation.elemarts.grasp.idle',
        'clench': 'animation.elemarts.grasp.clench', 'fist': 'animation.elemarts.grasp.fist',
        'crush': 'animation.elemarts.grasp.crush', 'slam': 'animation.elemarts.grasp.slam', 'sink': 'animation.elemarts.grasp.sink',
    }, {'dust': 'elemarts:grasp_dust'}, scale='1.5',
        pre=[f"v.flare = {PH} == 1 ? 0.14 + math.sin(q.life_time * 720) * 0.1 : ({PH} == 2 ? 0.3 : 0.0);"])
    E['lithic_armor'] = client_entity('elemarts:lithic_armor', 'geometry.elemarts.lithic_armor', {
        'ctrl': 'controller.animation.elemarts.armor',
        'assemble': 'animation.elemarts.armor.assemble', 'idle': 'animation.elemarts.armor.idle',
        'integrity': 'animation.elemarts.armor.integrity', 'shatter': 'animation.elemarts.armor.shatter',
    }, {'aura': 'elemarts:armor_aura'},
        pre=['v.flare = q.life_time < 0.9 ? math.max(0, 0.9 - q.life_time) * 0.4 : 0.0;'])
    E['tectonic_plate'] = client_entity('elemarts:tectonic_plate', 'geometry.elemarts.tectonic_plate', {
        'base': 'animation.elemarts.plate.base', 'ctrl': 'controller.animation.elemarts.plate',
        'thrust': 'animation.elemarts.plate.thrust', 'hover': 'animation.elemarts.plate.hover', 'collapse': 'animation.elemarts.plate.collapse',
    }, init=['v.tilt = math.random(18, 40);', 'v.yawj = math.random(-14, 14);', 'v.size = math.random(0.9, 1.25);',
             'v.roll = math.random(-10, 10);'],
        pre=[f"v.flare = {PH} == 1 ? 0.1 + math.sin(q.life_time * 540) * 0.08 : ({PH} == 2 ? 0.4 : 0.0);"])
    E['fissure'] = client_entity('elemarts:fissure', 'geometry.elemarts.fissure', {
        'ctrl': 'controller.animation.elemarts.fissure',
        'open': 'animation.elemarts.fissure.open', 'close': 'animation.elemarts.fissure.close',
    }, pre=['v.flare = math.max(0, 0.35 - q.life_time * 0.25) + math.sin(q.life_time * 400) * 0.06;'])
    for name, data in E.items():
        dump(f'entity/elemarts_{name}.entity.json', data)
    return E


def main():
    p = build_particles()
    a = build_animations()
    build_controllers()
    build_render_controllers()
    e = build_client_entities()
    print(f'client ok: {len(p)} particles, {len(a)} animations, {len(e)} client entities')


if __name__ == '__main__':
    main()
