"""Acoustic feedback between the two halves of the monitor, modelled as the real loop: whatever the baby half's mic
hears comes out of the parent unit's speaker TAU seconds later, and the mic hears that speaker again, scaled by g(t)
(how close the two halves are). g < 1: sounds come back as fading repeats. g near 1: the repeats ring and colour
towards the loop's resonance. g > 1: it howls, limited by the speaker (soft clip). Block-exact for a pure delay."""
import numpy as np
from scipy.signal import butter, lfilter, lfilter_zi
SR = 48000
def loop(x, g, tau=0.19, f0=2350.0, q=3.0, sat=0.35, seed=3):
    """x: what the baby mic hears (besides the speaker); g: per-sample loop gain. Returns the speaker's signal."""
    rng = np.random.default_rng(seed)
    n = int(round(tau * SR)); N = len(x); y = np.zeros(N + n)
    # the loop's colour: speaker + mic + room = a broad band with one strong peak (the howl's pitch)
    bb, ab = butter(2, [300 / (SR / 2), 4500 / (SR / 2)], btype="band")
    w0 = f0 / (SR / 2); bw = w0 / q
    bp, ap = butter(2, [max(1e-4, w0 - bw / 2), min(0.999, w0 + bw / 2)], btype="band")
    zb = np.zeros(max(len(ab), len(bb)) - 1); zp = np.zeros(max(len(ap), len(bp)) - 1)
    prev = np.zeros(n)
    for i in range(0, N, n):
        blk = x[i:i + n]; m = len(blk)
        fb, zb = lfilter(bb, ab, prev, zi=zb); pk, zp = lfilter(bp, ap, prev, zi=zp)
        fb = (0.45 * fb + 1.6 * pk) / 2.05                          # peaky (so it rings at one pitch), unity at the peak: g IS the loop gain
        gg = g[i:i + m]
        out = blk + gg * fb[:m]
        out = sat * np.tanh(out / sat)                              # the little speaker can only go so loud
        y[i:i + m] = out; prev = np.pad(out, (0, n - m))
    y = y[:N]
    # a slow pitch wobble (a real howl never sits perfectly still): read the signal back on a gently wavering clock
    t = np.arange(N) / SR; warp = t + 0.0009 * np.sin(2 * np.pi * 0.6 * t) + 0.0005 * np.sin(2 * np.pi * 1.7 * t + 1.0)
    return np.interp(warp * SR, np.arange(N), y)

def tone(dur, f0=2350.0, amp=None, jumps=(), seed=5):
    """The howl itself: one pitch (with the wobble and the faint 5 Hz pulse of a digital loop), soft-clipped by the
    speaker so it grows harmonics as it gets louder. amp: per-sample envelope (0..1). jumps: [(t, new_f0), ...]."""
    rng = np.random.default_rng(seed); N = int(dur * SR); t = np.arange(N) / SR
    f = np.full(N, f0)
    for tj, fj in jumps: f[t >= tj] = fj
    k = max(1, int(0.03 * SR)); f = np.convolve(np.pad(f, (k, k), mode="edge"), np.ones(k) / k, "same")[k:-k]   # glide, not step
    f = f * (1 + 0.0025 * np.sin(2 * np.pi * 0.6 * t) + 0.0012 * np.sin(2 * np.pi * 2.3 * t + 0.7))
    ph = 2 * np.pi * np.cumsum(f) / SR
    a = np.ones(N) if amp is None else amp
    pulse = 1 - 0.18 * (0.5 + 0.5 * np.sin(2 * np.pi * 5.3 * t)) * (1 - a)       # the loop's pulse, gone once it's saturated
    x = np.sin(ph) * a * pulse * 2.2
    return 0.42 * np.tanh(x) + 0.004 * rng.standard_normal(N) * a
