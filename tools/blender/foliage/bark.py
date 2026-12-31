"""Bark that tiles both ways, 1 m round x 2 m up: <blender's python> bark.py <out dir> [oak,beech,spruce,birch]
A relief in metres on a grid twice as fine as the maps, everything else read off it. Written: bark_<name>_a.png (sRGB colour, no light in
it; alpha the occlusion), bark_<name>_n.png (rg the tangent normal, + along u and + along v; b the roughness; a the height, 0..1 of its own
range). The first row is v = 0, the trunk's lower end, as every map of the game's (sheet.py)."""
import sys, os, math, time, zlib, struct
import numpy as np
from concurrent.futures import ThreadPoolExecutor
W, H, SS = 1024, 2048, int(os.environ.get('FINE', 2))   # (FINE=1: a quick look)
w, h = W * SS, H * SS; PX = 1.0 / w   # metres a cell of the grid
F = np.float32
def each(fn):   # fn(rows) over bands of the grid, side by side
    B = [slice(a, min(h, a + 256)) for a in range(0, h, 256)]
    with ThreadPoolExecutor(8) as ex: P = list(ex.map(fn, B))
    return [np.concatenate(q) for q in zip(*P)] if isinstance(P[0], tuple) else np.concatenate(P)
if __name__ == '__main__': X, Y = np.meshgrid((np.arange(w, dtype=F) + 0.5) * PX, (np.arange(h, dtype=F) + 0.5) * PX)
sm = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
mix = lambda a, b, t: a + (b - a) * t
def noise(x, y, fx, fy, seed):
    """gradient noise, about -1..1: fx waves a metre, fy to the whole two metres up (both whole: it tiles)"""
    a = np.random.default_rng(seed).random((fy, fx)) * math.tau; gx, gy = np.cos(a).astype(F), np.sin(a).astype(F)
    def band(s):
        p, q = x[s] * fx, y[s] * (fy / 2); i, j = np.floor(p).astype(np.int32), np.floor(q).astype(np.int32); p, q = p - i, q - j; u, v = p * p * p * (p * (p * 6 - 15) + 10), q * q * q * (q * (q * 6 - 15) + 10)
        g = lambda di, dj: gx[(j + dj) % fy, (i + di) % fx] * (p - di) + gy[(j + dj) % fy, (i + di) % fx] * (q - dj)
        return (mix(mix(g(0, 0), g(1, 0), u), mix(g(0, 1), g(1, 1), u), v) * 1.5).astype(F)
    return each(band)
def fbm(x, y, fx, fy, n, seed, gain=0.5): return sum(noise(x, y, fx << k, fy << k, seed + k) * gain ** k for k in range(n))
def cells(x, y, nx, ny, seed, edge, jit=0.86):
    """a pattern of nx cells a metre round and ny to the two metres up, each longer than wide; edge(d, k) is the relief d metres in from a side (k 1: an upright one, 0: one
    that runs round the trunk), the lowest of all sides kept. -> relief, four random numbers a cell, the place in it (-.5...5)"""
    g = np.random.default_rng(seed); P = (g.random((ny, nx, 2)) * jit + (1 - jit) / 2).astype(F); Q = g.random((ny, nx, 4)).astype(F)
    def band(s):
        p, q = x[s] * nx, y[s] * (ny / 2); i, j = np.floor(p).astype(np.int32), np.floor(q).astype(np.int32); best = np.full(p.shape, 9e9, F); bx = by = None; bi, bj = i.copy(), j.copy(); bx, by = np.zeros(p.shape, F), np.zeros(p.shape, F)
        for dj in (-1, 0, 1):
            for di in (-1, 0, 1):
                a, b = i + di, j + dj; c = P[b % ny, a % nx]; rx, ry = a + c[..., 0] - p, b + c[..., 1] - q; d = rx * rx + ry * ry; m = d < best
                best = np.where(m, d, best); bx, by = np.where(m, rx, bx), np.where(m, ry, by); bi, bj = np.where(m, a, bi), np.where(m, b, bj)
        out = np.full(p.shape, 9e9, F)
        for dj in (-2, -1, 0, 1, 2):
            for di in (-2, -1, 0, 1, 2):
                if di == dj == 0: continue
                a, b = bi + di, bj + dj; c = P[b % ny, a % nx]; rx, ry = a + c[..., 0] - p, b + c[..., 1] - q; ex, ey = rx - bx, ry - by; l = np.sqrt(ex * ex + ey * ey) + 1e-9; ex, ey = ex / l, ey / l
                n = np.sqrt((ex * nx) ** 2 + (ey * ny / 2) ** 2); out = np.minimum(out, edge(((rx + bx) * ex + (ry + by) * ey) * 0.5 / n, np.abs(ex * nx) / n, s))
        r = Q[bj % ny, bi % nx]; return out.astype(F), r, bx.astype(F), by.astype(F)
    return each(band)
