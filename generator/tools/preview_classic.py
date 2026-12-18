import argparse,json
from pathlib import Path
from generator.modes.classic import candidates,PRESETS
from generator.tools.preview_layout import render

def main():
    p=argparse.ArgumentParser(); p.add_argument('--level',choices=[*PRESETS,'ALL'],default='ALL'); p.add_argument('--seed',type=int,default=42); p.add_argument('--count',type=int,default=3); p.add_argument('--trials',type=int,default=256); p.add_argument('--output',type=Path,default=Path('classic_preview.html')); a=p.parse_args()
    if min(a.count,a.trials)<1: p.error('positive count/trials required')
    cards=[]; records=[]
    for level in PRESETS if a.level=='ALL' else [a.level]:
        for s,g,r,pos,m in candidates(level,a.seed,a.count,a.trials):
            cards.append(f'<article><h2>{level} / seed {s}</h2>{render(g,pos)}<p>{len(g)} nodes · {g.number_of_edges()} edges</p><h3>Rated: {m["rated"]} / {m["score"]}</h3><p>Random clear: {m["success"]:.1%} · Trap: {m["trap"]} · Block rank: {m["block_rank"]}</p></article>')
            records.append(dict(requested=level,seed=s,nodes=[dict(id=n,x=pos[n][0],y=pos[n][1]) for n in sorted(g)],edges=[{"from":u,"to":v} for u,v in g.edges()],solution=r,metrics=m)); print(level,s,m,flush=True)
    a.output.write_text('<!doctype html><meta charset="utf-8"><title>CLASSIC analysis</title><style>body{background:#100b21;color:#eee3ff;font:16px system-ui;margin:24px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:16px}article{background:#19122d;border:1px solid #483568;border-radius:12px;padding:16px}svg{width:100%;max-height:240px}line{stroke:#b08aff;stroke-width:2}circle{fill:#eee3ff}h2,h3{font-size:16px}</style><h1>PHASE 7-3 / CLASSIC analysis</h1><p>Provisional ratings; not published stages.</p><main>'+''.join(cards)+'</main>',encoding='utf-8')
    a.output.with_suffix('.analysis.json').write_text(json.dumps(records,indent=2),encoding='utf-8')
if __name__=='__main__': main()
