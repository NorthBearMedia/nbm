#!/usr/bin/env python3
"""TRANSMISSION 03 "THE WAKE", v2. 3 a.m., the farmhouse kitchen. Conor and Orla are meant to sit up all night with
Nana, laid out in the front room; instead Conor puts the baby half of a monitor in with her and they sit in the kitchen
with the parent unit on the table between them. They talk face to face (kitchen, close); everything from the front
room comes out of the little speaker (front-room echo, then the monitor chain). At the end the baby half is carried
down the hall towards them: the monitor starts to play the kitchen back to them, rings, and howls (howl.py: the real
loop for the echoes, a clean tone for the howl). No breathing sounds anywhere (user, Passenger).
Usage: wake2_audio.py [draftN] -> st/mix.wav, st/monbus.wav, master_social.wav (-14 LUFS), timeline.json, wake2-draftN.mp3"""
import json, pathlib, subprocess, re, sys
import numpy as np
D = pathlib.Path(__file__).parent; ST = D / "st"; FX = D / "fx"; FX1 = D.parent / "fx"; VO = D / "vo"; SR = 48000
sys.path.insert(0, str(D)); from howl import loop, tone
S = json.loads((D / "script.json").read_text()); L_ = {l["id"]: l for l in S["lines"]}; WHO = {k: l["who"] for k, l in L_.items()}
PICK = json.loads((D / "picks.json").read_text()); DRAFT = sys.argv[1] if len(sys.argv) > 1 else "1"
rng = np.random.default_rng(11)
def run(c): subprocess.run(c, check=True, capture_output=True)
def load(p):
    return np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", str(p), "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                                        capture_output=True, check=True).stdout, np.float32).astype(np.float64)
def save(p, x, ch=1):
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-ac", str(ch), "-c:a", "pcm_f32le", str(p)],
                   input=x.astype(np.float32).tobytes(), check=True)
def lufs_file(p):
    r = subprocess.run(["ffmpeg", "-v", "info", "-i", str(p), "-af", "ebur128=framelog=quiet", "-f", "null", "-"], capture_output=True, text=True).stderr
    return float(re.findall(r"I:\s*(-?[\d.]+)\s*LUFS", r)[-1])
def lufs_arr(x): p = ST / "_m.wav"; save(p, x); return lufs_file(p)
def chain(x, af):
    p, q = ST / "_i.wav", ST / "_o.wav"; save(p, x)
    run(["ffmpeg", "-y", "-v", "error", "-i", str(p), "-af", af, "-ac", "1", "-ar", str(SR), "-c:a", "pcm_f32le", str(q)])
    y = load(q); return np.pad(y, (0, max(0, len(x) - len(y))))[: max(len(x), len(y))]
def at(x, target): return x * 10 ** ((target - lufs_arr(x)) / 20)
def pk(x, db): return x * (10 ** (db / 20) / (np.abs(x).max() + 1e-12))
def fade(x, a=0.015, b=0.015):
    x = x.copy(); fa, fb = max(1, int(a * SR)), max(1, int(b * SR)); x[:fa] *= np.linspace(0, 1, fa); x[-fb:] *= np.linspace(1, 0, fb); return x
def seg(x, a, b): return x[int(a * SR): int(b * SR)]
def fx(name, a=None, b=None, old=False):
    x = load((FX1 if old else FX) / f"{name}.mp3"); return x if a is None else seg(x, a, b)

# ---- the spaces ---------------------------------------------------------------------------------------------------
KITCH = "highpass=f=80,lowpass=f=11000,aecho=0.8:0.25:7|13:0.12|0.06,acompressor=threshold=-24dB:ratio=2.5:attack=10:release=150"
FRONT = "aecho=0.8:0.42:29|53|83:0.20|0.12|0.07"                                  # the front room: big, bare, plaster
NEAR = "aecho=0.8:0.3:17|31:0.10|0.05"                                           # right beside the baby half
HALL = "aecho=0.8:0.4:23|41|67:0.18|0.10|0.06"                                    # the hall: narrow, bare boards
MON = ("highpass=f=230,lowpass=f=4800,acompressor=threshold=-28dB:ratio=3:attack=5:release=150:makeup=3,"
       "aresample=22050,aresample=48000,equalizer=f=2500:t=q:w=1.2:g=3,aecho=0.8:0.25:7|13:0.10|0.05")   # the parent unit's speaker
FAR = "highpass=f=120,lowpass=f=3200,aecho=0.8:0.5:40|71|113:0.30|0.20|0.12"     # heard for real, from down the hall
THROUGH, CLOSE, CARRY = FRONT + "," + MON, NEAR + "," + MON, HALL + "," + MON
LAT = 0.42                                                                         # the monitor's delay, mic to speaker (a cheap digital one)

