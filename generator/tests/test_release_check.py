import unittest,tempfile
from pathlib import Path
from generator.management.release import readiness,finalize,protect
from generator.management.season import slots
from generator.tests.test_quality_gate import GateTests
from generator.management.registry import reject_duplicate
from generator.integration.engine_verifier import registered
class ReleaseTests(unittest.TestCase):
    def test_release(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d); checks=[dict(stageId=f's01_{x["stage"]:03d}' if x['mode']=='CLASSIC' else f'{x["domain"].lower()}_{x["stage"]:03d}',replay='PASS') for x in slots(root,1)]
            r=dict(season=1,fingerprint='a',status='PASS',errors=0,warnings=0,missing=[],groups={'all':{'registered':210}},checks=checks)
            self.assertFalse(readiness(r,'b',1));r['warnings']=1;self.assertFalse(readiness(r,'a',1));r['warnings']=0
            self.assertTrue(readiness(r,'a',1));finalize(root,r,'a',1)
            with self.assertRaises(ValueError):protect(root,{'mode':'CLASSIC'},1)
            with self.assertRaises(ValueError):protect(root,{'mode':'CHALLENGE'},2)
            protect(root,{'mode':'CLASSIC'},2)
    def test_duplicate(self):
        g=GateTests();g.setUp()
        try:
            g.add();p=registered(g.root)[0]['puzzle'];p=dict(p,season=2,stageId='s02_001')
            with self.assertRaises(ValueError):reject_duplicate(g.root,p)
        finally:g.doCleanups()
