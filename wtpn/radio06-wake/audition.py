#!/usr/bin/env python3
"""Casting for THE WAKE. Each candidate plays the key exchange in eleven_v3 text-to-dialogue (the mode the user
picked in the Monitor acting test) opposite a fixed partner (men opposite Clare, women opposite Rory), with an
Irish lead-in. Scored per speaker: Scribe accuracy, pitch movement (semitones, 10-90 pct), CommonAccent 'ireland'
margin on that speaker's own audio (Cillian went American on v3 for Corner, so drift is checked, not assumed).
Writes aud/<role>_<name>.mp3, aud/<role>_<name>_<speaker>.wav and aud/scores.json."""
import json, urllib.request, urllib.error, base64, pathlib, subprocess, sys, time, uuid, re, difflib, warnings
warnings.filterwarnings("ignore")
D = pathlib.Path(__file__).parent; A = D / "aud"; A.mkdir(exist_ok=True)
sys.path.insert(0, str(D.parent / "radio02-corner"))
V = {r["voice_id"]: r for r in json.load(open(D / "irish_voices.json"))}
MEN = {"Rory": "hmMWXCj9K7N5mCPcRkfC", "Fin": "MjEQaRiSe6jP1b0vagRU", "James": "g3kWXuhrNafLZGm1GXju", "Connor": "bCwW7dMszE8OyqvhCaQY",
       "Bren": "RlSVB64yXMZJjq67jbB1", "RoryB": "cfgXMWoeQsY6I5kM4gP3", "David": "qMwfU3hSVd8X55O2BAxf"}
WOMEN = {"Labhaoise": "sgk995upfe3tYLvoGcBN", "Colleen": "1OYA2kgM85gF2eGN8HEp", "Laura": "3b8fXc91YHS1i2DYAlBQ", "Niamh": "1e9Gn3OQenGu4rjQ3Du1",
         "Clare": "3Q0HiHNecynsdqicntLT", "Robyn": "ehKZw5kruBt73Gytae2x", "Ruth": "MiL1BpyB6cgn4Az2CPc8"}
FIXED_W, FIXED_M = WOMEN["Clare"], MEN["Rory"]
H = {"xi-api-key": "proxy-injected"}
def req(url, body=None, method="GET", ctype="application/json"):
    for attempt in range(6):
        try:
            r = urllib.request.Request(url, data=(json.dumps(body).encode() if ctype == "application/json" and body is not None else body),
                                       method=method, headers={**H, "Content-Type": ctype})
            return json.load(urllib.request.urlopen(r, timeout=300))
        except urllib.error.HTTPError as e:
            if e.code in (409, 429, 500, 503): time.sleep(5 * (attempt + 1)); continue
            raise RuntimeError(f"{e.code} {e.read()[:300]}")
mine = {v["voice_id"] for v in req("https://api.elevenlabs.io/v1/voices")["voices"]}
for nm, vid in {**MEN, **WOMEN}.items():
    if vid in mine: continue
    owner = V[vid]["public_owner_id"]
    try: req(f"https://api.elevenlabs.io/v1/voices/add/{owner}/{vid}", {"new_name": f"{nm} (WTPN Wake)"}, "POST"); print("added", nm)
    except Exception as e: print("add failed", nm, e)
LEAD = [("M", "[casual] Ah, Orla, it's fierce cold in here, and the whole parish was in and out of this room since the dinner."),
        ("W", "[warm] I know, love. Mam's gone up to bed, she's wrecked, God love her.")]
LINES = [("M", "She's looking at me."), ("W", "Her eyes are closed, Conor."), ("M", "I know. She's still looking at me."),
         ("W", "[laughs] You're some eejit."), ("M", "[whispers] That's her beads."), ("W", "Conor, come in here to me. Now."),
         ("M", "[whispers] I can't leave her on her own."), ("W", "Conor... she's not on her own.")]
SAC = ("M", "[whispers] Orla, I can't move.")
def scribe(p):
    bd = uuid.uuid4().hex; b = p.read_bytes()
    body = (f'--{bd}\r\nContent-Disposition: form-data; name="model_id"\r\n\r\nscribe_v1\r\n'.encode() +
            f'--{bd}\r\nContent-Disposition: form-data; name="file"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\n'.encode() + b + f'\r\n--{bd}--\r\n'.encode())
    return req("https://api.elevenlabs.io/v1/speech-to-text", body, "POST", f"multipart/form-data; boundary={bd}")["text"]
