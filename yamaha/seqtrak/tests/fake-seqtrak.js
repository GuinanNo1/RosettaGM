// A pretend SEQTRAK for testing the Probe page without hardware. It answers the read requests the
// page sends with replies shaped as seqtrak-docs documents them (frames, 7-into-8 names, bulk checksum,
// empty-step replies with zero data bytes), drops about one request in ten like the real wire, and
// records anything that is not a read so a test can fail on it.
// Works in a browser (injected before the page loads) and in Node (sets globalThis.FakeSeqtrak).
(function (g) {
  const pack7 = (raw) => {
    const out = [];
    for (let i = 0; i < raw.length; i += 7) {
      const grp = raw.slice(i, i + 7);
      let h = 0;
      grp.forEach((b, k) => { if (b & 0x80) h |= 1 << (6 - k); });
      out.push(h, ...grp.map((b) => b & 0x7F));
    }
    return out;
  };
  const nameField = (s, size) => { const raw = [...new TextEncoder().encode(s)]; while (raw.length < size) raw.push(0); return pack7(raw.slice(0, size)).slice(0, Math.ceil(size / 7) * 8); };
  const b14 = (v) => [(v >> 7) & 0x7F, v & 0x7F];
  const param = (ah, am, al, data) => [0xF0, 0x43, 0x10, 0x7F, 0x1C, 0x0C, ah, am, al, ...data, 0xF7];
  const bulk = (ah, am, al, data) => {
    const body = [0x0C, ah, am, al, ...data];
    const sum = body.reduce((s, b) => s + b, 0);
    return [0xF0, 0x43, 0x00, 0x7F, 0x1C, ...b14(body.length), ...body, (-sum) & 0x7F, 0xF7];
  };

  class FakeSeqtrak {
    constructor({ dropRate = 0.1, seed = 7 } = {}) {
      this.dropRate = dropRate; this.seed = seed; this.writes = []; this.requests = 0;
      this.projects = ['Demo Groove', 'Wii-free Funk', 'Ambient Ünïcode', '', 'Song 5', '', '', 'Last One'];
      this.current = 1;
      this.tempo = 124;
      // types: 1 Drum, 2 Synth (part 6 re-typed), 3 DrumKit (part 5), native 2/2/4/5 on 7-10
      this.types = [1, 1, 1, 1, 1, 3, 2, 2, 2, 4, 5];
      this.sounds = [2, 112, 248, 311, 384, 553, 1103 - 1, 1135 - 1, 950 - 1, 1933 - 1, null];
      this.names = ['Tight Punchy Kick 3', 'Tight Snare 1', 'Hand Clap 1', 'Tight Closed Hat 1', 'Bright Open Hat 1', 'Acoustic Mid Tom 4', 'Full Concert Grand', 'E.Piano 1', 'House Organ Bass', 'Square', ''];
      this.steps = { 0: [0, 4, 8, 12], 1: [4, 12], 3: [0, 2, 4, 6, 8, 10, 12, 14] };
      this.roll = {                                    // [time, note, velocity, gate]
        5: [[0, 45, 90, 120], [960, 47, 90, 120]],
        6: [[0, 60, 100, 480], [0, 64, 100, 480], [0, 67, 100, 480]],
        7: [[0, 48, 100, 240], [240, 55, 96, 240], [480, 60, 110, 600]],
        8: [[0, 36, 120, 120], [360, 36, 100, 120], [720, 43, 100, 120], [1440, 41, 100, 240]],
      };
      this.scenes = [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [1, 1, 0, 0, 1, 0, 0, 1, 1, 0, 0]];
      // Pattern Select (30 5p 0F) is the one write Seqtrak2MIDI sends; it is logged in selects, not writes.
      // steps/roll above are each track's starting pattern; byPattern holds the others (part -> pattern -> content).
      this.sel = [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0];
      this.start = [...this.sel];
      this.mode = 1;
      this.selects = [];
      this.byPattern = { 0: { 1: [0, 2, 4, 6, 8, 10, 12, 14] }, 7: { 0: [[60, 72, 100, 120], [1860, 74, 90, 60]] }, 8: { 2: [[0, 40, 100, 1920]] } };
    }
    content(p, kind) {
      const own = this.sel[p] === this.start[p] ? (kind === 'steps' ? this.steps[p] : this.roll[p]) : null;
      return this.byPattern[p]?.[this.sel[p]] ?? own ?? [];
    }
    rand() { this.seed = (this.seed * 1103515245 + 12345) & 0x7FFFFFFF; return this.seed / 0x7FFFFFFF; }

    // One message in, a list of reply messages out.
    handle(msg) {
      const m = [...msg];
      if (m.length === 6 && m[0] === 0xF0 && m[1] === 0x7E && m[3] === 0x06 && m[4] === 0x01) return [[0xF0, 0x7E, 0x7F, 0x06, 0x02, 0x43, 0x00, 0x41, 0x64, 0x06, 0x0A, 0x00, 0x00, 0x7F, 0xF7]];
      const form = m[2] & 0xF0;
      if (m.length === 11 && m[0] === 0xF0 && m[1] === 0x43 && form === 0x10 && m[6] === 0x30 && (m[7] >> 4) === 5 && m[8] === 0x0F) {
        if (this.rand() < this.dropRate) return [];
        const p = m[7] & 0x0F;
        this.sel[p] = Math.min(m[9], this.mode ? 5 : 2);
        this.selects.push([p, m[9]]);
        return [];
      }
      if (!(m[0] === 0xF0 && m[1] === 0x43 && (form === 0x30 || form === 0x20) && m.length === 10)) { this.writes.push(m); return []; }
      this.requests++;
      if (this.rand() < this.dropRate) return [];
      const [ah, am, al] = m.slice(6, 9);
      if (form === 0x20) {
        if (ah !== 0x0B) { this.writes.push(m); return []; }
        const data = [0, 1, 0, 0];
        this.projects.forEach((n, s) => {
          const slot = new Array(228).fill(0);
          slot[1] = s; slot[24] = 0x10 + s;
          nameField(n, 77).forEach((b, i) => { slot[25 + i] = b; });
          [slot[226], slot[227]] = b14(s === this.current ? this.tempo : 120 + s);
          data.push(...slot);
        });
        return [bulk(0x0B, 0, 0, data)];
      }
      const r = this.read(ah, am, al);
      return r == null ? [] : [param(ah, am, al, r)];
    }

    read(ah, am, al) {
      const hi = am >> 4, p = am & 0x0F;
      if (ah === 0x01 && am === 0x00) return { 0: [2, 0, 0, 2], 4: [1] }[al] ?? null;
      if (ah === 0x01 && am === 0x10 && al < 0x30) {
        return { 0x02: [70], 0x11: b14(11), 0x13: b14(510), 0x15: [this.current], 0x16: nameField(this.projects[this.current], 87), 0x17: [0], 0x20: [0], 0x22: [0] }[al] ?? null;
      }
      if (ah === 0x01 && hi === 1) {
        if (al === 0x3C) return [this.types[p]];
        if (al === 0x33) return this.sounds[p] == null ? null : b14(this.sounds[p]);
        if (al === 0x35) return nameField(this.names[p], 87);
      }
      if (ah === 0x30 && am === 0x40) return { 0x76: b14(this.tempo), 0x79: [this.mode], 0x7A: [0], 0x7C: [0], 0x7E: [0], 0x7F: [0] }[al] ?? null;
      if (ah === 0x30 && hi === 5) {
        if (al === 0x00) return [100];
        if (al === 0x29) return [p === 4 ? 0x7D : 0];
        if (al === 0x0F) return [this.sel[p]];
        if (al >= 0x16 && al <= 0x20) return b14(p === 7 && al === 0x18 ? 32 : 16);
      }
      if (ah === 0x70 && hi === 4) {
        const st = this.content(p, 'steps');
        return st.includes(al) ? [36 + p, 100, 0, 60, 0, 120] : [];
      }
      if (ah === 0x25 || ah === 0x75) {
        const part = ah === 0x25 ? hi : hi + 7;
        const idx = ((am & 0x0F) << 7) | al;
        const ev = this.content(part, 'roll')[idx];
        return ev ? [...b14(ev[0]), 0, ev[1], ev[2], 0, ...b14(ev[3])] : [];
      }
      if (ah === 0x71 && am === 0x40) {
        const sc = this.scenes[al];
        if (!sc) return [];
        const d = new Array(33).fill(0);
        d[1] = 64; sc.forEach((v, i) => { d[2 + i] = v; });
        d[14 + 4] = al === 1 ? 1 : 0;
        return d;
      }
      return null;
    }
  }
  g.FakeSeqtrak = FakeSeqtrak;
  g.seqtrakPack7 = pack7;
})(globalThis);
