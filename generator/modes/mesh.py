"""Seeded planar face meshes, with bounded beauty selection."""
import math, random
import networkx as nx
from generator.core.graph import solution_route
from generator.core.layout_optimizer import normalize_positions
from generator.quality.geometry import quality_issues, quality_metrics
LIMITS={'NORMAL':(7,10,10,16,3),'HARD':(10,16,18,26,6),'EXPERT':(15,22,25,36,9),'MASTER':(20,28,32,50,12)}
FAMILIES=('ROSETTE','CRYSTAL','STAR','NESTED','CROWN','MANDALA','HONEYCOMB','COMPASS','WEB','GRID','LATTICE')

def template(level,family,rng):
    t=list(LIMITS).index(level); pos={}; faces=[]
    if family in ('ROSETTE','STAR','NESTED','CROWN','MANDALA','COMPASS','WEB'):
        n=rng.choice([(4,5),(5,6,7),(7,8,9),(10,11,12)][t]); rings=2
        for k in range(rings):
            for i in range(n):
                a=2*math.pi*i/n-math.pi/2; r=(k+1)/rings
                if k==rings-1 and family in ('STAR','CROWN','COMPASS'): r*=1 if i%2==0 else .82
                if family=='ROSETTE' and k==rings-1: r*=1 if i%2==0 else .94
                if family=='WEB' and k==0: r*=1.12
                if family=='MANDALA' and k==0: r*=.92
                if family=='CROWN' and k==rings-1: r*=1+.04*math.cos(a)
                if family=='COMPASS' and k==rings-1: r*=1+.06*math.cos(4*a)
                pos[k*n+i]=(r*math.cos(a),r*math.sin(a))
        pos[rings*n]=(0,0)
        for i in range(n): faces.append((rings*n,i,(i+1)%n))
        for k in range(rings-1):
            for i in range(n):
                a=k*n+i;b=k*n+(i+1)%n;c=b+n;d=a+n
                flip=(i+k)%2==0 if family in ('CROWN','COMPASS','MANDALA') else rng.random()<.5
                if family=='NESTED' and rng.random()<.25: faces.append((a,b,c,d))
                else: faces.extend([(a,b,c),(a,c,d)] if flip else [(a,b,d),(b,c,d)])
    else:
        w,h=rng.choice([[(3,3)],[(4,4),(3,5)],[(5,4),(4,5),(5,5)],[(5,5),(5,6),(6,5)]][t])
        for y in range(h):
            for x in range(w):
                a=x-(w-1)/2;b=y-(h-1)/2
                pos[y*w+x]=((a+b)*.70710678,(b-a)*.70710678) if family=='CRYSTAL' else (a+(.5*(y%2) if family in ('LATTICE','HONEYCOMB') else 0),b*(.8660254 if family in ('LATTICE','HONEYCOMB') else 1))
        for y in range(h-1):
            for x in range(w-1):
                a=y*w+x;b=a+1;d=a+w;c=d+1
                flip=y%2==0 if family in ('LATTICE','HONEYCOMB') else rng.random()<.5
                if family=='GRID' and rng.random()<.2: faces.append((a,b,c,d))
                else: faces.extend([(a,b,c),(a,c,d)] if flip else [(a,b,d),(b,c,d)])
    return pos,faces

def mesh(level,seed,shape='AUTO',attempts=4500):
    lo,hi,emin,emax,jmin=LIMITS[level]; rng=random.Random(seed)
    if shape not in ('AUTO',*FAMILIES): raise ValueError('unsupported mesh family')
    options=list(FAMILIES); rng.shuffle(options); best=None; found=0
    for k in range(attempts):
        family=options[(k//300)%len(options)] if shape=='AUTO' else shape
        pos,faces=template(level,family,rng); edges=set()
        for f in faces:
            if rng.random()<.5: edges.symmetric_difference_update(tuple(sorted((a,b))) for a,b in zip(f,f[1:]+f[:1]))
        g=nx.Graph();g.add_edges_from(sorted(edges))
        if not lo<=len(g)<=hi or not nx.is_connected(g):continue
        if rng.random()<.5:g.remove_edge(*rng.choice(sorted(g.edges())))
        j=sum(d>=3 for _,d in g.degree()); c=g.number_of_edges()-len(g)+1
        if not emin<=g.number_of_edges()<=emax or j<jmin or c<jmin//2+1 or not nx.has_eulerian_path(g) or len(list(nx.articulation_points(g)))>1:continue
        p=normalize_positions({u:pos[u] for u in g})
        if any(x not in ('node count','branch count') for x in quality_issues(g,p,level)):continue
        m=quality_metrics(g,p); score=.4*m['symmetry']+.25*m['aspect']+.2*m['edge_ratio']+.15*min(1,m['spacing']/.4)
        if best is None or score>best[0]:best=(score,g,p,m,family)
        found+=1
        if found>=5:break
    if best is None:raise ValueError(f'{level}/{shape}: no dense mesh for seed {seed}')
    _,g,p,m,family=best
    return g,solution_route(g),p,m,family
