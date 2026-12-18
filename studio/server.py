"""Local-only Puzzle Studio. Run from the project root."""
import sys, json, uuid, threading, os, re, logging, subprocess, tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
ROOT=Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT))
from generator.modes.generator import make_record, make_batch
from generator.modes.challenge import generate as challenge
from generator.modes.nexus import generate as nexus
from generator.quality.review import review_batch, unpack
from generator.integration.engine_verifier import verify_batch, registered
from generator.management.registry import plan, commit, LEVELS, DOMAINS
STORE=ROOT/'data/candidates/studio'
LOCK=threading.Lock()
app=FastAPI(title='Puzzle Studio',docs_url=None,redoc_url=None)
class Generate(BaseModel):
    mode: Literal['CLASSIC','CHALLENGE']='CLASSIC'
    domain: Literal['VECTOR','SEQUENCE','ACCESS','PORTAL','NEXUS']='VECTOR'
    difficulty: Literal['BEGINNER','NORMAL','HARD','EXPERT','MASTER']='BEGINNER'
    shape: Literal['AUTO','POLYGON','RADIAL','SYMMETRIC','TRIANGULAR','HONEYCOMB','COMPOSITE','GRID','LATTICE','ROSETTE','CRYSTAL','STAR','NESTED','CROWN','MANDALA','COMPASS','WEB','HYBRID','ORBIT']='AUTO'
    outer: Literal['AUTO','RADIAL','STAR','CRYSTAL','CROWN','ROSETTE','COMPASS']='AUTO'
    inner: Literal['AUTO','MANDALA','WEB','LATTICE','NESTED','HONEYCOMB']='AUTO'
    count:int=Field(3,ge=1,le=100)
    seed:int=Field(42,ge=0,le=2147483547)
    combo:list[Literal['VECTOR','SEQUENCE','ACCESS','PORTAL']]=Field(default_factory=lambda:['VECTOR','SEQUENCE'])
class Selection(BaseModel):
    batch:str
    index:int=Field(ge=0)
class Register(Selection):
    season:int=Field(1,ge=1,le=999)
    starCriteria:dict|None=None
    stage:int=Field(ge=1,le=100)
    reason:str=Field('',max_length=1000)
    apply:bool=False
@app.middleware('http')
async def local(request:Request,call_next):
    from starlette.responses import JSONResponse
    if request.headers.get('host') not in ('127.0.0.1:8765','localhost:8765','testserver') or (request.headers.get('origin') not in (None,'http://127.0.0.1:8765','http://localhost:8765')):
        return JSONResponse({'detail':'Local origin required'},status_code=403)
    if request.method=='POST' and not request.headers.get('content-type','').startswith('application/json'):
        return JSONResponse({'detail':'JSON required'},status_code=415)
    return await call_next(request)
def batch_name(batch):
    if re.fullmatch(r"[0-9a-f]{12}|[0-9a-f]{32}", batch): return batch
    raise HTTPException(400, "Invalid batch")
def load(batch):
    name=batch_name(batch)
    path=STORE/(name+'.json')
    if not path.is_file(): raise HTTPException(404,'Batch not found')
    return json.loads(path.read_text(encoding='utf-8'))
def metadata(batch):
    rows=load(batch)
    path=STORE/(batch+'.json')
    p=unpack(rows[0]['candidate'])[0]
    meta=STORE/(batch+'.meta')
    name=meta.read_text(encoding='utf-8') if meta.exists() else ''
    return dict(id=batch,name=name,mode=p['mode'],domain=p.get('domain',''),difficulty=p['difficulty'],count=len(rows),seed=rows[0]['candidate'].get('seed'),created=datetime.fromtimestamp(path.stat().st_mtime,timezone.utc).isoformat())
class BatchEdit(BaseModel):
    batch:str
    name:str=Field('',max_length=100)
@app.get('/api/library')
def library():
    result=[]
    for b in batches():
        try: result.append(metadata(b))
        except Exception:
            logging.exception("Batch metadata failed: %s", b)
            result.append(dict(id=b,name="情報取得失敗",mode="",domain="",difficulty="",count="?",seed=None,created=None))
    return result
