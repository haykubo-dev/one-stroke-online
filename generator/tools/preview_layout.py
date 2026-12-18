"""Generate a standalone HTML preview; never modify published puzzles."""
import argparse
from pathlib import Path
from html import escape
from generator.core.graph import TOPOLOGY_PRESETS
from generator.core.layout import generate_laid_out


def render(graph, pos):
    def xy(n):
        x,y=pos[n]; return 150+140*x,150-140*y
    lines=[]
    for a,b in graph.edges():
        x,y=xy(a); u,v=xy(b)
        lines.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}"/>')
    for n in graph:
        x,y=xy(n); lines.append(f'<circle cx="{x}" cy="{y}" r="4"/>')
    return '<svg viewBox="0 0 300 300">'+''.join(lines)+'</svg>'


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--level',choices=[*TOPOLOGY_PRESETS,'ALL'],default='NORMAL')
    p.add_argument('--seed',type=int,default=42)
    p.add_argument('--count',type=int,default=3)
    p.add_argument('--retries',type=int,default=20)
    p.add_argument('--attempts',type=int,default=24)
    p.add_argument('--output',type=Path,default=Path('layout_preview.html'))
    a=p.parse_args()
    if min(a.count,a.retries,a.attempts)<1: p.error('counts must be positive')
    cards=[]; failures=0
    for level in (TOPOLOGY_PRESETS if a.level=='ALL' else [a.level]):
        seed=a.seed
        for _ in range(a.count):
            try:
                g,route,pos,name,actual,score=generate_laid_out(level,seed,a.retries,a.attempts)
                seed=actual+1
                cards.append(f'<article><h2>{level} / seed {actual}</h2>{render(g,pos)}<p>{len(g)} nodes · {g.number_of_edges()} edges · {name} · spacing {score:.3f}</p></article>')
                print(level,actual,name,'PASS',flush=True)
            except RuntimeError as e:
                failures+=1; seed+=a.retries
                cards.append(f'<article><h2>{level}</h2><p>{escape(str(e))}</p></article>'); print(e,flush=True)
    a.output.write_text('<!doctype html><html><meta charset="utf-8"><title>Layout preview</title><style>body{background:#100b21;color:#eee3ff;font:16px system-ui;margin:24px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:16px}article{background:#19122d;border:1px solid #483568;border-radius:12px;padding:16px}h2{font-size:16px}svg{width:100%;max-height:300px}line{stroke:#b08aff;stroke-width:2;stroke-linecap:round}circle{fill:#eee3ff}p{font-size:13px}</style><h1>PHASE 7-2 / Layout preview</h1><main>'+''.join(cards)+'</main></html>',encoding='utf-8')
    print(a.output.resolve()); return int(bool(failures))

if __name__=='__main__': raise SystemExit(main())
