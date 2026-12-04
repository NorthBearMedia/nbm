#!/usr/bin/env python3
"""TRANSMISSION 03 "THE WAKE" v2 video. The same plate as v1 (farmhouse kitchen, 3 a.m.: Mass cards, sandwiches in
cling film, a bottle, the baby monitor's parent unit on the table, a black hallway through the half-open door behind
it, a wall clock). Kept real, as Corner was: the only things that move are
  - the monitor's five sound lights, driven by what it is actually playing (st/monbus.wav): full when it howls, when
    the window slams in there, when it's picked up;
  - nothing else. The wall clock stays stopped at ten past four (the custom: the clocks stop when someone dies).
A slow push-in on the monitor and the dark doorway behind it; grain; the room a touch colder after the slam.
Hard cut to black at the top of the howl, then the end card. Captions in Corner's style; sound captions where
nobody is speaking. Usage: wake2_video.py [--frames t1,t2,...] [--test START DUR] [--cover T]"""
import json, pathlib, subprocess, sys, math, re, difflib
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
D = pathlib.Path(__file__).parent
S = json.loads((D / "script.json").read_text()); LINES = {l["id"]: l for l in S["lines"]}
TL = json.loads((D / "timeline.json").read_text()); T = TL["total"]; T_CUT = TL["cut"]
E = {e["id"]: e for e in TL["events"]}
W, H, FPS = 1080, 1920, 30
AUDIO = D / "master_social.wav"
def run(c): subprocess.run(c, check=True, capture_output=True)
SR16 = 16000

# ---------- the plate --------------------------------------------------------------------------------
PL = D.parent / "plates"; SRC = PL / "canva3_export.png"
LEDS = [(728, 1508), (747, 1508), (766, 1508), (785, 1508), (804, 1508)]   # plate px, measured on the source
TALK = (765, 1450)                                                         # the logo button above them
CLOCK_C, CLOCK_R = (333, 293), 133                                         # dial centre, numeral radius
MON_C = (762, 1506)                                                        # the monitor's face
def build_base():
    from scipy.ndimage import gaussian_filter, binary_dilation
    a = np.asarray(Image.open(SRC).convert("RGB")).astype(np.float32)
    def inpaint(mask, sigma):
        m = (~mask).astype(np.float32)
        fill = np.stack([gaussian_filter(a[..., k] * m, sigma) / np.maximum(gaussian_filter(m, sigma), 1e-3) for k in range(3)], -1)
        a[mask] = fill[mask]
    yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]]
    # the five lights: off (the plastic around them)
    led = np.zeros(a.shape[:2], bool)
    for x, y in LEDS: led |= (xx - x) ** 2 + (yy - y) ** 2 < 7 ** 2
    inpaint(led, 6)
    # the clock's own hands: out (ours are drawn); numerals left alone
    cx, cy = CLOCK_C; R = CLOCK_R * 0.86
    disk = (xx - cx) ** 2 + (yy - cy) ** 2 < R ** 2
    lum = a.mean(axis=2); med = np.median(lum[disk])
    hand = binary_dilation(disk & (lum < 0.72 * med), iterations=5) & disk
    hand &= ~((xx - cx) ** 2 + (yy - cy) ** 2 > (CLOCK_R * 0.74) ** 2)
    # the minute hand's tip runs on past the numeral ring towards the 3: a thin wedge, stopping short of the numeral
    rr = np.hypot(xx - cx, yy - cy); ang = np.degrees(np.arctan2(yy - cy, xx - cx))
    tip = (rr > CLOCK_R * 0.70) & (rr < CLOCK_R * 0.845) & (np.abs(ang + 6) < 4.5) & (lum < 0.85 * med)
    hand |= binary_dilation(tip, iterations=2) & (rr < CLOCK_R * 0.85)
    inpaint(hand, 10)
    # a wisp of steam rising behind the Mass cards: frozen steam would give the still away, so it goes. Rows are
    # interpolated across it (keeps the dado rail's horizontal lines) and the wall's fine texture is cloned back in.
    from PIL import ImageDraw as _D
    poly = [(388, 1127), (400, 1050), (430, 975), (462, 915), (492, 868), (520, 846), (540, 872), (548, 940),
            (560, 1000), (578, 1060), (580, 1127)]
    mk = Image.new("L", (a.shape[1], a.shape[0]), 0); _D.Draw(mk).polygon(poly, fill=255); m = np.asarray(mk) > 0
    soft = np.clip(gaussian_filter(m.astype(np.float32), 3) * 1.4, 0, 1)[..., None]
    sm = np.stack([gaussian_filter(a[..., k], 3) for k in range(3)], -1); low = sm.copy()
    for y in np.where(m.any(1))[0]:
        xs = np.where(m[y])[0]; xl, xr = xs[0] - 4, xs[-1] + 4
        L, R = sm[y, xl - 6:xl].mean(0), sm[y, xr:xr + 6].mean(0); f = ((np.arange(xl, xr + 1) - xl) / (xr - xl))[:, None]
        low[y, xl:xr + 1] = L * (1 - f) + R * f
    det = a - sm; src = np.zeros_like(det); src[:, 140:] = det[:, :-140]
    a = a * (1 - soft) + (low + src) * soft
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))
BASE_P = PL / "wake_base.png"                       # built by ../wake_video.py (hands, lights and steam painted out)
if not BASE_P.exists(): build_base().save(BASE_P)
base = Image.open(BASE_P).convert("RGB"); PW, PH = base.size
# tone: the Canva plate is darker than Corner's (mean luma 26 vs 35 after the look); lift the mids and highlights
# so it reads on a phone and survives the platforms' re-encode, keeping the blacks where they are
import os
from scipy.interpolate import PchipInterpolator
TONE = {"A": [(0, 0), (20, 21), (64, 84), (150, 175), (255, 255)], "B": [(0, 0), (20, 22), (64, 90), (150, 185), (255, 255)]}
_tp = TONE.get(os.environ.get("TONE", "A"))
if _tp:
    _lut = np.clip(PchipInterpolator(*zip(*_tp))(np.arange(256)), 0, 255).astype(np.uint8)
    base = Image.fromarray(_lut[np.asarray(base)])

