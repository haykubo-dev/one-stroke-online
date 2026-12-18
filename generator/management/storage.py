import hashlib, json
from pathlib import Path

LEVELS=('BEGINNER','NORMAL','HARD','EXPERT','MASTER')
DOMAINS=('VECTOR','SEQUENCE','ACCESS','PORTAL','NEXUS')
def digest(p):
    return hashlib.sha256(json.dumps(p,sort_keys=True,separators=(',',':'),allow_nan=False).encode()).hexdigest()
def slot(p,stage):
    level=p['difficulty']; mode=p['mode']; domain=p.get('domain')
    if level not in LEVELS or type(stage) is not int: raise ValueError('invalid level/stage')
    if mode=='CLASSIC':
        bounds=(0,10,35,60,85,100); prefix='classic_'+level.lower(); folder=Path('classic')
    elif mode=='CHALLENGE' and domain in DOMAINS:
        bounds=(0,0,5,20,40,50) if domain=='NEXUS' else (0,3,6,9,12,15)
        prefix='challenge_'+domain.lower(); folder=Path('challenge')/domain.lower()
    else: raise ValueError('invalid mode/domain')
    i=LEVELS.index(level)
    if not bounds[i]<stage<=bounds[i+1]: raise ValueError('stage outside difficulty range')
    pid=f'{prefix}_{stage:03d}'
    return pid,folder/(pid+'.json')
