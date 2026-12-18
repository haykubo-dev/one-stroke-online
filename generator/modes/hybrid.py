"""Planar fusion: independent silhouette and interior face patterns.
XOR of face boundaries preserves even degree; optional edge removal opens trail.
"""
import math, random
import networkx as nx
from generator.modes.mesh import LIMITS
from generator.core.graph import solution_route
from generator.core.layout_optimizer import normalize_positions
from generator.quality.geometry import quality_issues, quality_metrics
OUTERS=('RADIAL','STAR','CRYSTAL','CROWN','ROSETTE','COMPASS')
INNERS=('MANDALA','WEB','LATTICE','NESTED','HONEYCOMB')
PAIRS=tuple((a,b) for a in OUTERS for b in INNERS)

def hybrid(level,seed,outer='AUTO',inner='AUTO',attempts=3000):
    if level not in LIMITS: raise ValueError('HYBRID requires NORMAL or higher')
    pairs=[(a,b) for a,b in PAIRS if outer in ('AUTO',a) and inner in ('AUTO',b)]
    if not pairs: raise ValueError('unsupported fusion pair')
    rng=random.Random(seed); rng.shuffle(pairs)
    lo,hi,emin,emax,jmin=LIMITS[level]; tier=list(LIMITS).index(level)
    best=None; found=0
    for k in range(attempts):
        a,b=pairs[(k//100)%len(pairs)]; n=rng.choice(((4,),(5,6,7),(7,8,9),(10,11,12))[tier]); pos={}; faces=[]
        for ring in range(2):
            for i in range(n):
                angle=2*math.pi*i/n-math.pi/2
                r=.50 if ring==0 else 1
                if ring==1:
                    if a=='STAR': r*=1 if i%2==0 else .80
                    elif a=='CROWN': r*=1 if i%2==0 else .86; r*=1+.06*math.cos(angle)
                    elif a=='ROSETTE': r*=1+.06*math.cos(3*angle)
                    elif a=='COMPASS': r*=1+.10*math.cos(4*angle)
                    elif a=='CRYSTAL': r*=1/max(abs(math.cos(angle)),abs(math.sin(angle)))**.5
                elif b=='MANDALA': r*=1+.04*math.cos(3*angle)
                elif b=='WEB': r*=1.08
                elif b=='HONEYCOMB': r*=1+.06*(-1)**i
                pos[ring*n+i]=(r*math.cos(angle),r*math.sin(angle))
        pos[2*n]=(0,0)
        for i in range(n):
            j=(i+1)%n; u,v,w,z=i,j,j+n,i+n
            if b=='NESTED' and i%3==0: faces.append((u,v,w,z))
            else:
                flip= (i%2==0) if b in ('MANDALA','LATTICE') else (i%3!=0) if b=='HONEYCOMB' else rng.random()<.5
                faces.extend(((u,v,w),(u,w,z)) if flip else ((u,v,z),(v,w,z)))
            faces.append((2*n,i,j))
        edges=set()
        for f in faces:
            if rng.random()<.5: edges.symmetric_difference_update(tuple(sorted((u,v))) for u,v in zip(f,f[1:]+f[:1]))
        g=nx.Graph();g.add_edges_from(sorted(edges))
        if not lo<=len(g)<=hi or not nx.is_connected(g): continue
        if rng.random()<.5: g.remove_edge(*rng.choice(sorted(g.edges())))
        if not nx.has_eulerian_path(g) or not emin<=g.number_of_edges()<=emax: continue
        if sum(d>=3 for _,d in g.degree())<jmin or g.number_of_edges()-len(g)+1<jmin//2+1: continue
        if len(list(nx.articulation_points(g)))>1: continue
        cross=[(u,v) for u,v in g.edges if (u<n or u==2*n)!=(v<n or v==2*n)]
        if len(cross)<(4 if tier<2 else 6) or len({v for e in cross for v in e if n<=v<2*n})<3: continue
        if sum(n<=v<2*n for v in g)<n-1 or sum(u<n and v<n for u,v in g.edges)<2: continue
        p=normalize_positions({u:pos[u] for u in g})
        if any(x not in ('node count','branch count') for x in quality_issues(g,p,level)): continue
        m=quality_metrics(g,p); score=.4*m['symmetry']+.25*m['aspect']+.2*m['edge_ratio']+.15*min(1,m['spacing']/.4)
        rank=(int(sum(d>=3 for _,d in g.degree())>=16 and g.number_of_edges()-len(g)+1>=14 and g.number_of_edges()>=38),score) if level=="MASTER" else (0,score)
        if best is None or rank>best[0]: best=(rank,g,p,m,a,b)
        found+=1
        if found>= (12 if level=="MASTER" else 3): break
    if best is None: raise ValueError(f'{level}/{outer}/{inner}: no valid fusion')
    _,g,p,m,a,b=best
    return g,solution_route(g),p,m,a,b
