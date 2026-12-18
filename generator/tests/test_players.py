import unittest
from generator.quality.players import Board,profile
from generator.quality.review import review
from generator.modes.generator import make_record
from generator.integration.engine_verifier import verify_batch
from generator.quality.review import unpack

class PlayersTests(unittest.TestCase):
    def test_rules(self):
        p=dict(mode='CHALLENGE',nodes=[dict(id=0,keyId='A'),dict(id=1,warpId='W'),dict(id=2,warpId='W'),dict(id=3,order=1)],edges=[{'from':0,'to':1,'lockId':'A'},{'from':2,'to':3,'direction':'forward'}])
        b=Board(p);s=next(t for t in b.starts() if t[0]==0);s=b.moves(s)[0];self.assertEqual(s[0],2);self.assertTrue(b.won(b.moves(s)[0]))
        self.assertEqual(profile(p),profile(p))
    def test_master_not_automatic(self):
        for seed,expected in [(83,'EXPERT'),(2,'MASTER')]:
            r=make_record('CLASSIC','','MASTER',seed,[],'AUTO');v=review(r)
            self.assertEqual(v['metrics']['rated'],expected)
    def test_generated(self):
        rows=[]
        for mode,domain,level,combo in [('CLASSIC','','BEGINNER',[]),('CLASSIC','','MASTER',[]),('CHALLENGE','VECTOR','MASTER',[]),('CHALLENGE','NEXUS','MASTER',['VECTOR','ACCESS','SEQUENCE','PORTAL'])]:
            r=make_record(mode,domain,level,83,combo,'AUTO');v=review(r);self.assertFalse(v['errors']);self.assertEqual(len(v['metrics']['bot_success']),5)
            p,w=unpack(r);p.setdefault('id','trial');p.setdefault('schemaVersion',1);rows.append(dict(puzzle=p,witness=w));print(mode,domain,level,v['metrics']['rated'],v['metrics']['score'],v['metrics']['bot_success'])
        self.assertTrue(all(x['ok'] for x in verify_batch(rows)))
