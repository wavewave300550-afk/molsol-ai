"""Client resources for Water: particles, flowing animations, controllers, the
scrolling translucent render controller and client entities."""
from __future__ import annotations

import json
import os

from gen_client import (AGE, LIT, SHRINK_END, anim, billboard, collide, dump, gradient, instant, lin, normalize_channels, smooth,
                        spin, state, steady)
from gen_water_models import MAELSTROM_RINGS, WAVE_COLS

HERE = os.path.dirname(os.path.abspath(__file__))
WPREG = json.load(open(os.path.join(HERE, 'build', 'water_regions.json')))['particle']
WTEX = 'textures/particle/elemarts/water_particles'
SC = 'variable.ea_scale'
PH = "q.property('elemarts:phase')"


def wparticle(ident, material, comps):
    return {'format_version': '1.10.0', 'particle_effect': {
        'description': {'identifier': ident, 'basic_render_parameters': {'material': material, 'texture': WTEX}},
        'components': comps}}


def wuv(name, u=None, v=None):
    x, y, w, h = WPREG[name]
    return {'texture_width': 128, 'texture_height': 128, 'uv': [u if u is not None else x, v if v is not None else y], 'uv_size': [w, h]}


def wvariants(name, count):
    x, y, w, h = WPREG[name]
    return wuv(name, f'{x} + math.floor(v.particle_random_2 * {count}) * {w}')


def wflip(name, frames):
    x, y, w, h = WPREG[name]
    return {'texture_width': 128, 'texture_height': 128,
            'flipbook': {'base_UV': [x, y], 'size_UV': [w, h], 'step_UV': [w, 0], 'frames_per_second': 8, 'max_frame': frames,
                         'stretch_to_lifetime': True, 'loop': False}}


DROP_TINT = gradient([(0.0, [0.85, 0.95, 1.0, 0.95]), (0.7, [0.75, 0.9, 1.0, 0.8]), (1.0, [0.7, 0.85, 1.0, 0.0])])
FOAM_TINT = gradient([(0.0, [1, 1, 1, 0.0]), (0.08, [1, 1, 1, 0.95]), (0.6, [0.93, 0.98, 1, 0.7]), (1.0, [0.9, 0.97, 1, 0.0])])
MIST_TINT = gradient([(0.0, [0.9, 0.97, 1, 0.0]), (0.15, [0.9, 0.97, 1, 0.45]), (1.0, [0.85, 0.95, 1, 0.0])])
DROPLET_FALL = {
    'minecraft:particle_motion_dynamic': {'linear_acceleration': [0, -18, 0], 'linear_drag_coefficient': 0.6},
    **collide(3, 0.0, 0.05),
}
DROPLET_FALL['minecraft:particle_motion_collision']['expire_on_contact'] = True