# ---- the voices (all in the kitchen with us, except Conor's line to Nana) -----------------------------------------------
TIGHT = {"o02", "c02", "o03", "c03", "o04", "c04", "o05", "c06", "o08"}           # the chat: long pauses pulled in
def line(k):
    tk = PICK[k]; al = json.loads((VO / f"{tk}_{k}_align.json").read_text()); x = load(VO / f"{tk}_{k}.mp3")
    words = [w for w in al.get("words", []) if any(c.isalnum() for c in w["w"])]
    a = max(0.0, al["start"] - 0.08); b = min(len(x) / SR, al["end"] + 0.16)
    cuts = [(w1["e"] + 0.12, w2["s"] - 0.12) for w1, w2 in zip(words, words[1:]) if w2["s"] - w1["e"] > 0.42] if (k in TIGHT and len(words) > 1) else []
    wt = [(w["w"], w["s"] - a - sum((c1 - c0) + 0.01 for c0, c1 in cuts if c1 <= w["s"]), w["e"] - a - sum((c1 - c0) + 0.01 for c0, c1 in cuts if c1 <= w["s"])) for w in words]
    if cuts:
        parts, prev = [], a
        for c0, c1 in cuts: parts.append(x[int(prev * SR): int(c0 * SR)]); prev = c1
        parts.append(x[int(prev * SR): int(b * SR)]); f = int(0.01 * SR); y = parts[0]
        for q in parts[1:]: y = np.concatenate([y[:-f], y[-f:] * np.linspace(1, 0, f) + q[:f] * np.linspace(0, 1, f), q[f:]])
        return fade(y), al["gap_after_in_take"], wt
    return fade(x[int(a * SR): int(b * SR)]), al["gap_after_in_take"], wt
L = {k: line(k) for k in WHO}
HUSHED = {k for k, l in L_.items() if any(t in l["tag"] for t in ("whisper", "quietly"))}
LOUD = {"o01": -15.5, "o07": -16.5, "c11": -16.5}
def gap(k, lo=0.22, hi=0.45): return min(max(L[k][1], lo), hi)
mon_ev, kit_ev, tl = [], [], []
def say(k, t0, via="kitchen"):
    x = L[k][0]
    if via == "monitor": x = at(chain(x, CLOSE), -23.0); mon_ev.append((t0, x))
    else: x = at(chain(x, KITCH), LOUD.get(k, -20.5 if k in HUSHED else -18.0)); kit_ev.append((t0, x))
    t1 = t0 + len(x) / SR
    tl.append({"id": k, "who": WHO[k], "start": round(t0, 3), "end": round(t1, 3), "via": via,
               "words": [[w, round(t0 + s_, 3), round(t0 + e_, 3)] for w, s_, e_ in L[k][2]]})
    return t1
def put(lst, x, t0, tag=None):
    lst.append((t0, x)); t1 = t0 + len(x) / SR
    if tag: tl.append({"id": tag, "who": "SFX", "start": round(t0, 3), "end": round(t1, 3)})
    return t1
BEADS = fx("beads_2", old=True)
def bead_clicks():
    e = np.array([np.sqrt(np.mean(BEADS[i:i + 480] ** 2)) for i in range(0, len(BEADS) - 480, 480)]); out = []
    peaks = [i for i in range(1, len(e) - 1) if e[i] > e[i - 1] and e[i] >= e[i + 1] and 20 * np.log10(e[i] + 1e-9) > -52]
    for i in peaks: a = max(0, i * 480 - 240); out.append(fade(BEADS[a:a + int(0.07 * SR)], 0.002, 0.03))
    return out
BC = bead_clicks()
def flat(x, win=0.25):
    """take the distance out of a set of footsteps (same steps, heard right beside them instead of from down the hall)"""
    k = int(win * SR); e = np.sqrt(np.convolve(x ** 2, np.ones(k) / k, "same")) + 1e-4
    return x / (np.convolve(e, np.ones(k) / k, "same") / e.max()) * 0.2

