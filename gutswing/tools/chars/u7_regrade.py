"""Update 7 (BONE GUY / FIRE GUY / KNUCKLE GUY) recolour, done in 2D because the sculpt+bake pipeline (pipe.py: scipy,
skimage, pymeshlab, xatlas, meshoptimizer) and the WebGL portrait renderer (shot.py: Chrome) were not available.
Reads the r/6 originals (never writes there) and writes r/7/assets:
  choir_c.webp            BONE GUY skin -> pale bone / ivory, dark mane -> dried sinew brown, red flesh kept (a little drier)
  portrait_choirmaw.webp  the same grade on the old portrait, colder back light
  portrait_tallow.webp    both hands painted on fire (animated in game by monsterfx.js), warm light thrown on the wax
  portrait_knucklewright.webp  grit and dust shaken off the fists
usage: python3 u7_regrade.py [preview_dir]"""
import sys, numpy as np
from PIL import Image, ImageFilter
SRC = '/home/claude/bigmoneyyt.github.io/gutswing/r/6/assets/'; OUT = '/home/claude/bigmoneyyt.github.io/gutswing/r/7/assets/'
PRE = sys.argv[1] if len(sys.argv) > 1 else None
f32 = lambda im: np.asarray(im.convert('RGB')).astype(np.float32) / 255
u8 = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('u1'))
def sstep(a, b, x): x = np.clip((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x)
RAMP = np.array([[0, (.035, .026, .020)], [.18, (.20, .14, .10)], [.42, (.48, .40, .30)], [.60, (.78, .71, .57)], [.80, (.93, .89, .78)], [1, (1, .98, .92)]], dtype=object)
def ivory(L):
    xs = np.array([r[0] for r in RAMP], float); cs = np.array([r[1] for r in RAMP], float)
    return np.stack([np.interp(L, xs, cs[:, k]) for k in range(3)], -1)
def bone(a, gain=1.22, lift=.05, flesh_keep=1.0):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]; L = .30 * r + .55 * g + .15 * b
    red = sstep(1.25, 1.9, (r + .02) / (g + .02)) * sstep(.05, .16, r)          # flesh, gums, blood: keep
    dark = sstep(.11, .05, L) * (1 - red)                                      # the black mane: dried sinew
    out = ivory(np.clip(L * gain + lift, 0, 1)) * (.92 + .16 * (L[..., None] - .4))
    sinew = np.stack([.13, .085, .06], -1) * (.6 + 4 * L[..., None])
    out = out * (1 - dark[..., None]) + sinew * dark[..., None]
    fl = a * np.array([.96, .86, .86]) * flesh_keep
    return out * (1 - red[..., None]) + fl * red[..., None], red
def save(im, name, **kw): im.save(OUT + name, **kw); PRE and im.save(PRE + '/' + name.replace('.webp', '.png'))

# ---------------------------------------------------------------- BONE GUY texture
c = f32(Image.open(SRC + 'choir_c.webp')); g, _ = bone(c); save(u8(g), 'choir_c.webp', quality=84, method=6)

# ---------------------------------------------------------------- BONE GUY portrait
p = f32(Image.open(SRC + 'portrait_choirmaw.webp')); H, W = p.shape[:2]; y, x = np.mgrid[0:H, 0:W]
body = sstep(0, .035, p[..., 0] - p[..., 1] + .025)                            # the back light is green, the creature is warm
g, red = bone(p, gain=1.45, lift=.05)
back = p * np.array([.82, .90, 1.08])                                         # colder, so ivory reads warm against it
o = g * body[..., None] + back * (1 - body[..., None])
v = np.clip(1.06 - .5 * np.hypot(x / W - .5, (y / H - .45) * 1.1) ** 1.8 * 2, .5, 1); o *= v[..., None]
save(u8(o), 'portrait_choirmaw.webp', quality=86, method=6)