def build_particles():
    P = {}
    P['water_splash'] = wparticle('elemarts:water_splash', 'particles_blend', {
        **instant(f'math.round(math.random(10, 16) * {SC})'),
        'minecraft:emitter_shape_sphere': {'radius': 0.3, 'direction': ['math.random(-1, 1)', 'math.random(0.6, 1.8)', 'math.random(-1, 1)']},
        'minecraft:particle_initial_speed': f'math.random(3, 7) * math.sqrt({SC})',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.6, 1.2)'},
        **DROPLET_FALL, **LIT,
        **billboard(f'(0.06 + v.particle_random_1 * 0.07) * {SHRINK_END}', wvariants('droplet', 4)),
        **DROP_TINT,
    })
    P['water_spray'] = wparticle('elemarts:water_spray', 'particles_blend', {
        **instant(f'math.round(math.random(12, 18) * {SC})'),
        'minecraft:emitter_shape_sphere': {'radius': 0.25, 'direction': 'outwards'},
        'minecraft:particle_initial_speed': f'math.random(5, 10) * math.sqrt({SC})',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.3, 0.6)'},
        'minecraft:particle_motion_dynamic': {'linear_acceleration': [0, -9, 0], 'linear_drag_coefficient': 4},
        **LIT,
        **billboard(f'(0.04 + v.particle_random_1 * 0.05) * (1 - {AGE} * 0.5)', wvariants('droplet', 4)),
        **DROP_TINT,
    })
    P['water_foam'] = wparticle('elemarts:water_foam', 'particles_blend', {
        **instant(f'math.round(math.random(5, 8) * {SC})'),
        'minecraft:emitter_shape_sphere': {'radius': f'0.5 * {SC}', 'direction': 'outwards'},
        'minecraft:particle_initial_speed': 'math.random(0.6, 1.8)',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.8, 1.5)'},
        'minecraft:particle_motion_dynamic': {'linear_acceleration': [0, -1.2, 0], 'linear_drag_coefficient': 2.6},
        **spin('math.random(-60, 60)'), **LIT,
        **billboard(f'(0.22 + {AGE} * 0.32) * (0.8 + v.particle_random_1 * 0.4) * math.sqrt({SC})', wflip('foam', 4)),
        **FOAM_TINT,
    })
    P['water_mist'] = wparticle('elemarts:water_mist', 'particles_blend', {
        **instant(f'math.round(math.random(4, 6) * {SC})'),
        'minecraft:emitter_shape_sphere': {'radius': f'0.7 * {SC}', 'direction': 'outwards'},
        'minecraft:particle_initial_speed': 'math.random(0.3, 0.9)',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(1.2, 2.2)'},
        'minecraft:particle_motion_dynamic': {'linear_acceleration': [0, 0.35, 0], 'linear_drag_coefficient': 1.5},
        **spin('math.random(-20, 20)'), **LIT,
        **billboard(f'(0.6 + {AGE} * 1.0) * math.sqrt({SC})', wuv('mist')),
        **MIST_TINT,
    })
    P['water_bubbles'] = wparticle('elemarts:water_bubbles', 'particles_blend', {
        **instant(f'math.round(math.random(5, 8) * {SC})'),
        'minecraft:emitter_shape_box': {'offset': [0, 0, 0], 'half_dimensions': [f'0.4 * {SC}', 0.5, f'0.4 * {SC}'], 'direction': [0, 1, 0]},
        'minecraft:particle_initial_speed': 'math.random(0.4, 1.0)',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.6, 1.2)'},
        'minecraft:particle_motion_dynamic': {'linear_acceleration': [0, 1.6, 0], 'linear_drag_coefficient': 1.2},
        **billboard('0.05 + v.particle_random_1 * 0.05', wuv('bubble')),
        **gradient([(0.0, [1, 1, 1, 0.9]), (0.85, [1, 1, 1, 0.8]), (1.0, [1, 1, 1, 0.0])]),
    })
    P['water_ripple'] = wparticle('elemarts:water_ripple', 'particles_blend', {
        **instant(1),
        'minecraft:emitter_shape_point': {},
        'minecraft:particle_initial_speed': 0,
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'variable.ea_life'},
        **spin('math.random(-20, 20)'),
        **billboard(f'variable.ea_radius * (0.2 + 0.8 * (1 - math.pow(1 - {AGE}, 2)))', wuv('ripple'), 'emitter_transform_xz'),
        **gradient([(0.0, [1, 1, 1, 0.95]), (0.6, [0.9, 0.97, 1, 0.6]), (1.0, [0.85, 0.95, 1, 0.0])]),
    })
    P['water_whirl'] = wparticle('elemarts:water_whirl', 'particles_blend', {
        **instant(1),
        'minecraft:emitter_shape_point': {},
        'minecraft:particle_initial_speed': 0,
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'variable.ea_life'},
        **spin('variable.ea_spin', '0'),
        **billboard('variable.ea_radius * (0.5 + 0.5 * math.clamp(v.particle_age * 2, 0, 1))', wuv('whirl'), 'emitter_transform_xz'),
        'minecraft:particle_appearance_tinting': {'color': [
            0.9, 0.97, 1.0, 'math.clamp(v.particle_age * 4, 0, 1) * math.clamp((v.particle_lifetime - v.particle_age) * 2, 0, 1) * 0.85']},
    })
    P['water_crown'] = wparticle('elemarts:water_crown', 'particles_blend', {
        **instant(1),
        'minecraft:emitter_shape_point': {},
        'minecraft:particle_initial_speed': 0,
        'minecraft:particle_lifetime_expression': {'max_lifetime': 0.4},
        **billboard(f'{SC} * (0.35 + {AGE} * 1.1)', wuv('crown'), 'lookat_y'),
        **gradient([(0.0, [1, 1, 1, 1.0]), (0.6, [0.95, 0.98, 1, 0.8]), (1.0, [0.9, 0.97, 1, 0.0])]),
    })
    P['water_rain'] = wparticle('elemarts:water_rain', 'particles_blend', {
        **instant(f'math.round(30 * {SC})'),
        'minecraft:emitter_shape_box': {'offset': [0, 0, 0], 'half_dimensions': ['variable.ea_radius', 0.5, 'variable.ea_radius'],
                                         'direction': [0, -1, 0]},
        'minecraft:particle_initial_speed': 'math.random(6, 10)',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 1.8},
        **DROPLET_FALL, **LIT,
        **billboard('0.05 + v.particle_random_1 * 0.04', wvariants('droplet', 4)),
        **DROP_TINT,
    })
    P['water_sparkle'] = wparticle('elemarts:water_sparkle', 'particles_add', {
        **instant(f'math.round(math.random(5, 8) * {SC})'),
        'minecraft:emitter_shape_sphere': {'radius': f'0.6 * {SC}', 'direction': 'outwards'},
        'minecraft:particle_initial_speed': 'math.random(0.3, 0.9)',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.4, 0.8)'},
        **billboard(f'0.07 * (1 - {AGE})', wuv('sparkle')),
        **gradient([(0.0, [0.8, 0.95, 1, 1.0]), (1.0, [0.5, 0.8, 1, 0.0])]),
    })
    vortex_pos = ('math.{f}(v.particle_random_1 * 360 + v.particle_age * 220) * variable.ea_radius * '
                  f'(1 - {AGE} * 0.85)')
    P['water_vortex'] = wparticle('elemarts:water_vortex', 'particles_blend', {
        **instant(f'math.round(24 * {SC})'),
        'minecraft:emitter_shape_point': {},
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(1.4, 2.0)'},
        'minecraft:particle_motion_parametric': {'relative_position': [
            vortex_pos.format(f='cos'), f'0.15 + v.particle_random_3 * 0.8 + {AGE} * 0.6', vortex_pos.format(f='sin')]},
        **LIT,
        **billboard(f'(0.08 + v.particle_random_4 * 0.1) * (1 - {AGE} * 0.6)', wvariants('droplet', 4)),
        **FOAM_TINT,
    })
    # --- entity-bound loops ---------------------------------------------------
    P['jet_tip_spray'] = wparticle('elemarts:jet_tip_spray', 'particles_blend', {
        **steady(45, 50),
        'minecraft:emitter_shape_sphere': {'radius': 0.35, 'direction': 'outwards'},
        'minecraft:particle_initial_speed': 'math.random(2, 5)',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.4, 0.8)'},
        **DROPLET_FALL, **LIT,
        **billboard('0.05 + v.particle_random_1 * 0.06', wvariants('droplet', 4)),
        **DROP_TINT,
    })
    P['jet_nozzle_mist'] = wparticle('elemarts:jet_nozzle_mist', 'particles_blend', {
        **steady(10, 16),
        'minecraft:emitter_shape_sphere': {'radius': 0.3, 'direction': 'outwards'},
        'minecraft:particle_initial_speed': 0.5,
        'minecraft:particle_lifetime_expression': {'max_lifetime': 0.8},
        'minecraft:particle_motion_dynamic': {'linear_drag_coefficient': 2},
        **billboard(f'0.25 + {AGE} * 0.4', wuv('mist')),
        **MIST_TINT,
    })
    for name, half, rate in (('wave_spray', 2.0, 40), ('great_wave_spray', 4.8, 70)):
        P[name] = wparticle(f'elemarts:{name}', 'particles_blend', {
            **steady(rate, rate * 1.4),
            'minecraft:emitter_shape_box': {'offset': [0, 0, 0], 'half_dimensions': [half, 0.3, 0.3],
                                             'direction': ['math.random(-0.3, 0.3)', 1, 'math.random(-1.2, -0.2)']},
            'minecraft:particle_initial_speed': 'math.random(2, 4.5)',
            'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.6, 1.1)'},
            **DROPLET_FALL, **LIT,
            **billboard('0.06 + v.particle_random_1 * 0.07', wvariants('droplet', 4)),
            **DROP_TINT,
        })
    for name, half, rate in (('wave_foam_trail', 2.2, 26), ('great_wave_foam_trail', 5.0, 46)):
        P[name] = wparticle(f'elemarts:{name}', 'particles_blend', {
            **steady(rate, rate * 1.6),
            'minecraft:emitter_shape_box': {'offset': [0, 0, 0], 'half_dimensions': [half, 0.1, 0.4], 'direction': 'outwards'},
            'minecraft:particle_initial_speed': 0.4,
            'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.9, 1.5)'},
            'minecraft:particle_motion_dynamic': {'linear_drag_coefficient': 2},
            **spin('math.random(-40, 40)'), **LIT,
            **billboard(f'0.3 + {AGE} * 0.35', wflip('foam', 4)),
            **FOAM_TINT,
        })
    P['prison_bubbles'] = wparticle('elemarts:prison_bubbles', 'particles_blend', {
        **steady(16, 24),
        'minecraft:emitter_shape_sphere': {'radius': 1.0, 'direction': [0, 1, 0]},
        'minecraft:particle_initial_speed': 'math.random(0.3, 0.8)',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.6, 1.1)'},
        'minecraft:particle_motion_dynamic': {'linear_acceleration': [0, 1.4, 0], 'linear_drag_coefficient': 1.4},
        **billboard('0.05 + v.particle_random_1 * 0.06', wuv('bubble')),
        **gradient([(0.0, [1, 1, 1, 0.9]), (0.85, [1, 1, 1, 0.8]), (1.0, [1, 1, 1, 0.0])]),
    })
    P['geyser_fountain'] = wparticle('elemarts:geyser_fountain', 'particles_blend', {
        **steady(60, 90),
        'minecraft:emitter_shape_sphere': {'radius': 0.8, 'direction': ['math.random(-1, 1)', 'math.random(0.4, 1.4)', 'math.random(-1, 1)']},
        'minecraft:particle_initial_speed': 'math.random(4, 8)',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(1.0, 1.6)'},
        **DROPLET_FALL, **LIT,
        **billboard('0.07 + v.particle_random_1 * 0.08', wvariants('droplet', 4)),
        **DROP_TINT,
    })
    P['maelstrom_mist'] = wparticle('elemarts:maelstrom_mist', 'particles_blend', {
        **steady(12, 24),
        'minecraft:emitter_shape_disc': {'radius': 6.5, 'plane_normal': 'y', 'direction': [0, 1, 0]},
        'minecraft:particle_initial_speed': 'math.random(0.2, 0.6)',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(1.4, 2.2)'},
        'minecraft:particle_motion_dynamic': {'linear_drag_coefficient': 1.0},
        **spin('math.random(-30, 30)'), **LIT,
        **billboard(f'0.8 + {AGE} * 1.2', wuv('mist')),
        **MIST_TINT,
    })
    P['riptide_spray'] = wparticle('elemarts:riptide_spray', 'particles_blend', {
        **steady(30, 40),
        'minecraft:emitter_shape_sphere': {'radius': 0.5, 'direction': ['math.random(-1, 1)', 'math.random(0.5, 1.2)', 'math.random(-1, 1)']},
        'minecraft:particle_initial_speed': 'math.random(1.5, 3.5)',
        'minecraft:particle_lifetime_expression': {'max_lifetime': 'math.random(0.5, 0.9)'},
        **DROPLET_FALL, **LIT,
        **billboard('0.05 + v.particle_random_1 * 0.05', wvariants('droplet', 4)),
        **DROP_TINT,
    })
    for name, data in P.items():
        dump(f'particles/elemarts_{name}.particle.json', data)
    return P