def blur(a, sx, sy):   # (round the edges: it tiles)
    f = np.fft.rfft2(a); ky, kx = np.fft.fftfreq(h)[:, None], np.fft.rfftfreq(w)[None]; return np.fft.irfft2(f * np.exp(-2 * math.pi ** 2 * ((kx * sx / PX) ** 2 + (ky * sy / PX) ** 2)), s=a.shape).astype(F)
def half(a): return a.reshape(H, SS, W, SS, -1).mean((1, 3))
def occlusion(z, reach=0.05, dirs=16):
    """the share of the open sky over each place of the relief (at the maps' own size)"""
    z = half(z)[..., 0]; px = PX * SS; steps = np.unique(np.round(np.geomspace(1, reach / px, 11)).astype(int))
    def one(k):
        a = k / dirs * math.tau; t = np.zeros(z.shape, F)
        for s in steps:
            dx, dy = round(math.cos(a) * s), round(math.sin(a) * s); t = np.maximum(t, (np.roll(z, (-dy, -dx), (0, 1)) - z) / (math.hypot(dx, dy) * px))
        return 1 - t * t / (1 + t * t)
    with ThreadPoolExecutor(8) as ex: return sum(ex.map(one, range(dirs))) / dirs

def slope(n): return (np.roll(n, -1, 1) - np.roll(n, 1, 1)) / (2 * PX), (np.roll(n, -1, 0) - np.roll(n, 1, 0)) / (2 * PX)
def lines(n, soft):
    """how far each place lies from the lines on which a noise is nought (they part and join again, as furrows do), metres; how upright the line runs, 0..1"""
    gx, gy = slope(n); g = np.sqrt(gx * gx + gy * gy); return np.abs(n) / (g + soft), np.abs(gx) / (g + 1e-6)
