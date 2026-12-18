"""Reorder occupied slots only; immutable snapshots and optimistic concurrency."""
import copy, json, uuid, hashlib, os
from generator.management.maintenance import locate, protected
from generator.management.storage import digest, slot
from generator.management.season import storage_paths
from generator.management.catalog import publish
from generator.integration.engine_verifier import verify_batch, registered

def scope(p):
    return p['mode'],p.get('domain'),p['difficulty'],p.get('season')

def fingerprint(items):
    return hashlib.sha256(json.dumps([(str(p),hashlib.sha256(b).hexdigest()) for p,b in items],sort_keys=True).encode()).hexdigest()

def atomic(path, data):
    tmp=path.with_name(path.name+'.'+uuid.uuid4().hex+'.tmp')
    try:
        tmp.write_bytes(data); os.replace(tmp,path)
    finally: tmp.unlink(missing_ok=True)

def encode(obj): return (json.dumps(obj,ensure_ascii=False,indent=2,allow_nan=False)+'\n').encode()

def execute(root, ids, order, token=None, apply=False):
    protected(root)
    if not 2<=len(ids)<=100 or len(set(ids))!=len(ids) or sorted(ids)!=sorted(order): raise ValueError('invalid permutation')
    rows=[locate(root,s) for s in ids]
    if any(scope(p)!=scope(rows[0][0]) for p,_,_ in rows): raise ValueError('same mode/domain/difficulty/season required')
    if ids!=[p['stageId'] for p,_,_ in sorted(rows,key=lambda r:r[0]['stage'])]: raise ValueError('destination slots must be in stage order')
    original=[(x,x.read_bytes()) for _,paths,_ in rows for x in paths]
    current=fingerprint(original)
    if apply and token!=current: raise ValueError('data changed; run DRY RUN again')
    by_id={p['stageId']:(p,m) for p,_,m in rows}; changes=[]; planned=[]; checks=[]
    for (dest,paths,_),source in zip(rows,order):
        p,m=copy.deepcopy(by_id[source]); p.update(id=dest['id'],stage=dest['stage'],stageId=dest['stageId'])
        rel,expected=storage_paths(root,p,p['stage'],p.get('season',1))
        if expected!=paths: raise ValueError('slot mismatch')
        m.update(id=p['id'],stage=p['stage'],path=rel.as_posix(),sha256=digest(p),season=p.get('season'))
        checks.append(dict(puzzle=p,witness=m['witness'])); planned.extend(zip(paths,[p,p,m])); changes.append(dict(source=source,destination=p['stageId']))
    results=verify_batch(checks)
    if len(results)!=len(checks) or any(r.get('ok') is not True for r in results): raise ValueError('engine replay failed')
    for i,r in enumerate(results): planned[i*3+2][1]['integration']=r
    result=dict(status='DRY RUN',token=current,changes=changes)
    if not apply: return result
    if ids==order: raise ValueError('no changes')
    backup=root/'data/backups/reorder'/uuid.uuid4().hex; backup.mkdir(parents=True)
    # Record inverse permutation and exact before/after snapshots for safe restoration.
    after=[(p,encode(obj)) for p,obj in planned]
    manifest=dict(ids=ids,order=order,after=fingerprint(after),files=[str(p.relative_to(root)) for p,_ in original])
    for i,(_,b) in enumerate(original): (backup/f'{i}.json').write_bytes(b)
    (backup/'manifest.json').write_bytes(encode(manifest))
    catalog=root/'public/puzzles/catalog.json'; oldcat=catalog.read_bytes() if catalog.exists() else None
    try:
        for p,b in after: atomic(p,b)
        registered(root); publish(root)
    except BaseException:
        for p,b in original: atomic(p,b)
        if oldcat is None: catalog.unlink(missing_ok=True)
        else: atomic(catalog,oldcat)
        raise
    return dict(result,status='REORDERED',backup=backup.name)

def restore(root,backup,token=None,apply=False):
    import re
    protected(root)
    if not re.fullmatch('[0-9a-f]{32}',backup): raise ValueError('invalid backup')
    folder=root/'data/backups/reorder'/backup
    m=json.loads((folder/'manifest.json').read_text(encoding='utf-8'))
    ids=m['ids']; rows=[locate(root,s) for s in ids]; original=[(x,x.read_bytes()) for _,paths,_ in rows for x in paths]
    if fingerprint(original)!=m['after']: raise ValueError('slots changed since reorder; restore blocked')
    inverse=[ids[m['order'].index(s)] for s in ids]
    return execute(root,ids,inverse,token,apply)
