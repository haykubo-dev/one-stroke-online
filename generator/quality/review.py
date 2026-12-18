"""Offline candidate review; never writes published puzzles."""
import copy, math, random
from collections import Counter
import networkx as nx
from generator.modes.challenge import replay, DOMAINS
from generator.modes.classic import evaluate
from generator.core.layout import layout_issues
from generator.quality.geometry import quality_metrics
from generator.core.layout_optimizer import normalize_positions


def unpack(record):
    if 'puzzle' in record:
        return record['puzzle'], record['witness']
    return dict(mode='CLASSIC',difficulty=record['requested'],nodes=record['nodes'],edges=record['edges']),record['solution']


def structure(p):
    # Auxiliary vertices encode direction and key/portal relations, ignoring arbitrary labels.
    g=nx.DiGraph()
    for n in p['nodes']:
        v=('n',n['id']); g.add_node(v,kind='node:'+str(n.get('order',0)))
        for field in ('keyId','warpId'):
            if field in n:
                a=(field,n[field]); g.add_node(a,kind=field); g.add_edge(a,v)
    for i,e in enumerate(p['edges']):
        v=('e',i); g.add_node(v,kind='edge'); a,b=('n',e['from']),('n',e['to'])
        if e.get('direction')=='backward': a,b=b,a
        g.add_edge(a,v); g.add_edge(v,b)
        if 'direction' not in e: g.add_edge(b,v); g.add_edge(v,a)
        if 'lockId' in e:
            k=('keyId',e['lockId']); g.add_node(k,kind='keyId'); g.add_edge(k,v)
    return g


def same(a,b):
    return nx.is_isomorphic(a,b,node_match=lambda x,y:x['kind']==y['kind'])


def geometry_same(p,q):
    # Exact similarity up to numerical tolerance, including reflection and relabeling.
    if len(p['nodes'])!=len(q['nodes']): return False
    a={n['id']:(n['x'],n['y']) for n in p['nodes']}; b={n['id']:(n['x'],n['y']) for n in q['nodes']}
    ga=nx.Graph(); gb=nx.Graph(); ga.add_nodes_from(a); gb.add_nodes_from(b)
    ga.add_edges_from((e['from'],e['to']) for e in p['edges']); gb.add_edges_from((e['from'],e['to']) for e in q['edges'])
    da=max(math.dist(x,y) for x in a.values() for y in a.values()); db=max(math.dist(x,y) for x in b.values() for y in b.values())
    if not da or not db: return False
    for m in nx.algorithms.isomorphism.GraphMatcher(ga,gb).isomorphisms_iter():
        if all(abs(math.dist(a[u],a[v])/da-math.dist(b[m[u]],b[m[v]])/db)<1e-5 for u in a for v in a): return True
    return False


def random_play(p,seed,trials,details=False):
    rng=random.Random(seed); nodes={n['id']:n for n in p['nodes']}; edges=p['edges']; wins=0
    starts=[v for v,n in nodes.items() if 'warpId' not in n and n.get('order',1)==1]
    if not starts: return 0
    choices=steps=0; remaining=[]
    for _ in range(trials):
        cur=rng.choice(starts); used=set(); keys=set(); portals=set(); order=1
        def arrive(v):
            nonlocal order
            n=nodes[v]
            if n.get('order')==order: order+=1
            if 'keyId' in n: keys.add(n['keyId'])
        arrive(cur)
        while len(used)<len(edges):
            opts=[]
            for i,e in enumerate(edges):
                if i in used or ('lockId' in e and e['lockId'] not in keys): continue
                dst=e['to'] if e['from']==cur and e.get('direction')!='backward' else e['from'] if e['to']==cur and e.get('direction')!='forward' else None
                if dst is not None and nodes[dst].get('order',0)<=order: opts.append((i,dst))
            if not opts: break
            choices+=len(opts)>1; steps+=1
            i,cur=rng.choice(opts); used.add(i); arrive(cur); w=nodes[cur].get('warpId')
            if w is not None and w not in portals:
                cur=next(v for v,n in nodes.items() if v!=cur and n.get('warpId')==w); portals.add(w)
        wins+=len(used)==len(edges) and all(n.get('order',0)<order for n in nodes.values())
        if len(used)<len(edges): remaining.append((len(edges)-len(used))/len(edges))
    return dict(success=wins/trials,choice_rate=choices/max(1,steps),dead_end_remaining=sum(remaining)/max(1,len(remaining))) if details else wins/trials


MANUAL_WARNINGS=frozenset(['difficulty mismatch']+[d+' impact unclear' for d in DOMAINS])

