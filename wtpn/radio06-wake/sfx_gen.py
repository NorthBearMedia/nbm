#!/usr/bin/env python3
"""THE WAKE sounds (ElevenLabs sound generation) -> fx/<key>_<n>.mp3. The clock, the monitor hiss and its
talk button are synthesised in wake_audio.py instead, so they're exact."""
import json, urllib.request, urllib.error, pathlib, sys, time
D = pathlib.Path(__file__).parent
SFX = {
 # the front room, heard through the monitor
 "roomwin":  ("Inside a quiet old farmhouse sitting room at night with the window open: wind moving outside, a curtain stirring softly, nothing else.", 15, 2),
 "chair":    ("A wooden chair creaking as a young man shifts his weight on it, in a quiet room, close.", 2, 3),
 "getup":    ("A young man gets up from a creaky wooden chair and walks across old wooden floorboards to a door, opens it and goes out, the door left ajar.", 5, 3),
 "comeback": ("A door is pushed open and a young man walks back into a quiet room across old wooden floorboards and stops.", 4, 3),
 "sashdown": ("An old wooden sash window slides down slowly by itself and shuts with a soft heavy thud, in a quiet room at night.", 4, 3),
 "sashup":   ("An old wooden sash window being dragged up, rattling and squeaking in its frame, then wind blows in.", 3, 3),
 "beads":    ("Rosary beads being slowly counted through fingers, one small click at a time, very close, a silent room.", 6, 3),
 "bedcreak": ("An old wooden bed creaking slowly as heavy weight shifts on it, a long low creak in a silent room.", 3, 3),
 "dooropen": ("An old wooden interior door opening slowly with a long creak.", 3, 3),
 "stepsin":  ("Slow hesitant footsteps on old floorboards, someone stepping into a room and stopping.", 3, 2),
 # the kitchen, with us
 "kitchen":  ("A quiet old farmhouse kitchen at night: wind outside the window, the faint hum of a fridge, nothing else.", 15, 2),
 "kchair":   ("A wooden kitchen chair scraped back on a stone floor as a woman stands up quickly.", 1.5, 3),
 "kdoor":    ("A kitchen door opened and a woman's footsteps go quickly away down a hallway.", 4, 3),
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
