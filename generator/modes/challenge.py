"""Offline challenge candidates. Witness contains real-edge destinations only."""
import random
from generator.quality.geometry import generate_quality, PRESETS

DOMAINS=('VECTOR','SEQUENCE','ACCESS','PORTAL')

def replay(p, route):
    nodes={n['id']:n for n in p['nodes']}; used=set(); keys=set(); portals=set(); order=1
    if not route or route[0] not in nodes: return False
    cur=route[0]; n=nodes[cur]
    if 'warpId' in n or n.get('order',1)!=1: return False
    if 'keyId' in n: keys.add(n['keyId'])
    if n.get('order')==1: order=2
    for dst in route[1:]:
        if dst not in nodes: return False
        matches=[i for i,e in enumerate(p['edges']) if i not in used and e.get('lockId',None) in keys|{None} and ((e['from']==cur and e['to']==dst and e.get('direction')!='backward') or (e['to']==cur and e['from']==dst and e.get('direction')!='forward'))]
        n=nodes[dst]
        if not matches or n.get('order',0)>order: return False
        used.add(matches[0]); cur=dst
        if n.get('order')==order: order+=1
        if 'keyId' in n: keys.add(n['keyId'])
        w=n.get('warpId')
        if w is not None and w not in portals:
            partners=[v for v in nodes if v!=dst and nodes[v].get('warpId')==w]
            if len(partners)!=1: return False
            cur=partners[0]; portals.add(w)
    return len(used)==len(p['edges']) and all(n.get('order',0)<order for n in nodes.values())

def generate(domain,level,seed,base=None):
    if domain not in DOMAINS or level not in PRESETS: raise ValueError('invalid domain/level')
    rng=random.Random(seed); tier=list(PRESETS).index(level)
    # PORTAL needs at least four nodes and a virtual edge whose endpoints are not the start.
    for offset in range(100):
        g,r,pos,_=(base or generate_quality)(level,seed+offset)
        nodes=[dict(id=i,x=float(pos[i][0]),y=float(pos[i][1])) for i in sorted(g)]
        by={n['id']:n for n in nodes}; edges=[{'from':a,'to':b} for a,b in zip(r,r[1:])]; witness=list(r)
        if domain=='VECTOR':
            for i in rng.sample(range(len(edges)),min(len(edges),1+tier*2)): edges[i]['direction']='forward'
        elif domain=='SEQUENCE':
            first=list(dict.fromkeys(r)); chosen=set(rng.sample(first,min(len(first),2+tier)))
            for k,i in enumerate((i for i in first if i in chosen),1): by[i]['order']=k
        elif domain=='ACCESS':
            first=list(dict.fromkeys(r[:-1])); k=min(1+tier//2,len(first),len(edges)//2)
            chosen=sorted(rng.sample(first,k),key=r.index) if tier>=2 else first[:k]
            for j,i in enumerate(chosen): by[i]['keyId']=chr(65+j)
            for j,i in enumerate(chosen):
                eligible=[t for t in range(r.index(i),len(edges)) if 'lockId' not in edges[t]]
                if not eligible: break
                for t in rng.sample(eligible,min(len(eligible),1+tier//2)): edges[t]['lockId']=chr(65+j)
            if any(not any(e.get('lockId')==by[i]['keyId'] for e in edges) for i in chosen): continue
        else:
            # Replace a real edge by a forced virtual jump on first arrival.
            eligible=[i for i in range(1,len(r)-2) if r[i]!=r[0] and r[i+1]!=r[0] and r[i] not in r[:i] and r[i+1] not in r[:i]]
            if not eligible or len(g)<4: continue
            i=rng.choice(eligible); by[r[i]]['warpId']='A'; by[r[i+1]]['warpId']='A'; del edges[i]; del witness[i+1]
        p=dict(schemaVersion=2,id=f'candidate_{domain.lower()}_{level.lower()}_{seed}',mode='CHALLENGE',domain=domain,difficulty=level,nodes=nodes,edges=edges)
        if replay(p,witness): return p,witness
    raise RuntimeError(f'No valid candidate: {domain}/{level}/{seed}')