# ---- the timeline ------------------------------------------------------------------------------------------------------
# 0:00 the hook: he carries the baby half past the table and the two halves howl at each other; he walks off with it
H0 = 2.3; th = np.arange(int(H0 * SR)) / SR
env = np.clip(1.0 - np.clip((th - 0.75) / 1.25, 0, 1) ** 0.7, 0, 1) * (1 + 0.22 * np.sin(2 * np.pi * 3.1 * th))
put(mon_ev, pk(chain(tone(H0, amp=np.clip(env, 0, 1), jumps=[(1.0, 1980.0), (1.55, 2610.0)]), MON), -4.0), 0.0, "howl_open")
put(kit_ev, pk(chain(fade(fx("conorout_1", 0.0, 3.4), 0.005, 0.6) * np.linspace(1, 0.35, int(3.4 * SR)), KITCH), -16.0), 0.05, "conor_goes_out")
t = say("o01", 0.35)                                              # "Conor! Get that yoke away from this one!"
cs = fade(fx("carrysteps_1", 0.0, 3.0), 0.01, 0.2)
put(mon_ev, at(chain(cs, CARRY), -29.0), 0.5)                     # the monitor plays his steps, close, as he walks
t_fd = 2.9
put(mon_ev, at(chain(fade(fx("dooropen_2", 0.3, 1.9, old=True), 0.02, 0.3), CLOSE), -27.0), t_fd)       # into the front room
t_room = t_fd + 0.8                                               # the front room: the window open, the wind, the curtain
t_down = t_room + 0.6
put(mon_ev, pk(chain(fade(fx("setdown_0", 0.95, 1.45), 0.005, 0.1), NEAR + ",highpass=f=120," + MON), -10.0), t_down, "monitor_set_down")
t = say("c01", t_down + 0.5, via="monitor")                      # "There you are now, Nana. You're not on your own."
t_out = t + 0.4
put(mon_ev, at(chain(fade(fx("carrysteps_0", 0.0, 1.6), 0.01, 0.3) * np.linspace(1, 0.4, int(1.6 * SR)), THROUGH), -33.0), t_out)
put(mon_ev, at(chain(fade(fx("dooropen_0", 0.6, 2.2, old=True), 0.02, 0.3), THROUGH), -31.0), t_out + 1.1, "front_door_pulled_to")
cb = fade(fx("conorback_1", 0.0, 4.4), 0.01, 0.3); cb *= np.linspace(0.45, 1.0, len(cb))
t_cb = t_out + 1.3
put(kit_ev, pk(chain(cb, KITCH), -17.0), t_cb, "conor_back")      # his steps back up the hall, his chair
t = say("o02", t_cb + 1.1) + gap("o02")                           # as he comes in
t = max(t, t_cb + 4.0)
for k in ("c02", "o03"): t = say(k, t) + gap(k)
t = say("c03", t)                                                 # "...She's not going anywhere."
t_click0 = t + 0.35                                               # a click on the monitor. Nobody hears it but us.
put(mon_ev, pk(chain(np.concatenate([BC[5], np.zeros(int(0.3 * SR))]), THROUGH), -27.0), t_click0, "click_unnoticed")
t = t + 0.9
for k in ("o04", "c04"): t = say(k, t) + gap(k)
t = say("o05", t)                                                 # "She never said."
t_click = t + 1.6                                                 # and again: this time she hears it
put(mon_ev, pk(chain(np.concatenate([BC[3], np.zeros(int(0.3 * SR))]), THROUGH), -23.0), t_click, "click")
t = say("o06", t_click + 0.8) + gap("o06")                        # "What was that?"
t = say("c05", t)                                                 # "The curtain."
t_slam = t + 2.3
sl = fade(fx("slam_1", 0.0, 2.0), 0.005, 0.4)
x = chain(sl, FRONT + "," + MON); x = 0.5 * np.tanh(2.4 * x / (np.abs(x).max() + 1e-9))       # the little speaker overloads
put(mon_ev, x * 10 ** (-5.0 / 20) / (np.abs(x).max()), t_slam, "window_slams")
t_bang = t_slam + 0.4
t = say("o07", t_bang + 0.45) + gap("o07")                        # "Jesus, Mary and Joseph!"
for k in ("c06", "o08"): t = say(k, t) + gap(k)
t = say("c07", t)                                                 # "I will. In a minute."
t_beads = t + 1.7                                                 # beads, told one by one
bead_times = []; k_ = t_beads
for j in range(30):
    bead_times.append(k_); k_ += rng.uniform(1.1, 1.3)
t = say("o09", bead_times[1] + 0.6) + gap("o09")                 # "Conor."
for k in ("c08", "o10", "c09"): t = say(k, t) + gap(k)
t = say("o11", t)                                                 # "Then who's saying it?"
bead_times = [b for b in bead_times if b < t + 2.6]
for j, b in enumerate(bead_times):
    put(mon_ev, pk(chain(np.concatenate([BC[(j * 3 + 1) % len(BC)], np.zeros(int(0.3 * SR))]), THROUGH), -21.0 + rng.uniform(-2, 1)), b)
