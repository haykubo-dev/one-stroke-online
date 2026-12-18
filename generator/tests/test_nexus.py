import unittest
from collections import Counter
from generator.modes.nexus import season, PLAN, COMBOS, generate
from generator.modes.challenge import replay
class NexusTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls): cls.records=season()
    def test_plan(self):
        self.assertEqual(Counter((r['puzzle']['difficulty'],len(r['combination'])) for r in self.records),Counter({(l,k):n for l,counts in PLAN.items() for k,n in zip((2,3,4),counts) if n}))
        self.assertEqual(set(tuple(r['combination']) for r in self.records),set(c for cs in COMBOS.values() for c in cs))
    def test_rules(self):
        for r in self.records:
            p=r['puzzle']; self.assertTrue(replay(p,r['witness'])); actual=set()
            for n in p['nodes']:
                attrs=set(n)&{'order','keyId','warpId'}; self.assertLessEqual(len(attrs),1); actual.update({'order':'SEQUENCE','keyId':'ACCESS','warpId':'PORTAL'}[a] for a in attrs)
            for e in p['edges']:
                attrs=set(e)&{'direction','lockId'}; self.assertLessEqual(len(attrs),1); actual.update({'direction':'VECTOR','lockId':'ACCESS'}[a] for a in attrs)
            self.assertEqual(actual,set(r['combination']))
    def test_reproducible(self):
        r=self.records[0]; self.assertEqual(generate(r['puzzle']['difficulty'],r['seed'],r['combination']),(r['puzzle'],r['witness']))
if __name__=='__main__': unittest.main()
