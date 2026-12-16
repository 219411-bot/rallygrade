"""Loopback-only server, no remote inference. Python 3.12."""
import sys
import json
import tempfile
import threading
import webbrowser
import http.client
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, parse_qs

BASE = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE))
WEB = BASE / 'docs'
MIME = {'html':'text/html', 'css':'text/css', 'mjs':'text/javascript', 'svg':'image/svg+xml'}
lock = threading.Lock()
engine = None
READY = b'rallygrade-local-v3'


def options(url):
    query = parse_qs(urlsplit(url).query)
    rect = list(map(float, query['rect'][0].split(',')))
    start = float(query['start'][0])
    duration = float(query['duration'][0])
    if (len(rect)!=4 or not all(0<=x<=1 for x in rect) or
        rect[2]-rect[0]<.07 or rect[3]-rect[1]<.09 or not 0<=start<=86400
        or not 1<=duration<=1200):
        raise ValueError('请检查选区大小和时间范围。')
    return rect,start,duration,query.get('tiles',['0'])[0]=='1'


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def local(self):
        return self.headers.get('Host') == self.server.address

    def reply(self,data,kind='text/plain',status=200):
        self.send_response(status)
        self.send_header('Content-Type',kind+'; charset=utf-8')
        self.send_header('Content-Length',str(len(data)))
        self.send_header('X-Frame-Options','DENY')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Security-Policy',"default-src 'self'; media-src 'self' blob:; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if not self.local():
            return self.send_error(403)
        path=urlsplit(self.path).path
        if path=='/api/ready':
            return self.reply(READY)
        if path=='/':
            path='/index.html'
        if path not in ('/index.html','/style.css','/app.mjs','/score.mjs','/logo.svg','/browser.mjs','/analysis.mjs','/lab.mjs','/review.mjs'):
            return self.send_error(404)
        f=WEB/path[1:]
        # The static GitHub Pages build never makes a video upload request.
        self.reply(f.read_bytes().replace(b'data-local="0"',b'data-local="1"') if path=='/index.html' else f.read_bytes(), MIME[f.suffix[1:]])

    def do_POST(self):
        global engine
        if not self.local() or self.headers.get('Origin')!='http://'+self.server.address:
            return self.send_error(403)
        if self.path=='/api/quit':
            self.reply(b'ok')
            threading.Thread(target=self.server.shutdown,daemon=True).start()
            return
        if urlsplit(self.path).path!='/api/analyze':
            return self.send_error(404)
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=3*1024**3:
                raise ValueError('视频为空或超过 3 GB，请剪短后重试。')
            rect,start,duration,tiles=options(self.path)
        except (KeyError,ValueError):
            return self.reply('视频或选区参数不正确，请调整后重试。'.encode(),status=400)
        if not lock.acquire(False):
            return self.reply('还有一个分析正在进行，请稍后重试。'.encode(),status=409)
        def send(msg):
            self.wfile.write((json.dumps(msg,separators=(',',':'))+'\n').encode())
            self.wfile.flush()
        try:
            self.connection.settimeout(90)
            with tempfile.TemporaryDirectory(prefix='rallygrade-') as folder:
                path=Path(folder)/'clip.mp4'
                with path.open('xb') as out:
                    while size:
                        chunk=self.rfile.read(min(size,1024*1024))
                        if not chunk: return
                        size-=len(chunk)
                        out.write(chunk)
                self.send_response(200)
                self.send_header('Content-Type','application/x-ndjson')
                self.send_header('Cache-Control','no-store')
                self.end_headers()
                send({'stage':'loading'})
                try:
                    from pose import frames,ParallelDetector
                    if engine is None:
                        engine=ParallelDetector()
                    for record in frames(path,rect,start,duration,engine,tiles=tiles):
                        send(record)
                except (ConnectionError,TimeoutError):
                    return
                except ValueError as e:
                    return send({'error':str(e)})
                except Exception as e:
                    print('分析未完成',repr(e),flush=True)
                    return send({'error':'姿态引擎未能完成分析，请检查模型与运行环境或更换标准 MP4。'})
            send({'done':True})
        except (ConnectionError,TimeoutError):
            pass
        except OSError as e:
            print('文件处理失败',e,flush=True)
        finally:
            lock.release()


class Server(ThreadingHTTPServer):
    daemon_threads=False
    allow_reuse_address=False


def launch():
    def show(url):
        print('羽阶 • 本机服务已启动  '+url+'  使用时请保留此窗口。',flush=True)
        if '--no-browser' not in sys.argv:
            webbrowser.open(url)
    for port in range(8791,8801):
        host='127.0.0.1'
        address=f'{host}:{port}'
        try:
            server=Server((host,port),Handler)
        except OSError:
            client=http.client.HTTPConnection(host,port,timeout=1)
            try:
                client.request('GET','/api/ready')
                if client.getresponse().read(64)==READY:
                    show('http://'+address+'/')
                    return
            except Exception:
                pass
            finally:
                client.close()
            continue
        with server:
            server.address=address
            show('http://'+address+'/')
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
        if engine:
            engine.close()
        break
    else:
        raise OSError('8791–8800 端口均不可用')


if __name__=='__main__':
    launch()
