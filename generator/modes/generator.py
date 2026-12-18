"""Versioned, deterministic geometry families for Studio. No published writes."""
import math, random
from collections import Counter
import networkx as nx
from generator.quality.geometry import PRESETS, quality_issues, quality_metrics
from generator.core.graph import solution_route
from generator.core.layout_optimizer import normalize_positions
SHAPES=('POLYGON','RADIAL','SYMMETRIC','TRIANGULAR','HONEYCOMB','COMPOSITE')

def build(shape,level,rng):
    lo,hi,_,_=PRESETS[level]; tier=list(PRESETS).index(level)
    g=nx.Graph(); pos={}
    def cycle(points):
        ids=[]
        for x,y in points:
            xy=(round(x,7),round(y,7)); n=next((i for i,p in pos.items() if p==xy),None)
            if n is None: n=len(pos); pos[n]=xy; g.add_node(n)
            ids.append(n)
        g.add_edges_from(zip(ids,ids[1:]+ids[:1]))
    def ring(n,r=1,phase=0,c=(0,0)):
        return [(c[0]+r*math.cos(2*math.pi*i/n+phase),c[1]+r*math.sin(2*math.pi*i/n+phase)) for i in range(n)]
    if tier==0:
        if shape=='POLYGON':
            cycle(ring(rng.randint(3,7)))
            if rng.random()<.4:
                if len(g)<=3: g.remove_edge(*rng.choice(list(g.edges())))
                elif len(g)<=6:
                    x,y=pos[0]; pos[len(g)]=(x+math.dist(pos[0],pos[1])*.75,y); g.add_edge(0,len(g))
        elif shape in ('TRIANGULAR','COMPOSITE','SYMMETRIC'):
            a,b=rng.choice([(3,3),(3,4),(3,5),(4,4)]) if shape!='TRIANGULAR' else (3,3)
            for n,sign in ((a,-1),(b,1)):
                radius=1/(2*math.sin(math.pi/n))
                cycle(ring(n,radius,0 if sign==-1 else math.pi,(sign*radius,0)))
        else: return None
        if shape=='TRIANGULAR':
            pos={0:(0,0),1:(-1,-.9),2:(-1,.9),3:(1,-.9),4:(1,.9)}
            g=nx.Graph([(0,1),(1,2),(2,0),(0,3),(3,4),(4,0)])
    elif shape=='POLYGON':
        n=rng.randint(max(5,lo-3),min(hi,12)); cycle(ring(n))
        for start in range(0,n-2,3):
            if len(g)>=hi: break
            a,b=pos[start],pos[start+2]; mid=((a[0]+b[0])*.39,(a[1]+b[1])*.39)
            cycle([a,b,mid])
    elif shape=='SYMMETRIC' and tier==1:
        cycle([(-1,-1),(0,-1),(0,0),(-1,0)]); cycle([(0,0),(1,0),(1,1),(0,1)])
    elif shape in ('RADIAL','SYMMETRIC'):
        n=rng.randint(max(3,(lo+1)//2),min(hi//2,9)); outer=ring(n); inner=ring(n,.48,math.pi/n)
        cycle(outer); cycle(inner)
        if shape=='RADIAL':
            cycle([p for i in range(n) for p in (outer[i],inner[i])])
        else:
                # Annular zigzag, optionally remove symmetric outer segments via open trail below.
            cycle([p for i in range(n) for p in (outer[i],inner[i])])
            # Reflection-symmetric alignment, distinct from staggered radial geometry.
            for i in range(n):
                pos[n+i]=tuple(round(v,7) for v in ring(n,.52)[i])
    else:
        # Attach regular polygons at a single vertex; reject overlaps immediately.
        sizes={'TRIANGULAR':[3], 'HONEYCOMB':[6], 'COMPOSITE':[3,4,5,6]}[shape]
        cycle(ring(rng.choice(sizes)))
        target=rng.randint(lo,hi)
        for _ in range(65):
            n=rng.choice(sizes)
            if len(g)+n-1>hi or len(g)>=target: break
            anchor=rng.choice(list(g)); x,y=pos[anchor]; angle=rng.randrange(6)*math.pi/3 if shape=="HONEYCOMB" else rng.randrange(24)*math.pi/12
            radius=1/(2*math.sin(math.pi/n))
            # Match edge length of the initial polygon.
            radius*=math.dist(pos[0],pos[1]); center=(x-radius*math.cos(angle),y-radius*math.sin(angle))
            oldg=g.copy(); oldpos=pos.copy(); cycle(ring(n,radius,angle,center))
            if (len(g)!=len(oldg)+n-1 and shape!="HONEYCOMB") or len(g)==len(oldg) or layout_issues_fast(g,pos): g, pos=oldg,oldpos
    if tier and shape!='SYMMETRIC' and rng.random()<.25 and nx.is_eulerian(g): g.remove_edge(*rng.choice(sorted(g.edges())))
    if not nx.is_connected(g) or not nx.has_eulerian_path(g): return None
    pos=normalize_positions(pos)
    if [x for x in quality_issues(g,pos,level) if x != "branch count" or tier==0]: return None
    return g,solution_route(g),pos,quality_metrics(g,pos)

def layout_issues_fast(g,pos):
    from generator.core.layout import layout_issues
    return layout_issues(g,normalize_positions(pos))

def normal_pool(seed):
    """Sample small planar Euler graphs from a 3x3 lattice with diagonals.
    Geometry is validated before returning; no duplicate policy is relaxed.
    """
    rng=random.Random(seed)
    for _ in range(500):
        points=[(x,y) for x in range(3) for y in range(3)]
        chosen=sorted(rng.sample(points,rng.randint(5,8)))
        pos=normalize_positions(dict(enumerate(chosen)))
        possible=[(u,v) for u in pos for v in pos if u<v and math.dist(chosen[u],chosen[v])<=math.sqrt(2)+1e-9]
        rng.shuffle(possible)
        g=nx.Graph(); g.add_nodes_from(pos)
        g.add_edges_from(possible[:rng.randint(6,min(11,len(possible)))]) if len(possible)>=6 else None
        if not nx.is_connected(g) or not nx.has_eulerian_path(g): continue
        if not 1<=sum(d>=3 for _,d in g.degree())<=3: continue
        if quality_issues(g,pos,'NORMAL'): continue
        return g,solution_route(g),pos,quality_metrics(g,pos),'COMPOSITE'
    return None

def generate_shape(level,seed,shape='AUTO',attempts=160):
    if level not in PRESETS or shape not in ('AUTO',*SHAPES): raise ValueError('invalid shape/level')
    rng=random.Random(seed); options=['POLYGON','TRIANGULAR','COMPOSITE','SYMMETRIC'] if level=='BEGINNER' else list(SHAPES)
    if shape!='AUTO': options=[shape]
    if level=='BEGINNER' and shape not in ('AUTO','POLYGON','TRIANGULAR','COMPOSITE','SYMMETRIC'): raise ValueError('unsupported BEGINNER family')
    for i in range(attempts):
        family=options[i%len(options)] if shape!='AUTO' else rng.choice(options)
        item=build(family,level,rng)
        if item: return (*item,family)
    raise ValueError(f'{level}/{shape}: no valid geometry; change shape or seed')

from generator.modes.mesh import FAMILIES
from generator.quality.difficulty import score_metrics
from generator.quality.diversity import signature, similarity

def make_record(mode,domain,level,seed,combo,shape,outer="AUTO",inner="AUTO"):
    from generator.modes.challenge import generate as challenge
    from generator.modes.nexus import generate as nexus
    from generator.quality.review import review
    if mode=="CLASSIC" and level=="MASTER" and shape in ("ORBIT","ROSETTE","CRYSTAL"):
        from generator.modes.master_v2 import candidate
        return candidate(shape,seed)
    best=None
    # A small bounded pool, ranked by requested difficulty and beauty.
    for i in range(5 if mode=='CLASSIC' and level in ('NORMAL','HARD') else 3):
        actual=seed if i==0 else random.Random(seed+i*1000003).randrange(2147483548)
        chosen=[]
        def base(l,s):
            item=None
            if shape=='HYBRID':
                from generator.modes.hybrid import hybrid
                g,r,pos,m,a,b=hybrid(l,s,outer,inner); chosen[:]=['HYBRID',a,b]; return g,r,pos,m
            if l!='BEGINNER' and shape in ('AUTO',*FAMILIES):
                from generator.modes.mesh import mesh
                item=mesh(l,s,shape)
            elif shape in FAMILIES and shape not in SHAPES:
                raise ValueError('mesh families require CLASSIC NORMAL or higher')
            g,r,pos,m,f=item or generate_shape(l,s,shape); chosen[:]=[f]; return g,r,pos,m
        try:
            if mode=='CLASSIC':
                g,r,pos,m=base(level,actual)
                record=dict(requested=level,nodes=[dict(id=n,x=pos[n][0],y=pos[n][1]) for n in sorted(g)],edges=[{'from':u,'to':v} for u,v in g.edges()],solution=r,seed=seed)
            else:
                p,r=nexus(level,actual,combo,base=base) if domain=='NEXUS' else challenge(domain,level,actual,base=base)
                record=dict(puzzle=p,witness=r,seed=seed)
        except (ValueError,RuntimeError):
            continue
        record.update(shape=chosen[0],generation_version='8-1.4' if chosen[0] in FAMILIES else '7-10.3',actual_seed=actual)
        if chosen[0]=='HYBRID': record.update(outer_shape=chosen[1],inner_shape=chosen[2],generation_version='8-2.2')
        record["quality_version"]="8-3"
        v=review(record,trials=256); m=v['metrics']
        if v['errors']: continue
        target=list(PRESETS).index(level); rated=list(PRESETS).index(m['rated']); rank=(abs(target-rated),len(v['warnings']),-m['score'] if rated<target else m['score'] if rated>target else 0,-m['beauty'])
        if best is None or rank<best[0]: best=rank,record
        if rank[0]==0 and rank[1]==0: break
    if best is None: raise ValueError(f'{level}/{shape}: no valid reviewed candidate')
    return best[1]

def make_batch(mode,domain,level,seed,combo,shape,count,outer="AUTO",inner="AUTO"):
    if shape=="HYBRID":
        from generator.modes.hybrid import PAIRS
        pairs=[(a,b) for a,b in PAIRS if outer in ("AUTO",a) and inner in ("AUTO",b)]
        random.Random(seed).shuffle(pairs)
        if not pairs: raise ValueError("unsupported fusion pair")
        records=[]
        for i in range(count):
            for j in range(len(pairs)):
                a,b=pairs[(i+j)%len(pairs)]
                try: r=make_record(mode,domain,level,seed+i,combo,shape,a,b)
                except ValueError: continue
                records.append(r); break
            else: raise ValueError("no valid fusion candidate")
        return records
    """Round-robin least-used families, bounded fallback; keep rule-graph duplicates out when possible."""
    if mode!='CLASSIC' or level=='BEGINNER' or shape!='AUTO':
        return [make_record(mode,domain,level,s,combo,shape) for s in range(seed,seed+count)]
    from generator.quality.review import structure,same,unpack
    families=list(dict.fromkeys((*FAMILIES,*SHAPES, "HYBRID", *(("ORBIT",) if level=="MASTER" else ())))); random.Random(seed).shuffle(families)
    used={f:0 for f in families}; records=[]; graphs=[]
    for i in range(count):
        fallback=None
        for j,f in enumerate(sorted(families,key=lambda f:used[f])):
            try: r=make_record(mode,domain,level,(seed+i+j*1000003)%2147483548,combo,f)
            except ValueError: continue
            g=structure(unpack(r)[0]); fallback=fallback or (r,g,f)
            if not any(same(g,h) for h in graphs): break
        else:
            raise ValueError(f'{level}: insufficient distinct families/candidates ({len(records)}/{count})')
        records.append(r);graphs.append(g);used[f]+=1
    return records