@app.post('/api/rename')
def rename(a:BatchEdit):
    with LOCK:
        load(a.batch)
        b=batch_name(a.batch)
        path=STORE/(b+'.meta'); tmp=path.with_suffix('.tmp')
        tmp.write_text(a.name.strip(),encoding='utf-8'); os.replace(tmp,path)
    return {'ok':True}
@app.post('/api/archive')
def archive(a:BatchEdit):
    with LOCK:
        load(a.batch); b=batch_name(a.batch)
        dest=STORE/'archive'; dest.mkdir(exist_ok=True)
        for ext in ('.json','.meta'):
            if (STORE/(b+ext)).exists() and (dest/(b+ext)).exists(): raise HTTPException(409,'Archive already exists')
        for ext in ('.json','.meta'):
            path=STORE/(b+ext)
            if path.exists():
                if (dest/path.name).exists(): raise HTTPException(409,'Archive already exists')
                path.rename(dest/path.name)
    return {'ok':True}
class Decision(BaseModel):
    batch:str
    indices:list[int]=Field(min_length=1,max_length=100)
    status:Literal['PENDING','APPROVED','REJECTED']|None=None
    memo:str|None=Field(None,max_length=1000)

def eligible(row):
    r=row['review']
    return r.get('status') in ('VALIDATED','REVIEW') and not r.get('errors') and r.get('duplicate_of') is None

@app.post('/api/decision')
def decision(a:Decision):
    with LOCK:
        rows=load(a.batch)
        if a.status is None and a.memo is None: raise HTTPException(400,'No changes')
        if any(i<0 or i>=len(rows) for i in a.indices): raise HTTPException(400,'Invalid candidate index')
        if a.status=='APPROVED' and any(not eligible(rows[i]) for i in a.indices): raise HTTPException(400,'品質エラーのある候補は採用できません')
        for i in set(a.indices):
            d=rows[i].setdefault('decision',{})
            if a.status is not None: d['status']=a.status
            if a.memo is not None: d['memo']=a.memo
            d['updated']=datetime.now(timezone.utc).isoformat()
        path=STORE/(batch_name(a.batch)+'.json')
        tmp=path.with_suffix('.decision.tmp')
        try:
            tmp.write_text(json.dumps(rows,ensure_ascii=False,allow_nan=False),encoding='utf-8')
            os.replace(tmp,path)
        finally: tmp.unlink(missing_ok=True)
        return view(a.batch,rows)

def view(batch,rows):
    return {'batch':batch,'rows':[{'puzzle':unpack(r['candidate'])[0],'review':r['review'],'seed':r['candidate'].get('seed'),'shape':r['candidate'].get('shape','LEGACY'),'actual_seed':r['candidate'].get('actual_seed'),'outer_shape':r['candidate'].get('outer_shape'),'inner_shape':r['candidate'].get('inner_shape'),'decision':{'status':'PENDING','memo':'',**r.get('decision',{})},'eligible':eligible(r)} for r in rows]}
@app.get('/')
def home(): return FileResponse(ROOT/'studio/index.html')
@app.get('/app.js')
def js(): return FileResponse(ROOT/'studio/app.js',media_type='text/javascript')
@app.get('/style.css')
def css(): return FileResponse(ROOT/'studio/style.css',media_type='text/css')
@app.get('/api/batches')
def batches(): return [p.stem for p in sorted(STORE.glob('*.json'),key=lambda p:p.stat().st_mtime,reverse=True)]
@app.get('/api/batches/{batch}')
def batch_get(batch:str): return view(batch,load(batch))
@app.get('/api/dashboard')
def dashboard():
    try:
        rows=[r for r in registered(ROOT) if r['puzzle'].get('season',1)==1]
        return {'classic':sum(r['puzzle']['mode']=='CLASSIC' for r in rows),'challenge':sum(r['puzzle']['mode']=='CHALLENGE' for r in rows),'batches':len(batches())}
    except Exception as e: raise HTTPException(400,str(e))
