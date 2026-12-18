import unittest
import networkx as nx
from generator.modes.mesh import mesh, LIMITS
from generator.modes.generator import make_record
from generator.quality.review import review
from generator.quality.difficulty import score_metrics
from generator.core.layout_optimizer import normalize_positions

class MeshTests(unittest.TestCase):
    def test_mesh_families(self):
        for level,(lo,hi,emin,emax,bmin) in LIMITS.items():
            for family in ('GRID','LATTICE'):
                for seed in range(5):
                    g,r,pos,m,f=mesh(level,seed,family)
                    self.assertEqual(f,family)
                    self.assertTrue(nx.has_eulerian_path(g))
                    self.assertTrue(lo<=len(g)<=hi)
                    self.assertTrue(emin<=g.number_of_edges()<=emax)
                    self.assertGreaterEqual(sum(d>=3 for _,d in g.degree()),bmin)
                    self.assertEqual(len(r),g.number_of_edges()+1)
    def test_determinism(self):
        a=make_record('CLASSIC','','HARD',42,[],'AUTO')
        self.assertEqual(a,make_record('CLASSIC','','HARD',42,[],'AUTO'))
        self.assertFalse(review(a)['errors'])
    def test_simple_join_not_hard(self):
        g=nx.Graph([(0,1),(1,2),(2,0),(0,3),(3,4),(4,5),(5,6),(6,7),(7,0)])
        pos=normalize_positions({i:tuple(p) for i,p in nx.spring_layout(g,seed=1).items()})
        m=score_metrics({'mode':'CLASSIC'},g,pos,{'choice_rate':1,'success':0,'dead_end_remaining':1},{})
        self.assertIn(m['rated'],('BEGINNER','NORMAL'))