# ---------------------------------------------------------------- shared flame painter
rng = np.random.RandomState(7)
def noise2(h, w, s, seed):
    r = np.random.RandomState(seed); a = sum(np.asarray(Image.fromarray((r.rand(h // k + 2, w // k + 2) * 255).astype('u1')).resize((w + 2 * k, h + 2 * k), Image.BICUBIC)).astype(np.float32)[k:k + h, k:k + w] / 255 * wt for k, wt in ((s, .55), (max(2, s // 2), .28), (max(2, s // 4), .17)))
    return a
def flames(img, spots, seed=1):
    """spots: (x, y, size_px) = the burning hands. A heat field of soft tongues warped by noise that grows with height,
    coloured on a continuous blackbody-ish ramp and screened on, plus warm light thrown on the wax nearby."""
    H, W = img.shape[:2]; y, x = np.mgrid[0:H, 0:W].astype(np.float32); heat = np.zeros((H, W), np.float32); glow = np.zeros((H, W), np.float32)
    nA = noise2(H, W, 30, seed); nB = noise2(H, W, 13, seed + 1); nC = noise2(H, W, 6, seed + 2)
    for cx, cy, s in spots:
        u0 = (x - cx) / s; v0 = (cy - y) / s                                     # v up, in hand sizes
        up = np.clip(v0, 0, None); wx = u0 + (nA - .5) * 1.5 * up ** 1.15 + (nB - .5) * .45 * up; wv = v0 + (nB - .5) * .5 * up
        for k, (ox, hgt, wid) in enumerate([(-.6, 2.1, .30), (-.25, 3.2, .36), (.12, 4.0, .38), (.48, 2.9, .33), (.8, 1.8, .26), (.05, 2.4, .5)]):
            lat = np.exp(-((wx - ox * (1 + .25 * up)) / (wid * np.clip(1.15 - wv / hgt, .05, 1.2))) ** 2)
            vert = sstep(-1.15, -.05, wv) * sstep(hgt, hgt * .35, wv)
            heat += lat * vert * (.95 - .55 * np.clip(wv / hgt, 0, 1))
        heat += np.exp(-(u0 ** 2 + (v0 + .25) ** 2) / .40) * .38                    # the burning hand itself
        d2 = (u0 / 3.2) ** 2 + ((v0 - .5) / 3.6) ** 2; glow += np.exp(-d2 * 2.0)
    h = np.clip(heat * (.75 + .5 * nC), 0, 1.6)
    xs = [0, .22, .45, .75, 1.05, 1.35, 1.6]; cs = np.array([[0, 0, 0], [.30, .04, .01], [.85, .22, .04], [1, .52, .12], [1, .80, .40], [1, .94, .72], [1, .98, .90]], np.float32)
    fire = np.stack([np.interp(h, xs, cs[:, c]) for c in range(3)], -1)
    halo = np.asarray(u8(np.clip(fire, 0, 1)).filter(ImageFilter.GaussianBlur(14))).astype(np.float32) / 255
    lit = img + img * np.clip(glow, 0, 1.2)[..., None] * np.array([1.0, .50, .15]) * .9 + np.clip(glow, 0, 1)[..., None] ** 2 * np.array([.16, .05, .008])
    return 1 - (1 - np.clip(lit, 0, 1)) * (1 - np.clip(fire + halo * .45, 0, 1))  # screen it on

# ---------------------------------------------------------------- FIRE GUY portrait: both hands burning
t = f32(Image.open(SRC + 'portrait_tallow.webp')); TH, TW = t.shape[:2]
o = flames(t, [(142 * TW / 512, 548 * TH / 640, 46 * TW / 512), (468 * TW / 512, 480 * TH / 640, 42 * TW / 512)], seed=3)
save(u8(o), 'portrait_tallow.webp', quality=86, method=6)

# ---------------------------------------------------------------- KNUCKLE GUY portrait: grit off the fists
k = f32(Image.open(SRC + 'portrait_knucklewright.webp')); KH, KW = k.shape[:2]; y, x = np.mgrid[0:KH, 0:KW].astype(np.float32); r2 = np.random.RandomState(5)
dust = np.zeros((KH, KW), np.float32); grit = np.zeros((KH, KW), np.float32)
for cx, cy, s in [(60, 380, 60), (365, 470, 70)]:
    cx, cy, s = cx * KW / 512, cy * KH / 640, s * KW / 512
    d = np.hypot((x - cx) / (s * 1.6), (y - cy - s * .9) / (s * 2.4)); dust += np.exp(-d * d * 2.2) * (.4 + .6 * noise2(KH, KW, 18, int(cx)))
    for _ in range(26):
        gx, gy, gr = cx + r2.normal(0, s * .55), cy + s * .3 + abs(r2.normal(0, s * 1.4)), r2.uniform(.8, 2.2) * KW / 512
        grit = np.maximum(grit, sstep(gr, gr * .4, np.hypot(x - gx, y - gy)))
o = k * (1 - .25 * np.clip(dust, 0, 1)[..., None]) + np.clip(dust, 0, 1)[..., None] * np.array([.26, .21, .16]) * .45
o = o * (1 - grit[..., None] * .85) + grit[..., None] * np.array([.10, .08, .06])
save(u8(o), 'portrait_knucklewright.webp', quality=86, method=6)
print('ok')
