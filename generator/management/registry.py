"""Explicit, non-overwriting registration from Phase 7-6 review output."""
import argparse, json, hashlib, copy
from pathlib import Path
from generator.config import ROOT
from generator.quality.review import review, unpack, structure, same

from generator.management.storage import LEVELS, DOMAINS, digest, slot

def reject_duplicate(root,p):
    from generator.integration.engine_verifier import registered
    graph=structure(p)
    for row in registered(root):
        q=row['puzzle']
        if q['mode']==p['mode'] and same(graph,structure(q)):
            raise ValueError('existing equivalent puzzle: '+q['stageId'])

def plan(rows, index, stage, root, reason=None, season=1, star_criteria=None):
    if not 0<=index<len(rows): raise ValueError('invalid candidate index')
    row=rows[index]; old=row['review']; record=row['candidate']; p,w=unpack(record)
    if old['index']!=index or old['status'] not in ('VALIDATED','REVIEW') or old['errors'] or old.get('duplicate_of') is not None: raise ValueError('candidate rejected')
    fresh=review(record)
    if fresh['errors']: raise ValueError(str(fresh['errors']))
    if (old['status']=='REVIEW' or fresh['status']=='REVIEW') and not (reason and reason.strip()): reason='Manual approval (Studio)' 
    pid,rel=slot(p,stage); p=copy.deepcopy(p); p.update(id=pid,schemaVersion=1 if p['mode']=='CLASSIC' else 2)
    from generator.management.season import storage_paths, criteria, validate_criteria
    rel,paths=storage_paths(root,p,stage,season)
    p.update(stage=stage,stageId=f's{season:02d}_{stage:03d}' if p['mode']=='CLASSIC' else f"{p['domain'].lower()}_{stage:03d}")
    if p['mode']=='CLASSIC': p['season']=season
    else: p.pop('season',None)
    p['rules']={'undoLimit':None,'starCriteria':validate_criteria(star_criteria if star_criteria is not None else criteria(p))}
    if any(x.exists() for x in paths): raise ValueError('登録先に既存ファイルがあります')
    if any((root/'data/manifests').glob('season*/*.json')): raise ValueError('旧正式データの移行を先に実行してください')
    from generator.management.release import protect
    protect(root,p,season)
    reject_duplicate(root,p)
    from generator.integration.engine_verifier import verify_one
    verified=verify_one(p,w)
    meta=dict(integration=verified,season=p.get("season"),stage=stage,id=pid,path=rel.as_posix(),sha256=digest(p),candidateIndex=index,approvalReason=reason,review=fresh,witness=w)
    return list(zip(paths,[p,p,meta]))
def commit(items):
    created=[]
    try:
        for path,obj in items:
            path.parent.mkdir(parents=True,exist_ok=True)
            payload=json.dumps(obj,ensure_ascii=False,indent=2,allow_nan=False)+'\n'
            with path.open('x',encoding='utf-8') as f:
                created.append(path); f.write(payload)
    except BaseException:
        for path in created: path.unlink(missing_ok=True)
        raise

def main():
    a=argparse.ArgumentParser(); a.add_argument('input',type=Path); a.add_argument('--index',type=int,required=True); a.add_argument('--stage',type=int,required=True); a.add_argument('--approve-review'); a.add_argument('--root',type=Path,default=ROOT); a.add_argument('--season',type=int,default=1); a.add_argument('--apply',action='store_true'); args=a.parse_args()
    try:
        items=plan(json.loads(args.input.read_text(encoding='utf-8')),args.index,args.stage,args.root,args.approve_review,args.season)
        for path,_ in items: print(path)
        if args.apply:
            commit(items)
            try:
                from generator.management.catalog import publish
                publish(args.root)
            except BaseException:
                for path,_ in items: path.unlink(missing_ok=True)
                raise
            print('REGISTERED')
        else: print('DRY RUN: no files written')
    except (ValueError,OSError,KeyError,TypeError) as e: a.exit(1,f'BLOCKED: {e}\n')
if __name__=='__main__': main()
