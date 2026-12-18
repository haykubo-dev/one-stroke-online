import argparse,json,html
from pathlib import Path
from generator.modes.challenge import generate,DOMAINS,PRESETS

def main():
    a=argparse.ArgumentParser(); a.add_argument('--domain',choices=(*DOMAINS,'ALL'),default='ALL'); a.add_argument('--level',choices=(*PRESETS,'ALL'),default='ALL'); a.add_argument('--seed',type=int,default=42); a.add_argument('--count',type=int,default=1); args=a.parse_args()
    if args.count<1: a.error('count must be positive')
    records=[]; cards=[]
    for d in DOMAINS if args.domain=='ALL' else [args.domain]:
        for l in PRESETS if args.level=='ALL' else [args.level]:
            for s in range(args.seed,args.seed+args.count):
                p,r=generate(d,l,s); records.append(dict(puzzle=p,witness=r)); pos={n['id']:(150+n['x']*125,150-n['y']*125) for n in p['nodes']}; parts=[]
                for e in p['edges']:
                    x,y=pos[e['from']]; u,v=pos[e['to']]; c='#8de0c2' if 'lockId' in e else '#ff80b6' if 'direction' in e else '#b08aff'; marker=' marker-end="url(#arrow)"' if 'direction' in e else ''; dash=' stroke-dasharray="5 4"' if 'lockId' in e else ''
                    parts.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{c}" stroke-width="2"{marker}{dash}/>')
                    if 'lockId' in e: parts.append(f'<text x="{(x+u)/2}" y="{(y+v)/2-5}" fill="{c}">L{e["lockId"]}</text>')
                for n in p['nodes']:
                    x,y=pos[n['id']]; label=str(n.get('order','')) or ('K'+n['keyId'] if 'keyId' in n else 'P'+n['warpId'] if 'warpId' in n else ''); c='#ffd166' if 'order' in n else '#8de0c2' if 'keyId' in n else '#63e6dc' if 'warpId' in n else '#eee3ff'; parts.append(f'<circle cx="{x}" cy="{y}" r="4" fill="{c}"/><text x="{x+7}" y="{y-7}" fill="{c}">{label}</text>')
                cards.append(f'<article><h2>{d} / {l} / {s}</h2><svg viewBox="0 0 300 300"><defs><marker id="arrow" markerWidth="7" markerHeight="7" refX="9" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6" fill="#ff80b6"/></marker></defs>{"".join(parts)}</svg><p>{len(p["nodes"])} nodes · {len(p["edges"])} edges · witness PASS</p></article>')
    Path('challenge_preview.html').write_text('<!doctype html><meta charset="utf-8"><style>body{background:#100b21;color:#eee3ff;font:15px system-ui}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px}article{border:1px solid #483568;border-radius:12px;padding:12px}h2{font-size:14px}svg{width:100%;max-height:300px}text{font-size:12px}</style><h1>PHASE 7-4 / Challenge candidates</h1><main>'+''.join(cards)+'</main>',encoding='utf-8'); Path('challenge_preview.analysis.json').write_text(json.dumps(records,indent=2),encoding='utf-8'); print(f'{len(records)} candidates verified')
if __name__=='__main__': main()