# ----------------------------------------------------------------------------
# Animations
# ----------------------------------------------------------------------------

LEN = "q.property('elemarts:length')"


def jet_animations():
    A = {}
    aim = {
        'root': {'rotation': [f"90 + q.property('elemarts:pitch')", 0, 0]},
        'nozzle': {'rotation': [0, 'q.anim_time * -720', 0], 'scale': ['1 + math.sin(q.anim_time * 1440) * 0.12'] * 3},
        'tip': {'position': [0, f'{LEN} * 16', 0], 'rotation': [0, 'q.anim_time * -360', 0],
                'scale': [f'({LEN} > 0.2 ? 1 : 0) * (0.85 + math.sin(q.anim_time * 2160) * 0.25)'] * 3},
    }
    for i in range(16):
        w = f'({LEN} > {i} ? 1 : 0) * (1 + math.sin(q.anim_time * 1440 - {i * 55}) * 0.14)'
        aim[f'seg_{i}'] = {'rotation': [0, f'q.anim_time * 720 + {i * 25}', 0], 'scale': [w, f'math.clamp({LEN} - {i}, 0, 1)', w]}
    A['animation.elemarts.water_jet.aim'] = anim(1.0, aim, 'loop')
    release = {'root': {'rotation': [f"90 + q.property('elemarts:pitch') + q.anim_time * 70", 0, 0]},
               'tip': {'scale': [0, 0, 0]}, 'nozzle': {'scale': ['math.max(0, 1 - q.anim_time * 4)'] * 3}}
    for i in range(16):
        w = f'({LEN} > {i} ? 1 : 0) * math.max(0, 1 - q.anim_time * 3.4 - {i * 0.03})'
        release[f'seg_{i}'] = {'rotation': [0, f'q.anim_time * 720 + {i * 25}', 0], 'scale': [w, f'math.clamp({LEN} - {i}, 0, 1)', w]}
    A['animation.elemarts.water_jet.release'] = anim(0.3, release)
    return A


