"""Mux the finished frames with the soundtrack -> output/awakening_of_the_celestial_dragon.mp4"""
import os
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
FR = os.path.join(ROOT, 'render', 'frames', 'f%04d.png')
WAV = os.path.join(ROOT, 'output', 'soundtrack.wav')
OUT = os.path.join(ROOT, 'output', 'awakening_of_the_celestial_dragon.mp4')

cmd = ['ffmpeg', '-y', '-framerate', '24', '-start_number', '0', '-i', FR, '-i', WAV,
       '-map', '0:v', '-map', '1:a',
       '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-maxrate', '11M', '-bufsize', '22M',
       '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-tune', 'film',
       '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
       '-c:a', 'aac', '-b:a', '320k', '-ar', '48000',
       '-frames:v', '1440', '-t', '60', '-movflags', '+faststart',
       '-metadata', 'title=The Awakening of the Celestial Dragon', OUT]
print(' '.join(cmd))
sys.exit(subprocess.call(cmd))
