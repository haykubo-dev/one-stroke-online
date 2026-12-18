import unittest,tempfile,shutil
from pathlib import Path
from unittest.mock import patch
from generator.management.maintenance import mutate,restore,locate
from generator.management.registry import commit,digest
from generator.management.season import storage_paths,criteria
from generator.management.catalog import publish
class MaintenanceTest(unittest.TestCase):
    def test_roundtrip(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d); p=dict(id='classic_beginner_001',stageId='s01_001',stage=1,season=1,mode='CLASSIC',difficulty='BEGINNER',nodes=[dict(id=i,x=i,y=0) for i in range(3)],edges=[{"from":0,"to":1}])
            p['rules']={'starCriteria':criteria(p)}; rel,paths=storage_paths(root,p,1,1); m=dict(id=p['id'],stage=1,path=rel.as_posix(),sha256=digest(p),witness=[0,1]);commit(list(zip(paths,[p,p,m])));publish(root)
            mutate(root,p['stageId'],digest(p));self.assertTrue(all(x.exists() for x in paths))
            with patch('generator.management.maintenance.publish',side_effect=ValueError('failure')):
                with self.assertRaises(ValueError): mutate(root,p['stageId'],digest(p),apply=True)
            self.assertTrue(all(x.exists() for x in paths))
            r=mutate(root,p['stageId'],digest(p),apply=True);self.assertFalse(any(x.exists() for x in paths))
            with patch('generator.management.maintenance.verify_one'):
                restore(root,r['backup'],True)
                with self.assertRaises(ValueError): restore(root,r['backup'],True)
            self.assertEqual(locate(root,p['stageId'])[0],p)
            (root/'data/releases').mkdir();(root/'data/releases/test.json').write_text('{}')
            with self.assertRaises(ValueError): mutate(root,p['stageId'],digest(p),apply=True)
if __name__=='__main__':unittest.main()