def wave_animations(prefix):
    A = {}
    rise = {'root': {'scale': smooth({0.0: [1, 0.08, 1], 0.28: [1, 1.14, 1], 0.4: [1, 1, 1]}),
                     'position': smooth({0.0: [0, -6, 0], 0.28: [0, 0.5, 0], 0.4: [0, 0, 0]})}}
    for i in range(WAVE_COLS):
        rise[f'lip_{i}'] = {'rotation': smooth({0.0: [-55, 0, 0], 0.22 + i * 0.01: [10, 0, 0], 0.4: [0, 0, 0]})}
    A[f'animation.elemarts.{prefix}.rise'] = anim(0.4, rise)
    surge = {}
    for i in range(WAVE_COLS):
        surge[f'col_{i}'] = {'position': [0, f'math.sin(q.anim_time * 360 + {i * 45}) * 1.4', 0],
                             'scale': [1, f'1 + math.sin(q.anim_time * 720 + {i * 50}) * 0.05', 1]}
        surge[f'lip_{i}'] = {'rotation': [f'math.sin(q.anim_time * 360 + {i * 45 + 90}) * 8', 0, 0]}
    A[f'animation.elemarts.{prefix}.surge'] = anim(2.0, surge, 'loop')
    crash = {'root': {'scale': lin({0.0: [1, 1, 1], 0.3: [1.15, 0.62, 1.1], 0.55: [1.3, 0.05, 1.25]}),
                      'position': lin({0.0: [0, 0, 0], 0.55: [0, -4, 0]})}}
    for i in range(WAVE_COLS):
        crash[f'lip_{i}'] = {'rotation': smooth({0.0: [0, 0, 0], 0.18 + i * 0.012: [72, 0, 0], 0.55: [96, 0, 0]})}
    A[f'animation.elemarts.{prefix}.crash'] = anim(0.55, crash)
    return A


