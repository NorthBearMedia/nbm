# TRANSMISSION 03 — "THE WAKE" v2 (Part 1)

Why v2 (user, 4 Dec, watched v1 cold): "I can't say that it scared me." Then, on my first rework pitch: "Doesn't
really make sense as to why they're talking to each other through a baby monitor."
v1's problems: first event at 0:54 (Corner: 0:20); quiet, polite scares (window, clock, beads, creak); Conor
reporting the scares; the danger never came towards us; and two adults chatting over a monitor made no sense.

v2: they never talk through it. They're meant to sit up with Nana all night; Conor's shortcut is the baby monitor
in with her while they sit in the kitchen with the parent unit between them. That's the rule they break. The monitor
does what monitors do: it listens. The ending comes out of the device itself: when its two halves get close they
howl (taught in the first second), so when it starts playing the kitchen back to them, the other half is at the door.

0:00 HOWL (the halves near each other, Conor carrying his past the table). ORLA: Conor! Get that yoke away from this one!
     The howl dies as he walks off; the monitor plays his steps, the front-room door, the open window.
     CONOR (on the monitor, to the body): There you are now, Nana. You're not on your own.
0:10 He comes back. ORLA: We're not supposed to leave her on her own. / CONOR: She's not on her own. We're listening.
     / That's not the same thing. / It's three in the morning, Orla. She's not going anywhere. [a click; nobody hears it]
     / Nana always said. The first night, you never leave them. / Why the first night? / She never said.
0:29 A click on the monitor. ORLA: What was that? / CONOR: The curtain.
0:34 The window in there SLAMS. ORLA: Jesus, Mary and Joseph! / CONOR: It's the window. The cords are gone on it.
     / ORLA: That window's to let her soul out. Go in and open it. / CONOR: I will. In a minute.
0:46 Beads, one at a time. ORLA: Conor. / I hear it. / Somebody's saying the rosary. / There's nobody in there.
     / Then who's saying it?  [the beads stop]
0:59 The bed creaks. Slow steps across the floor, towards the monitor. ORLA: Is that Mam? / CONOR: Mam's upstairs.
     She took a tablet.
1:09 The monitor is picked up (loud, close). 1:12 The front-room door, on the monitor and, faintly, for real.
1:14 Steps down the hall, on the monitor and for real, closer. CONOR (calling): Mam?  ...the monitor: "Mam?"
1:20 The steps stop outside the door. ORLA: Conor... why can I hear us?  It comes back out of the monitor, rings,
     and howls. CUT at the top of the howl. — PART 1 / FOLLOW FOR PART 2

Not Crest's ending (a copied voice) or Corner's (knocks, lights out): the voices come back because the monitor is at
the door, and the device's own howl is the scream. Nothing is shown or described. No breathing sounds.

## Build + QC
- Voices: same cast (Rory / Labhaoise); six eleven_v3 dialogue takes, Scribe-cut, scored; every line word-right in
  all six; Irish margin +0.12..+0.29 on every take.
- Sounds: new slam, steps (carried, slow, hall), set-down, pick-up; front room, door, bed, beads from v1. The howl:
  howl.py (the real feedback loop for the echoes and the ringing; a clean tone for the howl itself).
- Fixed in QC: the loop's filter peaked at 2x unity, so it howled on its own (normalised); the echoed "Mam?" sat
  19 dB under the real one and overlapped it (now 7 dB under, 0.42 s later: a separate repeat); the end howl 3 dB down.
- Scribe on the master: every line, plus footsteps / door / thud / "high-pitched tone" where they should be.
- 87.4 s incl. 2 s black; -14 LUFS.