def toks(s): return re.sub(r"[\[(][^\])]*[\])]", " ", s.lower()).replace("’", "'").translate(str.maketrans("", "", ".,!?\"…-")).split()
from accent import margin
import numpy as np, parselmouth
def spread(p):
    f0 = parselmouth.Sound(str(p)).to_pitch(time_step=0.01, pitch_floor=70, pitch_ceiling=400).selected_array["frequency"]; v = f0[f0 > 0]
    return float(12 * np.log2(np.percentile(v, 90) / np.percentile(v, 10))) if len(v) > 10 else 0.0
res = json.loads((A / "scores.json").read_text()) if (A / "scores.json").exists() else {}
jobs = [("M", nm, vid, FIXED_W) for nm, vid in MEN.items()] + [("W", nm, vid, FIXED_M) for nm, vid in WOMEN.items()]
for role, nm, vid, partner in jobs:
    key = f"{role}_{nm}"
    if key in res: continue
    who = {"M": vid if role == "M" else partner, "W": vid if role == "W" else partner}
    seq = LEAD + LINES + [SAC]
    d = req("https://api.elevenlabs.io/v1/text-to-dialogue/with-timestamps",
            {"inputs": [{"voice_id": who[s], "text": t} for s, t in seq], "model_id": "eleven_v3", "settings": {"stability": 0.5}}, "POST")
    mp3 = A / f"{key}.mp3"; mp3.write_bytes(base64.b64decode(d["audio_base64"]))
    segs = d.get("voice_segments") or []
    spans = {}
    for sg in segs:
        i = sg["dialogue_input_index"]; spans.setdefault(i, [sg["start_time_seconds"], sg["end_time_seconds"]])
        spans[i][1] = max(spans[i][1], sg["end_time_seconds"]); spans[i][0] = min(spans[i][0], sg["start_time_seconds"])
    out = {}
    for spk in ("M", "W"):
        idx = [i for i, (s, _) in enumerate(seq) if s == spk and i < len(seq) - 1 and i in spans]
        lines_idx = [i for i in idx if i >= len(LEAD)]
        parts = []
        for i in idx:
            a, b = spans[i]; p = A / f"_{key}_{i}.wav"
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(mp3), "-af", f"atrim={a:.3f}:{b:.3f},asetpts=N/SR/TB", "-ac", "1", "-ar", "16000", str(p)], check=True)
            parts.append(p)
        cat = A / f"{key}_{spk}.wav"
        subprocess.run(["ffmpeg", "-y", "-v", "error"] + sum((["-i", str(p)] for p in parts), []) + ["-filter_complex",
                        "".join(f"[{k}:a]" for k in range(len(parts))) + f"concat=n={len(parts)}:v=0:a=1", str(cat)], check=True)
        lines_cat = A / f"{key}_{spk}_lines.wav"
        lp = [A / f"_{key}_{i}.wav" for i in lines_idx]
        subprocess.run(["ffmpeg", "-y", "-v", "error"] + sum((["-i", str(p)] for p in lp), []) + ["-filter_complex",
                        "".join(f"[{k}:a]" for k in range(len(lp))) + f"concat=n={len(lp)}:v=0:a=1", str(lines_cat)], check=True)
        heard = scribe(lines_cat); ref = " ".join(t for s, t in LINES if s == spk)
        acc = difflib.SequenceMatcher(None, toks(ref), toks(heard)).ratio()
        m, c, top = margin(cat, "ireland")
        out[spk] = dict(acc=round(acc, 2), ireland=round(m, 3), top=[(l, round(p, 2)) for l, p in top], spread=round(spread(lines_cat), 1), heard=heard)
        for p in parts: p.unlink()
    res[key] = out; json.dump(res, open(A / "scores.json", "w"), indent=1)
    me = out[role]; ot = out["W" if role == "M" else "M"]
    print(f"{key:12} acc {me['acc']:.2f}  ireland {me['ireland']:+.3f} ({me['top'][0][0]})  spread {me['spread']:4.1f}st | partner acc {ot['acc']:.2f} ireland {ot['ireland']:+.3f}", flush=True)
