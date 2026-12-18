import unittest
import networkx as nx
from generator.core.graph import generate_topology, validate_solution_route
from generator.core.layout import select_layout, layout_issues, generate_laid_out

class LayoutTests(unittest.TestCase):
    def test_polygon(self):
        g=nx.cycle_graph(4); result=select_layout(g,2)
        self.assertIsNotNone(result); self.assertFalse(layout_issues(g,result[1]))
    def test_overlap(self):
        g=nx.path_graph(3); self.assertTrue(layout_issues(g,{0:(0,0),1:(1,0),2:(.5,0)}))
    def test_generated(self):
        for level in ['BEGINNER','NORMAL','HARD']:
            g,r,p,_,_,_=generate_laid_out(level,42,20,12)
            self.assertTrue(validate_solution_route(g,r)); self.assertFalse(layout_issues(g,p))
    def test_reproducible(self):
        g,_=generate_topology('NORMAL',42)
        self.assertEqual(select_layout(g,4),select_layout(g,4))
