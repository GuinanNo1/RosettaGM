/* SPDX-License-Identifier: MPL-2.0 */
/* MiniTraxFM's synth as a shared library for tools/mtx_synth.py: one track, dry (no FX, no master).
 * Compiled against a checkout of fm1-minitrax (its app/dsp/), which is not copied here. */
#include <string.h>
#include "synth.h"
#define BLK 256
static uint8_t par[NTRK + 1][NTP];
static _Alignas(16) uint8_t mem[SYNTH_BYTES];
static float s1[BLK], s2[BLK];
int ntp_sound(void) { return NTP_SOUND; }
int tp_o2fine(void) { return TP_O2FINE; }
void defaults(uint8_t *out, int engine)
{
    uint8_t p[NTP];
    sound_default(p, engine);
    memcpy(out, p, NTP_SOUND);
}
/* sound: ns bytes of a track's parameters (0: NTP_SOUND), what is past them as a new sound has it, but np pairs of
 * {parameter, value} in more. ev: n rows of {sample, note, velocity (0 = off)} in time order; l, r: frames each */
int render(const uint8_t *sound, int ns, const int *more, int np, int o2fine, const int *ev, int n, float *l, float *r, int frames)
{
    synth_t *s = (synth_t *)mem;
    int t = 0, e = 0, i;
    memset(par, 0, sizeof par);
    memset(mem, 0, sizeof mem);
    for (i = 0; i <= NTRK; i++)
        sound_default(par[i], EG_KNIT);
    par[NTRK][TP_LTYPE] = 0;
    memcpy(par[1], sound, (size_t)(ns ? ns : NTP_SOUND));
    par[1][TP_O2FINE] = (uint8_t)o2fine;
    for (i = 0; i < np; i++)
        par[1][more[2 * i]] = (uint8_t)more[2 * i + 1];
    par[1][TP_LEVEL] = 100;
    par[1][TP_PAN] = 64;
    par[1][TP_BRAIN] = 0;
    synth_init(s, par);
    synth_tempo(s, 120.0f);
    memset(l, 0, sizeof(float) * (size_t)frames);
    memset(r, 0, sizeof(float) * (size_t)frames);
    while (t + BLK <= frames) {
        for (; e < n && ev[e * 3] < t + BLK; e++) {
            if (ev[e * 3 + 2])
                synth_note_on(s, 1, ev[e * 3 + 1], ev[e * 3 + 2], 0, (uint32_t)ev[e * 3 + 1] + 1u);
            else
                synth_note_off(s, 1, (uint32_t)ev[e * 3 + 1] + 1u);
        }
        memset(s1, 0, sizeof s1);
        memset(s2, 0, sizeof s2);
        synth_prepare(s, BLK);
        synth_render(s, 0, NVOICE, l + t, r + t, s1, s2, BLK);
        t += BLK;
    }
    return t;
}
