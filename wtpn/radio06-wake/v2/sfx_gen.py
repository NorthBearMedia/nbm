#!/usr/bin/env python3
"""THE WAKE v2 sounds (ElevenLabs sound generation) -> fx/<key>_<n>.mp3. Reused from ../fx: roomwin (the front room,
window open), dooropen (its door), bedcreak, beads, kitchen. The howl and the monitor hiss are synthesised."""
import json, urllib.request, urllib.error, pathlib, sys, time
D = pathlib.Path(__file__).parent
SFX = {
 "slam":       ("An old wooden sash window slams shut suddenly with a loud wooden bang, the glass rattling in its frame, in a quiet room at night.", 2.5, 3),
 "carrysteps": ("Close-up footsteps of a young man walking at a normal pace along old wooden floorboards down a hallway, with something small and plastic held in his hand.", 4, 2),
 "setdown":    ("A small plastic device put down on a wooden bedside table, very close: a soft plastic clunk, then stillness.", 1.5, 3),
 "slowsteps":  ("Slow, heavy, shuffling footsteps on bare wooden floorboards in a silent room at night, one step at a time, an old woman walking very slowly.", 6, 3),
 "pickup":     ("A small plastic baby monitor picked up off a wooden table, very close to its microphone: a loud scrape, a plastic clunk, fingers gripping the plastic.", 2, 3),
 "hallsteps":  ("Slow footsteps on old wooden floorboards coming down a long dark hallway towards a kitchen, heard from inside the kitchen, getting closer, then stopping just outside the door.", 7, 3),
 "conorout":   ("A young man gets up from a kitchen table and walks out of a farmhouse kitchen and away down a wooden hallway, his footsteps going away.", 4, 2),
 "conorback":  ("A young man's footsteps coming back up a wooden hallway into a kitchen, then he pulls out a wooden chair and sits down at the table.", 5, 3),
}
for k in (sys.argv[1:] or list(SFX)):
    text, d, n_each = SFX[k]
    for n in range(n_each):
        out = D / "fx" / f"{k}_{n}.mp3"
        if out.exists(): continue
        for attempt in range(5):
            try:
                r = urllib.request.Request("https://api.elevenlabs.io/v1/sound-generation",
                    data=json.dumps({"text": text, "duration_seconds": d, "prompt_influence": 0.6}).encode(), method="POST",
                    headers={"xi-api-key": "proxy-injected", "Content-Type": "application/json"})
                out.write_bytes(urllib.request.urlopen(r, timeout=300).read()); print(f"{k}_{n} ok", flush=True); break
            except urllib.error.HTTPError as e:
                if e.code in (409, 429): time.sleep(4 * (attempt + 1)); continue
                print(k, "FAIL", e.code, e.read()[:200]); break
