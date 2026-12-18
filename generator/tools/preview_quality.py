import argparse
from pathlib import Path
from html import escape
from generator.quality.geometry import PRESETS, generate_quality
from generator.tools.preview_layout import render

def main():
    p=argparse.ArgumentParser(); p.add_argument('--level',choices=[*PRESETS,'ALL'],default='ALL'); p.add_argument('--seed',type=int,default=42); p.add_argument('--count',type=int,default=3); p.add_argument('--output',type=Path,default=Path('quality_preview.html')); a=p.parse_args()
    if a.count<1: p.error('count must be positive')
    cards=[]; failures=0
    for level in PRESETS if a.level=='ALL' else [a.level]:
        for seed in range(a.seed,a.seed+a.count):
            try:
                g,r,pos,m=generate_quality(level,seed)
                detail=f'{len(g)} nodes · {g.number_of_edges()} edges · branches {m["branches"]} · spacing {m["spacing"]:.3f} · symmetry {m["symmetry"]:.2f}'
                cards.append(f'<article><h2>{level} / seed {seed}</h2>{render(g,pos)}<p>{detail}</p></article>'); print(level,seed,'PASS')
            except RuntimeError as e:
                failures+=1; cards.append(f'<article>{escape(str(e))}</article>'); print(e)
    a.output.write_text('<!doctype html><html><meta charset="utf-8"><title>Quality preview</title><style>body{background:#100b21;color:#eee3ff;font:16px system-ui;margin:24px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px}article{background:#19122d;border:1px solid #483568;border-radius:12px;padding:16px}h2{font-size:16px}svg{width:100%;max-height:280px}line{stroke:#b08aff;stroke-width:2}circle{fill:#eee3ff}p{font-size:13px}</style><h1>PHASE 7-2.1 / Quality preview</h1><main>'+''.join(cards)+'</main></html>',encoding='utf-8'); return int(bool(failures))
if __name__=='__main__': raise SystemExit(main())
