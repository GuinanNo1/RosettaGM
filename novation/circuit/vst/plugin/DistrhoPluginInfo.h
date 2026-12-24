// CircuitVST: what DPF needs to know about the plugin.
#ifndef DISTRHO_PLUGIN_INFO_H_INCLUDED
#define DISTRHO_PLUGIN_INFO_H_INCLUDED

#define DISTRHO_PLUGIN_BRAND "RosettaGM"
#define DISTRHO_PLUGIN_NAME "CircuitVST"
#define DISTRHO_PLUGIN_URI "https://github.com/GuinanNo1/RosettaGM/circuitvst"
#define DISTRHO_PLUGIN_CLAP_ID "com.github.rosettagm.circuitvst"
#define DISTRHO_PLUGIN_BRAND_ID RoGM
#define DISTRHO_PLUGIN_UNIQUE_ID CcVs

#ifdef CVST_HEADLESS                       // no window and no graphics libraries: Maschine+
#define DISTRHO_PLUGIN_HAS_UI 0
#else
#define DISTRHO_PLUGIN_HAS_UI 1
#define DISTRHO_PLUGIN_WANT_DIRECT_ACCESS 1
#define DISTRHO_UI_USE_NANOVG 1
#define DISTRHO_UI_FILE_BROWSER 1
#define DISTRHO_UI_USER_RESIZABLE 1
#define DISTRHO_UI_DEFAULT_WIDTH 980
#define DISTRHO_UI_DEFAULT_HEIGHT 600
#endif
#define DISTRHO_PLUGIN_IS_RT_SAFE 1
#define DISTRHO_PLUGIN_IS_SYNTH 1
#define DISTRHO_PLUGIN_NUM_INPUTS 0
#define DISTRHO_PLUGIN_NUM_OUTPUTS 2
#define DISTRHO_PLUGIN_WANT_MIDI_INPUT 1
#define DISTRHO_PLUGIN_WANT_STATE 1
#define DISTRHO_PLUGIN_WANT_FULL_STATE 1
#define DISTRHO_PLUGIN_WANT_TIMEPOS 1
#define DISTRHO_PLUGIN_CLAP_FEATURES "instrument", "synthesizer", "sampler", "stereo"
#define DISTRHO_PLUGIN_VST3_CATEGORIES "Instrument|Synth|Sampler|Stereo"
#endif
