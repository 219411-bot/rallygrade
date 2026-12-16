"""CPU inference backend. Return only the 13 joints used by the scorer."""
from pathlib import Path
import cv2
import mediapipe as mp
from mediapipe.tasks.python import vision, BaseOptions

HOME = Path(__file__).resolve().parent
MODEL = HOME / 'models' / 'pose_landmarker_lite.task'
JOINTS = (0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28)


class Detector:
    def __init__(self):
        model = MODEL
        self.detector = vision.PoseLandmarker.create_from_options(
            vision.PoseLandmarkerOptions(
                base_options=BaseOptions(model_asset_buffer=model.read_bytes()),
                num_poses=3, min_pose_detection_confidence=.30,
                min_pose_presence_confidence=.36))

    def detect(self, image):
        if max(image.shape[:2]) > 800:
            ratio = 800 / max(image.shape[:2])
            image = cv2.resize(image, None, fx=ratio, fy=ratio, interpolation=cv2.INTER_AREA)
        rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
        people = self.detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb))
        return [[[round(p[i].x, 5), round(p[i].y, 5), round(p[i].visibility or 0, 3)]
                 for i in JOINTS] for p in people.pose_landmarks]

    def scan(self, image, tiles):
        if not tiles:
            return self.detect(image)
        # Overlapping views keep a small far-side player visible to the detector.
        w = image.shape[1]
        tile = round(w*.54)
        result = []
        for x in [0, (w-tile)//2, w-tile]:
            for person in self.detect(image[:, x:x+tile]):
                for point in person:
                    point[0] = round((x + point[0]*tile)/w, 5)
                result.append(person)
        return result

    def close(self):
        self.detector.close()


def frames(path, rect, start, duration, detector, stop=lambda: False, tiles=False):
    """Decode forward. Bounding box is normalized to the whole frame."""
    cap = cv2.VideoCapture(str(path))
    try:
        if not cap.isOpened():
            raise ValueError('无法解码视频，请转为 H.264 MP4 再试。')
        fps, count = cap.get(cv2.CAP_PROP_FPS), int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        if not 1 <= fps <= 240 or count < 1:
            raise ValueError('无法读取帧率或时长。')
        first = int(start * fps)
        end = min(count, int((start + duration) * fps))
        if first:
            cap.set(cv2.CAP_PROP_POS_FRAMES, first)
        k = 0
        for idx in range(first, end):
            if stop() or not cap.grab():
                break
            if idx < first + round(k * fps / min(8, fps)):
                continue
            k += 1
            ok, frame = cap.retrieve()
            if not ok:
                continue
            h, w = frame.shape[:2]
            x, y, right, bottom = [round(v * d) for v, d in zip(rect, (w, h, w, h))]
            crop = frame[y:bottom, x:right]
            if min(crop.shape[:2]) < 40:
                raise ValueError('选区太小，请扩大范围。')
            yield {'t': round(idx/fps, 3), 'people': detector.scan(crop, tiles)}
    finally:
        cap.release()