def riptide_animations():
    A = {}
    flow = {}
    for i in range(8):
        t0 = round(i * 0.045, 3)
        keys = {0.0: [0, 0, 0], t0 + 0.06: [1.15, 1.15, 1.15], t0 + 0.12: [1, 1, 1], 0.6: [1, 1, 1]}
        if t0 > 0:
            keys[t0] = [0, 0, 0]
        flow[f'seg_{i}'] = {'scale': lin(dict(sorted(keys.items())))}
    flow['crest'] = {'scale': lin({0.0: [0, 0, 0], 0.32: [0, 0, 0], 0.42: [1.3, 1.3, 1.3], 0.6: [1, 1, 1]})}
    A['animation.elemarts.riptide.flow'] = anim(0.6, flow)
    A['animation.elemarts.riptide.spin'] = anim(1.0, {f'seg_{i}': {'rotation': [0, 0, f'q.anim_time * 360 + {i * 30}']} for i in range(8)}, 'loop')
    fade = {}
    for i in range(8):
        t0 = round(i * 0.04, 3)
        fade[f'seg_{i}'] = {'position': lin({0.0: [0, 0, 0], t0: [0, 0, 0], t0 + 0.3: [0, -5, 0], 0.7: [0, -5, 0]}),
                            'scale': lin({0.0: [1, 1, 1], t0: [1, 1, 1], t0 + 0.3: [1.25, 0.15, 1], 0.7: [1.25, 0.15, 1]})}
    fade['crest'] = {'scale': lin({0.0: [1, 1, 1], 0.35: [0, 0, 0]})}
    A['animation.elemarts.riptide.fade'] = anim(0.7, fade)
    return A


