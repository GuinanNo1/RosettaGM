#!/usr/bin/env python3
"""Read-only dumper for Maschine 2 project files (.mxprj).

usage: python3 mxprj_dump.py <project.mxprj> [--rows A B] [--json]

Prints what we can decode so far: the NI container tree, the Maschine
version that saved the file, the project name and tempo, the sounds with
their sample paths and plug-ins, the per-sound note lists and the patterns
that use them. Layout notes: ../docs/maschine-file-format.md. Everything
past the container is heuristic (see that file) and only reads.

Written for RosettaGM (MPL-2.0). No third-party code is used.
"""
import json, re, struct, sys

CHUNK_TYPES = {
    1: 'Terminator', 3: 'BNI sound preset', 4: 'BNI sound header', 100: 'Bank',
    101: 'Authoring application', 102: 'Bank container', 103: 'Preset container',
    104: 'Binary chunk', 106: 'Authorization', 108: 'Soundinfo', 109: 'Preset chunk',
    110: 'External file reference', 111: 'Resources', 112: 'Audio sample',
    113: 'Internal resource reference', 114: 'Picture', 115: 'Subtree',
    116: 'Encryption', 117: 'App specific', 118: 'Container root',
    120: 'Automation parameters', 121: 'Controller assignments', 122: 'Module',
    123: 'Module bank'}
APPS = {1: 'Guitar Rig', 2: 'Kontakt', 4: 'Reaktor', 5: 'Maschine', 7: 'Massive',
        8: 'FM8', 9: 'Battery', 10: 'Komplete Kontrol'}

u32 = lambda b, o: struct.unpack_from('<I', b, o)[0]
u64 = lambda b, o: struct.unpack_from('<Q', b, o)[0]


# ---------------------------------------------------------------- container
def read_item(b, o):
    """An 'hsin' item: u64 size, u32 1, 'hsin', u32 1, u32 0, 16-byte id,
    a stack of DSIN chunks, u32 version, u32 child count, children."""
    size = u64(b, o)
    if b[o + 12:o + 16] != b'hsin':
        raise ValueError('no hsin item at %#x' % o)
    item = {'offset': o, 'size': size, 'id': b[o + 24:o + 40].hex(), 'chunks': [], 'children': []}
    p = read_chunks(b, o + 40, item['chunks'])
    item['version'], n = u32(b, p), u32(b, p + 4)
    p += 8
    for _ in range(n):
        idx, dom, ctype = u32(b, p), b[p + 4:p + 8][::-1].decode('latin1'), u32(b, p + 8)
        child = read_item(b, p + 12)
        child.update(index=idx, domain=dom, type=ctype)
        item['children'].append(child)
        p = p + 12 + child['size']
    return item


def read_chunks(b, o, out):
    """DSIN chunks nest: u64 size, 'DSIN', u32 type, u32 1, then the next
    chunk (unless this one is the terminator), then this chunk's data."""
    size = u64(b, o)
    ctype = u32(b, o + 12)
    p = o + 20
    if ctype != 1:
        p = read_chunks(b, p, out)
    data = b[p:o + size]
    ch = {'type': ctype, 'name': CHUNK_TYPES.get(ctype, str(ctype)), 'data': data}
    if ctype == 101:      # authoring application: u32 ver, u8 ?, u32 app, u32 ?, u32 len, UTF-16 version
        ch['app'] = APPS.get(u32(data, 5), u32(data, 5))
        n = u32(data, 13)
        ch['app_version'] = data[17:17 + 2 * n].decode('utf-16le')
    if ctype == 115:      # subtree: u32 ver, u8 compressed, then an item (or FastLZ data)
        if data[4] == 0:
            ch['subtree'] = read_item(data, 5)
        else:
            ch['compressed'] = True
    out.append(ch)
    return o + size


def walk(item, depth=0, lines=None):
    lines = [] if lines is None else lines
    pad = '  ' * depth
    tag = ' %s/%s' % (item.get('domain'), fourcc(item.get('type'))) if 'domain' in item else ''
    lines.append('%sitem%s size %d' % (pad, tag, item['size']))
    for ch in item['chunks']:
        extra = ''
        if 'app' in ch:
            extra = ' %s %s' % (ch['app'], ch['app_version'])
        lines.append('%s  chunk %s (%d bytes)%s' % (pad, ch['name'], len(ch['data']), extra))
        if 'subtree' in ch:
            walk(ch['subtree'], depth + 2, lines)
    for c in item['children']:
        walk(c, depth + 1, lines)
    return lines


def fourcc(t):
    if isinstance(t, int) and t > 0xffff:
        return struct.pack('>I', t).decode('latin1')
    return CHUNK_TYPES.get(t, str(t))


def find_chunks(item, ctype, found=None):
    found = [] if found is None else found
    for ch in item['chunks']:
        if ch['type'] == ctype:
            found.append(ch)
        if 'subtree' in ch:
            find_chunks(ch['subtree'], ctype, found)
    for c in item['children']:
        find_chunks(c, ctype, found)
    return found


