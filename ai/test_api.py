# MIT code | Student-directed AI queries only. No dataset replication.
import http.client
import json
import threading
import unittest
from api import Directory, Handler, ThreadingHTTPServer


class ApiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        db = {'meta':dict(version='test',teacherCount=20,courseCount=1,entryCount=20,noteCount=0,generated='test'),
              'courses':[], 'notes':[], 'teachers':[
                  dict(name='教师'+str(i),courses=['微积分Ⅱ'],entries=[dict(course='微积分Ⅱ',text='示例',tags=[])])
                  for i in range(20)]}
        cls.server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
        cls.server.directory=Directory({'db':db,'faculty':{'faculty':{}}})
        threading.Thread(target=cls.server.serve_forever,daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def query(self,names,status=200):
        conn=http.client.HTTPConnection(*self.server.server_address,timeout=5)
        self.addCleanup(conn.close)
        conn.request('POST','/api/v1/compare',json.dumps({'teachers':names,'course':'微积分2'}),{'Content-Type':'application/json'})
        reply=conn.getresponse()
        self.assertEqual(reply.status,status)
        self.assertIn('no-store',reply.getheader('Cache-Control'))
        result=json.loads(reply.read())
        self.assertIn('不得备份数据库',result['usage_policy']['notice'])
        return result.get('data')

    def test_limit(self):
        names=['教师'+str(i) for i in range(20)]
        self.assertEqual(self.query(names)['matched'],20)
        self.query(names+['教师20'],400)
        self.query([],400)

    def test_dedup_and_missing(self):
        data=self.query(['教师0','教师0','未收录'])
        self.assertEqual(data['matched'],1)
        self.assertEqual(data['not_found'],['未收录'])
        self.assertEqual(data['teachers'][0]['review_count'],1)