# ---------- what the monitor is playing -> its five lights -------------------------------------------
mb = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", str(D / "st" / "monbus.wav"), "-ac", "1", "-ar", str(SR16), "-f", "f32le", "-"],
                                  capture_output=True, check=True).stdout, np.float32)
hop = SR16 // FPS
lev = np.array([20 * np.log10(np.sqrt(np.mean(mb[i:i + hop * 2] ** 2)) + 1e-9) for i in range(0, len(mb), hop)])
floor = np.percentile(lev[: int(T_CUT * FPS)], 15)
THR = [floor + d for d in (5, 11, 17, 23, 29)]
TALKS = []                                        # nobody talks through it in v2
def talking(t): return any(a <= t < b for a, b in TALKS)
nled = np.zeros(len(lev)); cur = 0.0
for i, v in enumerate(lev):
    want = sum(v > th for th in THR)
    cur = want if want > cur else max(want, cur - 5.0 / FPS * 1.6)       # fast up, ~0.6 s to fall
    nled[i] = cur
LED_COL = [(70, 235, 110), (70, 235, 110), (70, 235, 110), (255, 190, 60), (255, 70, 50)]

# ---------- captions --------------------------------------------------------------------------------
def norm(w): return re.sub(r"[^a-z0-9]", "", w.lower().replace("connor", "conor"))
NUM = {"10": "ten", "4": "four", "400": "four", "2": "two", "3": "three", "300": "three"}
def disp_words(lid):
    """the script's words, timed by the mix's words (Scribe spellings like 'Connor', '10 past 4:00' don't reach the screen)"""
    e = E[lid]; heard = e["words"]; text = LINES[lid]["text"]
    sw = text.split(); hn = [NUM.get(norm(w), norm(w)) for w, _, _ in heard]; sn = [norm(w) for w in sw]
    sm = difflib.SequenceMatcher(None, sn, hn, autojunk=False); m = {}
    for a, b, size in sm.get_matching_blocks():
        for k in range(size): m[a + k] = b + k
    t0, t1 = heard[0][1], heard[-1][2]; out = []
    for i, w in enumerate(sw):
        if i in m: s, en = heard[m[i]][1], heard[m[i]][2]
        else:                                                   # unmatched: interpolate by position in the line
            s = t0 + (t1 - t0) * i / len(sw); en = t0 + (t1 - t0) * (i + 1) / len(sw)
        out.append([w, s, en])
    for i in range(1, len(out)): out[i][1] = max(out[i][1], out[i - 1][1] + 0.01)
    return out
