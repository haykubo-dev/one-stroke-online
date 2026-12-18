import tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from generator.management.reorder import execute,restore
from generator.management.registry import commit,digest
from generator.management.season import storage_paths,criteria
from generator.management.catalog import publish
from generator.management.maintenance import locate
class ReorderTest(unittest.TestCase):
    def test_roundtrip(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d); ids=['s01_001','s01_002']; originals=[]
            for stage,n in [(1,3),(2,4)]:
                p=dict(id=f'classic_beginner_{stage:03d}',stageId=ids[stage-1],stage=stage,season=1,mode='CLASSIC',difficulty='BEGINNER',schemaVersion=1,nodes=[dict(id=i,x=i,y=0) for i in range(n)],edges=[{'from':i,'to':(i+1)%n} for i in range(n)])
                p['rules']={'undoLimit':None,'starCriteria':criteria(p)};rel,paths=storage_paths(root,p,stage,1);m=dict(id=p['id'],stage=stage,path=rel.as_posix(),sha256=digest(p),witness=list(range(n))+[0]);commit(list(zip(paths,[p,p,m])));originals.append(p)
            publish(root); order=ids[::-1]; preview=execute(root,ids,order)
            self.assertEqual(locate(root,ids[0])[0],originals[0])
            with self.assertRaises(ValueError):execute(root,ids,order,'wrong',True)
            with patch('generator.management.reorder.publish',side_effect=ValueError('failure')):
                with self.assertRaises(ValueError):execute(root,ids,order,preview['token'],True)
            self.assertEqual(locate(root,ids[0])[0],originals[0]);r=execute(root,ids,order,preview['token'],True)
            self.assertEqual(locate(root,ids[0])[0]['nodes'],originals[1]['nodes']);self.assertEqual(locate(root,ids[0])[0]['rules'],originals[1]['rules'])
            v=restore(root,r['backup']);restore(root,r['backup'],v['token'],True)
            self.assertEqual(locate(root,ids[0])[0],originals[0]);self.assertEqual(locate(root,ids[1])[0],originals[1])
            with self.assertRaises(ValueError):restore(root,r['backup'])
            (root/'data/releases').mkdir();(root/'data/releases/test.json').write_text('{}')
            with self.assertRaises(ValueError):execute(root,ids,order)
    def test_invalid(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError):execute(Path(d),['a','b'],['a','a'])