# ---------------------------------------------------------------- archive
def enc(v):
    """Boost portable binary integer: a size byte, then that many LE bytes."""
    if v == 0:
        return b'\x00'
    n = (v.bit_length() + 7) // 8
    return bytes([n]) + v.to_bytes(n, 'little')


def tokens(d):
    """Read a run of portable integers; stop at anything that isn't one."""
    out, i = [], 0
    while i < len(d):
        n = d[i]
        if n <= 8:
            out.append(int.from_bytes(d[i + 1:i + 1 + n], 'little')); i += 1 + n
        elif n >= 0xf8:
            k = 256 - n
            out.append(-int.from_bytes(d[i + 1:i + 1 + k], 'little')); i += 1 + k
        else:
            break
    return out


def split_rows(arc, start):
    """Every tracked object gets the next object id, written inline, so the
    archive splits into rows at ids 1, 2, 3 ... Returns (oid, offset, bytes)."""
    rows, oid, pos = [], 1, start
    while True:
        e = enc(oid)
        j = arc.find(e, pos)
        if j < 0:
            break
        rows.append((oid - 1, pos, arc[pos:j]))
        pos = j + len(e)
        oid += 1
    rows.append((oid - 1, pos, arc[pos:]))
    return rows


STR_ROW = re.compile(rb'^\x00?\x01(.)(.*)$', re.S)
CLASS = re.compile(rb'([\x01\x02])(.{1,2}?)\x01(.)NI::MASCHINE::DATA::', re.S)


def short_string(d):
    m = STR_ROW.match(d)
    if m and m.group(1)[0] == len(m.group(2)) and all(32 <= c < 127 for c in m.group(2)):
        return m.group(2).decode()
    return None


def sample_paths(d):
    """Length-prefixed strings ending in an audio extension."""
    out = []
    for m in re.finditer(rb'\.(?:wav|aiff?|WAV|AIFF?)', d):
        end = m.end()
        for j in range(end - 5, max(end - 1024, 2), -1):
            if not 32 <= d[j] < 127:
                break
            n = end - j
            if (d[j - 2] == 1 and d[j - 1] == n) or (d[j - 3] == 2 and int.from_bytes(d[j - 2:j], 'little') == n):
                path = d[j:end].decode()
                out.append('f' + path if path.startswith('ile:///') else path)
                break
    return out


