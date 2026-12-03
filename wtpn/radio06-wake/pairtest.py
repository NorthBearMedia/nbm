#!/usr/bin/env python3
"""Orla decider: Labhaoise vs Robyn opposite Rory, on the frightened half of the script, two takes each.
Speaker cuts come from Scribe word times (v3's voice_segments crossed speakers in two audition takes)."""
import json, urllib.request, urllib.error, base64, pathlib, subprocess, sys, time, uuid, re, difflib, warnings
warnings.filterwarnings("ignore")
D = pathlib.Path(__file__).parent; A = D / "aud"; sys.path.insert(0, str(D.parent / "radio02-corner"))
from accent import margin
import numpy as np, parselmouth
H = {"xi-api-key": "proxy-injected"}
def req(url, body=None, method="GET", ctype="application/json"):
    for attempt in range(6):
        try:
            r = urllib.request.Request(url, data=(json.dumps(body).encode() if ctype == "application/json" and body is not None else body), method=method, headers={**H, "Content-Type": ctype})
            return json.load(urllib.request.urlopen(r, timeout=300))
        except urllib.error.HTTPError as e:
            if e.code in (409, 429, 500, 503): time.sleep(5 * (attempt + 1)); continue
            raise RuntimeError(f"{e.code} {e.read()[:300]}")
def scribe(p):
    bd = uuid.uuid4().hex; b = p.read_bytes()
    body = (f'--{bd}\r\nContent-Disposition: form-data; name="model_id"\r\n\r\nscribe_v1\r\n'.encode() + f'--{bd}\r\nContent-Disposition: form-data; name="file"; filename="a.mp3"\r\nContent-Type: audio/mpeg\r\n\r\n'.encode() + b + f'\r\n--{bd}--\r\n'.encode())
    return req("https://api.elevenlabs.io/v1/speech-to-text", body, "POST", f"multipart/form-data; boundary={bd}")
RORY = "hmMWXCj9K7N5mCPcRkfC"; W = {"Labhaoise": "sgk995upfe3tYLvoGcBN", "Robyn": "ehKZw5kruBt73Gytae2x"}
LEAD = [("M", "[casual] Ah, Orla, it's fierce cold in here, and the whole parish was in and out of this room since the dinner."),
        ("W", "[warm] I know, love. Mam's gone up to bed, she's wrecked, God love her.")]
LINES = [("M", "Who shut the window?"), ("W", "I thought that was you."), ("M", "I was in the jacks."),
         ("W", "The cords are gone on it. It's always dropping. Open it again."), ("M", "[scared] Orla. The clock's going."),
         ("W", "It can't be."), ("M", "It's going."), ("M", "[whispers] That's her beads."), ("W", "What?"),
         ("M", "[whispers] Her rosary. In her hands. I can hear it."), ("W", "Look at her."),
         ("M", "[whispers] I'm at the window. I'm not turning round."), ("W", "[scared] Conor, come in here to me. Now."),
         ("M", "[whispers] I can't leave her on her own."), ("W", "[scared] Conor... she's not on her own."),
         ("W", "Conor?"), ("W", "[scared] I'm coming in.")]
SAC = ("M", "[whispers] Orla, don't.")
def toks(s): return [w.strip("'") for w in re.sub(r"[^a-z0-9' ]", " ", re.sub(r"\[[^\]]*\]", " ", s.lower()).replace("’", "'")).split()]
for nm, wid in W.items():
    for n in range(2):
        key = f"P_{nm}_{n}"; seq = LEAD + LINES + [SAC]; who = {"M": RORY, "W": wid}
        d = req("https://api.elevenlabs.io/v1/text-to-dialogue/with-timestamps", {"inputs": [{"voice_id": who[s], "text": t} for s, t in seq], "model_id": "eleven_v3", "settings": {"stability": 0.5}}, "POST")
        mp3 = A / f"{key}.mp3"; mp3.write_bytes(base64.b64decode(d["audio_base64"]))
        Wd = [w for w in scribe(mp3)["words"] if w["type"] == "word"]; hyp = [(toks(w["text"]) or [""])[0] for w in Wd]
        ref, own = [], []
        for i, (s, t) in enumerate(seq):
            for w in toks(t): ref.append(w); own.append((i, s))
        sm = difflib.SequenceMatcher(None, ref, hyp, autojunk=False); r2h = {}
        for a, b, size in sm.get_matching_blocks():
            for k in range(size): r2h[a + k] = b + k
        spans = {}
        for k, (i, s) in enumerate(own):
            if k in r2h: spans.setdefault(i, [r2h[k], r2h[k]]); spans[i][1] = r2h[k]
        res = {}
        for spk in ("M", "W"):
            parts = []
            for i, (s, t) in enumerate(seq[:-1]):
                if s != spk or i not in spans: continue
                a, b = Wd[spans[i][0]]["start"] - 0.05, Wd[spans[i][1]]["end"] + 0.08; p = A / f"_{key}_{i}.wav"
                subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(mp3), "-af", f"atrim={max(0, a):.3f}:{b:.3f},asetpts=N/SR/TB", "-ac", "1", "-ar", "16000", str(p)], check=True); parts.append((i, p))
            cat = A / f"{key}_{spk}.wav"
            subprocess.run(["ffmpeg", "-y", "-v", "error"] + sum((["-i", str(p)] for _, p in parts), []) + ["-filter_complex", "".join(f"[{k}:a]" for k in range(len(parts))) + f"concat=n={len(parts)}:v=0:a=1", str(cat)], check=True)
            m, c, top = margin(cat, "ireland")
            # fear lines only for the spread: the lines tagged [scared]/[whispers]
            fear = [p for i, p in parts if i >= len(LEAD) + 4]
            sp = []
            for p in fear:
                f0 = parselmouth.Sound(str(p)).to_pitch(time_step=0.01, pitch_floor=70, pitch_ceiling=450).selected_array["frequency"]; v = f0[f0 > 0]
                if len(v) > 8: sp.append(12 * np.log2(np.percentile(v, 90) / np.percentile(v, 10)))
            res[spk] = (round(m, 3), top[0][0], round(float(np.median(sp)) if sp else 0, 1))
            for _, p in parts: p.unlink()
        matched = sum(1 for k in range(len(ref)) if k in r2h) / len(ref)
        print(f"{key}: words matched {matched:.2f} | Orla ireland {res['W'][0]:+.3f} ({res['W'][1]}) fear-line spread {res['W'][2]}st | Rory ireland {res['M'][0]:+.3f} ({res['M'][1]}) spread {res['M'][2]}st", flush=True)
