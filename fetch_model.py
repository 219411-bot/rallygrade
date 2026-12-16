"""Fetch the public MediaPipe Lite model, verify SHA-256 before using it."""
from pathlib import Path
import hashlib
from urllib.request import urlopen

URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'
SHA = '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'
path = Path(__file__).resolve().parent / 'models' / 'pose_landmarker_lite.task'
if __name__ == '__main__':
    if path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == SHA:
        raise SystemExit(0)
    print('Downloading MediaPipe Pose Landmarker Lite ...',flush=True)
    with urlopen(URL,timeout=90) as resp:
        data=resp.read(8*1024**2)
    if hashlib.sha256(data).hexdigest()!=SHA:
        raise RuntimeError('Unexpected model checksum. Check the model URL and version.')
    path.parent.mkdir(exist_ok=True)
    path.write_bytes(data)
