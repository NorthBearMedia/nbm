#!/usr/bin/env python3
"""TRANSMISSION 03 "THE WAKE" audio. We sit at the farmhouse kitchen table at 3 a.m. with Orla. On the table, the
baby monitor's parent unit; its other half is in the front room, where Nana is laid out and Conor sits with her.
Everything from the front room comes through the monitor's little speaker (front-room echo, then the monitor
chain). Orla talks back with the talk button: a click, and the incoming audio dips while she holds it (half-duplex).
The window in there is open (wind, a curtain) until it shuts by itself; the clock in there starts ticking and never
stops. No breathing sounds anywhere (user, Passenger). Voices: the best Scribe-cut line per id (picks.json) from
six eleven_v3 dialogue takes (Rory as Conor, Labhaoise as Orla).
Usage: wake_audio.py [draftN] -> st/mix.wav, st/monbus.wav, master_social.wav (-14 LUFS stereo), timeline.json, wake-draftN.mp3"""
import json, pathlib, subprocess, re, sys
import numpy as np
D = pathlib.Path(__file__).parent; ST = D / "st"; FX = D / "fx"; VO = D / "vo"; SR = 48000
S = json.loads((D / "script.json").read_text()); L_ = {l["id"]: l for l in S["lines"]}; WHO = {k: l["who"] for k, l in L_.items()}
PICK = json.loads((D / "picks.json").read_text()); DRAFT = sys.argv[1] if len(sys.argv) > 1 else "1"
rng = np.random.default_rng(7)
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
def fx(name, a=None, b=None):
    x = load(FX / f"{name}.mp3"); return x if a is None else seg(x, a, b)

# ---- the spaces ------------------------------------------------------------------------------------------------
KITCH = "highpass=f=80,lowpass=f=11000,aecho=0.8:0.25:7|13:0.12|0.06,acompressor=threshold=-24dB:ratio=2.5:attack=10:release=150"
FRONT = "aecho=0.8:0.42:29|53|83:0.20|0.12|0.07"                                 # the good room: big, bare, plaster
MON = ("highpass=f=230,lowpass=f=4800,acompressor=threshold=-28dB:ratio=3:attack=5:release=150:makeup=3,"
       "aresample=22050,aresample=48000,equalizer=f=2500:t=q:w=1.2:g=3,aecho=0.8:0.25:7|13:0.10|0.05")   # the parent unit on our table
THROUGH = FRONT + "," + MON

# ---- the voices --------------------------------------------------------------------------------------------------
# the chat before the window: long pauses inside a line are pulled in to 0.3 s (the takes ran slow); the scary half
# keeps every pause as performed
TIGHT = {"c01", "o01", "c02", "o02", "c03", "o03", "c04", "o04", "c05", "o05", "c06", "o06", "c07", "o07", "c08", "o08", "c09",
         "c10", "o09", "c11", "c12", "o12", "c13", "o13"}
FROM_WORD = {"o13": "It's"}                     # "The cords are gone on it." dropped: "It's always dropping. Open it again."
def line(k):
    tk = PICK[k]; al = json.loads((VO / f"{tk}_{k}_align.json").read_text()); x = load(VO / f"{tk}_{k}.mp3")
    words = [w for w in al.get("words", []) if any(c.isalnum() for c in w["w"])]
    if k in FROM_WORD:
        i = next(j for j, w in enumerate(words) if w["w"].strip(".,?!").lower() == FROM_WORD[k].lower() and j > 0); words = words[i:]
        al = dict(al, start=words[0]["s"])
    a = max(0.0, al["start"] - 0.08); b = min(len(x) / SR, al["end"] + 0.16)
    cuts = [(w1["e"] + 0.12, w2["s"] - 0.12) for w1, w2 in zip(words, words[1:]) if w2["s"] - w1["e"] > 0.42] if (k in TIGHT and len(words) > 1) else []
    # word times in the returned audio (for the captions): shifted by every pause pulled in before them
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
IN_FRONT = {"o21", "o22"}                                    # Orla, after she's gone in: heard through the monitor
def gap(k, lo=0.2, hi=0.6): return min(max(L[k][1], lo), 0.42 if k in TIGHT else hi)
mon_ev, kit_ev, tl, talk = [], [], [], []
def say(k, t0):
    x = L[k][0]
    if WHO[k] == "CONOR" or k in IN_FRONT:
        x = at(chain(x, THROUGH), -22.5 if k == "o22" else (-25.0 if k in HUSHED else -21.0)); mon_ev.append((t0, x))   # the payoff: distant, but never lost
    else:
        x = at(chain(x, KITCH), -20.5 if k in HUSHED else -18.0); kit_ev.append((t0, x)); talk.append((t0 - 0.12, t0 + len(x) / SR + 0.05))
    t1 = t0 + len(x) / SR; tl.append({"id": k, "who": WHO[k], "start": round(t0, 3), "end": round(t1, 3), "via": "monitor" if (WHO[k] == "CONOR" or k in IN_FRONT) else "kitchen",
                                     "words": [[w, round(t0 + s_, 3), round(t0 + e_, 3)] for w, s_, e_ in L[k][2]]})
    return t1