def review(record,seed=42,trials=256):
    if trials<1: raise ValueError('positive trials required')
    p,r=unpack(record); errors=[]; warnings=[]; metrics={}
    try:
        ns=p['nodes']; es=p['edges']; pos={n['id']:(float(n['x']),float(n['y'])) for n in ns}; g=nx.Graph(); g.add_nodes_from(pos)
        if len(pos)!=len(ns) or len(pos)<2 or not es or not all(math.isfinite(x) for xy in pos.values() for x in xy): raise ValueError('invalid nodes')
        for e in es:
            a,b=e['from'],e['to']
            if a not in pos or b not in pos or a==b or g.has_edge(a,b): raise ValueError('invalid edge')
            if e.get('direction','forward') not in ('forward','backward') or ('direction' in e and 'lockId' in e): raise ValueError('invalid edge attributes')
            g.add_edge(a,b)
        if any(sum(k in n for k in ('order','keyId','warpId'))>1 for n in ns): raise ValueError('overlapping node attributes')
        orders=sorted(n['order'] for n in ns if 'order' in n)
        if orders!=list(range(1,len(orders)+1)): raise ValueError('invalid order')
        if any(v!=2 for v in Counter(n['warpId'] for n in ns if 'warpId' in n).values()): raise ValueError('invalid portal pair')
        keys=[n['keyId'] for n in ns if 'keyId' in n]; locks={e['lockId'] for e in es if 'lockId' in e}
        if len(keys)!=len(set(keys)) or set(keys)!=locks: raise ValueError('invalid key/lock relation')
        active=[d for d,yes in zip(DOMAINS, (any('direction' in e for e in es),bool(orders),bool(keys),any('warpId' in n for n in ns))) if yes]
        if p['mode']=='CLASSIC' and active: raise ValueError('CLASSIC gimmick')
        if p['mode']=='CHALLENGE' and not (len(active)>=2 if p['domain']=='NEXUS' else active==[p['domain']]): raise ValueError('domain mismatch')
        if not replay(p,r): errors.append('witness failed')
        pos=normalize_positions(pos); errors.extend(layout_issues(g,pos)); metrics.update(quality_metrics(g,pos))
        for k,limit in [('aspect',.6),('edge_ratio',.4),('spacing',.12)]:
            if metrics[k]<limit and record.get('quality_version')!='8-3': errors.append(k+' below minimum')
        if metrics['bridge_span']>3 and 'PORTAL' not in active: errors.append('long bridge chain')
        if record.get('quality_version')=='8-3':
            from generator.quality.studio_v2 import features
            metrics.update(features(p,r,record.get('shape','UNKNOWN'),seed,min(trials,40)))
            if metrics['v2_status']=='FAIL': errors.append('v2 playability failed')
            warnings.append('v2 human calibration required')
        if not errors:
            if p['mode']=='CLASSIC':
                metrics.update(evaluate(g,seed,trials));
                if metrics['rated']!=p['difficulty']: warnings.append('difficulty mismatch')
            else:
                metrics['success']=random_play(p,seed,trials); metrics['ablation']={}; metrics['bot_ablation']={}
                from generator.quality.players import profile
                baseline=profile(p,seed,trials=12,levels=(2,))['bot_success'][0]
                for d in active:
                    
                    q=copy.deepcopy(p)
                    if d=='PORTAL':
                        pairs={}
                        for n in q['nodes']:
                            if 'warpId' in n: pairs.setdefault(n.pop('warpId'),[]).append(n['id'])
                        for a,b in pairs.values(): q['edges'].append({'from':a,'to':b})
                    for n in q['nodes']:
                        if d=='SEQUENCE': n.pop('order',None)
                        if d=='ACCESS': n.pop('keyId',None)
                    for e in q['edges']:
                        if d=='VECTOR': e.pop('direction',None)
                        if d=='ACCESS': e.pop('lockId',None)
                    delta=random_play(q,seed,trials)-metrics['success']; metrics['ablation'][d]=round(delta,4)
                    bot_delta=profile(q,seed,trials=12,levels=(2,))['bot_success'][0]-baseline
                    metrics['bot_ablation'][d]=round(bot_delta,4)
                    if delta<.05 or bot_delta<.05: warnings.append(d+' impact unclear')

            # Apply the same evaluation to candidates and registered puzzles.
            from generator.quality.difficulty import score_metrics
            stats=random_play(p,seed,trials,details=True)
            metrics.update(stats)
            metrics.update(score_metrics(p,g,pos,stats,metrics.get('bot_ablation',{})))
            warnings=[w for w in warnings if w!='difficulty mismatch']
            if metrics['rated']!=p['difficulty']: warnings.append('difficulty mismatch')
            if record.get('quality_version')=='8-3': metrics['calibration']='V2_UNCALIBRATED_LEGACY_SCORE'
            else: metrics['calibration']='HEURISTIC'  # Not a measured human difficulty.
    except (ValueError,KeyError,TypeError,ZeroDivisionError,StopIteration,nx.NetworkXException) as e: errors.append(str(e))
    return dict(errors=errors,warnings=warnings,metrics=metrics,status='REJECTED' if errors else 'REVIEW' if warnings else 'VALIDATED')


def review_batch(records,seed=42,trials=256):
    results=[]; seen=[]
    for i,record in enumerate(records):
        result=review(record,seed,trials); result['index']=i; result['duplicate_of']=None
        if not result['errors']:
            p,_=unpack(record); s=structure(p); scope=(p['mode'],p.get('domain'))
            for j,q,t,other in seen:
                if scope==other and same(s,t):
                    result['duplicate_of']=j; result['geometry_same']=geometry_same(p,q); result['status']='REJECTED'; result['errors'].append('equivalent rule structure'); break
            # Apply the same evaluation to candidates and registered puzzles.
            from generator.quality.diversity import similarity
            comparisons=[similarity(p,q) for _,q,_,other in seen if scope==other]
            closest=max(comparisons,default=0)
            result['metrics']['diversity']=round(100*(1-closest),2) if comparisons else None
            if closest>=.95 and result['duplicate_of'] is None:
                result['warnings'].append('similar structure features'); result['status']='REVIEW'
            if result['duplicate_of'] is None: seen.append((i,p,s,scope))
        results.append(result)
    return results
