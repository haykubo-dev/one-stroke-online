"""Promote the lab generator without relabeling unrelated shape families."""
from generator.quality.lab_reference import generate

def candidate(shape,seed):
    row=generate(shape,seed,30000)
    if row is None: raise ValueError(f'MASTER/{shape}: no lab candidate')
    return dict(requested='MASTER',nodes=row['nodes'],edges=[dict(zip(('from','to'),e)) for e in row['edges']],solution=row['witness'],seed=seed,actual_seed=seed,shape=shape,generation_version='8-3',quality_version='8-3')
