"""NEXUS candidates, with a shared witness and disjoint gimmick attributes."""
import random
from itertools import combinations
from generator.modes.challenge import DOMAINS, replay
from generator.quality.geometry import generate_quality

PLAN={'NORMAL':(5,0,0),'HARD':(13,2,0),'EXPERT':(0,14,6),'MASTER':(0,4,6)}
COMBOS={k:list(combinations(DOMAINS,k)) for k in (2,3,4)}

def generate(level, seed, combo, base=None):
    combo=tuple(combo)
    if level not in PLAN or len(combo) not in COMBOS or len(set(combo))!=len(combo) or not set(combo)<=set(DOMAINS): raise ValueError('invalid level or combination')
    rng=random.Random(seed); tier=list(PLAN).index(level)
    for attempt in range(100):
        g,r,pos,_=(base or generate_quality)(level,seed+attempt)
        nodes=[dict(id=i,x=float(pos[i][0]),y=float(pos[i][1])) for i in sorted(g)]
        by={n['id']:n for n in nodes}; edges=[dict(zip(('from','to'),e)) for e in zip(r,r[1:])]; witness=list(r)
        reserved=set(); removed=set()
        if 'PORTAL' in combo:
            eligible=[i for i in range(1,len(r)-2) if r[i] not in r[:i] and r[i+1] not in r[:i] and r[i+1]!=r[0]]
            if not eligible: continue
            i=rng.choice(eligible); reserved.update(r[i:i+2]); removed.add(i); by[r[i]]['warpId']=by[r[i+1]]['warpId']='A'; del witness[i+1]
        first=[v for v in dict.fromkeys(r) if v not in reserved]
        if 'SEQUENCE' in combo:
            k=min(2+tier,len(first)-('ACCESS' in combo))
            if k<2: continue
            chosen=set(rng.sample(first,k))
            for j,v in enumerate((v for v in first if v in chosen),1): by[v]['order']=j
            reserved.update(chosen)
        if 'ACCESS' in combo:
            eligible=[v for v in first if v not in reserved and any(i not in removed for i in range(r.index(v),len(edges)))]
            if not eligible: continue
            v=rng.choice(eligible); by[v]['keyId']='A'
            locks=[i for i in range(r.index(v),len(edges)) if i not in removed]
            for i in rng.sample(locks,min(1+tier,len(locks))): edges[i]['lockId']='A'
        if 'VECTOR' in combo:
            eligible=[i for i,e in enumerate(edges) if i not in removed and 'lockId' not in e]
            if not eligible: continue
            for i in rng.sample(eligible,min(1+2*tier,len(eligible))): edges[i]['direction']='forward'
        p=dict(schemaVersion=2,id=f'candidate_nexus_{level.lower()}_{seed}',mode='CHALLENGE',domain='NEXUS',difficulty=level,nodes=nodes,edges=[e for i,e in enumerate(edges) if i not in removed])
        if replay(p,witness): return p,witness
    raise RuntimeError(f'No candidate: {level}/{seed}/{combo}')

def season(seed=42):
    counters={2:0,3:0,4:0}; records=[]
    for level,counts in PLAN.items():
        for k,count in zip((2,3,4),counts):
            for _ in range(count):
                combo=COMBOS[k][counters[k]%len(COMBOS[k])]; counters[k]+=1
                s=seed+len(records); p,r=generate(level,s,combo)
                records.append(dict(puzzle=p,witness=r,combination=list(combo),seed=s))
    return records
