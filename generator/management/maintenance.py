"""Local maintenance; caller must serialize mutations. Backups are immutable snapshots."""
import json, re, uuid, os
from pathlib import Path
from generator.management.registry import digest, plan, commit
from generator.management.season import storage_paths
from generator.management.catalog import publish
from generator.integration.engine_verifier import registered, verify_one

def read(p): return json.loads(p.read_text(encoding='utf-8'))
def protected(root):
    # Until release workflow exists, any release marker blocks all maintenance.
    if any((root/'data/releases').rglob('*.json')): raise ValueError('Release marker exists; maintenance blocked')
def locate(root, stage_id):
    matches=[]
    for row in registered(root):
        p=row['puzzle']
        if p.get('stageId')==stage_id:
            rel,paths=storage_paths(root,p,p['stage'],p.get('season',1))
            m=read(paths[2])
            if m['path']!=rel.as_posix() or m['sha256']!=digest(p): raise ValueError('manifest mismatch')
            matches.append((p,paths,m))
    if len(matches)!=1: raise ValueError('stage not uniquely registered')
    return matches[0]
def snapshot(root, paths):
    folder=root/'data/backups/maintenance'/uuid.uuid4().hex
    folder.mkdir(parents=True)
    for i,p in enumerate(paths): (folder/f'{i}.json').write_bytes(p.read_bytes())
    return folder.name

def mutate(root,stage_id,expected,rows=None,index=None,reason=None,apply=False):
    protected(root); p,paths,m=locate(root,stage_id)
    if digest(p)!=expected: raise ValueError('stage changed; refresh')
    # Plan replacement in an isolated copy, leaving original untouched on validation failure.
    import tempfile, shutil
    items=None
    if rows is not None:
        if not 0<=index<len(rows) or rows[index].get('decision',{}).get('status')!='APPROVED': raise ValueError('APPROVE required')
        with tempfile.TemporaryDirectory() as d:
            shadow=Path(d)
            for base in ('data/puzzles','data/manifests','public/puzzles'):
                shutil.copytree(root/base,shadow/base)
            for path in paths: (shadow/path.relative_to(root)).unlink()
            planned=plan(rows,index,p['stage'],shadow,reason,p.get('season',1))
            if [x.relative_to(shadow) for x,_ in planned]!=[x.relative_to(root) for x in paths]: raise ValueError('replacement must match mode/domain/difficulty')
            items=[(root/x.relative_to(shadow),obj) for x,obj in planned]
    if not apply: return {'status':'DRY RUN','stageId':stage_id,'replacement':items[0][1] if items else None}
    backup=snapshot(root,paths); original=[x.read_bytes() for x in paths]
    try:
        for x in paths: x.unlink()
        if items: commit(items)
        publish(root)
    except BaseException:
        for x,b in zip(paths,original): x.write_bytes(b)
        raise
    return {'status':'REPLACED' if items else 'UNREGISTERED','backup':backup,'stageId':stage_id}

def restore(root,backup,apply=False):
    protected(root)
    if not re.fullmatch('[0-9a-f]{32}',backup): raise ValueError('invalid backup ID')
    folder=root/'data/backups/maintenance'/backup
    p,q,m=[read(folder/f'{i}.json') for i in range(3)]
    rel,paths=storage_paths(root,p,p['stage'],p.get('season',1))
    if p!=q or digest(p)!=m['sha256'] or m['path']!=rel.as_posix(): raise ValueError('invalid backup')
    if any(x.exists() for x in paths): raise ValueError('restore requires empty slot')
    from generator.management.registry import reject_duplicate
    reject_duplicate(root,p)
    verify_one(p,m['witness'])
    if not apply: return {'status':'DRY RUN','stageId':p['stageId']}
    commit(list(zip(paths,[p,q,m])))
    try: publish(root)
    except BaseException:
        for x in paths: x.unlink(missing_ok=True)
        raise
    return {'status':'RESTORED','stageId':p['stageId']}
