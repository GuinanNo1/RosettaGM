/* The part of Schwung's plugin interface (version 2) a sound generator needs. Layout and names follow
 * src/host/plugin_api_v1.h in github.com/charlesvestal/schwung, MIT licence, Copyright (c) 2025-2026 Charles
 * Vestal and contributors (LICENSE-schwung.txt). Everything here except create, destroy and a saved
 * state coming back runs on the Move's audio thread. */
#pragma once
#include <stdint.h>
typedef struct host_api_v1 {
  uint32_t api_version;
  int sample_rate, frames_per_block;
  uint8_t* mapped_memory; int audio_out_offset, audio_in_offset;
  void (*log)(const char* msg);
  int (*midi_send_internal)(const uint8_t* msg, int len);
  int (*midi_send_external)(const uint8_t* msg, int len);
  int (*get_clock_status)(void);
  void* mod_emit_value; void* mod_clear_source; void* mod_host_ctx;
  float (*get_bpm)(void);
  int (*midi_inject_to_move)(const uint8_t* msg, int len);
  int (*slot_recv_channel)(void* instance);
  double (*get_beat_position)(void);           /* beats since the start; < 0 = not playing */
} host_api_v1_t;
typedef struct plugin_api_v2 {
  uint32_t api_version;
  void* (*create_instance)(const char* module_dir, const char* json_defaults);
  void (*destroy_instance)(void* instance);
  void (*on_midi)(void* instance, const uint8_t* msg, int len, int source);
  void (*set_param)(void* instance, const char* key, const char* val);
  int (*get_param)(void* instance, const char* key, char* buf, int buf_len);
  int (*get_error)(void* instance, char* buf, int buf_len);
  void (*render_block)(void* instance, int16_t* out_interleaved_lr, int frames);
} plugin_api_v2_t;