def prison_animations():
    A = {}
    A['animation.elemarts.prison.form'] = anim(0.45, {
        'root': {'scale': smooth({0.0: [0.05, 0.05, 0.05], 0.28: [1.2, 1.2, 1.2], 0.38: [0.95, 0.95, 0.95], 0.45: [1, 1, 1]})},
        'band_1': {'scale': lin({0.0: [0, 0, 0], 0.15: [0, 0, 0], 0.4: [1, 1, 1]})},
        'band_2': {'scale': lin({0.0: [0, 0, 0], 0.22: [0, 0, 0], 0.45: [1, 1, 1]})},
    })
    wob = 'math.sin(q.anim_time * 360 + {p}) * 0.06'
    A['animation.elemarts.prison.swirl'] = anim(2.0, {
        'spin_0': {'rotation': [0, 'q.anim_time * 360', 0]},
        'spin_1': {'rotation': [0, 'q.anim_time * -540', 0]},
        'spin_2': {'rotation': [0, 'q.anim_time * 720', 0]},
        'core': {'scale': ['1 + ' + wob.format(p=0), '1 + ' + wob.format(p=120), '1 + ' + wob.format(p=240)],
                 'rotation': [0, 'q.anim_time * 180', 'math.sin(q.anim_time * 180) * 8']},
        'drops': {'rotation': [0, 'q.anim_time * -180', 'math.sin(q.anim_time * 180) * 10']},
    }, 'loop')
    A['animation.elemarts.prison.burst'] = anim(0.3, {
        'root': {'scale': lin({0.0: [1, 1, 1], 0.12: [1.5, 1.4, 1.5], 0.3: [0, 0, 0]})},
    })
    return A


def maelstrom_animations():
    A = {}
    opn = {'eye': {'scale': lin({0.0: [0, 0, 0], 0.5: [0, 0, 0], 0.75: [1.3, 1.3, 1.3], 0.9: [1, 1, 1]})}}
    for k in range(len(MAELSTROM_RINGS)):
        t0 = round(k * 0.09, 3)
        keys = {0.0: [0, 1, 0], t0 + 0.25: [1.06, 1, 1.06], t0 + 0.35: [1, 1, 1], 0.9: [1, 1, 1]}
        if t0 > 0:
            keys[t0] = [0, 1, 0]
        opn[f'ring_{k}'] = {'scale': lin(dict(sorted(keys.items())))}
    A['animation.elemarts.maelstrom.open'] = anim(0.9, opn)
    spn = {'eye': {'rotation': [0, 'q.anim_time * 720', 0], 'scale': [1, '1 + math.sin(q.anim_time * 720) * 0.15', 1]}}
    for k, revs in enumerate((6, 5, 4, 3, 2, 1)):
        spn[f'ring_{k}'] = {'rotation': [0, f'q.anim_time * {revs * 90}', 0],
                            'position': [0, f'math.sin(q.anim_time * 180 + {k * 40}) * 0.6', 0]}
    A['animation.elemarts.maelstrom.spin'] = anim(4.0, spn, 'loop')
    close = {'eye': {'scale': lin({0.0: [1, 1, 1], 0.3: [0, 0, 0]})}}
    for k in range(len(MAELSTROM_RINGS)):
        t0 = round((len(MAELSTROM_RINGS) - 1 - k) * 0.06, 3)
        close[f'ring_{k}'] = {'scale': lin({0.0: [1, 1, 1], t0: [1, 1, 1], t0 + 0.35: [0.2, 1, 0.2], 0.7: [0.2, 1, 0.2]}),
                              'position': lin({0.0: [0, 0, 0], t0 + 0.35: [0, -3, 0], 0.7: [0, -3, 0]})}
    A['animation.elemarts.maelstrom.close'] = anim(0.7, close)
    return A


