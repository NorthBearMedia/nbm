#!/usr/bin/env python3
"""THE WAKE line picker. For every Scribe cut (R* = stability 0.5, Q* = 0.0): words right (acc), pitch movement
(semitones; <4 reads flat), voiced share (a real whisper is mostly unvoiced), and per take the CommonAccent
'ireland' margin of each speaker's lines put together (drift check). Writes picks.json + scores.json."""
import json, pathlib, re, difflib, subprocess, sys, warnings
warnings.filterwarnings("ignore")
import numpy as np, parselmouth
D = pathlib.Path(__file__).parent; S = json.loads((D / "script.json").read_text()); VO = D / "vo"
sys.path.insert(0, str(D.parent.parent / "radio02-corner")); from accent import margin
TAKES = [p.stem.split("_")[0] for p in sorted(VO.glob("[RQ][0-9]_c01.mp3"))]
def tok(s):
    s = re.sub(r"\[[^\]]*\]", " ", s.lower()).replace("’", "'").replace("connor", "conor").replace("idiot", "eejit").replace("yolk", "yoke").replace("ijit", "eejit")
    return [w.strip("'") for w in re.sub(r"[^a-z0-9' ]", " ", s).split()]
def load(p):
    return np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", str(p), "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], capture_output=True).stdout, np.float32).astype(np.float64)
acc_take = {}
for tk in TAKES:
    for who in ("CONOR", "ORLA"):
        parts = [VO / f"{tk}_{l['id']}.mp3" for l in S["lines"] if l["who"] == who and (VO / f"{tk}_{l['id']}.mp3").exists()]
        cat = D / "st" / f"_acc_{tk}_{who}.wav"
        subprocess.run(["ffmpeg", "-y", "-v", "error"] + sum((["-i", str(p)] for p in parts), []) + ["-filter_complex",
                        "".join(f"[{k}:a]" for k in range(len(parts))) + f"concat=n={len(parts)}:v=0:a=1", "-ar", "16000", "-ac", "1", str(cat)], check=True)
        acc_take[(tk, who)] = round(margin(cat, "ireland")[0], 3)
print("ireland margin per take:", " ".join(f"{tk}: C{acc_take[(tk,'CONOR')]:+.2f} O{acc_take[(tk,'ORLA')]:+.2f}" for tk in TAKES))
res = {}
for l in S["lines"]:
    k = l["id"]; wh = "whisper" in l["tag"]; rows = []
    for tk in TAKES:
        ap = VO / f"{tk}_{k}_align.json"
        if not ap.exists(): continue
        a = json.loads(ap.read_text()); acc = difflib.SequenceMatcher(None, tok(l["text"]), tok(a["heard"])).ratio()
        x = load(VO / f"{tk}_{k}.mp3"); s = x[int(max(0, a["start"] - 0.02) * 16000): int((a["end"] + 0.05) * 16000)]
        if len(s) < 800: continue
        f0 = parselmouth.Sound(s, 16000).to_pitch(time_step=0.01, pitch_floor=70, pitch_ceiling=450).selected_array["frequency"]
        e = np.array([np.sqrt(np.mean(s[i:i + 160] ** 2)) for i in range(0, len(s) - 160, 160)]); sp_ = e > e.max() * 0.1
        n = min(len(f0), len(sp_)); vf = float((f0[:n][sp_[:n]] > 0).mean()) if sp_[:n].any() else 0.0
        v = f0[f0 > 0]; spread = float(12 * np.log2(np.percentile(v, 90) / np.percentile(v, 10))) if len(v) > 5 else 0.0
        irl = acc_take[(tk, l["who"])]
        score = acc * 3 + (1 - vf if wh else min(spread, 12) / 12) + 2 * min(max(irl, -0.1), 0.3)
        rows.append(dict(take=tk, acc=round(acc, 2), spread=round(spread, 1), voiced=round(vf, 2), dur=round(a["end"] - a["start"], 2),
                         gap=a["gap_after_in_take"], heard=a["heard"], irl=irl, score=round(score, 3)))
    rows.sort(key=lambda r: -r["score"]); res[k] = rows
    print(f"{k} {'(wh)' if wh else '    '} " + " | ".join(f"{r['take']} {r['acc']:.2f} {r['spread']:4.1f}st v{int(r['voiced']*100):2d}%" for r in rows[:4]) + f"  <- '{rows[0]['heard'][:30]}'")
json.dump({k: v[0]["take"] for k, v in res.items()}, open(D / "picks.json", "w"), indent=1)
json.dump(res, open(D / "scores.json", "w"), indent=1)
