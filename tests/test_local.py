import http.client
import threading
import unittest
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import serve

class LocalTest(unittest.TestCase):
    def test_parameters(self):
        self.assertEqual(serve.options('/?rect=0,0,1,1&start=0&duration=60&tiles=1'),
                         ([0.,0.,1.,1.],0.,60.,True))
        for rect in ['0,0,2,1','1,0,0,1','0,0,nan,1','0,0,.01,1']:
            with self.assertRaises(ValueError):
                serve.options('/?rect='+rect+'&start=0&duration=60')

    def test_server(self):
        server=serve.Server(('127.0.0.1',0),serve.Handler)
        server.address='127.0.0.1:'+str(server.server_port)
        t=threading.Thread(target=server.serve_forever,daemon=True)
        t.start()
        def request(route,method='GET'):
            c=http.client.HTTPConnection('127.0.0.1',server.server_port,timeout=5)
            c.request(method,route)
            r=c.getresponse()
            data=r.read()
            c.close()
            return r.status,data
        try:
            self.assertIn(b'data-local="1"',request('/')[1])
            self.assertIn(b'data-local="0"',(serve.WEB/'index.html').read_bytes())
            self.assertEqual(request('/api/quit','POST')[0],403)
            self.assertEqual(request('/../serve.py')[0],404)
            for name in ['app.mjs','score.mjs','logo.svg','style.css','browser.mjs','analysis.mjs','lab.mjs','review.mjs']:
                self.assertEqual(request('/'+name)[0],200)
        finally:
            server.shutdown()
            server.server_close()
            t.join()

if __name__=='__main__':
    unittest.main()
