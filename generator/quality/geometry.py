"""Geometry-first CLASSIC candidates; existing generators remain available."""
import math
import random
from itertools import combinations
import networkx as nx
from generator.core.graph import solution_route
from generator.core.layout import layout_issues
from generator.core.layout_optimizer import normalize_positions, calculate_spacing_score

# Provisional node and branching ranges, not measured difficulty.
PRESETS = {'BEGINNER': (3,7,0,1), 'NORMAL': (5,8,1,2),
           'HARD': (7,12,2,3), 'EXPERT': (10,18,3,6), 'MASTER': (12,22,4,10)}

def quality_metrics(g, pos):
    xs, ys = zip(*pos.values()); w=max(xs)-min(xs); h=max(ys)-min(ys)
    lengths=[math.dist(pos[u],pos[v]) for u,v in g.edges()]
    # Count consecutive degree-two vertices along bridge-only paths.
    bridges=nx.Graph(); bridges.add_edges_from(nx.bridges(g))
    tail=max((len(c) for c in nx.connected_components(bridges)),default=0)
    edges={frozenset((tuple(round(x,5) for x in pos[u]),tuple(round(x,5) for x in pos[v]))) for u,v in g.edges()}
    def symmetry(sx,sy):
        transformed={frozenset((round(x*sx,5),round(y*sy,5)) for x,y in e) for e in edges}
        return len(edges & transformed)/len(edges)
    return {'aspect':min(w,h)/max(w,h), 'spacing':calculate_spacing_score(g,pos),
            'edge_ratio':min(lengths)/max(lengths), 'bridge_span':tail,
            'symmetry':max(symmetry(-1,1),symmetry(1,-1),symmetry(-1,-1)),
            'branches':sum(d>=4 for _,d in g.degree())}

def quality_issues(g,pos,level):
    issues=layout_issues(g,pos); m=quality_metrics(g,pos)
    lo,hi,blo,bhi=PRESETS[level]
    if not lo<=len(g)<=hi: issues.append('node count')
    if not blo<=m['branches']<=bhi: issues.append('branch count')
    if m['aspect']<.60: issues.append('aspect ratio')
    if m['edge_ratio']<.40: issues.append('edge length ratio')
    if m['bridge_span']>3: issues.append('long bridge chain')
    if m['spacing']<.12: issues.append('spacing')
    return issues

def candidate(level,rng):
    if level=='BEGINNER':
        n=rng.choice([3,4]); g=nx.cycle_graph(n)
        return g,normalize_positions({i:(math.cos(2*math.pi*i/n+math.pi/2),math.sin(2*math.pi*i/n+math.pi/2)) for i in g})
    # Edge-disjoint square/diamond cycles on a compact lattice. Shared
    # vertices preserve even degrees; geometry is built before graph edges.
    count=rng.choice({'NORMAL':[2], 'HARD':[3,4], 'EXPERT':[4,5,6], 'MASTER':[5,6,7]}[level])
    cells={(0,0)}
    while len(cells)<count:
        options=sorted({(x+dx,y+dy) for x,y in cells for dx,dy in [(1,1),(1,-1),(-1,1),(-1,-1)]}-cells)
        cells.add(rng.choice(options))
    raw=nx.Graph()
    for x,y in sorted(cells):
        corners=[(x,y),(x+1,y),(x+1,y+1),(x,y+1)]
        raw.add_edges_from(zip(corners,corners[1:]+corners[:1]))
    # Occasionally remove a non-bridge edge to create an open Euler trail.
    if rng.random()<.35:
        raw.remove_edge(*rng.choice(sorted(raw.edges())))
    angle=rng.choice([0,math.pi/4,math.pi/2]); c,s=math.cos(angle),math.sin(angle)
    mapping={p:i for i,p in enumerate(sorted(raw))}
    pos=normalize_positions({i:(x*c-y*s,x*s+y*c) for (x,y),i in mapping.items()})
    return nx.relabel_nodes(raw,mapping),pos

def generate_quality(level,seed,retries=200):
    if level not in PRESETS or retries<1: raise ValueError('invalid level or retries')
    rng=random.Random(seed); best=None
    for _ in range(retries):
        g,pos=candidate(level,rng)
        if quality_issues(g,pos,level): continue
        m=quality_metrics(g,pos)
        score=.35*m['aspect']+.25*m['edge_ratio']+.25*m['symmetry']+.15*min(1,m['spacing']/.4)
        if best is None or score>best[0]: best=score,g,pos,m
        # Select among a small pool, rather than always returning one template.
        if best is not None and _>=15: break
    if best is None: raise RuntimeError(f'{level}: no quality candidate for seed {seed}')
    _,g,pos,m=best
    return g,solution_route(g),pos,m