def put(lst, x, t0, tag=None):
    lst.append((t0, x)); t1 = t0 + len(x) / SR
    if tag: tl.append({"id": tag, "who": "SFX", "start": round(t0, 3), "end": round(t1, 3)})
    return t1

# ---- synthesised: the clock, the monitor, the wind ------------------------------------------------------------------
def tick(pitch):
    n = int(0.05 * SR); t = np.arange(n) / SR
    body = np.sin(2 * np.pi * pitch * t) * np.exp(-t / 0.012) + 0.5 * np.sin(2 * np.pi * pitch * 2.7 * t) * np.exp(-t / 0.006)
    click = rng.standard_normal(n) * np.exp(-t / 0.0025)
    return 0.6 * body + 0.4 * click
def click_btn():
    n = int(0.03 * SR); t = np.arange(n) / SR
    return (rng.standard_normal(n) * np.exp(-t / 0.0015) * 0.7 + np.sin(2 * np.pi * 1700 * t) * np.exp(-t / 0.006) * 0.3)
def wind(n, seed):
    r = np.random.default_rng(seed); x = r.standard_normal(n)
    gust = np.convolve(r.standard_normal(n // 4800 + 8), np.ones(6) / 6, "same"); gust = (gust - gust.min()) / (np.ptp(gust) + 1e-9)
    env = np.interp(np.arange(n), np.linspace(0, n, len(gust)), gust) * 0.75 + 0.25
    return chain(x * env, "bandpass=f=700:w=900,lowpass=f=2400")
BEADS = fx("beads_2")
def bead_clicks():
    """single clicks cut out of the generated beads clip (it rattled at random); spaced out, they read as beads told one by one"""
    e = np.array([np.sqrt(np.mean(BEADS[i:i + 480] ** 2)) for i in range(0, len(BEADS) - 480, 480)]); out = []
    peaks = [i for i in range(1, len(e) - 1) if e[i] > e[i - 1] and e[i] >= e[i + 1] and 20 * np.log10(e[i] + 1e-9) > -52]
    for i in peaks:
        a = max(0, i * 480 - 240); out.append(fade(BEADS[a:a + int(0.07 * SR)], 0.002, 0.03))
    return out

# ---- the timeline -----------------------------------------------------------------------------------------------------
t = say("c01", 0.9) + gap("c01")
for k in ("o01", "c02", "o02", "c03", "o03", "c04", "o04", "c05", "o05", "c06", "o06", "c07", "o07", "c08", "o08"):
    t = say(k, t) + gap(k)
t = say("c09", t) + 0.9                                          # a beat: just the wind in there
t = say("c10", t) + gap("c10")
t = say("o09", t) + gap("o09")
t_c11_end = say("c11", t)
t_leave = t_c11_end + 0.15                                       # his chair, his steps, the door
put(mon_ev, at(chain(fade(fx("chair_2", 0.0, 0.85)), THROUGH), -34.0), t_leave, "conor_gets_up")
put(mon_ev, at(chain(fade(fx("stepsin_0", 0.0, 2.3), 0.01, 0.2), "highpass=f=120," + THROUGH), -32.0), t_leave + 0.7)
t_door1 = t_leave + 2.3
put(mon_ev, at(chain(fade(fx("dooropen_2", 0.3, 2.4), 0.05, 0.3), THROUGH), -30.0), t_door1, "conor_leaves")
say("o10", t_leave + 0.55)                                       # "Conor!" as he goes
t_empty = t_door1 + 1.9                                          # only the room now: the wind, the curtain
t_sash = t_empty + 3.4
sd = fade(fx("sashdown_2", 0.0, 2.7), 0.02, 0.4)
t_shut = t_sash + 1.8                                             # the thud
put(mon_ev, at(chain(sd, THROUGH), -24.0), t_sash, "window_shuts")
t_o11 = t_shut + 2.1
t_o11_end = say("o11", t_o11)                                    # "Conor? Is that you?" into the empty room
t_back = t_o11_end + 1.9                                         # the door; his steps
put(mon_ev, at(chain(fade(fx("dooropen_1", 0.1, 2.8), 0.05, 0.3), THROUGH), -29.0), t_back, "conor_back")
put(mon_ev, at(chain(fade(fx("stepsin_0", 0.0, 2.1), 0.01, 0.2), "highpass=f=120," + THROUGH), -31.0), t_back + 1.6)
t = say("c12", t_back + 2.7) + gap("c12")
for k in ("o12", "c13"): t = say(k, t) + gap(k)
t_o13_end = say("o13", t)
t_sashup = t_o13_end + 0.6
t_open2 = put(mon_ev, at(chain(fade(fx("sashup_2", 0.4, 2.6), 0.05, 0.3), THROUGH), -24.0), t_sashup, "window_reopened") - 0.5
t_tick = t_open2 + 1.9                                           # the clock starts
tl.append({"id": "clock_starts", "who": "SFX", "start": round(t_tick, 3), "end": round(t_tick, 3)})
t = say("c14", t_tick + 2.6) + gap("c14")
t = say("o14", t) + gap("o14")
t_c15_end = say("c15", t)
t_beads = t_c15_end + 1.4
t = say("c16", t_beads + 2.5) + gap("c16")
for k in ("o15", "c17", "o16", "c18", "o17", "c19"): t = say(k, t) + gap(k)
t_o18_end = say("o18", t + 0.25)                                 # "Conor... she's not on her own."
t_beads_stop = t_o18_end + 0.5
t_creak = t_beads_stop + 1.1
put(mon_ev, at(chain(fade(fx("bedcreak_0", 0.2, 2.6), 0.1, 0.4), THROUGH), -27.0), t_creak, "bed_creaks")
t_o19 = t_creak + 2.7
t_o19_end = say("o19", t_o19)                                    # "Conor?"
t_o20 = t_o19_end + 2.1                                          # nothing. the clock.
t_o20_end = say("o20", t_o20)                                    # "I'm coming in."
t_up = t_o20_end + 0.2
put(kit_ev, pk(chain(fade(fx("kchair_1", 0.0, 1.2), 0.005, 0.2), KITCH), -9.0), t_up, "orla_gets_up")
kd = fade(fx("kdoor_0", 0.0, 4.0), 0.01, 0.6); kd *= np.linspace(1.0, 0.25, len(kd)) ** 1.5
put(kit_ev, pk(chain(kd, "lowpass=f=6000," + KITCH), -14.0), t_up + 0.8, "orla_leaves_kitchen")
t_fdoor = t_up + 4.0                                             # the front-room door, through the monitor
put(mon_ev, at(chain(fade(fx("dooropen_0", 0.0, 2.8), 0.05, 0.3), THROUGH), -27.0), t_fdoor, "orla_opens_door")
put(mon_ev, at(chain(fade(fx("stepsin_0", 0.0, 1.0), 0.01, 0.15), "highpass=f=120," + THROUGH), -30.0), t_fdoor + 2.0)
t_o21_end = say("o21", t_fdoor + 3.0)                            # "Conor?"
t_c20_end = say("c20", t_o21_end + 0.9)                          # "Don't look at her."
t_o22 = t_c20_end + 1.7
t_o22_end = say("o22", t_o22)                                    # "That's not Nana."
t_cut = t_o22_end + 0.75
TAIL = 2.0; N = int((t_cut + TAIL) * SR)
def lay(evs):
    out = np.zeros(N)
    for t0, x in evs:
        i = int(t0 * SR); out[i:i + len(x)] += x[: max(0, N - i)]
    return out
mon = lay(mon_ev); kit = lay(kit_ev)
def fitN(y): return np.pad(y, (0, max(0, N - len(y))))[:N]
# the clock: from t_tick to the cut, a slow tick ... tock, the same every time
clk = np.zeros(N); k, side = t_tick, 0
tk = [pk(chain(np.concatenate([tick(p), np.zeros(int(0.4 * SR))]), THROUGH)[: int(0.3 * SR)], -20.0) for p in (1150, 930)]   # by peak: a tick is all transient; it has to cut through the wind
while k < t_cut:
    i = int(k * SR); x = tk[side]; clk[i:i + len(x)] += x[: max(0, N - i)]; k += 1.0; side ^= 1
mon += clk
# the beads: one click at a time, under the clock, from t_beads to t_beads_stop
bc = bead_clicks(); bead = np.zeros(N); k, j = t_beads, 0
while k < t_beads_stop:
    x = pk(chain(bc[j % len(bc)], THROUGH), -22.0 + rng.uniform(-2, 1)); i = int(k * SR); bead[i:i + len(x)] += x[: max(0, N - i)]
    k += rng.uniform(1.05, 1.35); j += 1
mon += bead
# a drip, early: one bead, very soft, right after "When she passed." Nobody mentions it.
E0 = {e["id"]: e for e in tl}; t_drip = E0["o04"]["end"] + 0.35
x = pk(chain(np.concatenate([bc[2 % len(bc)], np.zeros(int(0.3 * SR))]), THROUGH), -31.0); i = int(t_drip * SR); mon[i:i + len(x)] += x[: max(0, N - i)]
tl.append({"id": "bead_drip", "who": "SFX", "start": round(t_drip, 3), "end": round(t_drip + 0.07, 3)})
tl.append({"id": "beads", "who": "SFX", "start": round(t_beads, 3), "end": round(t_beads_stop, 3)})
# the open window: wind and the curtain, until it shuts; back when he opens it again
w = fitN(at(wind(N, 3), -32.5)); g = np.ones(N)
i0, i1 = int(t_shut * SR), int((t_open2 + 0.3) * SR); g[i0:i1] = 0.08; g[i0 - int(0.25 * SR): i0] = np.linspace(1, 0.08, int(0.25 * SR))
g[i1:i1 + int(1.2 * SR)] = np.linspace(0.08, 1, int(1.2 * SR))
mon += chain(w * g, THROUGH)[:N]
# the monitor itself: its hiss, always
mon += fitN(at(chain(rng.standard_normal(N) * (1 + 0.1 * np.sin(2 * np.pi * 0.31 * np.arange(N) / SR)), MON), -45.0))
# half-duplex: while Orla holds the talk button, the incoming audio dips
duck = np.ones(N); r = int(0.06 * SR)
for a, b in talk:
    i, j = int(a * SR), int(b * SR); duck[i:j] = np.minimum(duck[i:j], 0.4)
duck = np.convolve(duck, np.ones(r) / r, "same")
mon *= duck
for a, b in talk:                                                  # the button: press and release
    for tt, lv in ((a, -30.0), (b, -34.0)):
        x = pk(chain(click_btn(), "highpass=f=400," + "aecho=0.8:0.25:7|13:0.10|0.05"), lv); i = int(tt * SR); kit[i:i + len(x)] += x[: max(0, N - i)]
# the kitchen: very quiet room tone, a breath of wind at the window
room = chain(rng.standard_normal(N), "highpass=f=150,lowpass=f=3000") 
kit += fitN(at(room, -56.0)) + fitN(at(chain(wind(N, 9), "lowpass=f=900"), -54.0))
mix = mon + kit
mix[:int(0.3 * SR)] *= np.linspace(0, 1, int(0.3 * SR))
c = int(t_cut * SR); mix[c - int(0.012 * SR): c] *= np.linspace(1, 0, int(0.012 * SR)); mix[c:] = 0          # hard cut
mon_out = mon.copy(); mon_out[c:] = 0
save(ST / "mix.wav", mix); save(ST / "monbus.wav", mon_out)
g = -14.0 - lufs_arr(mix)
run(["ffmpeg", "-y", "-v", "error", "-i", str(ST / "mix.wav"), "-af", f"volume={g:.2f}dB,alimiter=level=0:limit=0.89,aresample=48000",
     "-ac", "2", "-c:a", "pcm_s16le", str(D / "master_social.wav")])
g2 = -14.0 - lufs_file(D / "master_social.wav")
run(["ffmpeg", "-y", "-v", "error", "-i", str(ST / "mix.wav"), "-af", f"volume={g + g2:.2f}dB,alimiter=level=0:limit=0.89,aresample=48000",
     "-ac", "2", "-c:a", "pcm_s16le", str(D / "master_social.wav")])
run(["ffmpeg", "-y", "-v", "error", "-i", str(D / "master_social.wav"), "-c:a", "libmp3lame", "-b:a", "192k", str(D / f"wake-draft{DRAFT}.mp3")])
json.dump({"total": round(N / SR, 3), "cut": round(t_cut, 3), "tick": round(t_tick, 3), "talk": [[round(a, 3), round(b, 3)] for a, b in talk],
           "events": sorted(tl, key=lambda e: e["start"])}, open(D / "timeline.json", "w"), indent=1)
print(f"draft{DRAFT}: {N / SR:.1f}s | Conor leaves {t_leave:.1f} | window shuts {t_shut:.1f} | back {t_back:.1f} | clock {t_tick:.1f} | "
      f"beads {t_beads:.1f}-{t_beads_stop:.1f} | creak {t_creak:.1f} | Orla goes {t_up:.1f} | 'not Nana' {t_o22:.1f} | cut {t_cut:.1f}")
