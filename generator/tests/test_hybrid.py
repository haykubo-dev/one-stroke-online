import unittest
import networkx as nx
from generator.modes.hybrid import hybrid
from generator.quality.geometry import quality_issues
from generator.modes.generator import make_record
from generator.quality.review import review,unpack
from generator.integration.engine_verifier import verify_batch

class HybridTests(unittest.TestCase):
    def test_geometry(self):
        for level in ('NORMAL','HARD','EXPERT','MASTER'):
            g,r,p,m,a,b=hybrid(level,83,'RADIAL','MANDALA')
            self.assertTrue(nx.has_eulerian_path(g))
            self.assertEqual(len(r),len(g.edges)+1)
            self.assertEqual((a,b),('RADIAL','MANDALA'))
            self.assertFalse(set(quality_issues(g,p,level))-{'node count','branch count'})
    def test_seed(self):
        a=hybrid('HARD',83,'STAR','WEB');b=hybrid('HARD',83,'STAR','WEB')
        self.assertEqual((list(a[0].edges),a[1:]),(list(b[0].edges),b[1:]))
    def test_invalid(self):
        with self.assertRaises(ValueError):hybrid('BEGINNER',83)
        with self.assertRaises(ValueError):hybrid('MASTER',83,'WEB','STAR')
    def test_replay(self):
        rows=[]
        for mode,domain,combo in [('CLASSIC','',[]),('CHALLENGE','VECTOR',[]),('CHALLENGE','NEXUS',['VECTOR','ACCESS','SEQUENCE','PORTAL'])]:
            r=make_record(mode,domain,'MASTER',83,combo,'HYBRID','CROWN','WEB');self.assertFalse(review(r)['errors']);p,w=unpack(r);p.setdefault('id','trial');p.setdefault('schemaVersion',1);rows.append(dict(puzzle=p,witness=w))
        result=verify_batch(rows);self.assertEqual(len(result),len(rows));self.assertTrue(all(x['ok'] for x in result))
