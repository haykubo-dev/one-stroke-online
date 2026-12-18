import unittest,tempfile,json,copy
from pathlib import Path
from generator.management.registry import digest,commit
from generator.tools.migrate import migrate
from generator.integration.engine_verifier import registered
class LegacyMigrationTests(unittest.TestCase):
 def test_recover(self):
  with tempfile.TemporaryDirectory() as d:
   root=Path(d); p=dict(id='classic_beginner_002',mode='CLASSIC',difficulty='BEGINNER',schemaVersion=1,nodes=[dict(id=i,x=x,y=y) for i,(x,y) in enumerate([(0,1),(-1,0),(0,-1),(1,0)])],edges=[dict(from_=i,to=(i+1)%4) for i in range(4)],rules={'undoLimit':None})
   for e in p['edges']: e['from']=e.pop('from_')
   rel='classic/classic_beginner_002.json'; a=root/'data/puzzles'/rel; b=root/'public/puzzles'/rel; f=root/'data/manifests/season01/classic_beginner_002.json'; m=dict(id=p['id'],stage=2,season=1,path=rel,sha256=digest(p),witness=[0,1,2,3,0]); commit([(a,p),(f,m)])
   q=copy.deepcopy(p); q.update(id='classic_beginner_003',stage=3,season=1,stageId='s01_003'); q['rules']['starCriteria']=dict(three=dict(maxTimeMs=7000,maxUndos=0,allowHints=False),two=dict(maxTimeMs=14000,allowHints=False)); rel3='season01/classic/classic_beginner_003.json'; commit([(root/'data/puzzles'/rel3,q),(root/'public/puzzles'/rel3,q),(root/'data/manifests/season01/classic_beginner_003.json',dict(m,id=q['id'],stage=3,path=rel3,sha256=digest(q)))])
   migrate(root); self.assertFalse(b.exists()); self.assertTrue(a.exists()); migrate(root,True); rows=registered(root); self.assertEqual(len(rows),2); self.assertEqual(rows[0]['puzzle']['rules']['starCriteria']['three']['maxTimeMs'],4000); self.assertEqual(rows[1]['puzzle'],q); self.assertTrue(list((root/'data/backups').glob('*/data/puzzles/'+rel))); migrate(root,True); self.assertEqual(len(registered(root)),2)
 def test_mismatch(self):
  with tempfile.TemporaryDirectory() as d:
   root=Path(d); rel='classic/classic_beginner_002.json'; a=root/'data/puzzles'/rel; f=root/'data/manifests/season01/classic_beginner_002.json'; commit([(a,{}),(f,dict(path=rel,sha256='bad'))]); self.assertRaises(ValueError,migrate,root,True); self.assertTrue(a.exists())