@app.post('/api/generate')
def generate(a:Generate):
    try:
        records=make_batch(a.mode,a.domain,a.difficulty,a.seed,a.combo,a.shape,a.count,a.outer,a.inner)
        rows=[dict(candidate=r,review=v) for r,v in zip(records,review_batch(records))]
        name=uuid.uuid4().hex; STORE.mkdir(parents=True,exist_ok=True)
        with (STORE/(name+'.json')).open('x',encoding='utf-8') as f: json.dump(rows,f,allow_nan=False)
        return view(name,rows)
    except Exception as e: raise HTTPException(400,str(e))
@app.post('/api/verify')
def verify(a:Selection):
    try:
        p,w=unpack(load(a.batch)[a.index]['candidate']); p=dict(p); p.setdefault('id','studio_candidate'); p.setdefault('schemaVersion',1 if p['mode']=='CLASSIC' else 2)
        return verify_batch([dict(puzzle=p,witness=w)])[0]
    except Exception as e: raise HTTPException(400,str(e))
@app.post('/api/register')
def register(a:Register):
    try:
        with LOCK:
            rows=load(a.batch)
            if a.index>=len(rows) or rows[a.index].get("decision",{}).get("status")!="APPROVED": raise ValueError("APPROVE required")
            items=plan(rows,a.index,a.stage,ROOT,a.reason,a.season,a.starCriteria)
            if a.apply:
                commit(items)
                try:
                    from generator.management.catalog import publish
                    publish(ROOT)
                except BaseException:
                    for path,_ in items: path.unlink(missing_ok=True)
                    raise
        return {'status':'REGISTERED' if a.apply else 'DRY RUN','paths':[str(p.relative_to(ROOT)) for p,_ in items]}
    except Exception as e: raise HTTPException(400,str(e))

class BatchRegister(BaseModel):
    batch:str
    indices:list[int]
    season:int=Field(1,ge=1,le=999)
    reason:str=Field('',max_length=1000)
    apply:bool=False

@app.post('/api/register-many')
def register_many(a:BatchRegister):
    import shutil
    from generator.management.catalog import publish
    try:
        with LOCK, tempfile.TemporaryDirectory() as tmp:
            rows=load(a.batch); indices=sorted(set(a.indices))
            if not indices or len(indices)>100: raise ValueError('候補を選択してください')
            shadow=Path(tmp); all_items=[]
            for base in ('data/puzzles','public/puzzles','data/manifests','data/releases'):
                if (ROOT/base).exists(): shutil.copytree(ROOT/base,shadow/base)
            for i in indices:
                if not 0<=i<len(rows) or rows[i].get('decision',{}).get('status')!='APPROVED': raise ValueError('APPROVE required')
                p,_=unpack(rows[i]['candidate'])
                free=next((x for x in slots(shadow,a.season) if x['status']=='EMPTY' and x['mode']==p['mode'] and x['domain']==p.get('domain') and x['difficulty']==p['difficulty']),None)
                if free is None: raise ValueError('空きステージなし')
                items=plan(rows,i,free['stage'],shadow,a.reason,a.season,criteria(p)); commit(items)
                all_items.extend((ROOT/path.relative_to(shadow),obj) for path,obj in items)
            if a.apply:
                commit(all_items)
                try: publish(ROOT)
                except BaseException:
                    for path,_ in all_items:path.unlink(missing_ok=True)
                    raise
            return {'status':'REGISTERED' if a.apply else 'DRY RUN','puzzles':[obj for path,obj in all_items if path.is_relative_to(ROOT/'public/puzzles')]}
    except Exception as e: raise HTTPException(400,str(e))

from generator.management.season import slots, criteria
@app.get('/api/seasons/{season}')
def season_slots(season:int):
    try: return slots(ROOT,season)
    except ValueError as e: raise HTTPException(400,str(e))
@app.post('/api/star-criteria')
def star_defaults(a:Selection):
    return criteria(unpack(load(a.batch)[a.index]['candidate'])[0])

