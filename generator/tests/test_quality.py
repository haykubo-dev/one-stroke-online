import unittest
import networkx as nx
from generator.quality.geometry import generate_quality, quality_issues, PRESETS
from generator.core.graph import validate_solution_route
from generator.core.layout_optimizer import normalize_positions

class QualityTests(unittest.TestCase):
    def test_all_levels(self):
        for level in PRESETS:
            for seed in range(42,52):
                with self.subTest(level=level,seed=seed):
                    g,r,p,m=generate_quality(level,seed)
                    self.assertTrue(validate_solution_route(g,r))
                    self.assertFalse(quality_issues(g,p,level))
    def test_reproducibility(self):
        a=generate_quality('HARD',42); b=generate_quality('HARD',42)
        self.assertEqual(set(a[0].edges()),set(b[0].edges())); self.assertEqual(a[1:],b[1:])
    def test_tail_rejected(self):
        g=nx.cycle_graph(4); g.add_edges_from([(0,4),(4,5),(5,6)])
        p=normalize_positions({0:(0,0),1:(1,0),2:(1,1),3:(0,1),4:(-1,0),5:(-2,0),6:(-3,0)})
        self.assertIn('long bridge chain',quality_issues(g,p,'NORMAL'))
    def test_invalid_level(self):
        with self.assertRaises(ValueError): generate_quality('NIGHTMARE',42)
