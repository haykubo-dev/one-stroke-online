import unittest
import networkx as nx
from generator.modes.mesh import mesh,FAMILIES,LIMITS
from generator.modes.generator import make_record
from generator.quality.review import review,unpack
from generator.integration.engine_verifier import verify_batch
class BeautyMeshTests(unittest.TestCase):
    def test_all_families(self):
        rows=[]
        for level,(lo,hi,emin,emax,jmin) in LIMITS.items():
            for family in FAMILIES:
                with self.subTest(level=level,family=family):
                    g,r,pos,m,f=mesh(level,83,family)
                    self.assertEqual(f,family)
                    self.assertTrue(lo<=len(g)<=hi)
                    self.assertTrue(emin<=len(g.edges)<=emax)
                    self.assertGreaterEqual(sum(d>=3 for _,d in g.degree()),jmin)
                    p=dict(mode='CLASSIC',difficulty=level,schemaVersion=1,id='trial',nodes=[dict(id=u,x=pos[u][0],y=pos[u][1]) for u in sorted(g)],edges=[{'from':u,'to':v} for u,v in g.edges()])
                    rows.append(dict(puzzle=p,witness=r))
        self.assertTrue(all(r['ok'] for r in verify_batch(rows)))
    def test_auto(self):
        rows=[]
        for level in LIMITS:
            for seed in range(3):
                r=make_record('CLASSIC','',level,seed,[],'AUTO'); v=review(r)
                self.assertFalse(v['errors']);self.assertEqual(v['metrics']['scoring_version'],'8-2.1')
                self.assertEqual('difficulty mismatch' in v['warnings'],v['metrics']['rated']!=level)
                p,w=unpack(r);p.update(schemaVersion=1,id='trial');rows.append(dict(puzzle=p,witness=w))
        self.assertTrue(all(r['ok'] for r in verify_batch(rows)))