@app.get('/playtest.js')
def playtest_js(): return FileResponse(ROOT/'studio/playtest.js',media_type='text/javascript')
ENGINE_FILES={'puzzleEngine','puzzleRules','puzzleState','puzzleTypes'}
@app.get('/engine/{filename}')
def engine_js(filename:str):
    from fastapi.responses import Response
    if filename not in {n+'.js' for n in ENGINE_FILES}: raise HTTPException(404)
    compiler=ROOT/'node_modules/typescript/bin/tsc'
    with LOCK, tempfile.TemporaryDirectory() as tmp:
        cmd=['node',str(compiler),'--target','ES2022','--module','ESNext','--moduleResolution','Bundler','--strict','--skipLibCheck','--outDir',tmp,str(ROOT/'src/features/puzzle/puzzleEngine.ts')]
        # Run outside project so explicit-file compilation does not pick up tsconfig.
        result=subprocess.run(cmd,cwd=tmp,capture_output=True,text=True,timeout=120)
        if result.returncode: raise HTTPException(500,result.stdout+result.stderr)
        source=(Path(tmp)/filename).read_text(encoding='utf-8')
        source=re.sub(r"(from\s+['\"])(\./[A-Za-z]+)(['\"])",r"\1\2.js\3",source)
        return Response(source,media_type='text/javascript',headers={'Cache-Control':'no-store'})


class Maintenance(BaseModel):
    stageId:str
    sha256:str
    batch:str|None=None
    index:int=Field(0,ge=0)
    reason:str=''
    apply:bool=False
class RestoreBackup(BaseModel):
    backup:str
    apply:bool=False
@app.get('/api/maintenance')
def maintenance_list():
    from generator.management.registry import digest
    with LOCK:
        return [{'puzzle':r['puzzle'],'sha256':digest(r['puzzle'])} for r in registered(ROOT)]
@app.get('/api/maintenance-report/{season}')
def maintenance_report(season:int):
    if not 1<=season<=999: raise HTTPException(400,'Invalid season')
    path=ROOT/'data/reports'/f'quality_gate_season{season:02d}.json'
    with LOCK:
        if not path.exists(): return None
        try:
            report=json.loads(path.read_text(encoding='utf-8'))
            return report if report.get('fingerprint')==quality_fingerprint() else None
        except (ValueError,OSError): return None

@app.get('/api/maintenance-backups')
def maintenance_backups():
    with LOCK:
        result=[]
        for folder in (ROOT/'data/backups/maintenance').glob('*'):
            if not re.fullmatch('[0-9a-f]{32}',folder.name): continue
            try:
                p=json.loads((folder/'0.json').read_text(encoding='utf-8'))
                result.append({'id':folder.name,'stageId':p['stageId'],'time':(folder/'0.json').stat().st_mtime})
            except (OSError,ValueError,KeyError): continue
        return sorted(result,key=lambda x:x['time'],reverse=True)

@app.post('/api/maintenance')
def maintenance_mutate(a:Maintenance):
    from generator.management.maintenance import mutate
    try:
        with LOCK: return mutate(ROOT,a.stageId,a.sha256,load(a.batch) if a.batch else None,a.index,a.reason,a.apply)
    except Exception as e: raise HTTPException(400,str(e))
@app.post('/api/maintenance-restore')
def maintenance_restore(a:RestoreBackup):
    from generator.management.maintenance import restore
    try:
        with LOCK: return restore(ROOT,a.backup,a.apply)
    except Exception as e: raise HTTPException(400,str(e))

# Quality reports are bound to the entire audited dataset, not only one season.
def quality_fingerprint():
    import hashlib
    h=hashlib.sha256()
    for base in ('data/manifests','data/puzzles','public/puzzles','src/features/puzzle','generator'):
        for f in sorted((ROOT/base).rglob('*')):
            if not f.is_file() or any(x in ('.venv','__pycache__','node_modules') for x in f.relative_to(ROOT).parts): continue
            if f.suffix not in ('.json','.py','.ts','.cjs'): continue
            h.update(str(f.relative_to(ROOT)).encode()); h.update(hashlib.sha256(f.read_bytes()).digest())
    return h.hexdigest()

def quality_path(season):
    if not 1<=season<=999: raise HTTPException(400,'Invalid season')
    return ROOT/'data/reports'/f'quality_gate_season{season:02d}.json'

