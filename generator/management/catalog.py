import json, os
from generator.management.storage import digest

def publish(root):
    from generator.integration.engine_verifier import registered
    rows=registered(root)
    entries=[{k:p[k] for k in ('id','mode','difficulty','stage','stageId','season','domain') if k in p} for p in (r['puzzle'] for r in rows)]
    path=root/'public/puzzles/catalog.json'; path.parent.mkdir(parents=True,exist_ok=True)
    tmp=path.with_suffix('.tmp'); tmp.write_text(json.dumps(entries,indent=2),encoding='utf-8'); os.replace(tmp,path)
