import unittest
from generator.modes.generator import make_record
from generator.quality.review import review,review_batch
from generator.quality.studio_v2 import features
from studio.server import eligible
class StudioV2(unittest.TestCase):
    def test_master(self):
        r=make_record('CLASSIC','VECTOR','MASTER',43,[],'ROSETTE')
        v=review(r,trials=4)
        self.assertEqual(v['status'],'REVIEW');self.assertFalse(v['errors']);self.assertFalse(eligible({'review':v}));self.assertGreaterEqual(v['metrics']['v2_spacing'],36)
        self.assertEqual(review_batch([r,r],trials=4)[1]['status'],'REJECTED')
    def test_geometry(self):
        p=dict(mode='CLASSIC',nodes=[dict(id=i,x=x,y=y) for i,(x,y) in enumerate([(0,0),(.01,0),(.5,.5)])],edges=[{'from':0,'to':1},{'from':1,'to':2},{'from':2,'to':0}])
        self.assertEqual(features(p,[0,1,2,0])['v2_status'],'FAIL')
