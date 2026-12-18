import unittest
from generator.integration.engine_verifier import verify_batch
from generator.modes.challenge import generate
from generator.modes.nexus import season
class IntegrationTests(unittest.TestCase):
    def test_all(self):
        rows=[dict(puzzle=p,witness=w) for p,w in (generate(d,'NORMAL',42) for d in ('VECTOR','SEQUENCE','ACCESS','PORTAL'))]
        rows += [dict(puzzle=r['puzzle'],witness=r['witness']) for r in season()]
        bad=dict(rows[0],witness=[999]+rows[0]['witness'][1:]); rows.append(bad)
        results=verify_batch(rows)
        self.assertTrue(all(r['ok'] for r in results[:-1]),results)
        self.assertFalse(results[-1]['ok'])
if __name__=='__main__': unittest.main()
