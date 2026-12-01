"""Regenerates every generated asset of the add-on in dependency order."""
import runpy
import os

HERE = os.path.dirname(os.path.abspath(__file__))
for step in ('gen_textures', 'gen_water_textures', 'gen_models', 'gen_water_models', 'gen_client', 'gen_water_client', 'gen_sounds',
             'gen_behavior'):
    print(f'== {step}')
    runpy.run_path(os.path.join(HERE, f'{step}.py'), run_name='__main__')