def oak():
    # ridges that part and join again, deep furrows of any width between them, cracked across, flaking in layers down their sides
    x = X + fbm(X, Y, 2, 3, 2, 1) * 0.03 + fbm(X, Y, 9, 7, 3, 5, 0.6) * 0.0095 + fbm(X, Y, 50, 34, 3, 9, 0.6) * 0.003; y = Y + fbm(X, Y, 3, 4, 2, 11) * 0.05 + fbm(X, Y, 12, 18, 3, 15, 0.6) * 0.013
    wide = 0.0125 * np.exp(0.95 * fbm(X, Y, 6, 5, 3, 21, 0.6))
    d, r, rx, ry = cells(x, y, 20, 7, 4, lambda e, k, s: e / (wide[s] * mix(0.4, 1.0, sm(k, 0.2, 0.8))) + (1 - sm(k, 0.15, 0.7)) * 0.42, 1.0)
    n = noise(x, y, 12, 3, 101) + 0.3 * noise(x, y, 24, 7, 102); e, up = lines(n, 6.0); d = np.minimum(d, e / (wide * 0.6) + 0.3)   # (a shallower split down some of them)
    d = d + 0.16 * fbm(X, Y, 60, 34, 3, 25, 0.65); t = np.clip(d, 0, 1); z = 1 - (1 - t) ** 1.9; crest = sm(d, 0.7, 1.5); z = (0.8 * z + 0.2 * np.minimum(np.maximum(d, 0) / 1.9, 1)) * (1 + 0.16 * (r[..., 0] - 0.5)) + 0.1 * (1 - t) * (0.5 + fbm(X, Y, 24, 12, 3, 27))
    # plates of bark lying over each other: each its own height, their edges broken
    fx_, fy_ = X + fbm(X, Y, 34, 30, 3, 31, 0.6) * 0.0062, Y + fbm(X, Y, 26, 34, 3, 35, 0.6) * 0.0085
    c, q, qx, qy = cells(fx_, fy_, 44, 46, 32, lambda e, k, s: np.clip(e / 0.0045, 0, 1), 1.0); z = z + ((q[..., 0] - 0.5) * 0.2 + qy * (q[..., 1] - 0.4) * 0.16) * mix(0.35, 1, sm(z, 0.1, 0.7)) * mix(0.25, 1.0, c)
    c2, q2, _, _ = cells(fx_ + fbm(X, Y, 70, 60, 2, 131) * 0.002, fy_, 120, 100, 132, lambda e, k, s: np.clip(e / 0.0025, 0, 1), 1.0); z = z + (q2[..., 0] - 0.5) * 0.075 * c2
    # cracks across the ridges, where the trunk has stretched: some gape, most don't show, none turns upright
    n = noise(x, y, 14, 60, 141) + 0.35 * noise(x, y, 30, 110, 142); e, up = lines(n, 40.0); w3 = 0.003 * np.clip(0.25 + 1.5 * fbm(X, Y, 15, 26, 2, 145), 0, 1.5) * (1 - sm(up, 0.4, 0.78)); crack = (1 - np.clip(e / np.maximum(w3, 1e-5), 0, 1)) * (w3 > 2e-4); z = z - crack ** 0.8 * 0.17 * sm(z, 0.35, 0.8)
    fibre = fbm(X + fbm(X, Y, 20, 16, 2, 51) * 0.005, Y, 110, 22, 4, 55, 0.62); grain = fbm(X, Y, 210, 320, 3, 61, 0.7)
    z = z + fibre * 0.07 * mix(0.6, 1, crest) + grain * 0.034; relief = z * 0.021
    # the colour: weathered grey-brown on the ridges, warmer on their sides, dark red-brown deep down, pale crusts of lichen here and there
    ridge = sm(z, 0.3, 0.95); tone = fbm(X, Y, 5, 7, 4, 71)
    col = mix(np.array((0.052, 0.034, 0.023), F), np.array((0.145, 0.1, 0.068), F), sm(z, 0.0, 0.55)[..., None]); grey = mix(np.array((0.19, 0.155, 0.118), F), np.array((0.275, 0.25, 0.212), F), sm(tone * 1.2 + (q[..., 3] - 0.5) * 0.8 + (q2[..., 3] - 0.5) * 0.4, -0.55, 0.6)[..., None])
    col = mix(col, grey, (ridge * 0.95)[..., None]) * (1 + 0.24 * fibre + 0.2 * grain + 0.16 * (q[..., 2] - 0.5) + 0.12 * (q2[..., 1] - 0.5))[..., None]; col = mix(col, col * np.array((0.55, 0.45, 0.38), F), (np.clip(crack, 0, 1) * 0.4 * ridge)[..., None])
    li = sm(fbm(X, Y, 8, 11, 6, 81, 0.66) + 0.25 * grain, 0.5, 0.72) * sm(z, 0.6, 0.95); col = mix(col, mix(np.array((0.3, 0.315, 0.245), F), np.array((0.38, 0.38, 0.32), F), sm(tone, -0.3, 0.5)[..., None]) * (1 + 0.3 * grain)[..., None], (li * 0.6)[..., None])
    return relief, col, 0.93 - 0.1 * ridge * (1 - li) + 0.05 * grain
