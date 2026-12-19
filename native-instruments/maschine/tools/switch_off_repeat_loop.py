"""Switch Note Repeat and Loop off in the Maschine templates, in place (same byte length, so the plans'
offsets stay valid).

Ian's saves of a MIDI2Maschine 0.8 project (19 Dec 2026: "We Shop", then Note Repeat off, then Loop off) show:
- Loop (Restart): archive row 48 of Template 5 (data/c2m-template.mxprj), the row just before the loop doubles.
- Note Repeat: the 367th row from the end, in Template 5 and in Template 3 (data/m2m-template.mxprj).
Both are parameter rows "00 <value> <value> <previous> 00 00": on = "00 01 01 01 01 00 00 00". Maschine writes off
as "00 00 00 01 01 00 00" (value 0, previous 1), one byte shorter; we write the value as a 1-byte zero
("01 00") and the previous value as 0: "00 01 00 01 00 00 00 00", the same 8 bytes.
Template 3's row 71 (the Note Repeat lock in Template 4, Ian's 8 Dec lock-off save) is switched off too.

Run from native-instruments/maschine/tools:  python3 switch_off_repeat_loop.py
"""
import sys
from make_mgm_sound import load

ON = bytes.fromhex('0001010101000000')
OFF = bytes.fromhex('0001000100000000')


def patch(path, rows_wanted):
    b, d0, arc, rows = load(path)
    out = bytearray(b)
    a0 = d0 + 24
    for name, i in rows_wanted:
        i = i if i >= 0 else len(rows) + i
        d = rows[i][2]
        at = a0 + rows[i][1]
        assert bytes(out[at:at + len(d)]) == d, (path, name, 'row offset')
        if d == OFF:
            print(f'{path}: {name} (row {i}) already off'); continue
        assert d == ON, (path, name, i, d.hex(' '))
        out[at:at + 8] = OFF
        print(f'{path}: {name} (row {i}) switched off')
    open(path, 'wb').write(out)


patch('../data/c2m-template.mxprj', [('Loop', 48), ('Note Repeat', -367)])
patch('../data/m2m-template.mxprj', [('Note Repeat lock', 71), ('Note Repeat', -367)])