tl.append({"id": "beads", "who": "SFX", "start": round(bead_times[0], 3), "end": round(bead_times[-1] + 0.1, 3)})
t_creak = bead_times[-1] + 1.9                                    # the beads stop; then the bed
put(mon_ev, at(chain(fade(fx("bedcreak_0", 0.2, 2.6, old=True), 0.1, 0.4), THROUGH), -26.0), t_creak, "bed_creaks")
t_steps = t_creak + 2.6 + 1.2                                     # slow steps across the floor, towards the monitor
ss = fade(fx("slowsteps_0", 0.2, 5.6), 0.02, 0.2); ss *= np.linspace(0.35, 1.0, len(ss)) ** 1.3
put(mon_ev, at(chain(ss, THROUGH), -27.0), t_steps, "footsteps_in_there")
t = say("o12", t_steps + 1.7) + gap("o12", hi=0.7)                # "Is that Mam?"
t = say("c10", t)                                                 # "Mam's upstairs. She took a tablet."
t_pick = max(t + 1.1, t_steps + 5.4 + 0.9)                        # it picks up the monitor
pu = fade(fx("pickup_1", 0.0, 1.9), 0.005, 0.2)
x = chain(pu, NEAR + "," + MON); x = 0.5 * np.tanh(2.0 * x / (np.abs(x).max() + 1e-9))
put(mon_ev, x * 10 ** (-6.0 / 20) / np.abs(x).max(), t_pick, "monitor_picked_up")
t_door = t_pick + 1.9 + 1.0                                       # the front-room door: on the monitor, and for real
put(mon_ev, at(chain(fade(fx("dooropen_1", 0.1, 2.4, old=True), 0.02, 0.3), CARRY), -26.0), t_door + LAT, "front_door_opens")
put(kit_ev, at(chain(fade(fx("dooropen_1", 0.1, 2.4, old=True), 0.02, 0.4), FAR), -41.0), t_door, "front_door_for_real")
t_hall = t_door + 1.8                                             # down the hall: the same steps, on the monitor and for real
hs = fade(fx("hallsteps_2", 0.3, 6.6), 0.01, 0.3); NH = len(hs)
gnear = np.linspace(0.0, 1.0, NH) ** 1.6                          # getting closer
direct = chain(hs * (0.18 + 0.82 * gnear), FAR)[:NH] * (1 - 0.6 * gnear) + chain(hs * (0.18 + 0.82 * gnear), KITCH)[:NH] * (0.6 * gnear)
put(kit_ev, at(direct, -31.0), t_hall, "footsteps_in_the_hall")
carried = hs * np.linspace(1.0, 0.55, NH)                         # the same steps, but right beside the mic all the way
t_c11 = t_hall + 2.75
t_stop = t_hall + NH / SR - 0.2                                   # they stop outside the door
t_o13 = t_stop + 0.9
t = say("c11", t_c11)                                             # "Mam?"
t_o13_end = say("o13", t_o13)                                     # "Conor... why can I hear us?"
# what the baby half's mic hears from now to the end goes round the loop (mic -> our speaker -> mic, LAT each time).
# The loop is linear below its clip level, so the steps and the voices go round separately and are levelled apart.
T_END_EST = t_o13 + 6.5; NB = int((T_END_EST - t_hall) * SR)
tb = np.arange(NB) / SR + t_hall
g = np.interp(tb, [t_hall, t_c11, t_stop, t_o13, t_o13_end], [0.2, 0.5, 0.75, 0.88, 0.97])
def round_loop(xin): return chain(loop(np.concatenate([np.zeros(int(LAT * SR)), xin])[:NB], g, tau=LAT), MON)[:NB]
def peak100(x): return max(20 * np.log10(np.sqrt(np.mean(x[i:i + 4800] ** 2)) + 1e-12) for i in range(0, max(1, len(x) - 4800), 2400))
xs = np.zeros(NB); xc = chain(carried, HALL)[:NB]; xs[:len(xc)] += xc
spk_steps = round_loop(xs); spk_steps *= 10 ** ((-29.0 - peak100(spk_steps[: int((t_stop - t_hall) * SR)])) / 20)   # the carrier's steps, loud and close
xv = np.zeros(NB); kitpk = {}
for k in ("c11", "o13"):                                          # their own voices, picked up in the hall
    e = next(v for v in tl if v["id"] == k); v_ = chain(L[k][0], "lowpass=f=5000," + HALL)
    i = int((e["start"] - t_hall) * SR); v_ = v_[: max(0, NB - i)]; xv[i:i + len(v_)] += v_ / (np.abs(v_).max() + 1e-9)
    kitpk[k] = (i, peak100(at(chain(L[k][0], KITCH), LOUD.get(k, -20.5 if k in HUSHED else -18.0))))
