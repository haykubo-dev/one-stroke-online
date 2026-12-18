"""Compile and replay against the real game engine; no browser or public writes."""
import argparse,json,shutil,subprocess,tempfile
from pathlib import Path
from generator.quality.review import unpack
from generator.config import ROOT as SOURCE

def verify_batch(rows):
    with tempfile.TemporaryDirectory() as d:
        out=Path(d)
        local=SOURCE/'node_modules/typescript/bin/tsc'
        compiler=['node',str(local)] if local.is_file() else [shutil.which('tsc') or 'tsc']
        # Isolate module settings from the Vite application without changing its source.
        stage=out/'source'; build=out/'build'
        shutil.copytree(SOURCE/'src',stage/'src')
        shutil.copytree(SOURCE/'generator/integration',stage/'generator/integration')
        (stage/'package.json').write_text('{"type":"commonjs"}',encoding='utf-8')
        config=stage/'tsconfig.json'
        config.write_text(json.dumps({'compilerOptions':{'target':'ES2022','module':'NodeNext','strict':True,'skipLibCheck':True,'rootDir':'.','outDir':'../build','types':[]},'files':['generator/integration/replay.ts']}),encoding='utf-8')
        compiled=subprocess.run(compiler+['--project',str(config)],cwd=stage,capture_output=True,text=True,timeout=120)
        if compiled.returncode: raise ValueError('TypeScript compilation failed:\n'+compiled.stdout+'\n'+compiled.stderr)
        out=build
        (out/'package.json').write_text('{"type":"commonjs"}')
        shutil.copy(SOURCE/'generator/integration/runner.cjs',out/'runner.cjs')
        result=subprocess.run(['node',str(out/'runner.cjs')],input=json.dumps(rows,allow_nan=False),capture_output=True,text=True,check=True,timeout=120)
        results=json.loads(result.stdout)
        if len(results)!=len(rows): raise ValueError('verification result count mismatch')
        return results

def verify_one(p,w):
    result=verify_batch([dict(puzzle=p,witness=w)])[0]
    if result.get('ok') is not True: raise ValueError('TypeScript replay failed: '+str(result))
    return result

def registered(root):
    from generator.management.storage import digest,slot
    rows=[]
    for f in sorted((root/'data/manifests').rglob('*.json')):
        m=json.loads(f.read_text(encoding='utf-8')); pid=m['id']
        rel=Path(m['path']); base=root/'data/puzzles'; path=(base/rel).resolve()
        if not path.is_relative_to(base.resolve()): raise ValueError('invalid manifest path')
        p=json.loads(path.read_text(encoding='utf-8')); q=json.loads((root/'public/puzzles'/rel).read_text(encoding='utf-8'))
        if p!=q or digest(p)!=m['sha256'] or slot(p,m['stage'])[0]!=pid or p['id']!=pid: raise ValueError('manifest mismatch: '+str(f))
        rows.append(dict(puzzle=p,witness=m['witness']))
    return rows

def main():
    a=argparse.ArgumentParser(); a.add_argument('input',nargs='?',type=Path); a.add_argument('--registered',action='store_true'); a.add_argument('--root',type=Path,default=SOURCE); a.add_argument('--output',type=Path,default=Path('integration_report.json')); args=a.parse_args()
    try:
        if args.registered==bool(args.input): raise ValueError('choose input or --registered')
        if args.registered: rows=registered(args.root)
        else:
            rows=[]
            for i,r in enumerate(json.loads(args.input.read_text(encoding='utf-8'))):
                p,w=unpack(r.get('candidate',r)); p=dict(p); p.setdefault('id',f'candidate_{i}'); p.setdefault('schemaVersion',1 if p['mode']=='CLASSIC' else 2); rows.append(dict(puzzle=p,witness=w))
        if not rows: raise ValueError('no puzzles to verify')
        results=verify_batch(rows); report=[dict(id=r['puzzle']['id'],mode=r['puzzle']['mode'],domain=r['puzzle'].get('domain'),**v) for r,v in zip(rows,results)]
        args.output.write_text(json.dumps(report,indent=2),encoding='utf-8'); passed=sum(r['ok'] is True for r in report); print(f'{passed}/{len(report)} PASS'); return int(passed!=len(report))
    except (OSError,ValueError,KeyError,TypeError,subprocess.SubprocessError) as e:
        print('BLOCKED:',e,getattr(e,'stdout',''),getattr(e,'stderr','')); return 1
if __name__=='__main__': raise SystemExit(main())