def spots(x, y, nx, ny, seed, shape, reach=1):
    """marks strewn over the bark, one in each of nx a metre by ny to the two metres (or none): shape(dx, dy in metres from it, its four random numbers) -> how much of it is here, 0..1; the most of all of them, and whose"""
    g = np.random.default_rng(seed); P = g.random((ny, nx, 2)).astype(F); Q = g.random((ny, nx, 4)).astype(F)
    def band(s):
        p, q = x[s] * nx, y[s] * (ny / 2); i, j = np.floor(p).astype(np.int32), np.floor(q).astype(np.int32); out = np.zeros(p.shape, F); who = np.zeros(p.shape + (4,), F)
        for dj in range(-reach, reach + 1):
            for di in range(-reach, reach + 1): a, b = i + di, j + dj; c, r = P[b % ny, a % nx], Q[b % ny, a % nx]; m = shape((p - a - c[..., 0]) / nx, (q - b - c[..., 1]) * 2 / ny, r); t = m > out; out = np.where(t, m, out); who = np.where(t[..., None], r, who)
        return out.astype(F), who
    return each(band)
C3 = lambda *c: np.array(c, F)
def beech():
    # smooth and grey: soft swellings, fine wrinkles round the trunk, the eyes left by fallen branches, crusts of pale lichen
    x = X + fbm(X, Y, 6, 6, 3, 1) * 0.01; y = Y + fbm(X, Y, 5, 4, 3, 5) * 0.02; big = fbm(X, Y, 3, 3, 3, 9); mid = fbm(X, Y, 11, 10, 4, 13, 0.6); fine = fbm(X, Y, 90, 90, 4, 19, 0.65)
    n = noise(x, y, 7, 150, 23) + 0.5 * noise(x, y, 15, 290, 24); e, up = lines(n, 60.0); wr = (1 - np.clip(e / 0.0011, 0, 1)) * sm(fbm(X, Y, 5, 7, 3, 27), -0.25, 0.5) * (1 - sm(up, 0.3, 0.7))
    def eye(dx, dy, r):   # (an eye under its brow: two folds that run down to both sides)
        k = np.where(r[..., 0] < 0.77, 0.0, 1.0); w = 0.02 + 0.022 * r[..., 1]; h_ = w * (0.42 + 0.3 * r[..., 2]); d = np.sqrt((dx / w) ** 2 + (dy / h_) ** 2); return k * np.maximum(1 - np.abs(d - 0.8) / 0.32, np.where(d < 0.8, 0.42, 0))
    def brow(dx, dy, r): k = np.where(r[..., 0] < 0.77, 0.0, 1.0); w = 0.02 + 0.022 * r[..., 1]; a = np.abs(dx); top = w * 1.5 - a * a / w * 0.42; return k * np.clip(1 - np.abs(dy - top) / (0.0032 + 0.02 * a), 0, 1) * np.clip(1.25 - a / (w * 3.0), 0, 1)
    ex, ey = X + fbm(X, Y, 26, 24, 3, 33) * 0.004, Y + fbm(X, Y, 24, 28, 3, 37) * 0.004; eyes, _ = spots(ex, ey, 4, 8, 41, eye); brows, _ = spots(ex, ey, 4, 8, 41, brow)
    wart, _ = spots(X, Y, 60, 120, 47, lambda dx, dy, r: np.where(r[..., 0] < 0.62, 0, np.clip(1.4 - np.sqrt(dx * dx * 0.6 + dy * dy) / (0.0008 + 0.0014 * r[..., 1]), 0, 1)))
    lx, ly = X + fbm(X, Y, 22, 22, 4, 51, 0.68) * 0.019, Y + fbm(X, Y, 22, 22, 4, 55, 0.68) * 0.019; crust, cr = spots(lx, ly, 16, 32, 59, lambda dx, dy, r: np.clip((1 - np.sqrt(dx * dx + dy * dy) / (0.004 + 0.034 * r[..., 1] ** 2.6)) * 4, 0, 1) * (r[..., 0] < 0.62)); crust = crust * sm(fbm(X, Y, 3, 4, 3, 63) + 0.3 * mid + 0.5 * fine, -0.3, 0.25)   # (grown together, frayed)
    relief = big * 0.0022 + mid * 0.0011 - wr * 0.0007 + eyes * 0.0034 - brows * 0.0019 + wart * 0.0011 + fine * 0.00022 + crust * (0.00035 + 0.0003 * fine)
    col = mix(C3(0.135, 0.128, 0.106), C3(0.23, 0.22, 0.187), sm(0.7 * big + 0.8 * mid + 0.45 * fine, -0.9, 0.9)[..., None]); col = mix(col, C3(0.13, 0.14, 0.092), (0.38 * sm(fbm(X, Y, 4, 3, 5, 67, 0.62), 0.12, 0.7))[..., None])
    col = mix(col, mix(C3(0.235, 0.25, 0.2), C3(0.33, 0.335, 0.29), cr[..., 2:3]) * (1 + 0.4 * fine)[..., None], (crust * (0.35 + 0.4 * cr[..., 3]))[..., None]); dark = np.clip(0.5 * wr + 0.5 * brows + 0.5 * np.clip(eyes, 0, 1) + 0.3 * wart, 0, 0.85); col = mix(col, C3(0.05, 0.044, 0.035), dark[..., None]) * (1 + 0.14 * fine)[..., None]
    return relief, col, 0.8 + 0.06 * fine + 0.08 * crust