def geyser_animations():
    A = {}
    A['animation.elemarts.geyser.erupt'] = anim(0.6, {
        'root': {'position': smooth({0.0: [0, -136, 0], 0.25: [0, 7, 0], 0.36: [0, -2, 0], 0.46: [0, 0, 0], 0.6: [0, 0, 0]})},
        'crown': {'scale': lin({0.0: [0, 0, 0], 0.26: [0, 0, 0], 0.42: [1.45, 1.45, 1.45], 0.6: [1, 1, 1]})},
        'base': {'scale': smooth({0.0: [0.2, 1, 0.2], 0.2: [1.25, 1, 1.25], 0.35: [1, 1, 1], 0.6: [1, 1, 1]})},
    })
    churn = {'crown': {'rotation': [0, 'q.anim_time * 180', 0], 'scale': ['1 + math.sin(q.anim_time * 720) * 0.12'] * 3},
             'base': {'rotation': [0, 'q.anim_time * -180', 0]}}
    for i in range(8):
        sign = 1 if i % 2 == 0 else -1
        p = f'1 + math.sin(q.anim_time * 720 - {i * 45}) * 0.09'
        churn[f'seg_{i}'] = {'rotation': [0, f'q.anim_time * {360 * sign}', 0], 'scale': [p, 1, p]}
    A['animation.elemarts.geyser.churn'] = anim(2.0, churn, 'loop')
    A['animation.elemarts.geyser.collapse'] = anim(0.6, {
        'root': {'position': smooth({0.0: [0, 0, 0], 0.12: [0, 4, 0], 0.6: [0, -140, 0]})},
        'crown': {'scale': lin({0.0: [1, 1, 1], 0.25: [0, 0, 0]})},
        'base': {'scale': lin({0.0: [1, 1, 1], 0.3: [1.4, 1, 1.4], 0.6: [0.3, 1, 0.3]})},
    })
    return A


def build_animations():
    A = {}
    A.update(jet_animations())
    A.update(wave_animations('tidal_wave'))
    A.update(riptide_animations())
    A.update(prison_animations())
    A.update(maelstrom_animations())
    A.update(geyser_animations())
    dump('animations/elemarts_water.animation.json', {'format_version': '1.8.0', 'animations': normalize_channels(A)})
    return A


def build_controllers():
    C = {
        'controller.animation.elemarts.water_jet': {'initial_state': 'aim', 'states': {
            'aim': state(['aim'], [('release', f'{PH} == 1')], [('tip_spray', 'tip'), ('nozzle_mist', 'nozzle')], 0),
            'release': state(['release'], blend=0.05),
        }},
        'controller.animation.elemarts.tidal_wave': {'initial_state': 'surge', 'states': {
            'surge': state(['rise', 'surge'], [('crash', f'{PH} == 1')], [('spray', 'crest'), ('foam_trail', 'base')], 0),
            'crash': state(['crash'], particles=[('spray', 'crest')], blend=0.08),
        }},
        'controller.animation.elemarts.riptide': {'initial_state': 'flow', 'states': {
            'flow': state(['flow', 'spin'], [('fade', f'{PH} == 1')], [('spray', 'crest')], 0),
            'fade': state(['fade', 'spin'], blend=0.05),
        }},
        'controller.animation.elemarts.aqua_prison': {'initial_state': 'swirl', 'states': {
            'swirl': state(['form', 'swirl'], [('burst', f'{PH} == 1')], [('bubbles', 'center')], 0),
            'burst': state(['burst'], blend=0.04),
        }},
        'controller.animation.elemarts.maelstrom': {'initial_state': 'spin', 'states': {
            'spin': state(['open', 'spin'], [('close', f'{PH} == 1')], [('mist', 'center')], 0),
            'close': state(['close', 'spin'], blend=0.1),
        }},
        'controller.animation.elemarts.geyser': {'initial_state': 'churn', 'states': {
            'churn': state(['erupt', 'churn'], [('collapse', f'{PH} == 1')], [('fountain', 'crown')], 0),
            'collapse': state(['collapse'], blend=0.08),
        }},
    }
    dump('animation_controllers/elemarts_water.animation_controllers.json', {'format_version': '1.10.0', 'animation_controllers': C})


def build_render_controllers():
    dump('render_controllers/elemarts_water.render_controllers.json', {
        'format_version': '1.10.0',
        'render_controllers': {
            # Translucent water whose texture scrolls along V forever, so every
            # surface keeps flowing (offset is in normalised UV units).
            'controller.render.elemarts.water_fx': {
                'geometry': 'Geometry.default',
                'materials': [{'*': 'Material.default'}],
                'textures': ['Texture.default'],
                'uv_anim': {'offset': [0.0, 'q.life_time * v.flow'], 'scale': [1.0, 1.0]},
            }
        }
    })


