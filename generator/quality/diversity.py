from collections import Counter
import networkx as nx

def signature(p):
    g=nx.Graph(); g.add_nodes_from(n['id'] for n in p['nodes']);g.add_edges_from((e['from'],e['to']) for e in p['edges'])
    return len(g),g.number_of_edges(),Counter(dict(g.degree()).values()), sorted(len(c) for c in nx.cycle_basis(g))

def similarity(a,b):
    n,e,d,c=signature(a); N,E,D,C=signature(b)
    hist=sum((d&D).values())/max(n,N); cyc=sum((Counter(c)&Counter(C)).values())/max(1,len(c),len(C)) if c or C else 1
    return .25*min(n,N)/max(n,N)+.25*min(e,E)/max(e,E)+.30*hist+.20*cyc