def decode(arc):
    info = {}
    if arc[1:24] != b'\x16serialization::archive':
        raise ValueError('not a Boost archive')
    info['boost_library_version'] = tokens(arc[24:26])[0]
    rows = split_rows(arc, 0x26)
    info['rows'] = len(rows)

    # class registry: the first pointer to each polymorphic class writes its id and name
    classes = {}
    for m in re.finditer(rb'\x01(.)NI::MASCHINE::DATA::([A-Za-z]+)', arc, re.S):
        name = m.group(2)[:m.group(1)[0] - 20].decode()
        k = m.start()
        cid = arc[k - 1] if arc[k - 2] == 1 else None
        classes[name] = cid
    info['classes'] = classes

    # project name: right after the header, a string (empty in older saves)
    m = re.search(rb'\x02\x00(?:\x01(.)|\x00)|\x00\x00\x00\x00\x01(.)', arc[0x26:0x50], re.S)
    if m:
        n = (m.group(1) or m.group(2) or b'\x00')[0]
        name = arc[0x26 + m.end():0x26 + m.end() + n]
        info['project_name'] = name.decode('utf-8', 'replace') if all(c >= 32 for c in name) else ''
    # tempo: the first float in the header that is written twice in a row
    for o in range(0x26, 0x200):
        v = struct.unpack_from('<f', arc, o)[0]
        if 20 <= v <= 1000 and arc[o:o + 4] == arc[o + 4:o + 8]:
            info['tempo'] = round(v, 3)
            break

    # sounds: a short name row followed within ~30 rows by a device class or a path
    sounds, patterns, cur = [], [], None
    for k, (oid, pos, d) in enumerate(rows):
        s = short_string(d)
        if s and s not in ('Default', 'None') and k > 40:
            look = b''.join(r[2] for r in rows[k + 1:k + 32])
            if b'NI::MASCHINE::DATA::' in look or sample_paths(look):
                cur = {'name': s, 'row': oid, 'samples': [], 'devices': [], 'sequences': {}}
                sounds.append(cur)
            elif s.startswith('Pattern') or rows[k + 4][2][:2] == b'\x00\x02':
                patterns.append({'name': s, 'row': oid, 'k': k})
        if cur is None:
            continue
        for path in sample_paths(d):
            if path not in cur['samples']:
                cur['samples'].append(path)
        for m in re.finditer(rb'NI::MASCHINE::DATA::([A-Za-z]+)', d):
            cur['devices'].append(m.group(1).decode())

    # note lists: rows ending in the NoteEvent class id; values three rows later
    nid = classes.get('NoteEvent')
    lid = None
    if nid is not None:
        cls = bytes([1, nid])
        last, cur_list = {}, {}
        bounds = [(s['row'], s) for s in sounds]
        def sound_for(oid):
            best = None
            for r, s in bounds:
                if r <= oid:
                    best = s
            return best
        for k, (oid, pos, d) in enumerate(rows):
            if k + 3 >= len(rows):
                continue
            if d.endswith(cls):
                t = tokens(d[:-2])
            elif b'NI::MASCHINE::DATA::NoteEvent' in d:      # first note: class name written here
                t = tokens(d[:d.index(cls + b'\x01\x1dNI::')])
            else:
                continue
            vals = tokens(rows[k + 3][2])
            if len(vals) < 4 or vals[0] != 0:
                continue
            ev = {'pos': t[-1] if t else 0, 'len': vals[1], 'note': vals[2], 'vel': vals[3]}
            # notes of one list sit four rows apart; a bigger gap starts a new list
            s = sound_for(oid)
            if s is None:
                continue
            prev = s['sequences'][cur_list[id(s)]][-1] if id(s) in cur_list else None
            if oid - last.get(id(s), -99) > 6 or (prev and ev['pos'] < prev['pos']):
                s['sequences'][oid] = []
                cur_list[id(s)] = oid
            s['sequences'][cur_list[id(s)]].append(ev)
            last[id(s)] = oid
    # a group's name row comes after its 16 sounds and just before its patterns
    groups = []
    for p in patterns:
        before = [x for x in sounds if x['row'] < p['row']]
        if before and before[-1] not in groups:
            groups.append(before[-1])
    for g in groups:
        g['kind'] = 'group'
    info['groups'] = []
    current = {'name': None, 'sounds': [], 'patterns': []}
    for x in sounds:
        if x.get('kind') == 'group':
            current['name'] = x['name']
            current['devices'] = x['devices']
            if x['sequences'] or x['samples']:   # a one-sound group: the sound shares the name row
                current['sounds'].append(dict(x, name=x['name'] + ' (sound)'))
            info['groups'].append(current)
            current = {'name': None, 'sounds': [], 'patterns': []}
        else:
            current['sounds'].append(x)
    if current['sounds']:
        info['groups'].append(current)
    info['sounds'] = [x for x in sounds if x.get('kind') != 'group']
    for p in patterns:
        k = p.pop('k')
        t = tokens(rows[k + 4][2])
        if len(t) >= 2:
            p['length_ticks'] = t[1]
    info['patterns'] = patterns
    return info, rows


def main(argv):
    if len(argv) < 2:
        print(__doc__); return 1
    b = open(argv[1], 'rb').read()
    root = read_item(b, 0)
    print('\n'.join(walk(root)))
    apps = find_chunks(root, 101)
    pre = find_chunks(root, 109)
    if not pre:
        print('no preset chunk'); return 1
    data = pre[0]['data']
    arc = data[24:24 + u32(data, 20)]          # u32 1, u32 1, u32 1, u64 size, u32 size, archive
    info, rows = decode(arc)
    info['maschine_version'] = apps[0]['app_version'] if apps else None
    if '--rows' in argv:
        i = argv.index('--rows'); a, z = int(argv[i + 1]), int(argv[i + 2])
        for oid, pos, d in rows[a:z]:
            print(oid, hex(pos), d[:64].hex(' '))
        return 0
    if '--json' in argv:
        print(json.dumps(info, indent=1)); return 0
    print('\nMaschine %s, Boost archive library version %s, %d object rows'
          % (info['maschine_version'], info['boost_library_version'], info['rows']))
    print('Project: %r   tempo: %s' % (info.get('project_name'), info.get('tempo')))
    print('Classes: ' + ', '.join('%s=%s' % kv for kv in info['classes'].items()))
    print('Note events: (position ticks):(note)/(velocity)/(length ticks), 960 ticks per quarter note')
    for g in info['groups']:
        print('\n== Group "%s" (group FX: %s)' % (g['name'], ', '.join(g.get('devices', [])) or '-'))
        for s in g['sounds']:
            print('Sound "%s" (row %d) devices: %s' % (s['name'], s['row'], ', '.join(s['devices']) or '-'))
            for p in s['samples']:
                print('   sample: ' + p)
            for seq, evs in s['sequences'].items():
                print('   note list @%d: %d notes: ' % (seq, len(evs)) +
                      ' '.join('%d:%d/%d/%d' % (e['pos'], e['note'], e['vel'], e['len']) for e in evs[:12]) +
                      (' ...' if len(evs) > 12 else ''))
    print()
    for p in info['patterns']:
        print('Pattern "%s" (row %d) length %s ticks' % (p['name'], p['row'], p.get('length_ticks')))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
