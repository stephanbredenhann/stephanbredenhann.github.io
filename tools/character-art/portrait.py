"""The portrait on the homepage: photo -> grid of characters (tone and depth).

    pip install mediapipe onnxruntime scipy pillow numpy
    python portrait.py photo.jpg face.bin

Needs two files next to it, all free to download:
    depth.onnx   huggingface.co/onnx-community/depth-anything-v2-base  (onnx/model.onnx)
    face.task    storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task

These are the steps that were run for the photo of December 2026, put together in one file afterwards and not run again since. The numbers were tuned by eye for that one; for a new photo start with
them and look. relight.py did the finishing. The photos themselves are not in this repository, because it is public.
"""
import sys
import mediapipe as mp
import numpy as np
import onnxruntime as ort
from mediapipe.tasks import python as tasks
from mediapipe.tasks.python import vision
from PIL import Image
from scipy import ndimage as N
from scipy.interpolate import RBFInterpolator
from scipy.spatial import Delaunay

photo, target = sys.argv[1:3]
im = Image.open(photo).convert('RGB')

# ---- where the face is: 478 points, each with a depth in real proportions
finder = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=tasks.BaseOptions(model_asset_path='face.task')))
found = finder.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.asarray(im)))
L = np.array([[p.x * im.width, p.y * im.height, p.z * im.width] for p in found.face_landmarks[0]])
cx, cy, tall = L[:, 0].mean(), L[:, 1].mean(), np.ptp(L[:, 1])
box = [int(max(0, cx - tall * 1.5)), int(max(0, cy - tall * 1.35)), int(min(im.width, cx + tall * 1.5)), int(min(im.height, cy + tall * 2))]
im, L = im.crop(box), L - [box[0], box[1], 0]
W, H = im.size

# ---- how near everything is, on the scale of the model
session = ort.InferenceSession('depth.onnx')
k = 896 / max(W, H)
size = [max(14, round(v * k / 14) * 14) for v in (W, H)]
a = (np.asarray(im.resize(size, 3), np.float32) / 255 - [.485, .456, .406]) / [.229, .224, .225]
d = session.run(None, {session.get_inputs()[0].name: a.transpose(2, 0, 1)[None].astype(np.float32)})[0].squeeze()
d = np.asarray(Image.fromarray(d).resize((W, H), 3))

# The person is whatever is nearer than this; look at a histogram of d for another photo. The depth map has a sharper
# outline than a model made for cutting people out.
near = d > 4.6
parts, _ = N.label(near)
m = N.binary_fill_holes(parts == np.argmax(np.bincount(parts.ravel())[1:]) + 1)

# ---- depth: the detail of the depth map, bent onto the proportions of the points
xi, yi = [np.clip(L[:, i].round().astype(int), 0, n - 1) for i, n in ((0, W), (1, H))]
D = N.gaussian_filter(d, 3)[yi, xi]
s = np.linalg.lstsq(np.c_[D, np.ones(len(D))], -L[:, 2], rcond=None)[0]
Z = (d * s[0] + s[1]).astype(float)
off = -L[:, 2] - N.gaussian_filter(Z, 3)[yi, xi]
gy, gx = np.mgrid[0:H:8, 0:W:8]
spots = np.c_[gx.ravel(), gy.ravel()]
bend = RBFInterpolator(L[:, :2] / 100, off, smoothing=2, kernel='thin_plate_spline', neighbors=80)(spots / 100).reshape(gx.shape)
inside = (Delaunay(L[:, :2]).find_simplex(spots) >= 0).reshape(gx.shape).astype(float)
bend = np.clip(bend, -60, 60) * np.clip(N.gaussian_filter(inside, 3.5) * 1.3, 0, 1)
Z += N.zoom(bend, (H / bend.shape[0], W / bend.shape[1]), order=1)[:H, :W]
# Round off the outline, so it does not look cut from cardboard, and let nothing from the background in.
e = np.clip(N.distance_transform_edt(np.pad(m, ((0, 1), (0, 0)), constant_values=True)[:H]) / 46, 0, 1)
Z -= 70 * (1 - np.sqrt(1 - (1 - e) ** 2))
nearest = N.distance_transform_edt(~m, return_indices=True)[1]
Z = N.gaussian_filter(Z[tuple(nearest)], 1.6)

# ---- tone: the light itself, plus three sizes of "lighter or darker than what is around it"
lum = np.clip(np.asarray(im, np.float32) / 255 @ [.45, .45, .10], 0, 1) ** .8
t = lum * .92 + (lum - N.gaussian_filter(lum, 60)) * .15 + (lum - N.gaussian_filter(lum, 14)) * .95 + (lum - N.gaussian_filter(lum, 6)) * .7
lo, hi = np.percentile(t[m], [2, 97.5])
t = np.clip((t - lo) / (hi - lo), 0, 1) ** .85
t = np.clip(t + .10 * np.sin((t - .5) * np.pi) * (1 - np.abs(2 * t - 1)), 0, 1)

# ---- the grid
dx, dy = 6.4, 9.6
cols, rows = int(W / dx), int(H / dy)
X, Y = np.meshgrid((np.arange(cols) + .5) * dx, (np.arange(rows) + .5) * dy)
pick = lambda v, blur: N.map_coordinates(N.gaussian_filter(v.astype(float), blur), [Y, X], order=1)
T, D, M = pick(t, 1.8), pick(Z, 2), pick(m, 1.2) > .5
far, close = D[M].min(), D[M].max()
head = np.array([cols, rows, round(dx * 100), round(dy * 100), round(close - far)], '<u2')
tone = np.where(M, 1 + np.round(T * 254), 0).astype(np.uint8)
deep = np.where(M, np.round((D - far) / (close - far) * 255), 0).astype(np.uint8)
open(target, 'wb').write(head.tobytes() + tone.tobytes() + deep.tobytes())
print(cols, rows, M.sum(), 'characters')
