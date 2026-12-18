import unittest
from generator.modes.generator import SHAPES,generate_shape,make_record,similarity
from generator.quality.geometry import PRESETS
from generator.quality.review import review,review_batch,unpack
from generator.modes.challenge import replay
from generator.integration.engine_verifier import verify_batch
class DiversityTests(unittest.TestCase):
    def test_families(self):
        for level in list(PRESETS)[1:]:
            for shape in SHAPES:
                with self.subTest(level=level,shape=shape):
                    g,r,p,m,f=generate_shape(level,42,shape)
                    self.assertEqual(f,shape); self.assertEqual(len(r),g.number_of_edges()+1)
    def test_beginner_guard(self):
        with self.assertRaises(ValueError): generate_shape('BEGINNER',42,'RADIAL')
    def test_modes(self):
        rows=[]
        for mode,domain,level,combo in [('CLASSIC','','BEGINNER',[]),('CLASSIC','','MASTER',[]),('CHALLENGE','VECTOR','HARD',[]),('CHALLENGE','SEQUENCE','NORMAL',[]),('CHALLENGE','ACCESS','NORMAL',[]),('CHALLENGE','PORTAL','BEGINNER',[]),('CHALLENGE','NEXUS','MASTER',['VECTOR','SEQUENCE','ACCESS','PORTAL'])]:
            with self.subTest(mode=mode,domain=domain):
                r=make_record(mode,domain,level,42,combo,'AUTO'); v=review(r); self.assertFalse(v['errors'],v); self.assertIn('beauty',v['metrics']); p,w=unpack(r); self.assertTrue(replay(p,w)); p=dict(p); p.setdefault('id','test'); p.setdefault('schemaVersion',1); rows.append(dict(puzzle=p,witness=w))
        self.assertTrue(all(v['ok'] for v in verify_batch(rows)))
    def test_determinism_duplicate(self):
        a=make_record('CLASSIC','','HARD',42,[],'TRIANGULAR'); b=make_record('CLASSIC','','HARD',42,[],'TRIANGULAR'); self.assertEqual(a,b); self.assertEqual(similarity(unpack(a)[0],unpack(b)[0]),1); self.assertEqual(review_batch([a,b])[1]['status'],'REJECTED')
if __name__=='__main__': unittest.main()
