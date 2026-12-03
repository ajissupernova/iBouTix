CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Werror -O2

processor: processor.c
	$(CC) $(CFLAGS) -D_POSIX_C_SOURCE=200809L -o $@ $<

clean:
	rm -f processor

.PHONY: clean
