# MIT code. Offline checks only; no student or review data.
import runpy
import unittest
from pathlib import Path

mod=runpy.run_path(str(Path(__file__).resolve().parents[1]/'skills/uestc-course-advisor/scripts/advisor.py'))


class SkillTests(unittest.TestCase):
    def test_ranges(self):
        plans=mod['PLANS']
        self.assertEqual(len(plans),48)
        pos=23
        for p in plans:
            self.assertEqual(p['start'],pos)
            pos=p['end']+1
            self.assertEqual(set(map(int,p['terms'])),set(range(1,11 if p['id']==29 else 9)))
            for options in p['terms'].values():
                for _,a,b in options:
                    self.assertTrue(p['start']<=a<=b<=p['end'])
        self.assertEqual(pos,617)

    def test_tracks(self):
        self.assertGreaterEqual(len(mod['find']('通信工程')),3)
        self.assertEqual(mod['term'](2,2,'通信工程')['sections'][0][1],42)
        self.assertEqual(mod['term'](2,3,'通信工程')['sections'][0][1],44)
        self.assertIn('warning',mod['term'](2,3))
        self.assertEqual(mod['term'](19,3)['sections'][0][1:],[304,305])
        with self.assertRaises(ValueError):mod['term'](2,3,'临床医学')
        with self.assertRaises(ValueError):mod['advise']('英语',list(map(str,range(21))))
