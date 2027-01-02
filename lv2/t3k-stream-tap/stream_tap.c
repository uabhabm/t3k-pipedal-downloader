// T3K Stream tap: passes stereo audio through unchanged and, while `active` is on, copies it as 16-bit PCM over UDP
// to the T3K server on 127.0.0.1, which streams it to browsers. `mute` silences the output (the rig's speaker) while
// the copy still streams. The audio thread only writes a lock-free ring buffer; a worker thread does the sending.
//
// Datagram: 12-byte little-endian header (u16 magic 0x5433, u8 channels, u8 0, u32 sequence, u32 sample rate), then
// interleaved int16 frames.

#include <lv2/core/lv2.h>

#include <arpa/inet.h>
#include <math.h>
#include <netinet/in.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

#define TAP_URI "urn:t3k-pipedal:stream-tap"
#define RING_FRAMES 65536u /* power of two: about 1.4 s at 48 kHz */
#define MAX_PACKET_FRAMES 256u
#define HEADER_BYTES 12u
#define CHANNELS 2u
#define SEND_INTERVAL_NS 5000000L

enum { PORT_IN_L, PORT_IN_R, PORT_OUT_L, PORT_OUT_R, PORT_ACTIVE, PORT_UDP_PORT, PORT_MUTE };

typedef struct {
  const float *in[2];
  float *out[2];
  const float *active;
  const float *udp_port;
  const float *mute;

  uint32_t sample_rate;
  int16_t *ring; /* RING_FRAMES * CHANNELS samples */
  _Atomic uint32_t write_frame;
  _Atomic uint32_t read_frame;
  _Atomic bool streaming;
  _Atomic int dest_port;

  pthread_t worker;
  _Atomic bool running;
  bool worker_started;
  int sock;
} Tap;

static inline int16_t to_pcm(float v) {
  if (!(v == v)) return 0; /* NaN */
  if (v >= 1.0f) return 32767;
  if (v <= -1.0f) return -32768;
  return (int16_t)lrintf(v * 32767.0f);
}

static void put_u16(uint8_t *p, uint16_t v) {
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
}

static void put_u32(uint8_t *p, uint32_t v) {
  for (int i = 0; i < 4; i++) p[i] = (uint8_t)(v >> (8 * i));
}

static void *worker_main(void *arg) {
  Tap *tap = (Tap *)arg;
  uint8_t packet[HEADER_BYTES + MAX_PACKET_FRAMES * CHANNELS * sizeof(int16_t)];
  uint32_t seq = 0;
  const struct timespec interval = {0, SEND_INTERVAL_NS};

  while (atomic_load_explicit(&tap->running, memory_order_acquire)) {
    nanosleep(&interval, NULL);
    uint32_t w = atomic_load_explicit(&tap->write_frame, memory_order_acquire);
    uint32_t r = atomic_load_explicit(&tap->read_frame, memory_order_relaxed);
    if (!atomic_load_explicit(&tap->streaming, memory_order_relaxed)) {
      atomic_store_explicit(&tap->read_frame, w, memory_order_release);
      continue;
    }
    int port = atomic_load_explicit(&tap->dest_port, memory_order_relaxed);
    struct sockaddr_in dest;
    memset(&dest, 0, sizeof dest);
    dest.sin_family = AF_INET;
    dest.sin_port = htons((uint16_t)port);
    dest.sin_addr.s_addr = htonl(INADDR_LOOPBACK);

    while (w - r > 0) {
      uint32_t frames = w - r;
      if (frames > MAX_PACKET_FRAMES) frames = MAX_PACKET_FRAMES;
      put_u16(packet, 0x5433);
      packet[2] = CHANNELS;
      packet[3] = 0;
      put_u32(packet + 4, seq++);
      put_u32(packet + 8, tap->sample_rate);
      int16_t *samples = (int16_t *)(packet + HEADER_BYTES);
      for (uint32_t i = 0; i < frames; i++) {
        uint32_t at = ((r + i) & (RING_FRAMES - 1)) * CHANNELS;
        for (uint32_t c = 0; c < CHANNELS; c++) {
          int16_t s = tap->ring[at + c];
          uint8_t *b = (uint8_t *)&samples[i * CHANNELS + c];
          b[0] = (uint8_t)s;
          b[1] = (uint8_t)((uint16_t)s >> 8);
        }
      }
      r += frames;
      atomic_store_explicit(&tap->read_frame, r, memory_order_release);
      if (tap->sock >= 0 && port > 0) {
        /* Non-blocking; a datagram nobody listens for is simply dropped. */
        sendto(tap->sock, packet, HEADER_BYTES + frames * CHANNELS * sizeof(int16_t), MSG_DONTWAIT,
               (const struct sockaddr *)&dest, sizeof dest);
      }
    }
  }
  return NULL;
}

