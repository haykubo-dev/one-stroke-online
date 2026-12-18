import unittest
import networkx as nx
from generator.core.graph import (generate_topology, solution_route,
                             validate_solution_route, TOPOLOGY_PRESETS,
                             generate_puzzle, generate_polygon_puzzle)

class TopologyTests(unittest.TestCase):
    def test_many_seeds(self):
        for level in TOPOLOGY_PRESETS:
            for seed in range(30):
                with self.subTest(level=level, seed=seed):
                    g, route = generate_topology(level, seed)
                    self.assertTrue(nx.is_connected(g))
                    self.assertTrue(nx.check_planarity(g)[0])
                    self.assertTrue(validate_solution_route(g, route))
                    self.assertIn(sum(d % 2 for _, d in g.degree()), (0, 2))
                    self.assertEqual(sorted(g), list(range(len(g))))
    def test_reproducibility(self):
        for level in TOPOLOGY_PRESETS:
            a, r = generate_topology(level, 42)
            b, s = generate_topology(level, 42)
            self.assertEqual(set(a.edges()), set(b.edges()))
            self.assertEqual(r, s)
    def test_open_closed(self):
        for level in list(TOPOLOGY_PRESETS)[1:]:
            for opened in (True, False):
                g, r = generate_topology(level, 7, opened)
                self.assertEqual(r[0] != r[-1], opened)
    def test_diversity(self):
        for level in list(TOPOLOGY_PRESETS)[1:]:
            distinct = []
            for seed in range(12):
                g, _ = generate_topology(level, seed)
                if not any(nx.is_isomorphic(g, h) for h in distinct):
                    distinct.append(g)
            self.assertGreaterEqual(len(distinct), 3)
    def test_invalid(self):
        g = nx.cycle_graph(3)
        self.assertFalse(validate_solution_route(g, [0,1,0,1]))
        for bad in (nx.Graph(), nx.path_graph(0), nx.star_graph(3), nx.DiGraph([(0,1)])):
            with self.assertRaises(ValueError):
                solution_route(bad)
        with self.assertRaises(ValueError):
            generate_topology('NIGHTMARE')
    def test_legacy(self):
        self.assertTrue(nx.is_eulerian(generate_puzzle(seed=42)))
        for level in ('NORMAL','HARD','EXPERT'):
            g, _ = generate_polygon_puzzle(level, 42)
            self.assertTrue(nx.is_eulerian(g))

if __name__ == '__main__':
    unittest.main()
