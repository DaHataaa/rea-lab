/*
 * Rea native core (C99): BFS, trace execution and closed-set checking
 * for chemical reaction networks.  Compiled as rea_core.dll and loaded by
 * rea_lang/native.py through ctypes.
 *
 * This engine is an UNTRUSTED accelerator: it only produces candidate
 * certificates (states, traces, closed sets), and the Lean kernel re-checks
 * every certificate independently.  Correctness of this file is additionally
 * cross-validated against the Python reference and against Lean in tests.
 */

#include "rea_core.h"

#include <stdint.h>
#include <stdlib.h>
#include <string.h>

/* Implemented in rea_kernel.S (x86-64 GAS assembly). */
extern int rea_enabled_fire(const uint64_t *x,
                            const uint64_t *react,
                            const uint64_t *prod,
                            uint32_t n,
                            uint64_t *out);

/* ------------------------------------------------------------------ hashing */

static inline uint64_t mix64(uint64_t x) {
  x += 0x9e3779b97f4a7c15ULL;
  x = (x ^ (x >> 30)) * 0xbf58476d1ce4e5b9ULL;
  x = (x ^ (x >> 27)) * 0x94d049bb133111ebULL;
  return x ^ (x >> 31);
}

static inline uint64_t state_hash(const uint64_t *s, uint32_t n) {
  uint64_t h = 1469598103934665603ULL;
  for (uint32_t i = 0; i < n; i++) {
    h ^= s[i];
    h *= 1099511628211ULL;
  }
  return mix64(h);
}

typedef struct {
  uint64_t *tab;  /* 0 = empty, otherwise state index + 1 */
  uint64_t mask;  /* capacity - 1, capacity is a power of two */
  uint64_t used;
} HashSet;

static int hs_init(HashSet *h, uint64_t min_cap) {
  uint64_t cap = 16;
  while (cap < min_cap) cap <<= 1;
  h->tab = (uint64_t *)calloc((size_t)cap, sizeof(uint64_t));
  if (!h->tab) return 0;
  h->mask = cap - 1;
  h->used = 0;
  return 1;
}

static void hs_free(HashSet *h) {
  free(h->tab);
  h->tab = NULL;
  h->mask = 0;
  h->used = 0;
}

static int hs_grow(HashSet *h, const uint64_t *states, uint32_t n) {
  uint64_t old_cap = h->mask + 1;
  uint64_t new_cap = old_cap * 2;
  uint64_t *nt = (uint64_t *)calloc((size_t)new_cap, sizeof(uint64_t));
  if (!nt) return 0;
  uint64_t new_mask = new_cap - 1;
  for (uint64_t i = 0; i < old_cap; i++) {
    uint64_t e = h->tab[i];
    if (!e) continue;
    uint64_t idx = e - 1;
    const uint64_t *s = states + idx * (uint64_t)n;
    uint64_t pos = state_hash(s, n) & new_mask;
    while (nt[pos]) pos = (pos + 1) & new_mask;
    nt[pos] = e;
  }
  free(h->tab);
  h->tab = nt;
  h->mask = new_mask;
  return 1;
}

/* Returns index of `key` in the set, or -1. */
static int64_t hs_find(const HashSet *h, const uint64_t *states, uint32_t n,
                       const uint64_t *key) {
  uint64_t pos = state_hash(key, n) & h->mask;
  size_t bytes = (size_t)n * sizeof(uint64_t);
  for (;;) {
    uint64_t e = h->tab[pos];
    if (!e) return -1;
    uint64_t idx = e - 1;
    if (memcmp(states + idx * (uint64_t)n, key, bytes) == 0)
      return (int64_t)idx;
    pos = (pos + 1) & h->mask;
  }
}

/* Inserts the state at `idx` (already stored in `states[idx]`).
   Returns 1 if newly inserted, 0 if it was already present, -1 on OOM. */
static int hs_insert(HashSet *h, const uint64_t *states, uint32_t n,
                     uint64_t idx) {
  if ((h->used + 1) * 10 >= (h->mask + 1) * 7) {
    if (!hs_grow(h, states, n)) return -1;
  }
  const uint64_t *s = states + idx * (uint64_t)n;
  size_t bytes = (size_t)n * sizeof(uint64_t);
  uint64_t pos = state_hash(s, n) & h->mask;
  for (;;) {
    uint64_t e = h->tab[pos];
    if (!e) {
      h->tab[pos] = idx + 1;
      h->used++;
      return 1;
    }
    uint64_t other = e - 1;
    if (memcmp(states + other * (uint64_t)n, s, bytes) == 0) return 0;
    pos = (pos + 1) & h->mask;
  }
}

/* ------------------------------------------------------------------- limits */

/* Returns 1 if the inhibitor thresholds of a reaction block it in state x. */
static inline int is_blocked(const uint64_t *limit_row,
                             const uint64_t *x, uint32_t n) {
  if (!limit_row) return 0;
  for (uint32_t i = 0; i < n; i++) {
    uint64_t lim = limit_row[i];
    if (lim != 0 && x[i] >= lim) return 1;
  }
  return 0;
}

