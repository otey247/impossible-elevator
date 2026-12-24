"""Write every baked mesh of The Deep into one file: python3 scripts/bake/deep/pack.py  ->  src/assets/deep/meshes.bin"""
import os, sys, pickle
sys.path.insert(0, os.path.dirname(__file__))
from geo import Pack
pack = Pack()
for f in ('corals', 'head', 'whale', 'stone'):
    if os.path.exists(f'scratch/{f}.pkl'):
        for name, (mesh, ao, *rest) in pickle.load(open(f'scratch/{f}.pkl', 'rb')).items(): pack.add(name, mesh, ao, *rest)
pack.write('src/assets/deep/meshes.bin')