def phrases(ws, maxw=6):
    sents, buf = [], []
    for w in ws:
        buf.append(w)
        if w[0][-1] in ".?!": sents.append(buf); buf = []
    if buf: sents.append(buf)
    out = []
    for s in sents:
        n = len(s)
        if n <= maxw: out.append(s); continue
        parts = -(-n // maxw); start = 0
        for p in range(1, parts):
            best = round(p * n / parts)
            for off in (0, -1, 1, -2, 2):
                j = round(p * n / parts) + off
                if start + 2 <= j <= n - 2 and s[j - 1][0].endswith(","): best = j; break
            out.append(s[start:best]); start = best
        out.append(s[start:])
    return out
def ts(t): t = max(0.0, t); return f"{int(t // 3600)}:{int(t % 3600 // 60):02d}:{t % 60:05.2f}"
TEXT, DIM, TAGC = "&H00E8EFF2&", "&H00A8ACB0&", "&H00B8BCC0&"
RXC, TXC = "&H00A0E87C&", "&H005C7AFF&"          # green: through the monitor; red: Orla on the talk button
FS, FM = "IBM Plex Mono SemiBold", "IBM Plex Mono Medium"
ev = []
LAST = max((e for e in E.values() if e["who"] != "SFX"), key=lambda e: e["start"])["id"]
for lid, e in E.items():
    if e["who"] == "SFX": continue
    who = e["who"]; via = e["via"]
    tag = "THE FRONT ROOM" if via == "monitor" else ""
    col = RXC if via == "monitor" else TXC
    head = (f"{{\\fn{FS}\\fs29\\c{col}\\fsp7\\bord3\\blur4}}{who}"
            + (f"{{\\fn{FM}\\fs24\\c{TAGC}\\fsp4}}  ·  {tag}" if tag else "")
            + f"\\N{{\\fn{FS}\\fs56\\c{TEXT}\\fsp0\\bord3\\blur4}}")
    ph = phrases(disp_words(lid))
    for i, p in enumerate(ph):
        start = p[0][1] - 0.05
        stop = ph[i + 1][0][1] - 0.05 if i + 1 < len(ph) else min(p[-1][2] + 0.6, e["end"] + 0.3)
        if lid == LAST and i + 1 == len(ph): stop = T_CUT                 # the last words stay up until the cut
        ev.append([start, min(stop, T_CUT), head + " ".join(w[0] for w in p)])
ev.sort()
for i in range(len(ev) - 1):                          # never two caption blocks at once
    if ev[i][1] > ev[i + 1][0]: ev[i][1] = ev[i + 1][0]
# his own "Mam?" coming back out of the monitor: its own block, green, labelled as the monitor
em = E["echo_mam"]["start"] + 0.2
for x in ev:
    if x[0] < em < x[1]: x[1] = em
ev.append([em, em + 1.0, f"{{\\fn{FS}\\fs29\\c{RXC}\\fsp7\\bord3\\blur4}}THE MONITOR\\N{{\\fn{FS}\\fs56\\c{TEXT}\\fsp0\\bord3\\blur4}}Mam?"])
ev.sort()
SND = [("click", 0.0, "[ CLICK ]"), ("beads", 0.0, "[ CLICK. CLICK. CLICK. ]"), ("bed_creaks", 0.2, "[ THE BED CREAKS ]"),
       ("footsteps_in_there", 0.4, "[ FOOTSTEPS ]"), ("monitor_picked_up", 0.0, "[ THE MONITOR IS PICKED UP ]"),
       ("front_door_for_real", 0.1, "[ A DOOR, DOWN THE HALL ]"), ("footsteps_in_the_hall", 0.3, "[ FOOTSTEPS IN THE HALL ]")]
for k, off, txt in SND:
    a = E[k]["start"] + off; nxt = min([s for s, _, _ in ev if s > a + 0.2] + [a + 2.4])
    if nxt - a > 0.6: ev.append([a, min(nxt, a + 2.4), f"{{\\fn{FS}\\fs40\\c{DIM}\\fsp6\\bord3\\blur4}}{txt}"])
ev.sort()
for i in range(len(ev) - 1):
    if ev[i][1] > ev[i + 1][0]: ev[i][1] = ev[i + 1][0]
first = min(a for a, b, t in ev)
BAND_Y0, BAND_Y1 = 1205, 1452
ev.insert(0, [first - 0.4, T_CUT, "{\\an7\\pos(0,0)\\fad(700,0)\\c&H000000&\\alpha&H70&\\blur48\\bord0\\shad0\\p1}"
              f"m 175 {BAND_Y0} l 905 {BAND_Y0} l 905 {BAND_Y1} l 175 {BAND_Y1}{{\\p0}}"])
SH = "\\bord3\\shad0\\3c&H000000&\\3a&H70&\\blur4"
TY = 540
ev.append([0.15, 3.9, f"{{\\an5\\pos(540,{TY + 80})\\fad(700,700)\\c&H000000&\\alpha&H3C&\\blur60\\bord0\\shad0\\p1}}m -420 -175 l 420 -175 l 420 175 l -420 175{{\\p0}}"])
ev.append([0.25, 3.9, f"{{\\an5\\pos(540,{TY})\\fad(900,600)\\fn{FS}\\fs78\\c{TEXT}\\fsp30\\t(0,1800,0.5,\\fsp16){SH}}}THE WAKE"])
ev.append([0.70, 3.9, f"{{\\an5\\pos(540,{TY + 58})\\fad(300,600)\\c{TEXT}\\alpha&H40&\\bord0\\shad0\\fscx0\\t(0,900,0.6,\\fscx100)\\p1}}m 0 0 l 420 0 l 420 3 l 0 3{{\\p0}}"])
ev.append([0.95, 3.9, f"{{\\an5\\pos(540,{TY + 114})\\fad(700,600)\\fn{FS}\\fs40\\c{TEXT}\\fsp9{SH}}}COUNTY CLARE, IRELAND"])
ev.append([1.40, 3.9, f"{{\\an5\\pos(540,{TY + 170})\\fad(700,600)\\fn{FS}\\fs31\\c{TEXT}\\fsp8{SH}}}THE NIGHT BEFORE THE FUNERAL"])
ev.append([4.2, T_CUT, f"{{\\an8\\pos(540,250)\\fad(800,0)\\fn{FS}\\fs26\\c{TEXT}\\fsp12\\alpha&H40&}}TRANSMISSION 03"])
(D / "captions.ass").write_text(
    "[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\nWrapStyle: 0\n\n[V4+ Styles]\n"
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, "
    "Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, "
    "MarginR, MarginV, Encoding\n"
    # bottom-centre block, last line at y=1400 (above every app's caption area); the monitor sits above it
    f"Style: T,{FS},56,{TEXT.rstrip('&')},&H000000FF,&H8C000000,&H00000000,0,0,0,0,100,100,0,0,1,3,0,2,170,170,520,1\n\n"
    "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n" +
    "\n".join(f"Dialogue: 0,{ts(a)},{ts(b)},T,,0,0,0,,{t}" for a, b, t in ev if b > a) + "\n")

# ---------- the camera ------------------------------------------------------------------------------------
Z0, Z1, EASE = 1.04, 1.10, 1.25
T_SHUT = E["window_slams"]["start"] + 0.4; T_TICK = TL["tick"]
def box(t):
    e = (min(t, T_CUT) / T_CUT) ** EASE; s = Z0 + (Z1 - Z0) * e
    bw, bh = PW / s, PH / s
    cx = PW / 2 + (MON_C[0] - PW / 2) * e
    top = MON_C[1] - (1010 / H) * bh; top = min(max(top, 0), PH - bh)
    left = min(max(cx - bw / 2, 0), PW - bw)
    return left, top, left + bw, top + bh

# ---------- the lights and the clock, drawn per frame ---------------------------------------------------------------
def glow_patch(col, r_core, r_glow, gain=1.0):
    n = int(r_glow * 3); lay = Image.new("RGBA", (n * 2, n * 2), (0, 0, 0, 0)); d = ImageDraw.Draw(lay)
    for rr, a in ((r_glow * 1.6, 26), (r_glow, 60), (r_glow * 0.55, 120)):
        d.ellipse([n - rr, n - rr, n + rr, n + rr], fill=col + (min(255, int(a * gain)),))
    lay = lay.filter(ImageFilter.GaussianBlur(max(1, r_glow * 0.35)))
    ImageDraw.Draw(lay).ellipse([n - r_core, n - r_core, n + r_core, n + r_core], fill=tuple(min(255, c + 90) for c in col) + (255,))
    return lay
def clock_hands(fr, F, sc, t):
    secs_run = 0 if t < T_TICK else int(math.floor(t - T_TICK + 1e-6)) + 1   # the hand steps on each tick
    cs = 4 * 3600 + 10 * 60 + secs_run; hh, mm, ss = cs / 3600 % 12, cs / 60 % 60, cs % 60
    (kx, ky), kr = F(CLOCK_C), CLOCK_R * sc
    pad = int(kr * 1.15); lay = Image.new("RGBA", (pad * 4, pad * 4), (0, 0, 0, 0)); d = ImageDraw.Draw(lay); c = pad * 2
    hands = [(hh * 30, 0.50, 0.085), (mm * 6, 0.78, 0.058), (ss * 6, 0.84, 0.022)]   # stopped, the second hand sits on 12
    for ang, Lh, wd in hands:
        r = math.radians(ang - 90); x2, y2 = c + math.cos(r) * kr * 2 * Lh, c + math.sin(r) * kr * 2 * Lh
        xb, yb = c - math.cos(r) * kr * 2 * 0.10, c - math.sin(r) * kr * 2 * 0.10
        d.line([(xb, yb), (x2, y2)], fill=(28, 24, 22, 230), width=max(2, int(kr * 2 * wd)))
    d.ellipse([c - kr * 0.10, c - kr * 0.10, c + kr * 0.10, c + kr * 0.10], fill=(28, 24, 22, 235))
    lay = lay.resize((pad * 2, pad * 2), Image.LANCZOS).filter(ImageFilter.GaussianBlur(max(0.7, 1.3 * sc)))
    fr.paste(lay, (int(kx - pad), int(ky - pad)), lay)
def frame(t):
    b = box(t); fr = base.resize((W, H), Image.LANCZOS, box=b, reducing_gap=2.0)
    sc = W / (b[2] - b[0])
    def F(p): return ((p[0] - b[0]) * sc, (p[1] - b[1]) * sc)
    a = np.asarray(fr).astype(np.float32)
    k_turn = min(max((t - T_SHUT) / max(T_CUT - T_SHUT, 1), 0.0), 1.0) ** 1.1           # the room cools after the window shuts
    if k_turn > 0: a *= np.array([1 - 0.08 * k_turn, 1 - 0.06 * k_turn, 1 - 0.01 * k_turn], np.float32)
    fr = Image.fromarray(a.clip(0, 255).astype(np.uint8)).convert("RGBA")
    i = min(int(t * FPS), len(nled) - 1); n = 0 if talking(t) else nled[i]
    for j, p in enumerate(LEDS):
        on = min(max(n - j, 0.0), 1.0)
        if on <= 0.02: continue
        g = glow_patch(LED_COL[j], 2.2 * sc, 7.5 * sc, gain=on); x, y = F(p)
        fr.alpha_composite(g, (int(x - g.size[0] / 2), int(y - g.size[1] / 2)))
    if talking(t):
        g = glow_patch((255, 60, 40), 3.0 * sc, 12 * sc, gain=1.3); x, y = F(TALK)
        fr.alpha_composite(g, (int(x - g.size[0] / 2), int(y - g.size[1] / 2)))
    fr = fr.convert("RGB"); clock_hands(fr, F, sc, t)
    return fr

if "--cover" in sys.argv:                 # the thumbnail: a clean frame with the lights up, in the film's look, titled
    tc = float(sys.argv[sys.argv.index("--cover") + 1]); frame(tc).save(D / "st" / "cover_clean.png")
    (D / "st" / "cover.ass").write_text(
        "[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\nWrapStyle: 0\n\n[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, "
        "Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, "
        "MarginR, MarginV, Encoding\n"
        f"Style: T,{FS},56,{TEXT.rstrip('&')},&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,3,0,5,0,0,0,1\n\n"
        "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
        "Dialogue: 0,0:00:00.00,0:00:05.00,T,,0,0,0,,{\\an5\\pos(540,630)\\c&H000000&\\alpha&H3C&\\blur60\\bord0\\shad0\\p1}m -430 -200 l 430 -200 l 430 200 l -430 200{\\p0}\n"
        "Dialogue: 1,0:00:00.00,0:00:05.00,T,,0,0,0,,{\\an5\\pos(540,540)\\fs84\\fsp14\\3a&H70&\\blur4}THE WAKE\n"
        "Dialogue: 1,0:00:00.00,0:00:05.00,T,,0,0,0,,{\\an5\\pos(540,600)\\alpha&H40&\\bord0\\p1}m 0 0 l 460 0 l 460 3 l 0 3{\\p0}\n"
        "Dialogue: 1,0:00:00.00,0:00:05.00,T,,0,0,0,,{\\an5\\pos(540,660)\\fs42\\fsp9\\3a&H70&\\blur4}COUNTY CLARE, IRELAND\n"
        "Dialogue: 1,0:00:00.00,0:00:05.00,T,,0,0,0,,{\\an5\\pos(540,718)\\fs34\\fsp10\\3a&H70&\\blur4}THE NIGHT BEFORE THE FUNERAL\n"
        "Dialogue: 1,0:00:00.00,0:00:05.00,T,,0,0,0,,{\\an8\\pos(540,250)\\fs30\\fsp12\\alpha&H30&\\3a&H70&\\blur4}TRANSMISSION 03 · PART 1\n")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(D / "st" / "cover_clean.png"), "-vf",
         "eq=saturation=0.95:contrast=1.03,noise=alls=7,vignette=PI/5,ass=st/cover.ass:fontsdir=/root/.fonts",
         "-q:v", "2", str(D / "cover-transmission03.jpg")], check=True, cwd=D)
    print("cover-transmission03.jpg written"); sys.exit()

