"""Provisional features, not calibrated human scores. Geometry uses actual stored coordinates."""
import math,itertools
import networkx as nx
from generator.core.layout_validator import point_to_segment_distance,segments_intersect
from generator.quality.lab_reference import bot

def features(p,w,shape='UNKNOWN',seed=42,trials=40):
    pos={n['id']:(300+260*n['x'],300+260*n['y']) for n in p['nodes']}
    g=nx.Graph();g.add_nodes_from(pos);g.add_edges_from((e['from'],e['to']) for e in p['edges'])
    edges=list(g.edges); spacing=min(math.dist(pos[a],pos[b]) for a,b in itertools.combinations(pos,2))
    clearance=min((point_to_segment_distance(pos[v],pos[a],pos[b]) for a,b in edges for v in pos if v not in (a,b)),default=600)
    bad=sum(segments_intersect(pos[a],pos[b],pos[c],pos[d]) for (a,b),(c,d) in itertools.combinations(edges,2) if len({a,b,c,d})==4)
    # Collinear overlapping incident edges also contain a nonincident vertex.
    bounds=all(17<=x<=583 for xy in pos.values() for x in xy)
    from generator.modes.challenge import replay
    gate=spacing>=36 and clearance>=13 and not bad and bounds and replay(p,w)
    lengths=[math.dist(pos[a],pos[b]) for a,b in edges]
    xs,ys=zip(*pos.values()); width=max(xs)-min(xs);height=max(ys)-min(ys)
    result=dict(v2_status='REVIEW' if gate else 'FAIL',v2_spacing=round(spacing,3),v2_clearance=round(clearance,3),v2_crossings=bad,v2_bounds=bounds,v2_shape=shape,v2_aspect=round(min(width,height)/max(width,height),3),v2_edge_ratio=round(min(lengths)/max(lengths),3),v2_difficulty='UNCALIBRATED',v2_beauty='UNCALIBRATED')
    if p['mode']=='CLASSIC':
        odd=[v for v in g if g.degree(v)%2]; cuts=len(list(nx.articulation_points(g))); bridges=len(list(nx.bridges(g)))
        result.update(v2_leaves=sum(d==1 for _,d in g.degree()),v2_odd=len(odd),v2_cuts=cuts,v2_bridges=bridges)
        if len(odd)==2 and spacing>0 and nx.is_connected(g):
            m=bot(g,pos,seed,trials);result.update(v2_bot_success=m['success'],v2_trap_depth=m['trap_depth'],v2_danger=m['danger'])
    return result
