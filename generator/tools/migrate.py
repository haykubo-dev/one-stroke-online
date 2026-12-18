"""Explicit migration. Stop Studio first. Back up all three trees before applying."""
import argparse,json,copy,shutil,datetime
from pathlib import Path
from generator.config import ROOT
from generator.management.registry import digest,commit,slot
from generator.management.season import storage_paths,validate_criteria,criteria
from generator.management.catalog import publish

def migrate(root,apply=False):
    bases=['data/puzzles','public/puzzles','data/manifests']; old=[]; items=[]; targets=set()
    for f in sorted((root/bases[2]).glob('season*/*.json')):
        m=json.loads(f.read_text(encoding='utf-8')); rel=Path(m['path'])
        if rel.is_absolute() or '..' in rel.parts: raise ValueError('invalid path')
        a,b=[root/x/rel for x in bases[:2]]; p=json.loads(a.read_text(encoding='utf-8'))
        if digest(p)!=m['sha256']: raise ValueError('manifest mismatch: '+str(a))
        if b.exists():
            if digest(json.loads(b.read_text(encoding='utf-8')))!=m['sha256']: raise ValueError('public mismatch: '+str(b))
        else:
            print('RECOVER missing public:',b)
        season=m['season']; stage=m['stage']
        pid,_=slot(p,stage)
        if p['id']!=pid or m['id']!=pid or p.get('season',season)!=season or p.get('stage',stage)!=stage: raise ValueError('metadata mismatch: '+str(f))
        newrel,paths=storage_paths(root,p,stage,season)
        p['stage']=stage
        if p['mode']=='CHALLENGE':
            if season!=1: raise ValueError('CHALLENGE season > 1 requires manual selection')
            p.pop('season',None); p['stageId']=f"{p['domain'].lower()}_{stage:03d}"
        else:
            p['season']=season; p['stageId']=f's{season:02d}_{stage:03d}'
        rules=p.setdefault('rules',{})
        if 'starCriteria' not in rules:
            rules['starCriteria']=criteria(p)
            print('AUTO star criteria:',pid,rules['starCriteria'])
        validate_criteria(rules['starCriteria']); m.update(path=newrel.as_posix(),season=p.get('season'),sha256=digest(p))
        for path,obj in zip(paths,[p,p,m]):
            if path in targets: raise ValueError('duplicate destination')
            targets.add(path); items.append((path,obj))
        old.extend(x for x in (a,b,f) if x.exists())
    # Legacy prototypes are not formal registrations; archive them rather than reusing progress.
    for base in bases[:2]:
        for mode in ('classic','challenge'):
            folder=root/base/mode
            for f in folder.rglob('*.json'):
                rel=f.relative_to(folder)
                if mode=='classic' and rel.parts[0].startswith('season'): continue
                if mode=='challenge' and (root/'data/manifests'/f.relative_to(root/base)).exists(): continue
                if f in targets and f not in old: raise ValueError('destination occupied: '+str(f))
                old.append(f)
    old=set(old)
    for path,_ in items:
        if path.exists() and path not in old: raise ValueError('destination occupied: '+str(path))
    print(f'{len(items)//3} formal puzzles, {len(old)} old files; '+('APPLY' if apply else 'DRY RUN'))
    if not apply:return
    backup=root/'data/backups'/('phase7106-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f')); backup.mkdir(parents=True)
    for base in bases:
        if (root/base).exists(): shutil.copytree(root/base,backup/base)
    try:
        for f in old:f.unlink()
        commit(items); publish(root)
    except BaseException:
        for base in bases:
            if (root/base).exists():shutil.rmtree(root/base)
            if (backup/base).exists():shutil.copytree(backup/base,root/base)
        raise
    print('BACKUP:',backup)
def main():
    a=argparse.ArgumentParser();a.add_argument('--apply',action='store_true');a.add_argument('--root',type=Path,default=ROOT);v=a.parse_args();migrate(v.root,v.apply)

if __name__ == "__main__":
    raise SystemExit(main())