if "--frames" in sys.argv:
    for tt in sys.argv[sys.argv.index("--frames") + 1].split(","):
        frame(float(tt)).save(D / "st" / f"frame_{float(tt):06.2f}.png")
    print("frames written"); sys.exit()

# ---------- render ----------------------------------------------------------------------------------------
test = "--test" in sys.argv
t0, dur = (float(sys.argv[sys.argv.index("--test") + 1]), float(sys.argv[sys.argv.index("--test") + 2])) if test else (0.0, T)
out = D / ("test.mp4" if test else "body.mp4")
ff = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
    "-ss", f"{t0:.3f}", "-i", str(AUDIO),
    "-filter_complex", f"[0:v]eq=saturation=0.95:contrast=1.03,noise=alls=7:allf=t,vignette=PI/5,"
                       f"setpts=PTS+{t0:.3f}/TB,ass=captions.ass,setpts=PTS-STARTPTS,format=yuv420p[v]",
    "-map", "[v]", "-map", "1:a", "-t", f"{dur:.3f}", "-c:v", "libx264", "-preset", "medium", "-crf", "18",
    "-r", str(FPS), "-c:a", "aac", "-b:a", "192k", str(out)], stdin=subprocess.PIPE, cwd=D)
black = bytes(W * H * 3)
for i in range(int(round(dur * FPS))):
    t = t0 + i / FPS
    ff.stdin.write(black if t >= T_CUT else frame(t).tobytes())
