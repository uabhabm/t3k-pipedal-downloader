# Builds the T3K Stream tap LV2 bundle in build/t3k-stream-tap.lv2 (deploy/install.sh copies it to /usr/local/lib/lv2).
BUNDLE := build/t3k-stream-tap.lv2
CFLAGS ?= -O2
CFLAGS += -std=c11 -D_POSIX_C_SOURCE=200809L -Wall -Wextra -fPIC -fvisibility=hidden $(shell pkg-config --cflags lv2 2>/dev/null)
LDLIBS := -lm -pthread

all: $(BUNDLE)/stream_tap.so $(BUNDLE)/manifest.ttl $(BUNDLE)/stream_tap.ttl

$(BUNDLE):
	mkdir -p $@

$(BUNDLE)/stream_tap.so: stream_tap.c | $(BUNDLE)
	$(CC) $(CFLAGS) -shared -pthread -o $@ $< $(LDLIBS)

$(BUNDLE)/%.ttl: %.ttl | $(BUNDLE)
	cp $< $@

clean:
	rm -rf build

.PHONY: all clean