def water_entity(ident, geo, anims, particles, flow, scale=None):
    desc = {
        'identifier': ident,
        'materials': {'default': 'entity_alphablend'},
        'textures': {'default': 'textures/entity/elemarts/water_atlas'},
        'geometry': {'default': geo},
        'animations': anims,
        'scripts': {'pre_animation': [f'v.flow = {flow};'], 'animate': ['ctrl']},
        'particle_effects': particles,
        'render_controllers': ['controller.render.elemarts.water_fx'],
        'enable_attachables': False,
        'hide_armor': True,
    }
    if scale:
        desc['scripts']['scale'] = scale
    return {'format_version': '1.10.0', 'minecraft:client_entity': {'description': desc}}


def build_client_entities():
    E = {}
    E['water_jet'] = water_entity('elemarts:water_jet', 'geometry.elemarts.water_jet', {
        'ctrl': 'controller.animation.elemarts.water_jet',
        'aim': 'animation.elemarts.water_jet.aim', 'release': 'animation.elemarts.water_jet.release',
    }, {'tip_spray': 'elemarts:jet_tip_spray', 'nozzle_mist': 'elemarts:jet_nozzle_mist'}, '-2.4')
    wave_anims = {
        'ctrl': 'controller.animation.elemarts.tidal_wave',
        'rise': 'animation.elemarts.tidal_wave.rise', 'surge': 'animation.elemarts.tidal_wave.surge',
        'crash': 'animation.elemarts.tidal_wave.crash',
    }
    E['tidal_wave'] = water_entity('elemarts:tidal_wave', 'geometry.elemarts.tidal_wave', wave_anims,
                                   {'spray': 'elemarts:wave_spray', 'foam_trail': 'elemarts:wave_foam_trail'}, '0.7')
    E['great_wave'] = water_entity('elemarts:great_wave', 'geometry.elemarts.tidal_wave', wave_anims,
                                   {'spray': 'elemarts:great_wave_spray', 'foam_trail': 'elemarts:great_wave_foam_trail'}, '0.55', scale='2.4')
    E['riptide'] = water_entity('elemarts:riptide', 'geometry.elemarts.riptide', {
        'ctrl': 'controller.animation.elemarts.riptide',
        'flow': 'animation.elemarts.riptide.flow', 'spin': 'animation.elemarts.riptide.spin', 'fade': 'animation.elemarts.riptide.fade',
    }, {'spray': 'elemarts:riptide_spray'}, '1.6')
    E['aqua_prison'] = water_entity('elemarts:aqua_prison', 'geometry.elemarts.aqua_prison', {
        'ctrl': 'controller.animation.elemarts.aqua_prison',
        'form': 'animation.elemarts.prison.form', 'swirl': 'animation.elemarts.prison.swirl', 'burst': 'animation.elemarts.prison.burst',
    }, {'bubbles': 'elemarts:prison_bubbles'}, '0.45')
    E['maelstrom'] = water_entity('elemarts:maelstrom', 'geometry.elemarts.maelstrom', {
        'ctrl': 'controller.animation.elemarts.maelstrom',
        'open': 'animation.elemarts.maelstrom.open', 'spin': 'animation.elemarts.maelstrom.spin', 'close': 'animation.elemarts.maelstrom.close',
    }, {'mist': 'elemarts:maelstrom_mist'}, '0.5')
    E['geyser'] = water_entity('elemarts:geyser', 'geometry.elemarts.geyser', {
        'ctrl': 'controller.animation.elemarts.geyser',
        'erupt': 'animation.elemarts.geyser.erupt', 'churn': 'animation.elemarts.geyser.churn', 'collapse': 'animation.elemarts.geyser.collapse',
    }, {'fountain': 'elemarts:geyser_fountain'}, '-1.8')
    for name, data in E.items():
        dump(f'entity/elemarts_{name}.entity.json', data)
    return E


def main():
    p = build_particles()
    a = build_animations()
    build_controllers()
    build_render_controllers()
    e = build_client_entities()
    print(f'water client ok: {len(p)} particles, {len(a)} animations, {len(e)} client entities')


if __name__ == '__main__':
    main()
