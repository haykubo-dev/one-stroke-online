import argparse,json,html
from pathlib import Path
from collections import Counter
from generator.quality.review import review_batch,unpack

def main():
    a=argparse.ArgumentParser(); a.add_argument('inputs',nargs='+',type=Path); a.add_argument('--trials',type=int,default=256); a.add_argument('--seed',type=int,default=42); a.add_argument('--output',type=Path,default=Path('review_preview.html')); args=a.parse_args()
    records=[r for f in args.inputs for r in json.loads(f.read_text(encoding='utf-8'))]; results=review_batch(records,args.seed,args.trials); cards=[]
    for r,v in zip(records,results):
        p,_=unpack(r); esc=lambda x:html.escape(str(x)); pos={n['id']:(150+125*n['x'],150-125*n['y']) for n in p['nodes']}; parts=[]
        for e in p['edges']:
            x,y=pos[e['from']]; u,w=pos[e['to']]; c='#8de0c2' if 'lockId' in e else '#ff80b6' if 'direction' in e else '#b08aff'; parts.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{w}" stroke="{c}" stroke-width="2"/>')
        for n in p['nodes']:
            x,y=pos[n['id']]; label=n.get('order',n.get('keyId',n.get('warpId',''))); parts.append(f'<circle cx="{x}" cy="{y}" r="4" fill="#eee3ff"/><text x="{x+6}" y="{y-6}" fill="white">{esc(label)}</text>')
        cards.append(f'<article><h2>#{v["index"]} {esc(p.get("domain",p["mode"]))} / {esc(p["difficulty"])}</h2><strong>{v["status"]}</strong><svg viewBox="0 0 300 300">{"".join(parts)}</svg><p>{esc(v["errors"]+v["warnings"])}</p><p>Duplicate of: {v["duplicate_of"]}</p><pre>{esc(json.dumps(v["metrics"],indent=2))}</pre></article>')
    counts=Counter(v['status'] for v in results); args.output.write_text('<!doctype html><meta charset="utf-8"><style>body{background:#100b21;color:#eee3ff;font:15px system-ui;margin:20px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:12px}article{border:1px solid #483568;border-radius:12px;padding:12px}svg{width:100%;max-height:240px}pre{white-space:pre-wrap}h2{font-size:15px}</style><h1>PHASE 7-6 / Review</h1><p>'+html.escape(str(dict(counts)))+'</p><main>'+''.join(cards)+'</main>',encoding='utf-8'); args.output.with_suffix('.analysis.json').write_text(json.dumps([dict(candidate=r,review=v) for r,v in zip(records,results)],indent=2,ensure_ascii=False),encoding='utf-8'); print(dict(counts))
if __name__=='__main__': main()
