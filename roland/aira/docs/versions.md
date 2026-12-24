# AIRA Compact versions

| Tool | Version | Date | Notes |
|---|---|---|---|
| MIDI2Aira | 0.10.1 | 24 Dec 2026 | Load step and help, see `docs/load-step-handoff.md`: a file dropped anywhere on the page loads, a wrong kind of file gets a message with links, the load box shrinks to one line after a load, long help is behind i buttons. The conversion is unchanged. |
| MIDI2Aira | 0.10 | 20 Dec 2026 | S-1 octave switch (Ian): the download sets the sound's VCO RANGE to 8' (the preview's pitch, `PREVIEW_RANGE` in s1-core.js) moved by the switch (−3..+2 = 64'..2'), pattern TRANSPOSE 0; "The sound's own range" keeps it. Preview and part ▶ follow the switch. 8' = written MIDI pitch is untested by ear. |
| MIDI2Aira | 0.9.1 | 20 Dec 2026 | Bars follow the meter most of the song is in (shared `mainMeter`/`alignToMeter` in midifile.js), not the first one: Ian's Wii Shop (3/4 + 2/4 lead-in, then 4/4) now cuts on 4/4 bars. |
| MIDI2Aira | 0.9 | 20 Dec 2026 | Polyphony shown: Max notes column per part (most notes at once in the MIDI file), and an S-1 line with the most notes on a step, steps over 4 and notes left out (4 loudest stay, Ian). |
| MIDI2Aira | 0.8.1 | 20 Dec 2026 | Status text: restoring has worked on Ian's S-1 and T-8. Menu: MIDI2Aira listed once (Make for AIRA Compact); s1DECK and s1_2MIDI planned pages. |
| MIDI2Aira | 0.8 | 20 Dec 2026 | Ian's first test worked. A blank 2-bar pattern after the song on every machine; the machine buttons are T8 / S1 / J6 / P6, with Dr / Bs for a T-8 part beside its MIDI channel; ▶ on each part plays it from the MIDI file (16 bars from Start at bar). |
| MIDI2Aira | 0.7.1 | 20 Dec 2026 | Step 5: the S-1 restores just the files given (partial sets work, per a patch pack's install notes). |
| MIDI2Aira | 0.7 | 20 Dec 2026 | MIDI2t8 0.6 grown into MIDI2Aira (old URL redirects): Dr / Bs / S1 part buttons (J6, P6 placeholders); S-1 patterns in the same slots and lengths as the T-8's, up to 4 notes a step with velocity, gate and ties; one S-1 sound for the song from the user's S-1 backup (or the blank INIT sound), Poly when the part has chords; S-1 row in the preview and editor (not editable yet); one zip per machine. S-1 side untested on hardware. Earlier versions: roland/t-8/docs/versions.md. |