def spruce():
    # thin round scales, each lying over the next like shingles, lifting at the lower edge; red-brown where one has come off
    x = X + fbm(X, Y, 8, 8, 3, 1) * 0.016 + fbm(X, Y, 38, 34, 4, 5, 0.66) * 0.0062; y = Y + fbm(X, Y, 7, 8, 3, 9) * 0.03 + fbm(X, Y, 38, 40, 4, 13, 0.66) * 0.0075; grown = sm(fbm(X, Y, 20, 18, 3, 101), -0.1, 0.55); broad = fbm(X, Y, 4, 5, 4, 17); fine = fbm(X, Y, 130, 140, 4, 21, 0.65)
    c, q, qx, qy = cells(x, y, 38, 44, 25, lambda e, k, s: np.clip(e / 0.005 + grown[s] * (0.35 + 0.6 * k), 0, 1), 1.0); c2, q2, _, py = cells(x + 0.004 * fbm(X, Y, 50, 50, 2, 29), y, 90, 104, 33, lambda e, k, s: np.clip(e / 0.003 + 0.5 * grown[s], 0, 1), 1.0); dome = 1 - (1 - c) ** 2
    lift = -qy; off = sm(q[..., 1] + 0.35 * broad + 0.3 * fine, 0.8, 1.0); z = dome * (0.4 + 0.5 * q[..., 0]) + 0.95 * lift * dome * (1 - off) + 0.22 * c2 * (0.4 + q2[..., 0]) - 0.45 * off * dome + 0.22 * broad + 0.12 * fine; relief = z * 0.0062
    grey = mix(C3(0.1, 0.076, 0.06), C3(0.225, 0.187, 0.155), sm(0.45 * (q[..., 3] - 0.5) + 0.35 * (q2[..., 3] - 0.5) + 0.8 * broad + 0.6 * fine + 0.7 * lift, -0.6, 0.65)[..., None]); col = mix(C3(0.045, 0.027, 0.018), grey, (0.12 + 0.88 * sm(z, 0.0, 0.62))[..., None]); col = mix(col, mix(C3(0.115, 0.066, 0.043), C3(0.185, 0.115, 0.077), sm(fine, -0.4, 0.4)[..., None]), (off * dome * 0.75)[..., None])
    li = sm(fbm(X, Y, 9, 10, 5, 41, 0.66) + 0.3 * fine, 0.42, 0.6) * sm(z, 0.3, 0.7); col = mix(col, C3(0.235, 0.255, 0.2) * (1 + 0.4 * fine)[..., None], (li * 0.42)[..., None]) * (1 + 0.18 * fine)[..., None]
    return relief, col, 0.9 + 0.05 * fine - 0.05 * dome
