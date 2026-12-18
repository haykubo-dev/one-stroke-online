import math
import networkx as nx
from collections import Counter
from generator.quality.geometry import PRESETS, quality_metrics

def score_metrics(p,g,pos,stats,ablation):
    """Heuristic, not a human difficulty calibration. Scores in [0,100]."""
    m=quality_metrics(g,pos); size=min(1,max(0,(g.number_of_edges()-3)/30))
    branch=stats['choice_rate']; fail=1-stats['success']; trap=stats['dead_end_remaining']
    # Geometry complexity is separate from illegibility (already rejected).
    angles=Counter(int((math.atan2(pos[v][1]-pos[u][1],pos[v][0]-pos[u][0])%math.pi)/math.pi*8)%8 for u,v in g.edges())
    visual=-sum((n/g.number_of_edges())*math.log2(n/g.number_of_edges()) for n in angles.values())/3 if g.number_of_edges()>3 else 0
    if all(d==2 for _,d in g.degree()): visual=0
    impact=min(1,sum(max(0,v) for v in ablation.values()))
    from generator.quality.players import profile
    bot=profile(p if "nodes" in p else dict(p,nodes=[{"id":v} for v in g],edges=[{"from":u,"to":v} for u,v in g.edges()])); rates=bot['bot_success']
    junctions=sum(d>=3 for _,d in g.degree()); cycles=g.number_of_edges()-len(g)+nx.number_connected_components(g)
    blocks=list(nx.biconnected_components(g)); core=max(map(len,blocks),default=0)/max(1,len(g))
    cuts=len(list(nx.articulation_points(g)))
    # Structural complexity alone cannot promote a puzzle to MASTER.
    structure=.45*min(1,junctions/18)+.35*min(1,cycles/22)+.20*min(1,len(g.edges)/50)
    decision=.35*(1-rates[1])+.35*(1-rates[2])+.20*(1-rates[3])+.10*(1-rates[4])
    score=100*(.40*structure+.30*decision+.12*bot['disconnect_choice_rate']+.10*bot['trap_delay']+.08*(1-bot['forced_rate']))
    if p['mode']=='CLASSIC':
        score=(score+18*structure*core)*(.55+.45*core)
        if junctions<=1 and len(g.edges)<=8:score=min(score,11.9)
        elif junctions<6 or cycles<4:score=min(score,24.9)
        elif junctions<10 or cycles<8 or core<.75:score=min(score,39.9)
        elif junctions<16 or cycles<14 or len(g.edges)<38 or core<.9 or cuts>1:score=min(score,54.9)
    else:
        # Constraint impact is measured separately; negative impact never earns points.
        score+=12*impact
        if junctions<6 or cycles<3:score=min(score,24.9)
        elif junctions<10 or cycles<6:score=min(score,39.9)
        elif junctions<14 or len(g.edges)<32 or impact<.05 or rates[3]>.75:score=min(score,54.9)
    score=max(0,min(100,score))
    beauty=100*(.25*m['aspect']+.20*m['edge_ratio']+.40*m['symmetry']+.15*min(1,m['spacing']/.4)) if p['mode']=='CLASSIC' else 100*(.30*m['aspect']+.25*m['edge_ratio']+.25*m['symmetry']+.20*min(1,m['spacing']/.4))
    return dict(score=round(score,2),rated=list(PRESETS)[sum(score>=x for x in (12,25,40,55))],beauty=round(beauty,2),choice_rate=branch,dead_end_remaining=trap,gimmick_impact=impact,visual_complexity=visual,scoring_version='8-2.1',calibration='HEURISTIC',core_ratio=round(core,4),**bot)

