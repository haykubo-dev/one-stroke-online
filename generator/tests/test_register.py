import unittest,tempfile,json
from pathlib import Path
from generator.management.registry import plan,commit,slot
from generator.quality.review import review

class RegistrationTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); self.root=Path(self.tmp.name)
        c=dict(requested='BEGINNER',nodes=[dict(id=0,x=0,y=0),dict(id=1,x=1,y=0),dict(id=2,x=.5,y=.866)],edges=[dict(**{'from':a,'to':b}) for a,b in [(0,1),(1,2),(2,0)]],solution=[0,1,2,0]); r=review(c); r.update(index=0,duplicate_of=None); self.rows=[dict(candidate=c,review=r)]
    def tearDown(self): self.tmp.cleanup()
    def test_register(self):
        items=plan(self.rows,0,2,self.root); self.assertFalse(any(p.exists() for p,_ in items)); commit(items); self.assertEqual(len(list(self.root.rglob('*.json'))),3); self.assertNotIn('witness',json.loads(items[1][0].read_text())); self.assertIn('witness',json.loads(items[2][0].read_text()))
        with self.assertRaises(ValueError): plan(self.rows,0,2,self.root)
        with self.assertRaises(ValueError): plan(self.rows,0,3,self.root)
    def test_rejected(self):
        self.rows[0]['review']['status']='REJECTED'
        with self.assertRaises(ValueError): plan(self.rows,0,2,self.root)
    def test_manual(self):
        self.rows[0]['review']['status']='REVIEW'
        with self.assertRaises(ValueError): plan(self.rows,0,2,self.root)
        self.assertEqual(len(plan(self.rows,0,2,self.root,'checked')),3)
    def test_slot(self):
        with self.assertRaises(ValueError): plan(self.rows,0,11,self.root)
        self.assertEqual(slot(dict(mode='CHALLENGE',domain='NEXUS',difficulty='NORMAL'),1)[0],'challenge_nexus_001')
if __name__=='__main__': unittest.main()
