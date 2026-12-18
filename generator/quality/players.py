"""Bounded deterministic heuristic players; no access to the stored witness."""
import random
from collections import defaultdict

class Board:
    def __init__(self,p):
        self.nodes={n['id']:n for n in p['nodes']}; self.edges=p['edges']; self.full=(1<<len(self.edges))-1
        self.adj=defaultdict(list); self.pairs=defaultdict(list)
        self.last=max((n.get('order',0) for n in self.nodes.values()),default=0)
        for v,n in self.nodes.items():
            if 'warpId' in n:self.pairs[n['warpId']].append(v)
        for i,e in enumerate(self.edges):
            a,b=e['from'],e['to']
            if e.get('direction')!='backward':self.adj[a].append((i,b))
            if e.get('direction')!='forward':self.adj[b].append((i,a))
    def arrive(self,v,mask,keys,order,warps):
        n=self.nodes[v]; k=n.get('keyId'); w=n.get('warpId')
        if k is not None:keys=keys|{k}
        if n.get('order')==order:order+=1
        if w is not None and w not in warps:
            v=next(x for x in self.pairs[w] if x!=v);warps=warps|{w}
        return v,mask,keys,order,warps
    def starts(self):
        return [self.arrive(v,0,frozenset(),1,frozenset()) for v,n in self.nodes.items() if 'warpId' not in n and n.get('order',1)==1]
    def moves(self,s):
        v,m,k,o,w=s
        return [self.arrive(b,m|(1<<i),k,o,w) for i,b in self.adj[v] if not m&(1<<i) and self.edges[i].get('lockId') in k|{None} and self.nodes[b].get('order',0)<=o]
    def won(self,s):return s[1]==self.full and s[3]>self.last
    def connected(self,s):
        v,m,k,o,w=s; adj=defaultdict(set); required=set()
        for i,e in enumerate(self.edges):
            if not m&(1<<i):
                a,b=e['from'],e['to'];adj[a].add(b);adj[b].add(a);required.update((a,b))
        for name,(a,b) in self.pairs.items():
            if name not in w:adj[a].add(b);adj[b].add(a)
        seen={v}; stack=[v]
        while stack:
            for b in adj[stack.pop()]-seen:seen.add(b);stack.append(b)
        return required<=seen
    def viable(self,s,depth):
        if self.won(s):return True
        if not self.connected(s):return False
        opts=self.moves(s)
        return bool(opts) and (depth==0 or any(self.viable(t,depth-1) for t in opts))

def profile(p,seed=42,trials=12,levels=range(5)):
    b=Board(p); rng=random.Random(seed); rates=[]; late=[]; traps=choices=0; forced=steps=0
    for level in levels:
        wins=0
        for _ in range(trials):
            opts=b.starts(); s=None; first_bad=None
            if level==4 and p['mode']=='CLASSIC':
                odd={v for v in b.nodes if len(b.adj[v])%2}; opts=[t for t in opts if not odd or t[0] in odd]
            while opts:
                if level==1: good=[t for t in opts if b.won(t) or b.moves(t)]
                elif level>=2:good=[t for t in opts if b.viable(t,level-2)]
                else:good=opts
                s=rng.choice(good or opts)
                if level==0:
                    steps+=1;forced+=len(opts)==1
                    if len(opts)>1:
                        choices+=1;traps+=sum(not b.connected(t) for t in opts)/len(opts)
                    if first_bad is None and not b.connected(s):first_bad=s[1].bit_count()
                if b.won(s):wins+=1;break
                opts=b.moves(s)
            if level==0 and s is not None and not b.won(s) and first_bad is not None:late.append((s[1].bit_count()-first_bad)/max(1,len(b.edges)))
        rates.append(round(wins/trials,4))
    return dict(bot_success=rates,forced_rate=round(forced/max(1,steps),4),disconnect_choice_rate=round(traps/max(1,choices),4),trap_delay=round(sum(late)/max(1,len(late)),4),bot_trials=trials)
