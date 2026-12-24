/*
 * Rea native core: hand-written x86-64 hot path (Windows x64 ABI).
 *
 * int rea_enabled_fire(const uint64_t *x, const uint64_t *react,
 *                      const uint64_t *prod, uint32_t n, uint64_t *out);
 *
 * If every react[i] <= x[i], writes out[i] = x[i] - react[i] + prod[i]
 * for i = 0 .. n-1 and returns 1; otherwise returns 0 without touching out.
 *
 * Windows x64 calling convention: rcx, rdx, r8, r9d, then 5th argument
 * on the stack at [rsp+40] (return address + 32-byte shadow space).
 * Only volatile registers are used; no stack allocation is needed.
 */
.intel_syntax noprefix
.text

.globl rea_enabled_fire
.def rea_enabled_fire; .scl 2; .type 32; .endef
.p2align 4
rea_enabled_fire:
    mov     r10, qword ptr [rsp + 40]   /* out */
    xor     r11d, r11d                  /* i = 0 */
    mov     r9d, r9d                    /* zero-extend n */
    test    r9d, r9d
    je      .Lok
.Lloop:
    mov     rax, qword ptr [rcx + r11*8]   /* x[i] */
    cmp     rax, qword ptr [rdx + r11*8]   /* x[i] >= react[i] ? */
    jb      .Ldisabled
    sub     rax, qword ptr [rdx + r11*8]
    add     rax, qword ptr [r8 + r11*8]
    mov     qword ptr [r10 + r11*8], rax
    inc     r11
    cmp     r11d, r9d
    jb      .Lloop
.Lok:
    mov     eax, 1
    ret
.Ldisabled:
    xor     eax, eax
    ret