def birch():
    # white paper in thin layers that split and peel round the trunk, dark dashes across it, black rough bark breaking through
    x = X + fbm(X, Y, 5, 6, 3, 1) * 0.012; y = Y + fbm(X, Y, 4, 5, 3, 5) * 0.016 + fbm(X, Y, 30, 40, 3, 9) * 0.0016; broad = fbm(X, Y, 3, 4, 4, 13); fine = fbm(X, Y, 80, 260, 4, 17, 0.65); band = fbm(X, Y, 3, 60, 4, 21, 0.6)
    def dash(dx, dy, r): L = 0.006 + 0.034 * r[..., 1] ** 1.6; t = np.clip(1 - np.abs(dx) / L, 0, 1); return np.clip(1.35 - np.abs(dy) / ((0.0007 + 0.0016 * r[..., 2]) * np.sqrt(t) + 1e-6), 0, 1) * (r[..., 0] < 0.8) * (t > 0)
    da, dr = spots(x, y, 9, 120, 25, dash)
    n = noise(x, y, 5, 26, 29) + 0.5 * noise(x, y, 11, 60, 30); e, up = lines(n, 25.0); tear = np.sign(n) * np.exp(-e / 0.006) * sm(fbm(X, Y, 6, 9, 3, 33), 0.05, 0.4) * (1 - sm(up, 0.35, 0.8))   # (the edge of a layer: over it on one side, under it on the other)
    # black: the scars over old branches (two arms that hang down from a lump), rough bark in wide ragged holes, thick short bars; all frayed along the paper's layers
    fray = fbm(X, Y, 26, 110, 4, 49, 0.62); wx, wy = X + fbm(X, Y, 14, 12, 5, 37, 0.62) * 0.03, Y + fbm(X, Y, 13, 16, 5, 41, 0.62) * 0.03
    def scar(dx, dy, r): L = 0.035 + 0.075 * r[..., 1]; t = np.abs(dx) / L; mid = -(0.35 + 0.35 * r[..., 2]) * np.abs(dx) - 0.35 * dx * dx / L; return np.clip(1.25 - np.abs(dy - mid) / (0.004 + 0.011 * np.exp(-(t / 0.22) ** 2) * (0.5 + r[..., 3]) + 0.004 * (1 - np.minimum(t, 1))) - 0.9 * np.clip(t - 0.55, 0, 9) / 0.45, 0, 1) * (r[..., 0] < 0.62)
    def hole(dx, dy, r): w, h_ = 0.016 + 0.075 * r[..., 1] ** 2.2, 0.008 + 0.034 * r[..., 1] ** 1.8 * (0.5 + r[..., 2]); return np.clip(1.3 - np.sqrt((dx / w) ** 2 + (dy / h_) ** 2), 0, 1) * (r[..., 0] < 0.36)
    def bar(dx, dy, r): L = 0.012 + 0.045 * r[..., 1] ** 2; return np.clip(1.3 - np.abs(dy) / (0.0016 + 0.0032 * r[..., 2]) - np.clip(np.abs(dx) / L - 0.6, 0, 9) / 0.4, 0, 1) * (r[..., 0] < 0.4)
    s1, _ = spots(X + (wx - X) * 0.35, Y + (wy - Y) * 0.35, 2, 7, 45, scar, 1); s2, _ = spots(wx, wy, 5, 11, 47, hole); s3, _ = spots(x, y, 7, 46, 48, bar); black = np.maximum(np.maximum(sm(s1 + 0.4 * fray, 0.3, 0.55), sm(s2 + 0.62 * fray, 0.42, 0.62)), sm(s3 + 0.35 * fray, 0.35, 0.6))
    c, q, _, _ = cells(X + fbm(X, Y, 40, 40, 3, 53) * 0.004, Y + fbm(X, Y, 40, 40, 3, 57) * 0.005, 74, 60, 61, lambda e, k, s: np.clip(e / 0.0045, 0, 1), 1.0)
    relief = broad * 0.0014 + band * 0.0004 + tear * 0.0012 - da * 0.0008 + fine * 0.00016 + black * ((1 - (1 - c) ** 2) * (0.0028 + 0.003 * q[..., 0]) - 0.002 + 0.0012 * fbm(X, Y, 90, 80, 3, 65))
    col = mix(C3(0.34, 0.322, 0.278), C3(0.585, 0.565, 0.51), sm(0.6 * broad + 0.7 * band + 0.3 * fine, -0.8, 0.45)[..., None]); bx, by = X + fbm(X, Y, 9, 9, 5, 77, 0.65) * 0.07, Y + fbm(X, Y, 8, 12, 5, 81, 0.65) * 0.05; col = mix(col, C3(0.4, 0.29, 0.21), (0.42 * sm(fbm(bx, by, 5, 14, 4, 69) + 0.5 * band + 0.2 * fine, 0.2, 0.8))[..., None]); col = col * (1 - 0.42 * np.clip(-tear, 0, 1) + 0.08 * np.clip(tear, 0, 1))[..., None]
    col = mix(col, C3(0.2, 0.21, 0.145), (0.26 * sm(fbm(bx, by, 4, 5, 5, 73, 0.62) + 0.2 * fine, 0.2, 0.8))[..., None]); col = mix(col, mix(C3(0.085, 0.058, 0.042), C3(0.16, 0.115, 0.085), dr[..., 3:4]), (da * 0.9)[..., None]); col = mix(col, mix(C3(0.018, 0.015, 0.012), C3(0.075, 0.065, 0.055), (sm(c, 0.3, 1.0) * (0.3 + 0.7 * q[..., 1]))[..., None]), black[..., None]) * (1 + 0.08 * fine)[..., None]
    return relief, col, 0.62 + 0.3 * black + 0.06 * fine
