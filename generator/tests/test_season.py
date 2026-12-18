import unittest
from generator.tests.test_register import RegistrationTests
from generator.management.registry import plan,commit
from generator.management.season import slots,criteria,validate_criteria
from generator.integration.engine_verifier import registered
class SeasonTests(RegistrationTests):
    def test_seasons(self):
        self.assertEqual(len(slots(self.root,1)),210)
        a=plan(self.rows,0,2,self.root,season=1);commit(a)
        b=plan(self.rows,0,2,self.root,season=2);commit(b)
        self.assertEqual(a[1][0].name,b[1][0].name)
        self.assertNotEqual(a[1][1]['stageId'],b[1][1]['stageId'])
        self.assertEqual(len(registered(self.root)),2)
        self.assertEqual(sum(x['status']=='REGISTERED' for x in slots(self.root,2)),1)
        self.assertIn('starCriteria',b[1][1]['rules'])
    def test_invalid_stars(self):
        c=criteria(dict(mode='CLASSIC',difficulty='BEGINNER',edges=[1,2,3]));c['three']['maxTimeMs']=999999
        with self.assertRaises(ValueError): validate_criteria(c)
