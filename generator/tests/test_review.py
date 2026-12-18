import unittest,copy
from generator.quality.review import review,review_batch,structure,same,geometry_same,random_play
from generator.modes.challenge import generate

class ReviewTests(unittest.TestCase):
    def setUp(self):
        self.r={'requested':'BEGINNER','nodes':[dict(id=i,x=x,y=y) for i,(x,y) in enumerate([(0,1),(-1,-1),(1,-1)])],'edges':[{'from':0,'to':1},{'from':1,'to':2},{'from':2,'to':0}],'solution':[0,1,2,0]}
    def test_cycle(self):
        self.assertEqual(review(self.r,trials=16)['status'],'VALIDATED')
    def test_bad_witness(self):
        self.r['solution']=[0,1,0]; self.assertEqual(review(self.r,trials=16)['status'],'REJECTED')
    def test_duplicate(self):
        q=copy.deepcopy(self.r)
        for n in q['nodes']: n['x'],n['y']=-n['y'],n['x']
        result=review_batch([self.r,q],trials=16)[1]; self.assertEqual(result['duplicate_of'],0); self.assertTrue(result['geometry_same'])
    def test_challenge(self):
        for d in ('VECTOR','SEQUENCE','ACCESS','PORTAL'):
            p,r=generate(d,'NORMAL',42); result=review(dict(puzzle=p,witness=r),trials=16); self.assertFalse(result['errors'],result); self.assertEqual(result['status'],'REVIEW' if result['warnings'] else 'VALIDATED'); self.assertEqual(result['metrics']['calibration'],'HEURISTIC')
    def test_invalid_pair(self):
        p,r=generate('PORTAL','NORMAL',42); next(n for n in p['nodes'] if 'warpId' in n).pop('warpId'); self.assertEqual(review(dict(puzzle=p,witness=r),trials=16)['status'],'REJECTED')
if __name__=='__main__': unittest.main()
