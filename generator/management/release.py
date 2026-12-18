"""Release readiness and immutable local release markers (not store publishing)."""
import json
from pathlib import Path
from datetime import datetime, timezone

def marker(root,season):
    from generator.management.season import season_dir
    return root/'data/releases'/(season_dir(season)+'.json')

def protect(root,p,season):
    # Fixed challenge is shared by every released season.
    if marker(root,season).exists() or (p['mode']=='CHALLENGE' and any((root/'data/releases').glob('*.json'))):
        raise ValueError('Released puzzle scope is immutable')

def readiness(report,fingerprint,season):
    from generator.management.season import slots
    expected={f's{season:02d}_{x["stage"]:03d}' if x['mode']=='CLASSIC' else f'{x["domain"].lower()}_{x["stage"]:03d}' for x in slots(Path('.'),season)}
    return bool(report and report.get('season')==season and report.get('fingerprint')==fingerprint and report.get('status')=='PASS' and report.get('errors')==0 and report.get('warnings')==0 and report.get('missing')==[] and sum(g['registered'] for g in report['groups'].values())==210 and expected.issubset({c['stageId'] for c in report['checks'] if c['replay']=='PASS'}))

def finalize(root,report,fingerprint,season):
    if not readiness(report,fingerprint,season): raise ValueError('Fresh PASS report with 210 verified puzzles and zero warnings required')
    path=marker(root,season); path.parent.mkdir(parents=True,exist_ok=True)
    with path.open('x',encoding='utf-8') as f:
        json.dump(dict(season=season,fingerprint=fingerprint,timestamp=datetime.now(timezone.utc).isoformat(),checks=report['checks']),f,indent=2)
    return {'status':'RELEASED','season':season}
