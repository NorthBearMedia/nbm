# TRANSMISSION 03 — "THE WAKE" (Part 1) — draft v2 (after 6 QC passes on v1)

Brief (user, 3 Dec, away for a day): a new video in the same style as Corner; NOT the transport one; make it
scary; QC it to death; script, audio, video, cover; then hand it over to check. No posting/scheduling.

Why this story: Corner (Irish farm, family, radio, Co. Mayo) is the user's best. Irish voices act best on v3.
Real folklore + a real county for the title card (the 2025 hits were real places). Every scare is a SOUND in
another room heard through a device on the kitchen table (TRANSMISSION), and the thing is never described.
Built on real Irish wake customs: the body is never left alone the first night; the clocks are stopped at the
time of death; a window is left open so the soul can leave; rosary beads in the hands.

POV: the farmhouse kitchen, 3 a.m. On the table, a baby monitor's parent unit (talk-back button). Its other
half is in the front room ("the good room") where Nana is laid out. Conor (20s) sits with her. Orla (30s, his
sister) is in the kitchen. Mam is asleep upstairs. County Clare.

[Kitchen. Wind outside. The monitor hisses; through it the front room: the open window, a curtain stirring.]
CONOR (monitor): Orla? You there?
ORLA (talk button): I'm here. What's wrong?
CONOR: She's looking at me.
ORLA: Her eyes are closed, Conor.
CONOR: I know. She's still looking at me.
ORLA: [laughs] You're some eejit.
CONOR: It's so quiet in here. Even the clock's stopped.
ORLA: Mam stopped it. Ten past four. When she passed.
CONOR: Can I not leave her on her own for a bit? She's not going anywhere.
ORLA: You never leave them on their own the first night. Nana always said.
CONOR: Said what?
ORLA: That something comes and swaps them.
CONOR: ...Swaps them for what?
ORLA: I don't know, Conor, I was nine.
CONOR: And the window? I'm freezing in here.
ORLA: It stays open. To let her soul out.
CONOR: Grand. I'll freeze, so.
CONOR: I need the toilet.
ORLA: Hold it.
CONOR: I can't hold it. Two minutes. She'll be grand.
ORLA: Conor—
[His chair. His steps. The door. Then only the room: the wind through the open window, the curtain.]
[A long moment. Then the sash window slides down, slowly, and shuts. The wind stops. Silence.]
ORLA (talk button, small): Conor? ...Is that you?
[Nothing. Then the door; his steps back in.]
CONOR: Who shut the window?
ORLA: I thought that was you.
CONOR: I was in the jacks.
ORLA: The cords are gone on it. It's always dropping. Open it again.
[The sash dragged up. The wind back.]
[Tick. Tick. Tick. A clock, in the front room.]
CONOR: Orla. The clock's going.
ORLA: It can't be.
CONOR: It's going.
[Tick. Tick. And under it, a small click. Another. Slow. Beads.]
CONOR (whisper): That's her beads.
ORLA: What?
CONOR: Her rosary. In her hands. I can hear it.
ORLA: Look at her.
CONOR: I'm at the window. I'm not turning round.
ORLA: Conor, come in here to me. Now.
CONOR: I can't leave her on her own.
ORLA: Conor... she's not on her own.
[The beads stop. A long, slow creak from the bed, like weight shifting. Tick.]
ORLA: Conor?
[Nothing. Tick.]
ORLA: I'm coming in.
[Her chair. The kitchen door. Her steps going away down the hall.]
[On the monitor: the front-room door opens.]
ORLA (on the monitor, in the room): Conor?
CONOR (on the monitor, a whisper): Don't look at her.
[Tick.]
ORLA (on the monitor): ...That's not Nana.
CUT. — PART 1 / FOLLOW FOR PART 2

## QC passes on v1 -> v2
1 Clarity: "to let her out" -> "to let her soul out"; "when she went" -> "when she passed" (international ears);
  the stopped clock is planted early and calmly, so the ticking needs no explaining when it comes.
2 Dread: first event (the window) at ~40 s; then a new wrong thing every ~8-10 s: window, clock, beads,
  "she's not on her own", the creak, Orla goes in, the line. Hook inside 5 s ("She's looking at me").
3 Natural speech: Irish but not stage-Irish (eejit, grand, so, the jacks, come in here to me). No AI phrasing.
4 Originality: not Crest's copied voice, not Corner's knocks/lights, not Monitor's stairs, not Passenger.
5 Scare: added the bed creak after the beads stop (the body moving, never described), and Conor's
  "Don't look at her" so the opening joke ("She's looking at me") pays off at the end and we know he's alive.
6 Logic: the window closes while Conor is out of the room (the rule broken = something came in and shut it
  behind it); he reopens it and stays at the window, which is why he's facing away when the beads start;
  Orla's talk-back into the empty room ("Is that you?") gets no answer.
Target ~95 s + 3 s warning + 4 s end card. Two voices (Irish), no breathing sounds anywhere (user, Passenger).

## Build + QC (audio draft 2, video v2)
Audio (wake_audio.py): 130.5 s incl. 2 s black tail; -14 LUFS social master, peaks -1 dBFS (limiter).
- Scribe on the master: every line present and right; audio-event tags show door / window / clock where
  they should be and no breathing anywhere.
- Clock ticks raised 4 dB (peak -12.5 dBFS against a -35 dB room) so they cut through the wind once the
  window is open again; bead clicks +3 dB. First event (the window) at 54.6 s; first tick 76.5 s.
- Tried iron bedsprings instead of the wooden creak (Scribe tags the creak "door creaks"); the takes weren't
  clearly better, so the creak stays and the caption names it: [ THE BED CREAKS ].
Video (wake_video.py): Canva plate (kitchen, 3 a.m., Mass cards, sandwiches in cling film, a bottle, the
parent unit, a black hallway through the door, a wall clock). Kept real like Corner:
- the five sound lights follow what the monitor plays (st/monbus.wav); while Orla holds talk they go dark
  and the talk button glows red; they go dark when the window shuts (the wind stops);
- the plate's clock hands painted out and redrawn stopped at ten past four (all the clocks are stopped);
  it starts on the first tick, the second hand stepping with every tick;
- a frozen wisp of steam painted out (it would have given the still away);
- tone lifted to Corner's level (mean luma 36 vs Corner 35; it was 26), push-in 1.04 -> 1.10;
- captions in Corner's style, script spelling (not Scribe's "Connor"), word-timed, last line held to the cut;
  sound captions only for the four scares.