/* Returns 1 iff every linear guard of reaction r holds in state x. */
static inline int guards_ok(const ReaGuards *g, uint32_t r,
                            const uint64_t *x, uint32_t n) {
  if (!g || !g->off) return 1;
  uint32_t a = g->off[r];
  uint32_t b = g->off[r + 1];
  for (uint32_t k = a; k < b; k++) {
    const int64_t *w = g->w + (uint64_t)k * n;
    __int128 sum = 0;
    for (uint32_t i = 0; i < n; i++) {
      sum += (__int128)w[i] * (__int128)x[i];
    }
    if (sum > (__int128)g->rhs[k]) return 0;
  }
  return 1;
}

/* ---------------------------------------------------------------------- BFS */

static void bfs_fail(ReaBFSResult *res) {
  free(res->states);
  free(res->parent_idx);
  free(res->parent_r);
  res->states = NULL;
  res->parent_idx = NULL;
  res->parent_r = NULL;
  res->count = 0;
  res->exhausted = 0;
  res->found = 0;
  res->found_idx = -1;
  res->error = 1;
}

REA_API ReaBFSResult *rea_bfs(uint32_t n, uint32_t m,
                              const uint64_t *init,
                              const uint64_t *react,
                              const uint64_t *prod,
                              const uint64_t *limit,
                              const ReaGuards *guards,
                              const uint64_t *stop_at,
                              uint64_t cap) {
  ReaBFSResult *res = (ReaBFSResult *)calloc(1, sizeof(ReaBFSResult));
  if (!res) return NULL;
  res->cap = cap;
  res->found_idx = -1;
  if (n == 0) {
    res->error = 1;
    return res;
  }

  uint64_t max_states = cap + 1;
  if (max_states < 2) max_states = 2; /* defensive; normal caps are large */
  uint64_t state_alloc = 16;
  if (state_alloc > max_states) state_alloc = max_states;

  const size_t row_bytes = (size_t)n * sizeof(uint64_t);
  uint64_t *states = (uint64_t *)malloc((size_t)state_alloc * row_bytes);
  int64_t *pidx = (int64_t *)malloc((size_t)state_alloc * sizeof(int64_t));
  int32_t *pr = (int32_t *)malloc((size_t)state_alloc * sizeof(int32_t));
  uint64_t *y = (uint64_t *)malloc(row_bytes);
  HashSet hs;
  if (!states || !pidx || !pr || !y) {
    free(states); free(pidx); free(pr); free(y);
    bfs_fail(res);
    return res;
  }
  if (!hs_init(&hs, 64)) {
    free(states); free(pidx); free(pr); free(y);
    bfs_fail(res);
    return res;
  }

  memcpy(states, init, row_bytes);
  pidx[0] = -1;
  pr[0] = -1;
  uint64_t count = 1;
  if (hs_insert(&hs, states, n, 0) < 0) {
    hs_free(&hs); free(states); free(pidx); free(pr); free(y);
    bfs_fail(res);
    return res;
  }

  if (stop_at && memcmp(init, stop_at, row_bytes) == 0) {
    res->states = states;
    res->parent_idx = pidx;
    res->parent_r = pr;
    res->count = count;
    res->found = 1;
    res->found_idx = 0;
    res->exhausted = 0;
    hs_free(&hs);
    free(y);
    return res;
  }

  uint64_t head = 0;
  int done = 0;
  while (head < count && !done) {
    for (uint32_t r = 0; r < m; r++) {
      /* Re-fetch the row: `states` may have been reallocated. */
      const uint64_t *x = states + head * (uint64_t)n;
      const uint64_t *rr = react + (uint64_t)r * (uint64_t)n;
      const uint64_t *pp = prod + (uint64_t)r * (uint64_t)n;
      const uint64_t *bb = limit ? limit + (uint64_t)r * (uint64_t)n : NULL;
      if (!guards_ok(guards, r, x, n)) continue;
      if (is_blocked(bb, x, n)) continue;
      if (!rea_enabled_fire(x, rr, pp, n, y)) continue;

      int64_t existing = hs_find(&hs, states, n, y);
      if (existing >= 0) continue;

      if (count >= state_alloc) {
        if (count >= max_states) {
          /* Should only be reachable for degenerate cap = 0; keep it safe. */
          done = 1;
          res->exhausted = 0;
          break;
        }
        uint64_t new_alloc = state_alloc * 2;
        if (new_alloc > max_states) new_alloc = max_states;
        uint64_t *ns = (uint64_t *)realloc(states, (size_t)new_alloc * row_bytes);
        if (!ns) { hs_free(&hs); free(states); free(pidx); free(pr); free(y); bfs_fail(res); return res; }
        states = ns;
        int64_t *np = (int64_t *)realloc(pidx, (size_t)new_alloc * sizeof(int64_t));
        if (!np) { hs_free(&hs); free(states); free(pidx); free(pr); free(y); bfs_fail(res); return res; }
        pidx = np;
        int32_t *nr = (int32_t *)realloc(pr, (size_t)new_alloc * sizeof(int32_t));
        if (!nr) { hs_free(&hs); free(states); free(pidx); free(pr); free(y); bfs_fail(res); return res; }
        pr = nr;
        state_alloc = new_alloc;
      }

      memcpy(states + count * (uint64_t)n, y, row_bytes);
      pidx[count] = (int64_t)head;
      pr[count] = (int32_t)r;
      int ins = hs_insert(&hs, states, n, count);
      if (ins < 0) { hs_free(&hs); free(states); free(pidx); free(pr); free(y); bfs_fail(res); return res; }
      count++;

      if (stop_at && memcmp(y, stop_at, row_bytes) == 0) {
        res->states = states;
        res->parent_idx = pidx;
        res->parent_r = pr;
        res->count = count;
        res->found = 1;
        res->found_idx = (int64_t)(count - 1);
        res->exhausted = 0;
        hs_free(&hs);
        free(y);
        return res;
      }
      if (count > cap) {
        done = 1;
        res->exhausted = 0;
        break;
      }
    }
    head++;
  }

  res->states = states;
  res->parent_idx = pidx;
  res->parent_r = pr;
  res->count = count;
  res->found = 0;
  res->found_idx = -1;
  res->exhausted = done ? 0 : 1;
  hs_free(&hs);
  free(y);
  return res;
}

