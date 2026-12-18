import unittest,tempfile,json
from pathlib import Path
from generator.quality.quality_gate import audit
from generator.management.registry import digest
from generator.management.season import storage_paths,criteria
class GateTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup); self.root=Path(self.tmp.name); self.entries=[]
    def add(self,stage=1,season=1):
        p=dict(id=f'classic_beginner_{stage:03d}',stage=stage,stageId=f's{season:02d}_{stage:03d}',season=season,mode='CLASSIC',difficulty='BEGINNER',schemaVersion=1,nodes=[dict(id=i,x=x,y=y) for i,(x,y) in enumerate([(0,0),(1,0),(1,1),(0,1)])],edges=[dict(from_=i,to=(i+1)%4) for i in range(4)])
        for e in p['edges']: e['from']=e.pop('from_')
        p['rules']=dict(undoLimit=None,starCriteria=criteria(p)); rel,paths=storage_paths(self.root,p,stage,season)
        m=dict(id=p['id'],stage=stage,season=season,path=rel.as_posix(),sha256=digest(p),witness=[0,1,2,3,0]);
        for path,obj in zip(paths,[p,p,m]): path.parent.mkdir(parents=True,exist_ok=True); path.write_text(json.dumps(obj))
        self.entries.append({k:p[k] for k in ('id','stage','stageId','season','mode','difficulty')}); (self.root/'public/puzzles/catalog.json').write_text(json.dumps(self.entries)); return paths
    def run_gate(self): return audit(self.root,replay=lambda rows:[dict(ok=True) for _ in rows])
    def test_incomplete(self):
        self.add(); r=self.run_gate(); self.assertEqual(r['status'],'INCOMPLETE'); self.assertEqual(len(r['missing']),209)
    def test_duplicate_cross_season(self):
        self.add(); self.add(season=2); self.assertTrue(any(i['check']=='DUPLICATE' and i['level']=='ERROR' for i in self.run_gate()['issues']))
    def test_approved_difficulty_warning(self):
        from unittest.mock import patch
        paths=self.add(); m=json.loads(paths[2].read_text()); m.update(approvalReason='Play tested',review={'warnings':['difficulty mismatch'],'metrics':{'rated':'NORMAL'}}); paths[2].write_text(json.dumps(m))
        result={'errors':[],'warnings':['difficulty mismatch','VECTOR impact unclear'],'metrics':{'rated':'NORMAL'}}
        with patch('generator.quality.quality_gate.review',return_value=result):
            r=self.run_gate(); self.assertEqual(r['warnings'],1); self.assertTrue(any(i['level']=='INFO' for i in r['issues']))
            result['metrics']['rated']='HARD'; self.assertEqual(self.run_gate()['warnings'],2)
    def test_approved_impact_warning(self):
        from unittest.mock import patch
        paths=self.add(); m=json.loads(paths[2].read_text()); m.update(approvalReason='Play tested',review={'warnings':['VECTOR impact unclear'],'metrics':{'rated':'BEGINNER'}}); paths[2].write_text(json.dumps(m))
        result={'errors':[],'warnings':['VECTOR impact unclear','unknown warning'],'metrics':{'rated':'BEGINNER'}}
        with patch('generator.quality.quality_gate.review',return_value=result):
            self.assertEqual(self.run_gate()['warnings'],1)
            result['errors']=['witness failed']; self.assertEqual(self.run_gate()['status'],'ERROR')
    def test_missing(self):
        self.add()[1].unlink(); self.assertEqual(self.run_gate()['status'],'ERROR')
    def test_catalog(self):
        self.add(); (self.root/'public/puzzles/catalog.json').write_text('[]'); self.assertTrue(any(i['check']=='CATALOG' for i in self.run_gate()['issues']))
    def test_replay_failure(self):
        self.add(); self.assertEqual(audit(self.root,replay=lambda rows:[dict(ok=False)])['status'],'ERROR')
if __name__=='__main__': unittest.main()
