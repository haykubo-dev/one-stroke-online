import unittest
import networkx as nx
from generator.modes.classic import evaluate,possible,candidates,PRESETS
from generator.core.graph import validate_solution_route
from generator.quality.geometry import quality_issues
class Tests(unittest.TestCase):
    def test_cycle(self):
        m=evaluate(nx.cycle_graph(4)); self.assertEqual(m['success'],1); self.assertEqual(m['rated'],'BEGINNER')
    def test_residual(self):
        g=nx.path_graph(4); self.assertTrue(possible(g,0)); self.assertFalse(possible(g,1)); g.remove_edge(1,2); self.assertFalse(possible(g,0))
    def test_reproducible(self):
        g=nx.path_graph(5); self.assertEqual(evaluate(g),evaluate(g))
    def test_candidates(self):
        for level in PRESETS:
            for _,g,r,p,m in candidates(level,42,3,32):
                self.assertTrue(validate_solution_route(g,r)); self.assertFalse(quality_issues(g,p,level)); self.assertTrue(0<=m['score']<=100)
if __name__=='__main__': unittest.main()
