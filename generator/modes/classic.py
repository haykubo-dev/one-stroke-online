"""Candidate generation and provisional CLASSIC difficulty analysis."""
import random
import math
import networkx as nx
from generator.quality.geometry import PRESETS, generate_quality, quality_issues
from generator.core.graph import solution_route
from generator.core.layout_optimizer import normalize_positions


def possible(g, current):
    if not g.number_of_edges(): return True
    active = [n for n,d in g.degree() if d]
    if current not in active or not nx.is_connected(g.subgraph(active)): return False
    odd = [n for n in active if g.degree(n)%2]
    return not odd or (len(odd)==2 and current in odd)


def evaluate(g, seed=42, trials=256):
    solution_route(g)
    if trials<1: raise ValueError('trials must be positive')
    rng=random.Random(seed); wins=0; depths=[]; choices=0; steps=0
    m=g.number_of_edges()
    for _ in range(trials):
        h=g.copy(); cur=rng.choice(sorted(g)); first=None; done=0
        if not possible(h,cur): first=0
        while h.degree(cur):
            opts=sorted(h[cur]); choices+=len(opts)>1; steps+=1
            nxt=rng.choice(opts); h.remove_edge(cur,nxt); cur=nxt; done+=1
            if first is None and not possible(h,cur): first=done
        if done==m: wins+=1
        else: depths.append(done-first)
    rate=wins/trials; trap=sum(depths)/len(depths) if depths else 0
    # Largest biconnected block's cycle rank distinguishes chains of cycles.
    rank=max((g.subgraph(b).number_of_edges()-len(b)+1 for b in nx.biconnected_components(g)),default=0)
    scale=min(1,(m-3)/30); branch=choices/max(1,steps)
    score=100*(.15*scale+.20*branch+.25*(1-rate)+.20*min(1,trap/10)+.20*min(1,max(0,rank-1)/5))
    level=list(PRESETS)[sum(score>=x for x in (12,25,40,55))]
    return dict(score=round(score,2), rated=level, success=rate, trap=round(trap,2), branch=round(branch,3), block_rank=rank, trials=trials)


def geometric(level,seed):
    rng=random.Random(seed)
    # Regular polygons with an internal second route between two vertices.
    n=rng.choice([3,4]) if level=='BEGINNER' else rng.choice([5,6,7,8])
    g=nx.cycle_graph(n); pos={i:(math.cos(2*math.pi*i/n),math.sin(2*math.pi*i/n)) for i in g}
    if level!='BEGINNER':
        a=0; b=n//2; g.add_edges_from([(a,n),(n,b),(a,b)])
        # Avoid collinearity between chord and alternate path.
        x,y=pos[a]; u,v=pos[b]; pos[n]=((x+u)/2-(v-y)*.23,(y+v)/2+(u-x)*.23)
    pos=normalize_positions(pos)
    if quality_issues(g,pos,level): return None
    return g,solution_route(g),pos


def candidates(level,seed,count=3,trials=256):
    if level not in PRESETS or count<1: raise ValueError('invalid level/count')
    for i in range(count):
        s=seed+i; item=geometric(level,s) if i%2==0 else None
        if item is None:
            g,r,p,_=generate_quality(level,s); item=g,r,p
        g,r,p=item
        yield s,g,r,p,evaluate(g,s,trials)