REA_API void rea_free_bfs(ReaBFSResult *res) {
  if (!res) return;
  free(res->states);
  free(res->parent_idx);
  free(res->parent_r);
  free(res);
}

/* ------------------------------------------------------------------- traces */

REA_API int rea_run_trace(uint32_t n, uint32_t m,
                          const uint64_t *init,
                          const uint64_t *react,
                          const uint64_t *prod,
                          const uint64_t *limit,
                          const ReaGuards *guards,
                          const uint32_t *trace, uint32_t tlen,
                          uint64_t *out) {
  if (n == 0) return 0;
  size_t bytes = (size_t)n * sizeof(uint64_t);
  uint64_t *cur = (uint64_t *)malloc(bytes);
  uint64_t *nxt = (uint64_t *)malloc(bytes);
  if (!cur || !nxt) { free(cur); free(nxt); return 0; }
  memcpy(cur, init, bytes);
  int ok = 1;
  for (uint32_t i = 0; i < tlen; i++) {
    uint32_t r = trace[i];
    if (r >= m) { ok = 0; break; }
    const uint64_t *bb = limit ? limit + (uint64_t)r * n : NULL;
    if (!guards_ok(guards, r, cur, n)) { ok = 0; break; }
    if (is_blocked(bb, cur, n)) { ok = 0; break; }
    if (!rea_enabled_fire(cur, react + (uint64_t)r * n, prod + (uint64_t)r * n, n, nxt)) {
      ok = 0;
      break;
    }
    uint64_t *tmp = cur; cur = nxt; nxt = tmp;
  }
  if (ok && out) memcpy(out, cur, bytes);
  free(cur);
  free(nxt);
  return ok;
}

/* -------------------------------------------------------------- closed sets */

REA_API int rea_check_closed(uint32_t n, uint32_t m,
                             const uint64_t *react,
                             const uint64_t *prod,
                             const uint64_t *limit,
                             const ReaGuards *guards,
                             const uint64_t *states,
                             uint64_t count) {
  if (n == 0) return 0;
  HashSet hs;
  if (!hs_init(&hs, count < 16 ? 64 : count * 2 + 1)) return 0;
  for (uint64_t i = 0; i < count; i++) {
    if (hs_insert(&hs, states, n, i) < 0) { hs_free(&hs); return 0; }
  }
  size_t bytes = (size_t)n * sizeof(uint64_t);
  uint64_t *y = (uint64_t *)malloc(bytes);
  if (!y) { hs_free(&hs); return 0; }
  int ok = 1;
  for (uint64_t i = 0; i < count && ok; i++) {
    const uint64_t *x = states + i * (uint64_t)n;
    for (uint32_t r = 0; r < m; r++) {
      const uint64_t *bb = limit ? limit + (uint64_t)r * n : NULL;
      if (!guards_ok(guards, r, x, n)) continue;
      if (is_blocked(bb, x, n)) continue;
      if (!rea_enabled_fire(x, react + (uint64_t)r * n, prod + (uint64_t)r * n, n, y))
        continue;
      if (hs_find(&hs, states, n, y) < 0) { ok = 0; break; }
    }
  }
  free(y);
  hs_free(&hs);
  return ok;
}

REA_API const char *rea_core_info(void) {
  return "rea-core 0.5 (C99 BFS/hash table + limit/when guards + x86-64 GAS assembly rea_enabled_fire)";
}
