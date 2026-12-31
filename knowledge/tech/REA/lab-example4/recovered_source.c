/*
 * recovered_source.c
 *
 * 从 /tmp/mystery_binary (stripped x86-64 ELF, 静态链接 musl libc,
 * Alpine GCC 15.2.0 编译) 逆向恢复的等价 C 源码。
 *
 * 程序功能: 计算 并打印指定文件的大小、CRC32、FNV-1a-64。
 *
 * 用户函数 -> 二进制地址:
 *   main                    -> 0x00101090
 *   hash_file               -> 0x00101520
 *   crc32_init_table        -> 0x0010170a (hash_file 内联的懒初始化块)
 *   (其余 ~75 个函数为静态链接进来的 musl libc: fopen/fread/fclose/
 *    printf/fprintf/errno 表等, 源码中直接使用标准 libc 调用。)
 *
 * 全局数据 -> 二进制地址:
 *   crc_table_ready         -> 0x0010a280 (bss 标志, 懒初始化)
 *   crc_table[256]          -> 0x0010a2a0 .. 0x0010a6a0 (bss)
 *   stderr                  -> 0x0010a020 (musl stderr 指针, .data)
 *
 * 注意(忠实还原的怪异行为, 见 hash_file 内注释):
 *  - 对 <=4096 字节的文件, 打印的 "crc32" 是标准 CRC-32 的按位取反;
 *  - 对 >4096 字节的文件, 该实现的分块合并方式在数学上不等于
 *    整个文件的标准 CRC-32 (每个块被压缩成单个字节参与合并)。
 *  - FNV-1a-64 是标准、正确的。
 */

#include <stdio.h>
#include <stdint.h>
#include <string.h>

#define CHUNK_SIZE 4096u            /* fread 每次读取的字节数 (asm: 0x1000) */

/* FNV-1a 64 位参数 (标准值) */
#define FNV1A64_OFFSET_BASIS 0xcbf29ce484222325ULL
#define FNV1A64_PRIME        0x100000001b3ULL

static uint32_t crc_table[256];     /* 0x0010a2a0 */
static int      crc_table_ready;    /* 0x0010a280 */

/*
 * 生成 CRC-32 反射表: 生成多项式 0xEDB88320
 * (即 CRC-32/ISO-HDLC 的反射形式, 与 zlib 相同)。
 * 二进制中此循环被 GCC 向量化为 SSE 指令 (0x0010170a-0x001017ad),
 * 语义与此标量循环完全一致。
 */
static void crc32_init_table(void)
{
    for (uint32_t i = 0; i < 256; i++) {
        uint32_t c = i;
        for (int k = 0; k < 8; k++)
            c = (c >> 1) ^ (0xEDB88320u & (uint32_t)(-(int32_t)(c & 1)));
        crc_table[i] = c;
    }
    crc_table_ready = 1;
}

/* 对一块数据计算 CRC 寄存器原始值 (初值 0xFFFFFFFF, 不做最终取反) */
static uint32_t crc32_chunk(const unsigned char *p, size_t n)
{
    uint32_t crc = 0xFFFFFFFFu;
    for (size_t i = 0; i < n; i++)
        crc = (crc >> 8) ^ crc_table[(p[i] ^ crc) & 0xFFu];
    return crc;
}

/*
 * 打开文件, 分块 (4096 B) 读取, 计算 CRC32 与 FNV-1a-64。
 * 成功返回 0, 打开失败返回 -1。
 *
 * 输出: *out_crc32, *out_fnv1a, *out_size
 */
static int hash_file(const char *path,
                     uint32_t *out_crc32,
                     uint64_t *out_fnv1a,
                     uint64_t *out_size)
{
    unsigned char buf[CHUNK_SIZE];

    FILE *fp = fopen(path, "rb");           /* fopen@0x00101ce8, 模式串 "rb" @0x00108000 */
    if (fp == NULL)
        return -1;

    size_t n = fread(buf, 1, CHUNK_SIZE, fp);   /* fread@0x00101e2b */

    if (!crc_table_ready)                       /* 懒初始化 CRC 表 */
        crc32_init_table();

    uint64_t total = n;
    uint64_t fnv = FNV1A64_OFFSET_BASIS;
    uint32_t crc;

    if (n == 0) {
        crc = 0;                    /* 空文件: 寄存器保持 0, 末尾取反 -> 0xFFFFFFFF */
    } else {
        crc = ~crc32_chunk(buf, n); /* 第一块: 算完后取反, 以"终值域"保存 (asm 0x00105e5) */
        for (size_t i = 0; i < n; i++)
            fnv = (fnv ^ buf[i]) * FNV1A64_PRIME;
    }

    while ((n = fread(buf, 1, CHUNK_SIZE, fp)) > 0) {
        /*
         * 对后续每块重新以 0xFFFFFFFF 为初值计算块 CRC r, 再执行合并:
         *   crc = (crc >> 8) ^ crc_table[(uint8_t)(~r ^ crc)]  (asm 0x00101679-0x00101685)
         * 等价于把 crc32(chunk) 作为一个"虚拟字节"做一步 CRC 更新。
         * 警告: 这不是正确的 CRC 跨块合并 (正确做法需要按块长度做
         * GF(2) 矩阵组合, 如 zlib crc32_combine), 因此文件超过 4096
         * 字节时输出的 crc32 不等于标准 CRC-32(整个文件)。
         */
        uint32_t r = crc32_chunk(buf, n);
        crc = (crc >> 8) ^ crc_table[(uint8_t)(~r ^ crc)];

        for (size_t i = 0; i < n; i++)          /* FNV-1a: 标准且正确 */
            fnv = (fnv ^ buf[i]) * FNV1A64_PRIME;

        total += n;
    }

    fclose(fp);                                 /* fclose@0x00101ae0 */

    *out_crc32 = ~crc;                          /* 末尾取反 (asm 0x001016bf) */
    *out_fnv1a = fnv;
    *out_size  = total;
    return 0;
}

/* main @ 0x00101090 */
int main(int argc, char **argv)
{
    if (argc == 2) {
        uint32_t crc32_val;
        uint64_t fnv1a_val, size_val;

        if (hash_file(argv[1], &crc32_val, &fnv1a_val, &size_val) == 0) {
            printf("file:   %s\n"
                   "size:   %zu bytes\n"
                   "crc32:  %08x\n"
                   "fnv1a:  %016lx\n",
                   argv[1], size_val, crc32_val, fnv1a_val);
            return 0;
        }
        fprintf(stderr, "error: cannot open %s\n", argv[1]);
        return 1;
    }

    fprintf(stderr, "Usage: %s <file>\n", argv[0]);
    return 2;
}
