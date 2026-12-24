#ifndef REA_CORE_H
#define REA_CORE_H

#include <stdint.h>

#ifdef _WIN32
#  define REA_API __declspec(dllexport)
#else
#  define REA_API
#endif

/* Result of breadth-first exploration of a CRN state graph. */
typedef struct {
  uint64_t count;        /* number of states                       */
  uint64_t cap;          /* cap that was passed in                 */
  uint64_t *states;      /* count * n molecule counts              */
  int64_t  *parent_idx;  /* parent state index, -1 for the root    */
  int32_t  *parent_r;    /* reaction used from parent, -1 for root */
  int32_t  exhausted;    /* 1 iff the whole reachable set is listed */
  int32_t  found;        /* 1 iff stop_at was discovered           */
  int64_t  found_idx;    /* index of stop_at when found >= 0       */
  int32_t  error;        /* 1 on allocation failure                */
} ReaBFSResult;

/* BFS from `init`.  `react`/`prod` are m*n row-major arrays.
   `limit` is an optional m*n array of inhibitor thresholds: if
   limit[r*n+s] = k > 0, reaction r is enabled only while x[s] < k
   (k = 1 means the species must be absent; k = 0 means no restriction).
   `stop_at` may be NULL.  If the reachable set is larger than `cap`,
   exploration stops with exhausted = 0. Matching order with the Python
   reference implementation: FIFO by discovery, reactions in index order. */
REA_API ReaBFSResult *rea_bfs(uint32_t n, uint32_t m,
                              const uint64_t *init,
                              const uint64_t *react,
                              const uint64_t *prod,
                              const uint64_t *limit,
                              const uint64_t *stop_at,
                              uint64_t cap);

REA_API void rea_free_bfs(ReaBFSResult *res);

/* Execute a reaction trace.  Returns 1 and writes the final state to `out`
   (if non-NULL) when every reaction is enabled, 0 otherwise. */
REA_API int rea_run_trace(uint32_t n, uint32_t m,
                          const uint64_t *init,
                          const uint64_t *react,
                          const uint64_t *prod,
                          const uint64_t *limit,
                          const uint32_t *trace, uint32_t tlen,
                          uint64_t *out);

/* Check that the finite list of `count` states is closed under every enabled
   firing.  Returns 1 iff closed. */
REA_API int rea_check_closed(uint32_t n, uint32_t m,
                             const uint64_t *react,
                             const uint64_t *prod,
                             const uint64_t *limit,
                             const uint64_t *states,
                             uint64_t count);

/* Human-readable description of the native core. */
REA_API const char *rea_core_info(void);

#endif /* REA_CORE_H */
