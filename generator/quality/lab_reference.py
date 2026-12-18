import argparse,json,math,random,itertools
from pathlib import Path
import networkx as nx
import numpy as np
from shapely.geometry import LineString,Point

def key(a,b): return tuple(sorted((a,b)))
def quality(g,p):
    pts=list(p); edges=list(g.edges); lines=[LineString([p[a],p[b]]) for a,b in edges]
    spacing=min(math.dist(p[a],p[b]) for a,b in itertools.combinations(pts,2))
    clearance=min(Point(p[v]).distance(l) for (a,b),l in zip(edges,lines) for v in pts if v not in (a,b))
    crossings=sum(l.intersects(m) for i,((a,b),l) in enumerate(zip(edges,lines)) for (c,d),m in zip(edges[i+1:],lines[i+1:]) if len({a,b,c,d})==4)
    return dict(spacing=round(spacing,2),clearance=round(clearance,2),crossings=crossings,pass_geometry=spacing>=36 and clearance>=13 and crossings==0)

def bot(g,p,seed,trials=100):
    rng=random.Random(seed); wins=0; traps=[]; danger=branches=0
    odd=[v for v in g if g.degree(v)%2]
    for _ in range(trials):
        h=g.copy(); cur=rng.choice(odd); prev=None; failed=None; steps=0
        while h.degree(cur):
            opts=list(h[cur]); bridges={key(*e) for e in nx.bridges(h)} if len(opts)>1 else set()
            if len(opts)>1 and failed is None:
                branches+=1; danger+=any(key(cur,v) in bridges for v in opts)
            def score(v):
                a=np.array(p[v])-p[cur]; b=np.array(p[cur])-p[prev] if prev is not None else a
                return float(a@b/(np.linalg.norm(a)*np.linalg.norm(b)))+rng.uniform(-1,1)- (3 if h.degree(v)==1 and h.number_of_edges()>1 else 0)
            v=max(opts,key=score)
            if failed is None and len(opts)>1 and key(cur,v) in bridges: failed=steps
            h.remove_edge(cur,v);prev,cur=cur,v;steps+=1
        if not h.number_of_edges(): wins+=1
        elif failed is not None: traps.append(steps-failed-1)
    return dict(success=wins/trials,trap_depth=round(sum(traps)/max(1,len(traps)),2),danger=round(danger/max(1,branches),3),trials=trials)

def template(style):
    # Four rings, 12 sectors; planar annular faces with alternating diagonals.
    p={}; n=10
    for r,rad in enumerate([75,135,195,255]):
        for j in range(n):
            t=2*math.pi*j/n+(r%2)*math.pi/n*.45
            k=1 if style=='ORBIT' else (1+.07*math.cos(6*t) if style=='ROSETTE' else 1/max(abs(math.cos(t)),abs(math.sin(t)))*.86)
            p[r*n+j]=(300+rad*k*math.cos(t),300+rad*k*math.sin(t))
    faces=[]
    for r in range(3):
        for j in range(n):
            a=r*n+j;b=r*n+(j+1)%n;c=b+n;d=a+n
            faces.append([a,b,c,d])
    faces.append(list(range(n)))
    return p,faces

def generate(style,seed,attempts):
    rng=random.Random(seed);p,faces=template(style); best=[]
    fe=[{key(a,b) for a,b in zip(f,f[1:]+f[:1])} for f in faces]
    for i in range(attempts):
        # XOR boundaries of overlapping larger loops; even degrees by construction.
        es=set()
        for f in fe:
            if rng.random()<.52: es^=f
        g=nx.Graph();g.add_edges_from(sorted(es))
        if len(g)<26 or len(g)>40 or not nx.is_connected(g)  :continue
        inner=[(a,b) for a,b in g.edges if a<30 and b<30 and g.degree(a)>=4 and g.degree(b)>=4]
        if not inner:continue
        g.remove_edge(*rng.choice(inner))
        if list(nx.bridges(g)) or len(list(nx.articulation_points(g)))>2:continue
        if g.number_of_edges()-len(g)+1<9:continue
        # No triangle, no dangling endpoints. Cheap screening before BOT.
        if min(dict(g.degree()).values())<2 or sum(nx.triangles(g).values()):continue
        best.append(g)
        if len(best)>=40:break
    out=[]
    for g in best:
        pos={v:p[v] for v in g};q=quality(g,pos)
        if not q['pass_geometry']:continue
        m=bot(g,pos,seed,30);out.append((m['success']-.012*m['trap_depth'],g,pos,q))
    if not out:return None
    _,g,pos,q=min(out,key=lambda x:x[0]);return pack(style,g,pos,q,seed)

def pack(name,g,p,q,seed):
    odd=[v for v in g if g.degree(v)%2]; assert len(odd)==2 and nx.is_connected(g)
    route=list(nx.eulerian_path(g,source=odd[0]));assert len(route)==g.number_of_edges() and len({key(*e) for e in route})==len(route)
    ids={v:i for i,v in enumerate(sorted(g))};return dict(name=name,nodes=[dict(id=ids[v],x=(p[v][0]-300)/260,y=(p[v][1]-300)/260) for v in sorted(g)],edges=[[ids[a],ids[b]] for a,b in g.edges],witness=[ids[route[0][0]]]+[ids[b] for a,b in route],cycles=g.number_of_edges()-len(g)+1,quality=q,metrics=bot(g,p,seed+10000),odd=[ids[v] for v in odd])

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--seed',type=int,default=42);ap.add_argument('--attempts',type=int,default=30000);ap.add_argument('--output',default='samples.json');a=ap.parse_args();rows=[]
    for i,s in enumerate(['ORBIT','ROSETTE','CRYSTAL']):
        r=generate(s,a.seed+i,a.attempts)
        if r:rows.append(r)
        print(s, None if not r else (len(r['nodes']),len(r['edges']),r['quality'],r['metrics']),flush=True)
    Path(a.output).write_text(json.dumps(rows,indent=2));
if __name__=='__main__':main()
