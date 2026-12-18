"""Season-scoped slots and provisional star thresholds."""
from pathlib import Path
import json
from generator.management.storage import LEVELS, DOMAINS, slot

def season_dir(season):
    if type(season) is not int or not 1<=season<=999: raise ValueError('invalid season')
    return f'season{season:02d}'

def criteria(p):
    tier=LEVELS.index(p['difficulty'])
    seconds=max((3,10,20,35,50)[tier],len(p['edges'])*(1+tier*.35))
    if p['mode']=='CHALLENGE': seconds*=1.4
    seconds=round(seconds)
    return dict(three=dict(maxTimeMs=seconds*1000,maxUndos=int(tier>=2),allowHints=False),two=dict(maxTimeMs=seconds*2000,allowHints=False))

def validate_criteria(c):
    a,b=c['three'],c['two']
    if any(type(v) is not int or not 1<=v<=3600000 for v in (a['maxTimeMs'],b['maxTimeMs'])) or a['maxTimeMs']>b['maxTimeMs'] or type(a['maxUndos']) is not int or not 0<=a['maxUndos']<=100 or a['allowHints'] is not False or b['allowHints'] is not False: raise ValueError('invalid star criteria')
    return dict(three=dict(maxTimeMs=a['maxTimeMs'],maxUndos=a['maxUndos'],allowHints=False),two=dict(maxTimeMs=b['maxTimeMs'],allowHints=False))

def storage_paths(root,p,stage,season):
    pid,rel=slot(p,stage)
    folder=season_dir(season)
    if p['mode']=='CLASSIC':
        rel=Path('classic')/folder/rel.name
        manifest=Path('classic')/folder/(pid+'.json')
    else:
        manifest=rel
    return rel,[root/'data/puzzles'/rel,root/'public/puzzles'/rel,root/'data/manifests'/manifest]

def slots(root,season):
    folder=season_dir(season); result=[]
    for mode,domain,bounds in [('CLASSIC',None,(0,10,35,60,85,100))]+[('CHALLENGE',d,(0,0,5,20,40,50) if d=='NEXUS' else (0,3,6,9,12,15)) for d in DOMAINS]:
        for i,level in enumerate(LEVELS):
            for stage in range(bounds[i]+1,bounds[i+1]+1):
                p=dict(mode=mode,domain=domain,difficulty=level); pid,rel=slot(p,stage)
                _,paths=storage_paths(root,p,stage,season)
                exists=[x.exists() for x in paths]
                status='REGISTERED' if all(exists) else 'BLOCKED' if any(exists) else 'EMPTY'
                if status=='EMPTY' and any((root/base/folder/rel).exists() for base in ('data/puzzles','public/puzzles')): status='LEGACY'
                result.append(dict(**p,stage=stage,id=pid,status=status))
    return result
