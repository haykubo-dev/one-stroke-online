import unittest
from generator.quality.quality_v2 import evaluate
class QualityTest(unittest.TestCase):
    def test_square(self):
        r=dict(nodes=[dict(id=i,x=x,y=y) for i,(x,y) in enumerate([(-.5,-.5),(.5,-.5),(.5,.5),(-.5,.5)])],edges=[[0,1],[1,2],[2,3],[3,0]],witness=[0,1,2,3,0])
        self.assertTrue(evaluate(r,1)['gate']);self.assertEqual(evaluate(r,1)['decision'],'REVIEW')
        r['witness']=[0,1,0,1,0];self.assertFalse(evaluate(r,1)['gate'])
    def test_crossing(self):
        r=dict(nodes=[dict(id=i,x=x,y=y) for i,(x,y) in enumerate([(-.5,-.5),(.5,.5),(-.5,.5),(.5,-.5)])],edges=[[0,1],[1,2],[2,3],[3,0]],witness=[0,1,2,3,0])
        self.assertFalse(evaluate(r,1)['gate'])
if __name__=='__main__':unittest.main()
