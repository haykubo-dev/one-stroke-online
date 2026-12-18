import unittest
from generator.modes.challenge import generate,replay,DOMAINS,PRESETS
class ChallengeTests(unittest.TestCase):
    def test_all(self):
        for d in DOMAINS:
            for l in PRESETS:
                for s in (42,43,44):
                    with self.subTest(domain=d,level=l,seed=s):
                        p,r=generate(d,l,s); self.assertTrue(replay(p,r)); self.assertFalse(replay(p,r[:-1]))
    def test_reproducible(self):
        for d in DOMAINS: self.assertEqual(generate(d,'NORMAL',42),generate(d,'NORMAL',42))
    def test_portal_start(self):
        p,r=generate('PORTAL','BEGINNER',42); self.assertFalse(replay(p,[next(n['id'] for n in p['nodes'] if 'warpId' in n)]))
if __name__=='__main__': unittest.main()