KINDS = {'oak': oak, 'beech': beech, 'spruce': spruce, 'birch': birch}

def png(path, px):
    hh, ww, ch = px.shape; part = lambda k, d: struct.pack('>I', len(d)) + k + d + struct.pack('>I', zlib.crc32(k + d)); rows = np.concatenate([np.zeros((hh, 1), np.uint8), px.reshape(hh, ww * ch)], 1).tobytes()
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + part(b'IHDR', struct.pack('>IIBBBBB', ww, hh, 8, {3: 2, 4: 6}[ch], 0, 0, 0)) + part(b'IDAT', zlib.compress(rows, 6)) + part(b'IEND', b''))
def write(out, name):
    t0 = time.time(); z, col, rough = KINDS[name](); z = z.astype(F)
    n = np.stack([-(np.roll(z, -1, 1) - np.roll(z, 1, 1)) / (2 * PX), -(np.roll(z, -1, 0) - np.roll(z, 1, 0)) / (2 * PX), np.ones_like(z)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    n = half(n); l = np.linalg.norm(n, axis=-1, keepdims=True); n /= l; ro = np.clip(np.sqrt(half(rough) ** 2 + np.clip(1 - l, 0, 0.35) * 0.5), 0.04, 1)   # (what's too fine for a texel makes it rougher)
    ao = occlusion(z); c = np.clip(half(col), 0, 1); s = np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-8) ** (1 / 2.4) - 0.055); lo, hi = np.percentile(z, (0.05, 99.95)); hh = np.clip((half(z) - lo) / (hi - lo), 0, 1)
    b = lambda a: np.round(np.clip(a, 0, 1) * 255).astype(np.uint8); png(os.path.join(out, f'bark_{name}_a.png'), b(np.concatenate([s, ao[..., None]], -1))); png(os.path.join(out, f'bark_{name}_n.png'), b(np.concatenate([n[..., :2] * 0.5 + 0.5, ro, hh], -1)))
    print(f'{name}: relief {(hi - lo) * 1000:.1f} mm, colour {s.mean((0, 1)).round(3).tolist()} (sRGB), occlusion {ao.mean():.2f}, roughness {ro.mean():.2f}, {time.time() - t0:.0f} s', flush=True)
if __name__ == '__main__':
    os.makedirs(sys.argv[1], exist_ok=True)
    for k in (sys.argv[2].split(',') if len(sys.argv) > 2 else KINDS): write(sys.argv[1], k)
