#include <errno.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    char *event;
    char *category;
    long tickets;
    long transactions;
    long revenue;
} Summary;

static char *copy_text(const char *value) {
    size_t length = strlen(value) + 1;
    char *copy = malloc(length);
    if (copy) memcpy(copy, value, length);
    return copy;
}

int main(int argc, char **argv) {
    if (argc != 3) {
        fprintf(stderr, "Usage: %s input.csv output.csv\n", argv[0]);
        return 2;
    }
    FILE *input = fopen(argv[1], "r");
    if (!input) { perror("input"); return 2; }
    char line[4096];
    if (!fgets(line, sizeof(line), input)) {
        fprintf(stderr, "Invalid or missing CSV header\n");
        fclose(input); return 2;
    }
    line[strcspn(line, "\r\n")] = '\0';
    if (strcmp(line, "transaction_id,event_id,event_name,category,quantity,unit_price,subtotal,status") != 0) {
        fprintf(stderr, "Invalid CSV header\n");
        fclose(input); return 2;
    }
    Summary *rows = NULL;
    size_t count = 0, allocated = 0;
    int invalid = 0;
    while (fgets(line, sizeof(line), input)) {
        if (!strchr(line, '\n') && !feof(input)) {
            int ch;
            while ((ch = fgetc(input)) != '\n' && ch != EOF) {}
            invalid++;
            continue;
        }
        char *fields[8], *save = NULL;
        size_t field_count = 0;
        for (char *token = strtok_r(line, ",\r\n", &save); token && field_count < 8; token = strtok_r(NULL, ",\r\n", &save)) fields[field_count++] = token;
        if (field_count != 8) { invalid++; continue; }
        if (strcmp(fields[7], "cancelled") == 0) continue;
        char *end_a, *end_b, *end_c;
        errno = 0;
        long quantity = strtol(fields[4], &end_a, 10);
        long price = strtol(fields[5], &end_b, 10);
        long subtotal = strtol(fields[6], &end_c, 10);
        if (errno || *end_a || *end_b || *end_c || quantity < 1 || price < 0 ||
            (price && quantity > LONG_MAX / price) || subtotal != quantity * price) { invalid++; continue; }
        size_t at = 0;
        while (at < count && (strcmp(rows[at].event, fields[2]) || strcmp(rows[at].category, fields[3]))) at++;
        if (at == count) {
            if (count == allocated) {
                size_t next = allocated ? allocated * 2 : 8;
                Summary *grown = realloc(rows, next * sizeof(*rows));
                if (!grown) { perror("realloc"); goto fail; }
                rows = grown; allocated = next;
            }
            rows[count] = (Summary){copy_text(fields[2]), copy_text(fields[3]), 0, 0, 0};
            if (!rows[count].event || !rows[count].category) { perror("malloc"); goto fail; }
            count++;
        }
        if (rows[at].tickets > LONG_MAX - quantity || rows[at].transactions == LONG_MAX ||
            rows[at].revenue > LONG_MAX - subtotal) { invalid++; continue; }
        rows[at].tickets += quantity;
        rows[at].transactions++;
        rows[at].revenue += subtotal;
    }
    fclose(input);
    FILE *output = fopen(argv[2], "w");
    if (!output) { perror("output"); goto fail_closed; }
    fputs("event_name,category,tickets_sold,transactions,revenue\n", output);
    for (size_t i = 0; i < count; i++) fprintf(output, "\"%s\",\"%s\",%ld,%ld,%ld\n", rows[i].event, rows[i].category, rows[i].tickets, rows[i].transactions, rows[i].revenue);
    if (fclose(output)) { perror("write output"); goto fail_closed; }
    fprintf(stderr, "Processed %zu groups; skipped %d invalid records\n", count, invalid);
    for (size_t i = 0; i < count; i++) { free(rows[i].event); free(rows[i].category); }
    free(rows);
    return invalid ? 1 : 0;
fail:
    fclose(input);
fail_closed:
    for (size_t i = 0; i < count; i++) { free(rows[i].event); free(rows[i].category); }
    free(rows);
    return 2;
}
