"""Read-only supply audit. Exit 1 if any required group is short."""
import argparse,json,time
from pathlib import Path
from collections import Counter,defaultdict
import networkx as nx
from generator.modes.generator import make_record
from generator.quality.review import review,unpack,structure,same,MANUAL_WARNINGS
from generator.management.season import slots
from generator.integration.engine_verifier import registered,verify_batch
from generator.modes.nexus import PLAN,COMBOS
from generator.config import ROOT

def audit(attempts=30,season=1,multiplier=1,root=ROOT,engine=True,only=None,allow_adjacent=False,allow_impact_review=False):
    if attempts<1 or multiplier<1: raise ValueError('positive attempts and multiplier required')
    start=time.monotonic(); targets=Counter((x['mode'],x.get('domain') or '',x['difficulty']) for x in slots(root,season) if x['status']=='EMPTY')
    blocked=[x for x in slots(root,season) if x['status'] not in ('EMPTY','REGISTERED')]
    seen=defaultdict(list); results=[]; candidates=[]; owners=[]
    def scope(p): return p['mode']
    def bucket(p):
        g=structure(p); return (scope(p),nx.weisfeiler_lehman_graph_hash(g,node_attr='kind')),g
    for row in registered(root):
        k,g=bucket(row['puzzle']); seen[k].append(g)
    for (mode,domain,level),target in targets.items():
        if only and (domain or mode)!=only: continue
        t=time.monotonic(); counts=Counter(); target*=multiplier
        combos=[c for k,n in zip((2,3,4),PLAN.get(level,(0,0,0))) if n for c in COMBOS[k]] if domain=='NEXUS' else [()]
        result=dict(mode=mode,domain=domain,level=level,target=target); ratings=Counter(); warnings=Counter()
        for seed in range(attempts):
            counts['attempted']+=1
            try:
                r=make_record(mode,domain,level,seed,combos[seed%len(combos)],'AUTO'); v=review(r); p,w=unpack(r)
                if v['errors']: counts['invalid']+=1; continue
                rated=v['metrics']['rated']; ratings[rated]+=1; warnings.update(v['warnings'])
                levels=('BEGINNER','NORMAL','HARD','EXPERT','MASTER')
                adjacent=allow_adjacent and abs(levels.index(rated)-levels.index(level))==1
                if rated!=level and not adjacent: counts['mismatch']+=1; continue
                if any(not ((w=='difficulty mismatch' and adjacent) or (allow_impact_review and w in MANUAL_WARNINGS and w!='difficulty mismatch')) for w in v['warnings']): counts['review_required']+=1; continue
                k,g=bucket(p)
                if any(same(g,h) for h in seen[k]): counts['duplicate']+=1; continue
                seen[k].append(g); counts['unique_matching']+=1
                if v['warnings']: counts['manual_review_candidates']+=1
                p=dict(p); p.setdefault('id',f'audit_{len(candidates)}'); p.setdefault('schemaVersion',1 if mode=='CLASSIC' else 2)
                candidates.append(dict(puzzle=p,witness=w)); owners.append(result)
                if counts['unique_matching']>=target: break
            except (ValueError,RuntimeError): counts['generation_failure']+=1
        result.update(counts); result['rated_distribution']=dict(ratings); result['warning_distribution']=dict(warnings); result['unique_matching']=counts['unique_matching']; result['engine_pass']=0; result['seconds']=round(time.monotonic()-t,3); results.append(result)
    if engine and candidates:
        for row,owner in zip(verify_batch(candidates),owners): owner['engine_pass']+=int(row.get('ok') is True)
    for r in results: r['shortfall']=max(0,r['target']-(r['engine_pass'] if engine else r['unique_matching']))
    return dict(status=('REVIEW_REQUIRED' if any(r.get('manual_review_candidates') for r in results) else 'PASS') if engine and not only and not blocked and all(not r['shortfall'] for r in results) else 'INCOMPLETE',engine_checked=engine,allow_adjacent=allow_adjacent,allow_impact_review=allow_impact_review,scope=only,blocked=blocked,seconds=round(time.monotonic()-start,3),groups=results)

def main():
    parser=argparse.ArgumentParser(); parser.add_argument('--attempts',type=int,default=30); parser.add_argument('--season',type=int,default=1); parser.add_argument('--multiplier',type=int,default=1); parser.add_argument('--only',choices=['CLASSIC','VECTOR','SEQUENCE','ACCESS','PORTAL','NEXUS']); parser.add_argument('--allow-adjacent',action='store_true'); parser.add_argument('--allow-impact-review',action='store_true'); parser.add_argument('--no-engine',action='store_true'); parser.add_argument('--output',type=Path); args=parser.parse_args()
    report=audit(args.attempts,args.season,args.multiplier,engine=not args.no_engine,only=args.only,allow_adjacent=args.allow_adjacent,allow_impact_review=args.allow_impact_review); payload=json.dumps(report,indent=2); print(payload)
    if args.output: args.output.write_text(payload,encoding='utf-8')
    raise SystemExit(report['status']!='PASS')

if __name__ == "__main__":
    raise SystemExit(main())
