import unittest,tempfile,json
from pathlib import Path
from generator.tests.test_register import RegistrationTests
from generator.management.registry import plan,commit,digest
from generator.tools.migrate import migrate
from generator.integration.engine_verifier import registered
from generator.management.season import slots
class MigrationTests(unittest.TestCase):
 def test_migrate(self):
  with tempfile.TemporaryDirectory() as d:
   root=Path(d); t=RegistrationTests();t.setUp()
   try:
    items=plan(t.rows,0,2,root,season=2);p=items[0][1];m=items[2][1];rel=Path('season02/classic')/(p['id']+'.json');m['path']=rel.as_posix();commit([(root/'data/puzzles'/rel,p),(root/'public/puzzles'/rel,p),(root/'data/manifests/season02'/(p['id']+'.json'),m)])
    legacy=root/'public/puzzles/classic/classic_beginner_001.json';legacy.parent.mkdir(parents=True,exist_ok=True);legacy.write_text('{}')
    migrate(root);self.assertTrue(legacy.exists());migrate(root,True);self.assertFalse(legacy.exists());self.assertEqual(registered(root)[0]['puzzle']['stageId'],'s02_002');self.assertEqual(len(json.loads((root/'public/puzzles/catalog.json').read_text())),1);migrate(root,True);self.assertEqual(len(registered(root)),1)
   finally:t.tearDown()
 def test_fixed_slots(self):
  with tempfile.TemporaryDirectory() as d:
   from generator.management.season import storage_paths
   p=dict(mode='CHALLENGE',domain='VECTOR',difficulty='BEGINNER');self.assertEqual(storage_paths(Path(d),p,1,1),storage_paths(Path(d),p,1,2))