static LV2_Handle instantiate(const LV2_Descriptor *descriptor, double rate, const char *bundle_path,
                              const LV2_Feature *const *features) {
  (void)descriptor;
  (void)bundle_path;
  (void)features;
  Tap *tap = (Tap *)calloc(1, sizeof(Tap));
  if (!tap) return NULL;
  tap->sample_rate = (uint32_t)rate;
  tap->ring = (int16_t *)calloc(RING_FRAMES * CHANNELS, sizeof(int16_t));
  if (!tap->ring) {
    free(tap);
    return NULL;
  }
  atomic_init(&tap->write_frame, 0);
  atomic_init(&tap->read_frame, 0);
  atomic_init(&tap->streaming, false);
  atomic_init(&tap->dest_port, 47800);
  atomic_init(&tap->running, true);
  tap->sock = socket(AF_INET, SOCK_DGRAM, 0);
  tap->worker_started = pthread_create(&tap->worker, NULL, worker_main, tap) == 0;
  return (LV2_Handle)tap;
}

static void connect_port(LV2_Handle instance, uint32_t port, void *data) {
  Tap *tap = (Tap *)instance;
  switch (port) {
    case PORT_IN_L: tap->in[0] = (const float *)data; break;
    case PORT_IN_R: tap->in[1] = (const float *)data; break;
    case PORT_OUT_L: tap->out[0] = (float *)data; break;
    case PORT_OUT_R: tap->out[1] = (float *)data; break;
    case PORT_ACTIVE: tap->active = (const float *)data; break;
    case PORT_UDP_PORT: tap->udp_port = (const float *)data; break;
    case PORT_MUTE: tap->mute = (const float *)data; break;
    default: break;
  }
}

static void activate(LV2_Handle instance) { (void)instance; }

static void run(LV2_Handle instance, uint32_t n_samples) {
  Tap *tap = (Tap *)instance;
  bool on = tap->active && *tap->active >= 0.5f;
  atomic_store_explicit(&tap->streaming, on, memory_order_relaxed);
  if (tap->udp_port) atomic_store_explicit(&tap->dest_port, (int)lrintf(*tap->udp_port), memory_order_relaxed);

  /* Before the output is written: the host may pass the same buffer as input and output. */
  if (on && tap->in[0] && tap->in[1]) {
    uint32_t w = atomic_load_explicit(&tap->write_frame, memory_order_relaxed);
    uint32_t r = atomic_load_explicit(&tap->read_frame, memory_order_acquire);
    uint32_t space = RING_FRAMES - (w - r);
    uint32_t frames = n_samples < space ? n_samples : space; /* a stalled sender loses the newest audio */
    for (uint32_t i = 0; i < frames; i++) {
      uint32_t at = ((w + i) & (RING_FRAMES - 1)) * CHANNELS;
      tap->ring[at] = to_pcm(tap->in[0][i]);
      tap->ring[at + 1] = to_pcm(tap->in[1][i]);
    }
    atomic_store_explicit(&tap->write_frame, w + frames, memory_order_release);
  }

  bool muted = tap->mute && *tap->mute >= 0.5f;
  for (int c = 0; c < 2; c++) {
    if (!tap->out[c]) continue;
    if (muted || !tap->in[c]) memset(tap->out[c], 0, n_samples * sizeof(float));
    else if (tap->out[c] != tap->in[c]) memmove(tap->out[c], tap->in[c], n_samples * sizeof(float));
  }
}

static void deactivate(LV2_Handle instance) { (void)instance; }

static void cleanup(LV2_Handle instance) {
  Tap *tap = (Tap *)instance;
  atomic_store_explicit(&tap->running, false, memory_order_release);
  if (tap->worker_started) pthread_join(tap->worker, NULL);
  if (tap->sock >= 0) close(tap->sock);
  free(tap->ring);
  free(tap);
}

static const void *extension_data(const char *uri) {
  (void)uri;
  return NULL;
}

static const LV2_Descriptor descriptor = {
    TAP_URI, instantiate, connect_port, activate, run, deactivate, cleanup, extension_data,
};

LV2_SYMBOL_EXPORT const LV2_Descriptor *lv2_descriptor(uint32_t index) { return index == 0 ? &descriptor : NULL; }
