"""Read-only audit of published puzzles; report output is separate from game data."""
import argparse, json, math
from pathlib import Path
from datetime import datetime, timezone
from collections import Counter
from generator.management.storage import digest, slot
from generator.management.season import storage_paths, slots, validate_criteria
from generator.quality.review import review, structure, same, MANUAL_WARNINGS
from generator.quality.diversity import similarity
from generator.integration.engine_verifier import verify_batch

from generator.config import ROOT
FIELDS=('id','mode','difficulty','stage','stageId','season','domain')
def read(path):
    return json.loads(path.read_text(encoding='utf-8'))
def audit(root, season=1, replay=verify_batch):
    root=Path(root).resolve(); issues=[]; rows=[]; expected=set(); entries=[]; seen=set(); occupied=set(); checks=[]
    def issue(level,check,where,message):
        issues.append(dict(level=level,check=check,where=str(where),message=str(message)))
    for f in sorted((root/'data/manifests').rglob('*.json')):
        label=f.relative_to(root).as_posix(); start=len(issues)
        try:
            m=read(f); rel=Path(m['path']); base=root/'data/puzzles'; master=(base/rel).resolve(); public=(root/'public/puzzles'/rel).resolve()
            if not master.is_relative_to(base.resolve()) or not public.is_relative_to((root/'public/puzzles').resolve()): raise ValueError('unsafe path')
            expected.update((master,public)); p=read(master); q=read(public)
            if p!=q or digest(p)!=m['sha256']: raise ValueError('master/public/hash mismatch')
            s=p.get('season',1); stage=p['stage']; pid,_=slot(p,stage); rel2,paths=storage_paths(root,p,stage,s)
            if rel.as_posix()!=rel2.as_posix() or f.resolve()!=paths[2].resolve(): raise ValueError('wrong storage path')
            sid=f's{s:02d}_{stage:03d}' if p['mode']=='CLASSIC' else f"{p['domain'].lower()}_{stage:03d}"
            if p['id']!=pid or m['id']!=pid or p['stageId']!=sid or m['stage']!=stage or m.get('season')!=p.get('season'): raise ValueError('identity mismatch')
            if p['mode']=='CLASSIC' and ('season' not in p or 'domain' in p) or p['mode']=='CHALLENGE' and 'season' in p: raise ValueError('invalid season/domain')
            if p['schemaVersion']!=(1 if p['mode']=='CLASSIC' else 2): raise ValueError('schema version')
            if sid in seen: raise ValueError('duplicate stage ID')
            seen.add(sid); entries.append({k:p[k] for k in FIELDS if k in p}); occupied.add((p['mode'],p.get('domain'),p.get('season'),stage))
            try: validate_criteria(p['rules']['starCriteria'])
            except Exception as e: issue('ERROR','STARS',sid,e)
            if any(type(n['id']) is not int or any(type(n[k]) not in (int,float) or not math.isfinite(n[k]) for k in ('x','y')) for n in p['nodes']): raise ValueError('invalid node types')
            if any(type(e[k]) is not int for e in p['edges'] for k in ('from','to')): raise ValueError('invalid edge types')
            w=m['witness']; v=review(dict(puzzle=p,witness=w));
            for msg in v['errors']: issue('ERROR','QUALITY',sid,msg)
            for msg in v['warnings']:
                approved = (msg in MANUAL_WARNINGS and isinstance(m.get('approvalReason'),str) and bool(m['approvalReason'].strip()) and msg in m.get('review',{}).get('warnings',[]) and m['review'].get('metrics',{}).get('rated') == v['metrics'].get('rated'))
                issue('INFO' if approved else 'WARNING','QUALITY',sid,('Manually accepted: ' if approved else '')+msg)
            rows.append(dict(puzzle=p,witness=w)); checks.append(dict(stageId=sid,path=label,sha256=m['sha256'],metrics=v['metrics'],replay='NOT_TESTED'))
        except Exception as e: issue('ERROR','INTEGRITY',label,e)
    for base in (root/'data/puzzles',root/'public/puzzles'):
        for f in base.rglob('*.json'):
            if f==root/'public/puzzles/catalog.json': continue
            if f.resolve() not in expected: issue('ERROR','INTEGRITY',f.relative_to(root),'orphan puzzle')
    try:
        catalog=read(root/'public/puzzles/catalog.json')
        if sorted(map(digest,catalog))!=sorted(map(digest,entries)): raise ValueError('catalog mismatch')
    except Exception as e: issue('ERROR','CATALOG','catalog.json',e)
    graphs=[]
    for r in rows:
        try: graphs.append(structure(r['puzzle']))
        except Exception as e:
            graphs.append(None); issue('ERROR','DUPLICATE',r['puzzle']['stageId'],e)
    for i,r in enumerate(rows):
        p=r['puzzle']
        for j in range(i):
            q=rows[j]['puzzle']
            if p['mode']!=q['mode'] or graphs[i] is None or graphs[j] is None: continue
            pair=p['stageId']+' / '+q['stageId']
            if same(graphs[i],graphs[j]): issue('ERROR','DUPLICATE',pair,'equivalent rule graph')
            elif p.get('domain')==q.get('domain') and p['nodes'] and q['nodes'] and p['edges'] and q['edges'] and similarity(p,q)>=.95: issue('WARNING','DUPLICATE',pair,'high structural similarity')
    if rows:
        try:
            results=replay(rows)
            if len(results)!=len(rows): raise ValueError('replay count mismatch')
            for c,v in zip(checks,results):
                c['replay']='PASS' if v.get('ok') is True else 'ERROR'
                if c['replay']=='ERROR': issue('ERROR','REPLAY',c['stageId'],v)
        except Exception as e: issue('ERROR','REPLAY','batch',e)
    groups={}; missing=[]
    for s in slots(root,season):
        group=s['domain'] or 'CLASSIC'; key=(s['mode'],s['domain'],season if group=='CLASSIC' else None,s['stage']); g=groups.setdefault(group,dict(total=0,registered=0,difficulties={}))
        d=g['difficulties'].setdefault(s['difficulty'],dict(total=0,registered=0)); g['total']+=1; d['total']+=1
        if key in occupied: g['registered']+=1; d['registered']+=1
        else: missing.append(dict(mode=s['mode'],domain=s['domain'],difficulty=s['difficulty'],stage=s['stage']))
    counts=Counter(i['level'] for i in issues); status='ERROR' if counts['ERROR'] else 'INCOMPLETE' if missing else 'WARNING' if counts['WARNING'] else 'PASS'
    return dict(version='7-10.7-A',timestamp=datetime.now(timezone.utc).isoformat(),season=season,status=status,groups=groups,missing=missing,issues=issues,checks=checks,errors=counts['ERROR'],warnings=counts['WARNING'])

def main():
    a=argparse.ArgumentParser(); a.add_argument('--root',type=Path,default=ROOT); a.add_argument('--season',type=int,default=1); a.add_argument('--output',type=Path); args=a.parse_args()
    report=audit(args.root,args.season); out=args.output or args.root/'data/reports'/f'quality_gate_season{args.season:02d}.json'; out.parent.mkdir(parents=True,exist_ok=True); out.write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf-8')
    for name,g in report['groups'].items(): print(f"{name}: {g['registered']}/{g['total']}")
    for i in report['issues']: print(i['level'],i['check'],i['where'],i['message'])
    print(report['status'], 'errors=',report['errors'],'warnings=',report['warnings'],'missing=',len(report['missing'])); print(out)
    return 1 if report['errors'] else 0
if __name__=='__main__': raise SystemExit(main())