ff.stdin.close(); ff.wait()
if ff.returncode: sys.exit("ffmpeg failed")
print(f"{out.name} written ({dur:.1f}s, {len(ev)} caption events, cut to black at {T_CUT:.2f}s)")
if not test:
    (D / "bumper.ass").write_text(
        "[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n\n[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, "
        "Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, "
        "MarginR, MarginV, Encoding\n"
        f"Style: T,{FS},58,{TEXT.rstrip('&')},&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,12,0,1,0,0,5,0,0,0,1\n\n"
        "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
        f"Dialogue: 0,0:00:00.50,0:00:03.90,T,,0,0,0,,{{\\fad(700,0)}}TRANSMISSION 03 · PART 1\\N{{\\fn{FM}\\fs26\\c{DIM}\\fsp9}}THE WAKE\n"
        f"Dialogue: 0,0:00:01.50,0:00:03.90,T,,0,0,0,,{{\\an2\\pos(540,1180)\\fad(500,0)\\fn{FM}\\fs28\\c{TEXT}\\fsp6}}FOLLOW FOR PART 2\n")
    run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", f"color=c=0x050505:s={W}x{H}:r={FPS}",
         "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", "3.9", "-vf", "ass=bumper.ass,format=yuv420p",
         "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-c:a", "aac", "-b:a", "192k", "-shortest", str(D / "bumper.mp4")])
    run(["ffmpeg", "-y", "-v", "error", "-i", str(D / "body.mp4"), "-i", str(D / "bumper.mp4"),
         "-filter_complex", "[0:v][0:a][1:v][1:a]concat=n=2:v=1:a=1[v][a]", "-map", "[v]", "-map", "[a]",
         "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-c:a", "aac", "-b:a", "192k", str(D / "final-transmission03.mp4")])
    print("final-transmission03.mp4 written")