@app.get('/api/quality-gate/{season}')
def quality_status(season:int):
    from generator.management.season import slots
    path=quality_path(season)
    with LOCK:
        report=None
        try: report=json.loads(path.read_text(encoding='utf-8'))
        except (OSError,ValueError): pass
        fresh=isinstance(report,dict) and report.get('fingerprint')==quality_fingerprint()
        from generator.management.release import readiness, marker
        return dict(slots=slots(ROOT,season),report=report,fresh=fresh,ready=fresh and readiness(report,quality_fingerprint(),season),released=marker(ROOT,season).exists())

@app.post('/api/quality-gate/{season}')
def quality_run(season:int):
    from generator.quality.quality_gate import audit
    path=quality_path(season)
    with LOCK:
        before=quality_fingerprint(); report=audit(ROOT,season)
        if before!=quality_fingerprint(): raise HTTPException(409,'検査中にデータが変更されました。再検査してください。')
        report['fingerprint']=before
        path.parent.mkdir(parents=True,exist_ok=True)
        tmp=path.with_suffix('.tmp'); tmp.write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf-8'); os.replace(tmp,path)
        return report

@app.post('/api/release/{season}')
def release_season(season:int):
    from generator.management.release import finalize
    with LOCK:
        try:
            report=json.loads(quality_path(season).read_text(encoding='utf-8'))
            return finalize(ROOT,report,quality_fingerprint(),season)
        except Exception as e: raise HTTPException(400,str(e))

if __name__=='__main__':
    import uvicorn
    uvicorn.run(app,host='127.0.0.1',port=8765)

class ReorderRequest(BaseModel):
    ids:list[str]
    order:list[str]
    token:str|None=None
    hashes:dict[str,str]|None=None
    apply:bool=False
class ReorderRestore(RestoreBackup):
    token:str|None=None
@app.get('/api/reorder/{season}')
def reorder_list(season:int):
    from generator.management.maintenance import locate
    from generator.quality.review import review
    try:
        with LOCK:
            result=[]
            for row in registered(ROOT):
                p=row['puzzle']
                if p['mode']=='CLASSIC' and p.get('season')!=season: continue
                _,_,m=locate(ROOT,p['stageId'])
                v=review(dict(puzzle=p,witness=m['witness'])) if p['mode']!='CLASSIC' else review(dict(requested=p['difficulty'],nodes=p['nodes'],edges=p['edges'],solution=m['witness']))
                result.append(dict(puzzle=p,score=v['metrics'].get('score'),sha256=m['sha256']))
            return result
    except Exception as e: raise HTTPException(400,str(e))
@app.post('/api/reorder')
def reorder_apply(a:ReorderRequest):
    from generator.management.reorder import execute
    try:
        with LOCK:
            from generator.management.maintenance import locate
            from generator.management.storage import digest
            if a.hashes is not None and any(a.hashes.get(s)!=digest(locate(ROOT,s)[0]) for s in a.ids): raise ValueError("stage changed; reopen REORDER")
            return execute(ROOT,a.ids,a.order,a.token,a.apply)
    except Exception as e: raise HTTPException(400,str(e))
@app.get('/api/reorder-backups')
def reorder_backups():
    with LOCK:
        return [dict(id=p.parent.name,ids=json.loads(p.read_text(encoding='utf-8'))['ids']) for p in sorted((ROOT/'data/backups/reorder').glob('*/manifest.json'),key=lambda p:p.stat().st_mtime,reverse=True)]
@app.post('/api/reorder-restore')
def reorder_restore(a:ReorderRestore):
    from generator.management.reorder import restore
    try:
        with LOCK: return restore(ROOT,a.backup,a.token,a.apply)
    except Exception as e: raise HTTPException(400,str(e))

@app.get('/api/quality-v2-registered')
def quality_v2_registered():
    from generator.quality.studio_v2 import features
    try:
        return [dict(stageId=r['puzzle']['stageId'],**features(r['puzzle'],r['witness'])) for r in registered(ROOT)]
    except Exception as e: raise HTTPException(400,str(e))