spk_voice = round_loop(xv * 0.05)
i11 = kitpk["c11"][0] + int(LAT * SR); echo = spk_voice[i11: i11 + int(0.8 * SR)]
spk_voice *= 10 ** ((kitpk["c11"][1] - 7.0 - peak100(echo)) / 20)                  # "Mam?" comes back ~7 dB under the real one
put(mon_ev, spk_steps + spk_voice, t_hall, "monitor_plays_the_hall")
tl.append({"id": "echo_mam", "who": "SFX", "start": round(t_c11 + LAT, 3), "end": round(t_c11 + LAT + 0.7, 3)})
# and the howl climbs out of the ringing
t_howl = t_o13_end - 0.25; HU = 2.7; tu = np.arange(int(HU * SR)) / SR
up = chain(tone(HU, amp=np.clip(np.exp((tu - HU) * 2.3) * 1.04, 0, 1)), MON)
put(mon_ev, pk(up, -5.0), t_howl, "howl_rises")
t_cut = t_howl + HU - 0.05
TAIL = 2.0; N = int((t_cut + TAIL) * SR)
def lay(evs):
    out = np.zeros(N)
    for t0, x in evs:
        i = int(t0 * SR)
        if i < N: out[i:i + len(x)] += x[: max(0, N - i)]
    return out
mon = lay(mon_ev); kit = lay(kit_ev)
def fitN(y): return np.pad(y, (0, max(0, N - len(y))))[:N]
# the front room's open window (wind, a curtain) from the moment the monitor's in there, until it slams
w = fitN(at(fx("roomwin_0", old=True), -40.0)); w = np.concatenate([w, w])[:N] if len(w) < N else w
gw = np.zeros(N); i0, i1 = int(t_room * SR), int((t_bang + 0.02) * SR); gw[i0:i1] = 1.0; gw[i0:i0 + int(0.6 * SR)] = np.linspace(0, 1, int(0.6 * SR))
gw[i1:] = 0.05
mon += chain(fitN(np.tile(fx("roomwin_0", old=True), 3))[:N] * gw, THROUGH)[:N] * 10 ** ((-33.0 - lufs_arr(chain(fx("roomwin_0", old=True), THROUGH))) / 20)
mon += fitN(at(chain(rng.standard_normal(N) * (1 + 0.1 * np.sin(2 * np.pi * 0.31 * np.arange(N) / SR)), MON), -45.0))   # its hiss
kit += fitN(at(chain(rng.standard_normal(N), "highpass=f=150,lowpass=f=3000"), -56.0))
kit += fitN(at(chain(np.tile(fx("kitchen_0", old=True), 2), "lowpass=f=2500"), -52.0))
mix = mon + kit
c = int(t_cut * SR); mix[c - int(0.008 * SR): c] *= np.linspace(1, 0, int(0.008 * SR)); mix[c:] = 0      # hard cut
mon_out = mon.copy(); mon_out[c:] = 0
save(ST / "mix.wav", mix); save(ST / "monbus.wav", mon_out)
g0 = -14.0 - lufs_arr(mix)
for p in range(2):
    run(["ffmpeg", "-y", "-v", "error", "-i", str(ST / "mix.wav"), "-af", f"volume={g0:.2f}dB,alimiter=level=0:limit=0.89,aresample=48000",
         "-ac", "2", "-c:a", "pcm_s16le", str(D / "master_social.wav")])
    g0 += -14.0 - lufs_file(D / "master_social.wav")
run(["ffmpeg", "-y", "-v", "error", "-i", str(D / "master_social.wav"), "-c:a", "libmp3lame", "-b:a", "192k", str(D / f"wake2-draft{DRAFT}.mp3")])
tl.sort(key=lambda e: e["start"])
json.dump({"total": round(N / SR, 3), "cut": round(t_cut, 3), "tick": 1e9, "howl_open": [0.0, H0], "howl_end": [round(t_howl, 3), round(t_cut, 3)],
           "talk": [], "events": tl}, open(D / "timeline.json", "w"), indent=1)
print(f"draft{DRAFT}: {N / SR:.1f}s | click {t_click:.1f} | slam {t_bang:.1f} | beads {bead_times[0]:.1f}-{bead_times[-1]:.1f} | creak {t_creak:.1f} | "
      f"steps {t_steps:.1f} | picked up {t_pick:.1f} | door {t_door:.1f} | hall {t_hall:.1f} | Mam {t_c11:.1f} | hear us {t_o13:.1f} | cut {t_cut:.1f}")
