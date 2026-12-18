"""Read-only calibration for CLASSIC; no registration or legacy score changes."""
import argparse,json,math,itertools
from pathlib import Path
import networkx as nx
from shapely.geometry import Point,LineString
from generator.quality.lab_reference import bot

def evaluate(row, trials=100, seed=42):
    nodes=row['nodes']; pos={n['id']:(300+260*float(n['x']),300+260*float(n['y'])) for n in nodes}
    edges=[(e['from'],e['to']) if isinstance(e,dict) else tuple(e) for e in row['edges']]
    if any(not math.isfinite(x) for p in pos.values() for x in p) or len(pos)!=len(nodes) or len(pos)<2 or not edges: raise ValueError('invalid nodes/edges')
    if any(a==b or a not in pos or b not in pos for a,b in edges) or len({frozenset(e) for e in edges})!=len(edges): raise ValueError('invalid edge')
    g=nx.Graph();g.add_nodes_from(pos);g.add_edges_from(edges)
    if not nx.has_eulerian_path(g): raise ValueError('not Eulerian')
    odd=[v for v in g if g.degree(v)%2]; lines=[LineString([pos[a],pos[b]]) for a,b in edges]
    spacing=min(math.dist(pos[a],pos[b]) for a,b in itertools.combinations(pos,2))
    clearance=min((Point(pos[v]).distance(l) for (a,b),l in zip(edges,lines) for v in pos if v not in (a,b)),default=600)
    bad=0
    for i,(a,b) in enumerate(edges):
        for j in range(i+1,len(edges)):
            c,d=edges[j]; inter=lines[i].intersection(lines[j]); shared=set((a,b))&set((c,d))
            if not inter.is_empty and (not shared or inter.geom_type!='Point' or inter.distance(Point(pos[next(iter(shared))]))>1e-7): bad+=1
    bounds=all(17<=x<=583 for p in pos.values() for x in p)
    lengths=[l.length for l in lines]; xs,ys=zip(*pos.values()); w=max(xs)-min(xs);h=max(ys)-min(ys)
    witness=row.get('witness',row.get('solution',[])); replay=len(witness)==len(edges)+1 and {frozenset(e) for e in zip(witness,witness[1:])}=={frozenset(e) for e in edges}
    geometry=dict(spacing=round(spacing,2),clearance=round(clearance,2),invalid_intersections=bad,bounds=bounds,replay=replay)
    gate=spacing>=36 and clearance>=13 and bad==0 and bounds and replay
    return dict(name=row.get('name',row.get('shape','UNKNOWN')),nodes=len(g),edges=len(edges),cycles=len(edges)-len(g)+1,odd=len(odd),leaves=sum(d==1 for _,d in g.degree()),bridges=len(list(nx.bridges(g))),articulations=len(list(nx.articulation_points(g))),playability=geometry,gate=gate,beauty_features=dict(aspect=round(min(w,h)/max(w,h),3),edge_ratio=round(min(lengths)/max(lengths),3)),cognitive=bot(g,pos,seed,trials) if len(odd)==2 and spacing>0 else None,decision='REVIEW' if gate else 'FAIL',beauty_score=None,difficulty_score=None)

def main():
    p=argparse.ArgumentParser();p.add_argument('inputs',nargs='+');p.add_argument('--output',required=True);p.add_argument('--trials',type=int,default=100);a=p.parse_args()
    if a.trials<1:p.error('trials must be positive')
    out=[]
    for f in a.inputs:
        for row in json.loads(Path(f).read_text(encoding='utf-8')):out.append(dict(source=Path(f).name,**evaluate(row,a.trials)))
    Path(a.output).write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding='utf-8')
if __name__=='__main__':main()
