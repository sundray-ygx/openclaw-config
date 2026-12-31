/*
 * checksum_tool.c — REA 实例4 demo 目标程序
 * 功能：文件校验和计算工具（真实源码，供反编译还原度对照）
 * 编译：gcc -O2 -s -o checksum_tool checksum_tool.c   (stripped)
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>

#define BUF_SIZE 4096

/* 简单 CRC32（IEEE 802.3 多项式，查表法） */
static uint32_t crc32_table[256];
static int table_ready = 0;

static void init_crc32_table(void) {
    for (uint32_t i = 0; i < 256; i++) {
        uint32_t c = i;
        for (int k = 0; k < 8; k++)
            c = (c & 1) ? 0xEDB88320u ^ (c >> 1) : c >> 1;
        crc32_table[i] = c;
    }
    table_ready = 1;
}

static uint32_t crc32_buf(const uint8_t *buf, size_t len) {
    if (!table_ready) init_crc32_table();
    uint32_t c = 0xFFFFFFFFu;
    for (size_t i = 0; i < len; i++)
        c = crc32_table[(c ^ buf[i]) & 0xFF] ^ (c >> 8);
    return c ^ 0xFFFFFFFFu;
}

/* FNV-1a 64 位哈希 */
static uint64_t fnv1a_buf(const uint8_t *buf, size_t len) {
    uint64_t h = 0xCBF29CE484222325u;
    for (size_t i = 0; i < len; i++) {
        h ^= buf[i];
        h *= 0x100000001B3u;
    }
    return h;
}

/* 计算文件的双校验和，成功返回 0 */
static int file_checksum(const char *path, uint32_t *crc_out, uint64_t *fnv_out, size_t *size_out) {
    FILE *f = fopen(path, "rb");
    if (!f) return -1;

    uint8_t buf[BUF_SIZE];
    size_t n, total = 0;
    uint32_t crc = 0;
    uint64_t fnv;

    /* 先读第一段初始化 fnv 初值依赖 */
    n = fread(buf, 1, BUF_SIZE, f);
    crc = crc32_buf(buf, n);
    fnv = fnv1a_buf(buf, n);
    total = n;
    while ((n = fread(buf, 1, BUF_SIZE, f)) > 0) {
        uint32_t c = 0xFFFFFFFFu;
        for (size_t i = 0; i < n; i++)
            c = crc32_table[(c ^ buf[i]) & 0xFF] ^ (c >> 8);
        crc = crc32_table[(crc ^ (c ^ 0xFFFFFFFFu)) & 0xFF] ^ (crc >> 8);
        for (size_t i = 0; i < n; i++) {
            fnv ^= buf[i];
            fnv *= 0x100000001B3u;
        }
        total += n;
    }
    crc ^= 0xFFFFFFFFu;
    fclose(f);
    *crc_out = crc; *fnv_out = fnv; *size_out = total;
    return 0;
}

static void usage(const char *prog) {
    fprintf(stderr, "Usage: %s <file>\n", prog);
}

int main(int argc, char **argv) {
    if (argc != 2) { usage(argv[0]); return 2; }
    uint32_t crc; uint64_t fnv; size_t sz;
    if (file_checksum(argv[1], &crc, &fnv, &sz) != 0) {
        fprintf(stderr, "error: cannot open %s\n", argv[1]);
        return 1;
    }
    printf("file:   %s\nsize:   %zu bytes\ncrc32:  %08x\nfnv1a:  %016lx\n",
           argv[1], sz, crc, fnv);
    return 0;
}
