import Std

/-!
# Rea.Semantics

A small, self-contained formal semantics for chemical reaction networks (CRNs)
and the soundness proofs of every certificate that the Rea toolchain emits.
Only Lean's core library (`Init` + `Std`) is required: no Mathlib.

A CRN is a Petri net: `n` species (places) and `m` reactions (transitions).
A state is a vector of molecule counts `Fin n → Nat`.  Firing reaction `r` in
state `x` subtracts its reactant stoichiometry and adds its product
stoichiometry.  Nothing here assumes anything about rates: all results are
about the *transition graph* (qualitative / structural semantics), which is
the semantics used by Petri-net verification and by many CRN programming
results.

Certificates (checked in the Lean kernel, produced by untrusted Python code):

* `lin_invariant`           -- linear (P-)invariants;
* `not_reachable_of_lin_ne` -- separation of a target by an invariant;
* `empty_siphon_*`          -- siphons that start empty stay empty;
* `marked_trap_*`           -- traps that start marked stay marked;
* `potential_fire_add`      -- linear ranking functions strictly decrease;
* `no_infinite_run`         -- hence every execution terminates;
* `runTrace_sound`          -- reachability witnesses (explicit traces);
* `mem_of_reachable_of_closed` -- closed finite lists over-approximate reachable states;
* `not_reachable_of_closed`, `deadlock_free_of_closed`, `deadlock_unique_of_closed`;
* `exists_infinite_run_of_trace_cycle[_in]` -- cycles and CTL EG;
* `release_of_preSet`, `inevitable_of_tableOutside`, `fair_inevitable_of_tableOutside`,
  `strongfair_inevitable_of_tableOutside` -- LTL Release, liveness and fairness;
* `rateDrift_lin_zero`, `odeLinDeriv_zero`, `rateDrift_lin_nonpos`, `odeLinDeriv_nonpos`
  -- CTMC/ODE zero drift for invariants and non-positive drift for Lyapunov functions.
-/

namespace Rea

/-! ## Finite sums without Mathlib -/

/-- Sum of `f` over `i : Fin n`, computed as a list fold. -/
def sumFin {α : Type} [Add α] [Zero α] (n : Nat) (f : Fin n → α) : α :=
  ((List.finRange n).map f).sum

theorem sumFin_congr {α : Type} [Add α] [Zero α] {n : Nat} {f g : Fin n → α}
    (h : ∀ i, f i = g i) : sumFin n f = sumFin n g := by
  unfold sumFin
  rw [List.map_congr_left (fun a _ => h a)]

private theorem list_sum_map_add_nat {α : Type} (l : List α) (f g : α → Nat) :
    (l.map (fun a => f a + g a)).sum = (l.map f).sum + (l.map g).sum := by
  induction l with
  | nil => simp
  | cons a t ih =>
      simp only [List.map_cons, List.sum_cons, ih]
      omega

private theorem list_sum_map_add_int {α : Type} (l : List α) (f g : α → Int) :
    (l.map (fun a => f a + g a)).sum = (l.map f).sum + (l.map g).sum := by
  induction l with
  | nil => simp
  | cons a t ih =>
      simp only [List.map_cons, List.sum_cons, ih]
      omega

private theorem list_sum_map_sub_int {α : Type} (l : List α) (f g : α → Int) :
    (l.map (fun a => f a - g a)).sum = (l.map f).sum - (l.map g).sum := by
  induction l with
  | nil => simp
  | cons a t ih =>
      simp only [List.map_cons, List.sum_cons, ih]
      omega

private theorem list_sum_map_nonneg_int {α : Type} (l : List α) (f : α → Int)
    (h : ∀ a, a ∈ l → 0 ≤ f a) : 0 ≤ (l.map f).sum := by
  induction l with
  | nil => simp
  | cons a t ih =>
      simp only [List.map_cons, List.sum_cons]
      have h1 : 0 ≤ f a := h a (by simp)
      have h2 : 0 ≤ (t.map f).sum := ih (fun x hx => h x (by simp [hx]))
      omega

private theorem list_le_sum_map_nat {α : Type} (l : List α) (f : α → Nat) (a : α)
    (ha : a ∈ l) : f a ≤ (l.map f).sum := by
  induction l with
  | nil => cases ha
  | cons b t ih =>
      simp only [List.map_cons, List.sum_cons]
      cases ha with
      | head => omega
      | tail _ ht =>
          have := ih ht
          omega

private theorem list_sum_map_cast_int {α : Type} (l : List α) (f : α → Nat) :
    (((l.map f).sum : Nat) : Int) = (l.map (fun a => (f a : Int))).sum := by
  induction l with
  | nil => rfl
  | cons a t ih =>
      simp only [List.map_cons, List.sum_cons, Int.natCast_add, ih]

theorem sumFin_add_nat {n : Nat} (f g : Fin n → Nat) :
    sumFin n (fun i => f i + g i) = sumFin n f + sumFin n g :=
  list_sum_map_add_nat (List.finRange n) f g

theorem sumFin_add_int {n : Nat} (f g : Fin n → Int) :
    sumFin n (fun i => f i + g i) = sumFin n f + sumFin n g :=
  list_sum_map_add_int (List.finRange n) f g

theorem sumFin_sub_int {n : Nat} (f g : Fin n → Int) :
    sumFin n (fun i => f i - g i) = sumFin n f - sumFin n g :=
  list_sum_map_sub_int (List.finRange n) f g

theorem sumFin_nonneg_int {n : Nat} (f : Fin n → Int) (h : ∀ i, 0 ≤ f i) :
    0 ≤ sumFin n f :=
  list_sum_map_nonneg_int (List.finRange n) f (fun i _ => h i)

private theorem list_sum_map_nonpos_int {α : Type} (l : List α) (f : α → Int)
    (h : ∀ a, a ∈ l → f a ≤ 0) : (l.map f).sum ≤ 0 := by
  induction l with
  | nil => simp
  | cons a t ih =>
      simp only [List.map_cons, List.sum_cons]
      have h1 : f a ≤ 0 := h a (by simp)
      have h2 : (t.map f).sum ≤ 0 := ih (fun x hx => h x (by simp [hx]))
      omega

theorem sumFin_nonpos_int {n : Nat} (f : Fin n → Int) (h : ∀ i, f i ≤ 0) :
    sumFin n f ≤ 0 :=
  list_sum_map_nonpos_int (List.finRange n) f (fun i _ => h i)

theorem le_sumFin_nat {n : Nat} (f : Fin n → Nat) (i : Fin n) :
    f i ≤ sumFin n f :=
  list_le_sum_map_nat (List.finRange n) f i (List.mem_finRange i)

theorem sumFin_cast_int {n : Nat} (f : Fin n → Nat) :
    ((sumFin n f : Nat) : Int) = sumFin n (fun i => (f i : Int)) :=
  list_sum_map_cast_int (List.finRange n) f

private theorem list_sum_map_zero_int {α : Type} (l : List α) :
    (l.map (fun _ => (0 : Int))).sum = 0 := by
  induction l with
  | nil => rfl
  | cons _ _ ih => simp [ih]

theorem sumFin_zero_int {n : Nat} :
    sumFin n (fun _ : Fin n => (0 : Int)) = 0 :=
  list_sum_map_zero_int (List.finRange n)

/-! ## States and decidable equality for states -/

/-- A state assigns a molecule count to each of `n` species. -/
abbrev State (n : Nat) := Fin n → Nat

/-- Integer-valued rate law for the rate/CTMC semantics below.
(Rational rates are covered by clearing denominators in the zero-drift
identities; the qualitative reachability semantics uses no rates at all.) -/
abbrev RateLaw (n m : Nat) := Fin m → State n → Int

/-- Boolean universal quantification over `Fin n`. -/
def allFin (n : Nat) (p : Fin n → Bool) : Bool :=
  (List.finRange n).all p

theorem allFin_true {n : Nat} {p : Fin n → Bool} (h : allFin n p = true) :
    ∀ i, p i = true :=
  fun i => (List.all_eq_true.mp h) i (List.mem_finRange i)

theorem allFin_true_intro {n : Nat} {p : Fin n → Bool} (h : ∀ i, p i = true) :
    allFin n p = true :=
  List.all_eq_true.mpr (fun i _ => h i)

/-- Boolean equality of states (pointwise). -/
def stateEqB {n : Nat} (x y : State n) : Bool :=
  allFin n (fun i => x i == y i)

theorem stateEqB_eq {n : Nat} (x y : State n) : stateEqB x y = true ↔ x = y := by
  constructor
  · intro h
    funext i
    exact beq_iff_eq.mp (allFin_true h i)
  · intro h
    subst h
    apply allFin_true_intro
    intro i
    exact beq_iff_eq.mpr rfl

/-- Decidable equality of states, built from `stateEqB`. -/
instance instDecidableEqState {n : Nat} : DecidableEq (State n) :=
  fun x y =>
    if h : stateEqB x y = true then
      isTrue ((stateEqB_eq x y).mp h)
    else
      isFalse (fun heq => h ((stateEqB_eq x y).mpr heq))

/-- First trace associated with `x` in a state/trace table (default `[]`). -/
def lookupTrace {n m : Nat} : List (State n × List (Fin m)) → State n → List (Fin m)
  | [], _ => []
  | (y, tr) :: rest, x => if x = y then tr else lookupTrace rest x

/-- `x` is a key in the table `l` iff it is the first component of some pair. -/
theorem exists_pair_of_mem_map_fst {n m : Nat} (l : List (State n × List (Fin m)))
    {x : State n} (hx : x ∈ l.map Prod.fst) : ∃ tr, (x, tr) ∈ l := by
  rw [List.mem_map] at hx
  rcases hx with ⟨⟨y, tr⟩, hmem, hyx⟩
  cases hyx
  exact ⟨tr, hmem⟩

/-- Build a state from a list of molecule counts (missing entries are zero). -/
def st {n : Nat} (l : List Nat) : State n :=
  fun i => l.getD i.val 0

/-- Build an integer weight vector from a list. -/
def coef {n : Nat} (l : List Int) : Fin n → Int :=
  fun i => l.getD i.val 0

/-- Build a Boolean species mask from a list (missing entries are `false`). -/
def mask {n : Nat} (l : List Bool) : Fin n → Bool :=
  fun i => l.getD i.val false

/-- A linear guard `weights · x ≤ rhs` over the integers. -/
abbrev Guard (n : Nat) := (Fin n → Int) × Int

/-- Guard evaluation on a state. -/
def guardHolds {n : Nat} (x : State n) (g : Guard n) : Prop :=
  sumFin n (fun s => g.1 s * (x s : Int)) ≤ g.2

/-- A CRN with `n` species and `m` reactions.

`react`/`prod` are stoichiometric vectors.  `limit r s = k` with `k > 0` is
an inhibitor threshold: reaction `r` may fire only when `x s < k`
(in particular `k = 1` means "species `s` must be absent").  `limit r s = 0`
means no restriction.  `guards r` is a conjunction of general linear
inequalities over species concentrations (the `when ...` clauses).
Networks without guards use the default empty lists / zero tables. -/
structure CRN (n m : Nat) where
  react : Fin m → Fin n → Nat
  prod : Fin m → Fin n → Nat
  limit : Fin m → Fin n → Nat := fun _ _ => 0
  guards : Fin m → List (Guard n) := fun _ => []

namespace CRN

variable {n m : Nat} (N : CRN n m)

/-! ## Transition semantics -/

/-- Reaction `r` is enabled in state `x` iff every reactant is available,
every inhibitor threshold is respected (`limit = 0` means no restriction,
`limit = k > 0` requires `x s < k`), and every general linear guard holds. -/
def enabled (x : State n) (r : Fin m) : Prop :=
  (∀ s, N.react r s ≤ x s ∧ (N.limit r s = 0 ∨ x s < N.limit r s)) ∧
  (∀ g ∈ N.guards r, guardHolds x g)

instance (x : State n) (r : Fin m) : Decidable (N.enabled x r) := by
  unfold enabled guardHolds; infer_instance

/-- Result of firing reaction `r` in state `x`. -/
def fire (x : State n) (r : Fin m) : State n :=
  fun s => x s - N.react r s + N.prod r s

/-- One transition step. -/
def Step (x y : State n) : Prop :=
  ∃ r : Fin m, N.enabled x r ∧ y = N.fire x r

instance (x y : State n) : Decidable (N.Step x y) := by
  unfold Step; infer_instance

/-- Finite executions from a fixed initial state: reflexive-transitive closure of `Step`. -/
inductive Reachable (x : State n) : State n → Prop
  | refl : Reachable x x
  | tail {y z : State n} : Reachable x y → N.Step y z → Reachable x z

theorem reachable_single {x y : State n} (h : N.Step x y) : N.Reachable x y :=
  Reachable.tail Reachable.refl h

/-- Prepending one step to a reachability proof. -/
theorem reachable_head {x y z : State n}
    (h1 : N.Step x y) (h2 : N.Reachable y z) : N.Reachable x z := by
  induction h2 with
  | refl => exact N.reachable_single h1
  | tail _ hstep ih => exact Reachable.tail ih hstep

/-- Every state of an execution starting at `x0` is reachable from `x0`. -/
theorem reachable_of_infinite_run (f : Nat → State n) {x0 : State n} (h0 : f 0 = x0)
    (hf : ∀ i, N.Step (f i) (f (i + 1))) : ∀ i, N.Reachable x0 (f i) := by
  intro i
  induction i with
  | zero => rw [h0]; exact Reachable.refl
  | succ i ih => exact Reachable.tail ih (hf i)

/-- Labelled execution: at every step the chosen reaction is enabled and
produces the next state. -/
def Exec (f : Nat → State n) (rho : Nat → Fin m) : Prop :=
  ∀ i, N.enabled (f i) (rho i) ∧ f (i + 1) = N.fire (f i) (rho i)

/-- Every labelled execution is an execution in the unlabelled sense. -/
theorem step_of_exec (f : Nat → State n) (rho : Nat → Fin m) (h : N.Exec f rho) :
    ∀ i, N.Step (f i) (f (i + 1)) := by
  intro i
  exact ⟨rho i, (h i).1, (h i).2⟩

/-- Weak fairness: if a reaction is continuously enabled from some time
onward, then it fires at least once after every time (hence infinitely often). -/
def WeakFair (f : Nat → State n) (rho : Nat → Fin m) : Prop :=
  ∀ r : Fin m, (∃ k, ∀ i, k ≤ i → N.enabled (f i) r) →
    ∀ k, ∃ i, k ≤ i ∧ rho i = r

/-- Strong fairness: if a reaction is enabled infinitely often, then it fires
infinitely often. -/
def StrongFair (f : Nat → State n) (rho : Nat → Fin m) : Prop :=
  ∀ r : Fin m, (∀ k, ∃ i, k ≤ i ∧ N.enabled (f i) r) →
    ∀ k, ∃ i, k ≤ i ∧ rho i = r

/-! ## Linear functionals and P-invariants -/

/-- Linear functional `y · x` over the integers.  The network is an explicit
(ignored) argument so that dot notation `N.lin` works. -/
def lin (_N : CRN n m) (y : Fin n → Int) (x : State n) : Int :=
  sumFin n (fun s => y s * (x s : Int))

/-- Net stoichiometric change of reaction `r`. -/
def delta (r : Fin m) (s : Fin n) : Int :=
  (N.prod r s : Int) - (N.react r s : Int)

/-- Firing an enabled reaction adds exactly its stoichiometric change. -/
theorem lin_fire (y : Fin n → Int) {x : State n} {r : Fin m} (hen : N.enabled x r) :
    N.lin y (N.fire x r) = N.lin y x + sumFin n (fun s => y s * N.delta r s) := by
  unfold lin
  rw [← sumFin_add_int]
  apply sumFin_congr
  intro s
  have hs : N.react r s ≤ x s := (hen.1 s).1
  simp only [CRN.fire, CRN.delta]
  rw [Int.natCast_add, Int.natCast_sub hs]
  rw [Int.mul_add, Int.mul_sub, Int.mul_sub]
  omega

/-- **P-invariant theorem.**  If `y · delta r = 0` for every reaction `r`, then
`y · x` is constant along every execution from `x0`. -/
theorem lin_invariant (y : Fin n → Int) (x0 : State n)
    (h : ∀ r : Fin m, sumFin n (fun s => y s * N.delta r s) = 0) :
    ∀ {x : State n}, N.Reachable x0 x → N.lin y x = N.lin y x0 := by
  intro x hx
  induction hx with
  | refl => rfl
  | tail _ hstep ih =>
      rename_i a b
      obtain ⟨r, hen, rfl⟩ := hstep
      rw [N.lin_fire y hen, h r, Int.add_zero, ih]

/-- Corollary: an invariant that separates a target from `x0` proves that the
target is unreachable. -/
theorem not_reachable_of_lin_ne (y : Fin n → Int) (x0 t : State n)
    (h : ∀ r : Fin m, sumFin n (fun s => y s * N.delta r s) = 0)
    (hne : N.lin y t ≠ N.lin y x0) :
    ¬ N.Reachable x0 t :=
  fun hr => hne (N.lin_invariant y x0 h hr)

/-! ## Rate semantics: CTMC drift and ODE derivative -/

/-- Expected instantaneous drift of an observable `F` under a rate law:
sum over enabled reactions of `rate * (F after - F before)`.  This is the
infinitesimal generator of the CTMC applied to `F`. -/
def rateDrift (_N : CRN n m) (rate : RateLaw n m) (F : State n → Int)
    (x : State n) : Int :=
  sumFin m (fun r =>
    if _N.enabled x r then rate r x * (F (_N.fire x r) - F x) else 0)

/-- ODE derivative of a linear functional `w · x` under a rate law. -/
def odeLinDeriv (_N : CRN n m) (rate : RateLaw n m) (w : Fin n → Int)
    (x : State n) : Int :=
  sumFin m (fun r =>
    if _N.enabled x r then rate r x * sumFin n (fun s => w s * _N.delta r s) else 0)

/-- For a linear observable, CTMC drift and ODE derivative coincide. -/
theorem rateDrift_lin_eq_odeLinDeriv (rate : RateLaw n m) (w : Fin n → Int)
    (x : State n) :
    N.rateDrift rate (fun y => N.lin w y) x = N.odeLinDeriv rate w x := by
  unfold rateDrift odeLinDeriv
  apply sumFin_congr
  intro r
  by_cases hen : N.enabled x r
  · simp only [hen, ↓reduceIte]
    have hinner : N.lin w (N.fire x r) - N.lin w x =
        sumFin n (fun s => w s * N.delta r s) := by
      have hlin := N.lin_fire w hen
      omega
    rw [hinner]
  · simp [hen]

/-- **Zero CTMC drift / ODE derivative of a P-invariant.**  If every reaction
has zero weighted stoichiometric change with respect to `w`, then for every
rate law (every choice of state-dependent rates) the expected CTMC drift and
the ODE derivative of `w · x` vanish identically. -/
theorem rateDrift_lin_zero (w : Fin n → Int)
    (h : ∀ r : Fin m, sumFin n (fun s => w s * N.delta r s) = 0)
    (rate : RateLaw n m) (x : State n) :
    N.rateDrift rate (fun y => N.lin w y) x = 0 := by
  rw [N.rateDrift_lin_eq_odeLinDeriv]
  unfold odeLinDeriv
  have hz : sumFin m (fun r =>
      if N.enabled x r then rate r x * sumFin n (fun s => w s * N.delta r s) else 0) =
      sumFin m (fun _ : Fin m => (0 : Int)) := by
    apply sumFin_congr
    intro r
    by_cases hen : N.enabled x r
    · simp [hen, h r]
    · simp [hen]
  rw [hz]
  exact sumFin_zero_int

/-- ODE form of the zero-drift invariant theorem. -/
theorem odeLinDeriv_zero (w : Fin n → Int)
    (h : ∀ r : Fin m, sumFin n (fun s => w s * N.delta r s) = 0)
    (rate : RateLaw n m) (x : State n) :
    N.odeLinDeriv rate w x = 0 := by
  rw [← N.rateDrift_lin_eq_odeLinDeriv]
  exact N.rateDrift_lin_zero w h rate x

/-- **Lyapunov non-increase (qualitative).**  If every reaction changes `w · x`
by a non-positive amount, then `w · x` never increases along transitions. -/
theorem lin_nonincreasing (w : Fin n → Int)
    (h : ∀ r : Fin m, sumFin n (fun s => w s * N.delta r s) ≤ 0)
    {x : State n} {r : Fin m} (hen : N.enabled x r) :
    N.lin w (N.fire x r) ≤ N.lin w x := by
  have hlin := N.lin_fire w hen
  have hd := h r
  omega

/-- Along every reachable state the Lyapunov functional never exceeds its
initial value. -/
theorem lin_nonincreasing_reachable (w : Fin n → Int)
    (h : ∀ r : Fin m, sumFin n (fun s => w s * N.delta r s) ≤ 0)
    {x0 x : State n} (hx : N.Reachable x0 x) :
    N.lin w x ≤ N.lin w x0 := by
  induction hx with
  | refl => exact Int.le_refl _
  | tail _ hstep ih =>
      rename_i a b
      obtain ⟨r, hen, hfire⟩ := hstep
      rw [hfire]
      exact Int.le_trans (N.lin_nonincreasing w h hen) ih

/-- **Lyapunov non-positive CTMC drift / ODE derivative.**  For a non-negative
rate law, a linear functional with non-positive stoichiometric change on every
reaction has non-positive expected CTMC drift and ODE derivative. -/
theorem rateDrift_lin_nonpos (w : Fin n → Int)
    (h : ∀ r : Fin m, sumFin n (fun s => w s * N.delta r s) ≤ 0)
    (rate : RateLaw n m) (hrate : ∀ (r : Fin m) (x : State n), 0 ≤ rate r x)
    (x : State n) :
    N.rateDrift rate (fun y => N.lin w y) x ≤ 0 := by
  unfold rateDrift
  apply sumFin_nonpos_int
  intro r
  by_cases hen : N.enabled x r
  · simp only [hen, ↓reduceIte]
    have hinner : N.lin w (N.fire x r) - N.lin w x =
        sumFin n (fun s => w s * N.delta r s) := by
      have hlin := N.lin_fire w hen
      omega
    rw [hinner]
    exact Int.mul_nonpos_of_nonneg_of_nonpos (hrate r x) (h r)
  · simp [hen]

/-- ODE form of the Lyapunov non-positive derivative theorem. -/
theorem odeLinDeriv_nonpos (w : Fin n → Int)
    (h : ∀ r : Fin m, sumFin n (fun s => w s * N.delta r s) ≤ 0)
    (rate : RateLaw n m) (hrate : ∀ (r : Fin m) (x : State n), 0 ≤ rate r x)
    (x : State n) :
    N.odeLinDeriv rate w x ≤ 0 := by
  rw [← N.rateDrift_lin_eq_odeLinDeriv]
  exact N.rateDrift_lin_nonpos w h rate hrate x

/-- Non-negative integer invariant, in `Nat`. -/
theorem nat_invariant (y : Fin n → Nat) (x0 : State n) (c : Nat)
    (h : ∀ r : Fin m, sumFin n (fun s => (y s : Int) * N.delta r s) = 0)
    (htot : sumFin n (fun s => y s * x0 s) = c) :
    ∀ {x : State n}, N.Reachable x0 x → sumFin n (fun s => y s * x s) = c := by
  intro x hx
  have hz := N.lin_invariant (fun s => (y s : Int)) x0 h hx
  unfold CRN.lin at hz
  have hL : ((sumFin n (fun s => y s * x s) : Nat) : Int)
      = sumFin n (fun s => (y s : Int) * (x s : Int)) := by
    rw [sumFin_cast_int (fun s => y s * x s)]
    apply sumFin_congr
    intro s
    exact Int.natCast_mul (y s) (x s)
  have hR : ((sumFin n (fun s => y s * x0 s) : Nat) : Int)
      = sumFin n (fun s => (y s : Int) * (x0 s : Int)) := by
    rw [sumFin_cast_int (fun s => y s * x0 s)]
    apply sumFin_congr
    intro s
    exact Int.natCast_mul (y s) (x0 s)
  have hnat : sumFin n (fun s => y s * x s) = sumFin n (fun s => y s * x0 s) :=
    Int.ofNat.inj (hL.trans (hz.trans hR.symm))
  rw [hnat, htot]

/-- A non-negative invariant bounds every species whose weight is positive. -/
theorem bounded_of_nat_invariant (y : Fin n → Nat) (x0 : State n) (c : Nat) (s : Fin n)
    (h : ∀ r : Fin m, sumFin n (fun t => (y t : Int) * N.delta r t) = 0)
    (htot : sumFin n (fun t => y t * x0 t) = c) (hs : 1 ≤ y s) :
    ∀ {x : State n}, N.Reachable x0 x → x s ≤ c := by
  intro x hx
  rw [← N.nat_invariant y x0 c h htot hx]
  calc x s = 1 * x s := (Nat.one_mul (x s)).symm
    _ ≤ y s * x s := Nat.mul_le_mul_right (x s) hs
    _ ≤ sumFin n (fun t => y t * x t) := le_sumFin_nat (fun t => y t * x t) s

/-! ## Siphons and traps -/

/-- `Z` is a siphon: every reaction producing into `Z` also consumes from `Z`. -/
def IsSiphon (Z : Fin n → Bool) : Prop :=
  ∀ r s, Z s = true → 0 < N.prod r s → ∃ s', Z s' = true ∧ 0 < N.react r s'

instance (Z : Fin n → Bool) : Decidable (N.IsSiphon Z) := by
  unfold IsSiphon; infer_instance

/-- `Z` is a trap: every reaction consuming from `Z` also produces into `Z`. -/
def IsTrap (Z : Fin n → Bool) : Prop :=
  ∀ r s, Z s = true → 0 < N.react r s → ∃ s', Z s' = true ∧ 0 < N.prod r s'

instance (Z : Fin n → Bool) : Decidable (N.IsTrap Z) := by
  unfold IsTrap; infer_instance

/-- One step preserves emptiness of a siphon. -/
theorem empty_siphon_step (Z : Fin n → Bool) (hZ : N.IsSiphon Z)
    {x y : State n} (hx : ∀ s, Z s = true → x s = 0) (hstep : N.Step x y) :
    ∀ s, Z s = true → y s = 0 := by
  intro s0 hs0
  obtain ⟨r, hen, rfl⟩ := hstep
  by_cases hp : 0 < N.prod r s0
  · obtain ⟨s', hs'Z, hs'react⟩ := hZ r s0 hs0 hp
    have hle : N.react r s' ≤ x s' := (hen.1 s').1
    rw [hx s' hs'Z] at hle
    omega
  · have hprod : N.prod r s0 = 0 := by omega
    rw [CRN.fire, hx s0 hs0, hprod]
    simp

/-- **Empty siphon theorem.**  A siphon that starts empty stays empty forever. -/
theorem empty_siphon_reachable (Z : Fin n → Bool) (hZ : N.IsSiphon Z)
    {x0 x : State n} (hx0 : ∀ s, Z s = true → x0 s = 0)
    (hx : N.Reachable x0 x) : ∀ s, Z s = true → x s = 0 := by
  induction hx with
  | refl => exact hx0
  | tail _ hstep ih => exact N.empty_siphon_step Z hZ ih hstep

/-- Corollary: no reachable state can contain a species of an initially empty siphon. -/
theorem not_reachable_of_siphon (Z : Fin n → Bool) (hZ : N.IsSiphon Z)
    {x0 t : State n} (hx0 : ∀ s, Z s = true → x0 s = 0)
    (ht : ∃ s, Z s = true ∧ 0 < t s) :
    ¬ N.Reachable x0 t := by
  intro hr
  obtain ⟨s, hsZ, hpos⟩ := ht
  have hzero := N.empty_siphon_reachable Z hZ hx0 hr s hsZ
  omega

/-- One step preserves markedness of a trap. -/
theorem marked_trap_step (Z : Fin n → Bool) (hZ : N.IsTrap Z)
    {x y : State n} (hx : ∃ s, Z s = true ∧ 0 < x s) (hstep : N.Step x y) :
    ∃ s, Z s = true ∧ 0 < y s := by
  obtain ⟨r, hen, rfl⟩ := hstep
  obtain ⟨s0, hs0Z, hs0pos⟩ := hx
  by_cases hcons : 0 < N.react r s0
  · obtain ⟨s', hs'Z, hs'prod⟩ := hZ r s0 hs0Z hcons
    refine ⟨s', hs'Z, ?_⟩
    have hle : N.react r s' ≤ x s' := (hen.1 s').1
    simp only [CRN.fire]
    omega
  · refine ⟨s0, hs0Z, ?_⟩
    have hzero : N.react r s0 = 0 := by omega
    simp only [CRN.fire, hzero]
    omega

/-- **Marked trap theorem.**  A trap that contains a molecule stays marked forever. -/
theorem marked_trap_reachable (Z : Fin n → Bool) (hZ : N.IsTrap Z)
    {x0 x : State n} (hx0 : ∃ s, Z s = true ∧ 0 < x0 s)
    (hx : N.Reachable x0 x) : ∃ s, Z s = true ∧ 0 < x s := by
  induction hx with
  | refl => exact hx0
  | tail _ hstep ih => exact N.marked_trap_step Z hZ ih hstep

/-! ## Linear ranking functions and termination -/

/-- Weighted total molecule count. -/
def potential (_N : CRN n m) (w : Fin n → Nat) (x : State n) : Nat :=
  sumFin n (fun s => w s * x s)

/-- `w` is a linear ranking with decrement `c`. -/
def IsRanking (w : Fin n → Nat) (c : Nat) : Prop :=
  0 < c ∧ ∀ r : Fin m,
    sumFin n (fun s => w s * N.prod r s) + c
      ≤ sumFin n (fun s => w s * N.react r s)

instance (w : Fin n → Nat) (c : Nat) : Decidable (N.IsRanking w c) := by
  unfold IsRanking; infer_instance

theorem cast_potential (w : Fin n → Nat) (x : State n) :
    ((N.potential w x : Nat) : Int) = N.lin (fun s => (w s : Int)) x := by
  unfold potential lin
  exact sumFin_cast_int (fun s => w s * x s)

theorem sumFin_delta (w : Fin n → Nat) (r : Fin m) :
    sumFin n (fun s => (w s : Int) * N.delta r s)
      = ((sumFin n (fun s => w s * N.prod r s) : Nat) : Int)
        - ((sumFin n (fun s => w s * N.react r s) : Nat) : Int) := by
  have hP : ((sumFin n (fun s => w s * N.prod r s) : Nat) : Int)
      = sumFin n (fun s => (w s : Int) * (N.prod r s : Int)) := by
    rw [sumFin_cast_int (fun s => w s * N.prod r s)]
    apply sumFin_congr
    intro s
    exact Int.natCast_mul (w s) (N.prod r s)
  have hR : ((sumFin n (fun s => w s * N.react r s) : Nat) : Int)
      = sumFin n (fun s => (w s : Int) * (N.react r s : Int)) := by
    rw [sumFin_cast_int (fun s => w s * N.react r s)]
    apply sumFin_congr
    intro s
    exact Int.natCast_mul (w s) (N.react r s)
  rw [show sumFin n (fun s => (w s : Int) * N.delta r s)
        = sumFin n (fun s => (w s : Int) * (N.prod r s : Int)
              - (w s : Int) * (N.react r s : Int)) from by
        apply sumFin_congr
        intro s
        unfold CRN.delta
        rw [Int.mul_sub]]
  rw [sumFin_sub_int, hP, hR]

/-- A ranking reaction strictly decreases the potential by at least `c`. -/
theorem potential_fire_add (w : Fin n → Nat) (c : Nat) (h : N.IsRanking w c)
    {x : State n} {r : Fin m} (hen : N.enabled x r) :
    N.potential w (N.fire x r) + c ≤ N.potential w x := by
  have hlin := N.lin_fire (fun s => (w s : Int)) hen
  have hdelta : sumFin n (fun s => (w s : Int) * N.delta r s) + (c : Int) ≤ 0 := by
    rw [N.sumFin_delta w r]
    have hrank : sumFin n (fun s => w s * N.prod r s) + c
        ≤ sumFin n (fun s => w s * N.react r s) := h.2 r
    omega
  have hx : (0 : Int) ≤ N.lin (fun s => (w s : Int)) x :=
    sumFin_nonneg_int (fun s => (w s : Int) * (x s : Int))
      (fun s => Int.mul_nonneg (Int.natCast_nonneg _) (Int.natCast_nonneg _))
  have hxf : (0 : Int) ≤ N.lin (fun s => (w s : Int)) (N.fire x r) :=
    sumFin_nonneg_int (fun s => (w s : Int) * (N.fire x r s : Int))
      (fun s => Int.mul_nonneg (Int.natCast_nonneg _) (Int.natCast_nonneg _))
  have goalZ : ((N.potential w (N.fire x r) + c : Nat) : Int)
      ≤ ((N.potential w x : Nat) : Int) := by
    rw [Int.natCast_add, N.cast_potential w (N.fire x r), N.cast_potential w x, hlin]
    omega
  exact Int.ofNat_le.mp goalZ

/-- **Termination theorem.**  A linear ranking excludes infinite executions. -/
theorem no_infinite_run (w : Fin n → Nat) (c : Nat) (h : N.IsRanking w c)
    (f : Nat → State n) (hf : ∀ i, N.Step (f i) (f (i + 1))) : False := by
  have hdec : ∀ i, N.potential w (f (i + 1)) < N.potential w (f i) := by
    intro i
    obtain ⟨r, hen, hfire⟩ := hf i
    rw [hfire]
    have hle := N.potential_fire_add w c h hen
    have hc : 0 < c := h.1
    omega
  have hbound : ∀ i, N.potential w (f i) + i ≤ N.potential w (f 0) := by
    intro i
    induction i with
    | zero => simp
    | succ i ih =>
        have hlt := hdec i
        omega
  have hcontra := hbound (N.potential w (f 0) + 1)
  omega

/-- The transition relation is well-founded when a ranking exists. -/
theorem wf_step_of_ranking (w : Fin n → Nat) (c : Nat) (h : N.IsRanking w c) :
    WellFounded (fun y x => N.Step x y) := by
  have aux : ∀ k : Nat, ∀ x : State n, N.potential w x = k →
      Acc (fun y x => N.Step x y) x := by
    intro k
    induction k using Nat.strongRecOn with
    | ind k ih =>
        intro x hx
        refine Acc.intro x ?_
        intro y hy
        obtain ⟨r, hen, rfl⟩ := hy
        have hle := N.potential_fire_add w c h hen
        have hc : 0 < c := h.1
        exact ih _ (by omega) (N.fire x r) rfl
  exact ⟨fun x => aux (N.potential w x) x rfl⟩

/-! ## State-dependent finite ranking (termination without a linear potential) -/

/-- Look up the rank attached to a state in an association list
(first matching pair wins, default 0). -/
def pairRankOf {n : Nat} : List (State n × Nat) → State n → Nat
  | [], _ => 0
  | (y, r) :: rest, x => if x = y then r else pairRankOf rest x

/-- If a state occurs in the list at all, then its looked-up rank is also
stored in the list with that same state. -/
theorem pairRankOf_mem {n : Nat} :
    ∀ (l : List (State n × Nat)) (x : State n),
      (∃ r, (x, r) ∈ l) → (x, pairRankOf l x) ∈ l
  | [], x, hx => by
      obtain ⟨r, hr⟩ := hx
      cases hr
  | (y, ry) :: rest, x, hx => by
      by_cases hxy : x = y
      · subst hxy
        have h : pairRankOf ((x, ry) :: rest) x = ry := by simp [pairRankOf]
        rw [h]
        exact List.mem_cons.mpr (Or.inl rfl)
      · have hx' : ∃ r, (x, r) ∈ rest := by
          obtain ⟨r, hr⟩ := hx
          rw [List.mem_cons] at hr
          rcases hr with h | h
          · exfalso
            exact hxy (congrArg Prod.fst h)
          · exact ⟨r, h⟩
        have h : pairRankOf ((y, ry) :: rest) x = pairRankOf rest x := by
          simp [pairRankOf, hxy]
        rw [h]
        exact List.mem_cons.mpr (Or.inr (pairRankOf_mem rest x hx'))

/-- Boolean checker for the state-ranking certificate. -/
def ClosedRankedB (l : List (State n × Nat)) : Bool :=
  l.all (fun p => decide (∀ t : Fin m, N.enabled p.1 t →
    (N.fire p.1 t, pairRankOf l (N.fire p.1 t)) ∈ l ∧
      pairRankOf l (N.fire p.1 t) < pairRankOf l p.1))

/-- Certificate of termination by an explicit state-dependent rank table:
the table is closed under firings and every firing strictly decreases the
looked-up rank. -/
def ClosedRanked (l : List (State n × Nat)) : Prop := N.ClosedRankedB l = true

instance (l : List (State n × Nat)) : Decidable (N.ClosedRanked l) :=
  inferInstanceAs (Decidable (N.ClosedRankedB l = true))

theorem closedRanked_elim (l : List (State n × Nat)) (h : N.ClosedRanked l)
    {x : State n} {r : Nat} (hx : (x, r) ∈ l) :
    ∀ t : Fin m, N.enabled x t →
      (N.fire x t, pairRankOf l (N.fire x t)) ∈ l ∧
        pairRankOf l (N.fire x t) < pairRankOf l x :=
  fun t hen => of_decide_eq_true ((List.all_eq_true.mp h) (x, r) hx) t hen

/-- **State-ranking termination theorem.**  A finite table of states with
ranks strictly decreasing along every firing excludes infinite executions
starting in the table.  This covers finite terminating networks with no
linear ranking. -/
theorem no_infinite_run_of_closedRanked (l : List (State n × Nat))
    (h : N.ClosedRanked l) {x0 : State n} (hx0 : ∃ r, (x0, r) ∈ l)
    (f : Nat → State n) (hf : ∀ i, N.Step (f i) (f (i + 1))) (h0 : f 0 = x0) : False := by
  have hmem : ∀ i, (f i, pairRankOf l (f i)) ∈ l := by
    intro i
    induction i with
    | zero =>
        rw [h0]
        exact pairRankOf_mem l x0 hx0
    | succ i ih =>
        obtain ⟨t, hen, hfire⟩ := hf i
        have hh := N.closedRanked_elim l h ih t hen
        rw [hfire]
        exact hh.1
  have hdec : ∀ i, pairRankOf l (f (i + 1)) < pairRankOf l (f i) := by
    intro i
    obtain ⟨t, hen, hfire⟩ := hf i
    have hh := N.closedRanked_elim l h (hmem i) t hen
    rw [← hfire] at hh
    exact hh.2
  have hbound : ∀ i, pairRankOf l (f i) + i ≤ pairRankOf l (f 0) := by
    intro i
    induction i with
    | zero => simp
    | succ i ih =>
        have hlt := hdec i
        omega
  have hcontra := hbound (pairRankOf l (f 0) + 1)
  omega

/-! ## Reachability witnesses (explicit traces) -/

/-- Execute a list of reaction indices; `none` if some reaction is disabled. -/
def runTrace (x : State n) : List (Fin m) → Option (State n)
  | [] => some x
  | r :: rs =>
      if N.enabled x r then runTrace (N.fire x r) rs else none

/-- States visited by a trace (including the starting state; stops at a disabled reaction). -/
def traceStates (x : State n) : List (Fin m) → List (State n)
  | [] => [x]
  | r :: rs => if N.enabled x r then x :: traceStates (N.fire x r) rs else [x]

/-- Any successful trace is a valid reachability proof. -/
theorem runTrace_sound : ∀ (tr : List (Fin m)) {x y : State n},
    N.runTrace x tr = some y → N.Reachable x y := by
  intro tr
  induction tr with
  | nil =>
      intro x y h
      simp only [CRN.runTrace, Option.some.injEq] at h
      subst h
      exact Reachable.refl
  | cons r rs ih =>
      intro x y h
      simp only [CRN.runTrace] at h
      split at h
      · rename_i hen
        exact N.reachable_head ⟨r, hen, rfl⟩ (ih h)
      · simp at h

/-! ## Reachable cycles and infinite executions -/

/-- Iteration of a function `f` on `α`, `iterate f n a = fⁿ(a)`. -/
def iterate {α : Type} (f : α → α) : Nat → α → α
  | 0, a => a
  | n + 1, a => f (iterate f n a)

/-- Next index on a cycle of length `L` (modulo `L`). -/
def cycNext (L : Nat) (hL : 0 < L) (i : Fin L) : Fin L :=
  ⟨(i.val + 1) % L, Nat.mod_lt _ hL⟩

/-- A closed cycle of states yields an infinite execution. -/
theorem infinite_run_of_cycle (L : Nat) (hL : 0 < L)
    (cyc : Fin L → State n)
    (hcycle : ∀ i : Fin L, N.Step (cyc i) (cyc (cycNext L hL i))) :
    ∃ g : Nat → State n, g 0 = cyc ⟨0, hL⟩ ∧ ∀ i, N.Step (g i) (g (i + 1)) := by
  let i0 : Fin L := ⟨0, hL⟩
  let g : Nat → State n := fun k => cyc (iterate (cycNext L hL) k i0)
  refine ⟨g, ?_, ?_⟩
  · rfl
  · intro i
    exact hcycle (iterate (cycNext L hL) i i0)

/-- Prepend one transition to an infinite execution. -/
theorem infinite_run_step {a b : State n} (hstep : N.Step a b)
    {g : Nat → State n} (hg0 : g 0 = b) (hg : ∀ i, N.Step (g i) (g (i + 1))) :
    ∃ f : Nat → State n, f 0 = a ∧ ∀ i, N.Step (f i) (f (i + 1)) := by
  refine ⟨fun i => match i with | 0 => a | k + 1 => g k, rfl, ?_⟩
  intro i
  cases i with
  | zero =>
      show N.Step a (g 0)
      rw [hg0]
      exact hstep
  | succ k =>
      show N.Step (g k) (g (k + 1))
      exact hg k

/-- Prepend one transition to an infinite execution that always stays in `P`. -/
theorem infinite_run_step_in (P : State n → Prop) {a b : State n} (hstep : N.Step a b)
    (hPa : P a) {g : Nat → State n} (hg0 : g 0 = b) (hg : ∀ i, N.Step (g i) (g (i + 1)))
    (hgP : ∀ i, P (g i)) :
    ∃ f : Nat → State n, f 0 = a ∧ (∀ i, N.Step (f i) (f (i + 1))) ∧ ∀ i, P (f i) := by
  refine ⟨fun i => match i with | 0 => a | k + 1 => g k, rfl, ?_, ?_⟩
  · intro i
    cases i with
    | zero =>
        show N.Step a (g 0)
        rw [hg0]
        exact hstep
    | succ k => exact hg k
  · intro i
    cases i with
    | zero => exact hPa
    | succ k => exact hgP k

/-- Prefixing an infinite run by a successfully executed trace. -/
theorem infinite_run_of_trace :
    ∀ (x : State n) (tr : List (Fin m)) (y : State n),
      N.runTrace x tr = some y →
      (∃ g : Nat → State n, g 0 = y ∧ ∀ i, N.Step (g i) (g (i + 1))) →
      ∃ f : Nat → State n, f 0 = x ∧ ∀ i, N.Step (f i) (f (i + 1)) := by
  intro x tr
  induction tr generalizing x with
  | nil =>
      intro y hpre hg
      simp only [CRN.runTrace, Option.some.injEq] at hpre
      subst hpre
      exact hg
  | cons r rs ih =>
      intro y hpre hg
      simp only [CRN.runTrace] at hpre
      split at hpre
      · rename_i hen
        obtain ⟨g, hg0, hgs⟩ := ih (N.fire x r) y hpre hg
        exact N.infinite_run_step ⟨r, hen, rfl⟩ hg0 hgs
      · simp at hpre

/-- Prefixing a `P`-invariant infinite run by a trace whose states all satisfy `P`. -/
theorem infinite_run_of_trace_in (P : State n → Prop) :
    ∀ (x : State n) (tr : List (Fin m)) (y : State n),
      N.runTrace x tr = some y →
      (∀ s ∈ N.traceStates x tr, P s) →
      (∃ g : Nat → State n, g 0 = y ∧ (∀ i, N.Step (g i) (g (i + 1))) ∧ ∀ i, P (g i)) →
      ∃ f : Nat → State n, f 0 = x ∧ (∀ i, N.Step (f i) (f (i + 1))) ∧ ∀ i, P (f i) := by
  intro x tr
  induction tr generalizing x with
  | nil =>
      intro y hrun hpre hg
      simp only [CRN.runTrace, Option.some.injEq] at hrun
      subst hrun
      exact hg
  | cons r rs ih =>
      intro y hrun hpre hg
      simp only [CRN.runTrace] at hrun
      split at hrun
      · rename_i hen
        simp only [CRN.traceStates, hen, ite_true, List.mem_cons, forall_eq_or_imp] at hpre
        have hxP : P x := hpre.1
        have htailP : ∀ s ∈ N.traceStates (N.fire x r) rs, P s := hpre.2
        obtain ⟨g, hg0, hgs, hgP⟩ := ih (N.fire x r) y hrun htailP hg
        exact N.infinite_run_step_in P ⟨r, hen, rfl⟩ hxP hg0 hgs hgP
      · simp at hrun

/-- A closed cycle that always stays in `P` gives a `P`-invariant infinite run. -/
theorem infinite_run_of_cycle_in (P : State n → Prop) (L : Nat) (hL : 0 < L)
    (cyc : Fin L → State n)
    (hcycle : ∀ i : Fin L, N.Step (cyc i) (cyc (cycNext L hL i)))
    (hP : ∀ i : Fin L, P (cyc i)) :
    ∃ g : Nat → State n, g 0 = cyc ⟨0, hL⟩ ∧ (∀ i, N.Step (g i) (g (i + 1))) ∧
      ∀ i, P (g i) := by
  let i0 : Fin L := ⟨0, hL⟩
  let g : Nat → State n := fun k => cyc (iterate (cycNext L hL) k i0)
  refine ⟨g, rfl, ?_, ?_⟩
  · intro i
    exact hcycle (iterate (cycNext L hL) i i0)
  · intro i
    exact hP (iterate (cycNext L hL) i i0)

/-- **Cycle certificate.**  A trace from `x0` to a state on an explicit closed
cycle gives an infinite execution starting at `x0`. -/
theorem exists_infinite_run_of_trace_cycle (L : Nat) (hL : 0 < L)
    (cyc : Fin L → State n)
    (hcycle : ∀ i : Fin L, N.Step (cyc i) (cyc (cycNext L hL i)))
    (pre : List (Fin m)) (hpre : N.runTrace x0 pre = some (cyc ⟨0, hL⟩)) :
    ∃ f : Nat → State n, f 0 = x0 ∧ ∀ i, N.Step (f i) (f (i + 1)) :=
  N.infinite_run_of_trace x0 pre (cyc ⟨0, hL⟩) hpre (N.infinite_run_of_cycle L hL cyc hcycle)

/-- **Path-restricted cycle certificate (general EG).**  A trace and a cycle
staying inside `P` give an infinite execution from `x0` that always stays in `P`. -/
theorem exists_infinite_run_of_trace_cycle_in (P : State n → Prop) (L : Nat) (hL : 0 < L)
    (cyc : Fin L → State n)
    (hcycle : ∀ i : Fin L, N.Step (cyc i) (cyc (cycNext L hL i)))
    (hcycP : ∀ i : Fin L, P (cyc i))
    (pre : List (Fin m)) (hpre : N.runTrace x0 pre = some (cyc ⟨0, hL⟩))
    (hpreP : ∀ s ∈ N.traceStates x0 pre, P s) :
    ∃ f : Nat → State n, f 0 = x0 ∧ (∀ i, N.Step (f i) (f (i + 1))) ∧ ∀ i, P (f i) :=
  N.infinite_run_of_trace_in P x0 pre (cyc ⟨0, hL⟩) hpre hpreP
    (N.infinite_run_of_cycle_in P L hL cyc hcycle hcycP)

/-- A trace table whose rows are all justified by `runTrace` yields
reachability of every listed state from `x0` (no per-state case split needed). -/
theorem reachable_of_mem_table (l : List (State n × List (Fin m)))
    (h : ∀ p, p ∈ l → N.runTrace x0 (lookupTrace l p.1) = some p.1)
    {x : State n} (hx : ∃ tr, (x, tr) ∈ l) : N.Reachable x0 x := by
  obtain ⟨tr, hmem⟩ := hx
  exact N.runTrace_sound (lookupTrace l x) (h (x, tr) hmem)

/-- A trace table whose rows contain a trace from each listed state to a fixed
`target` yields `Reachable x target` for every listed state. -/
theorem reaches_of_mem_table (l : List (State n × List (Fin m))) (target : State n)
    (h : ∀ p, p ∈ l → N.runTrace p.1 (lookupTrace l p.1) = some target)
    {x : State n} (hx : ∃ tr, (x, tr) ∈ l) : N.Reachable x target := by
  obtain ⟨tr, hmem⟩ := hx
  exact N.runTrace_sound (lookupTrace l x) (h (x, tr) hmem)

/-! ## Closed finite lists: certified bounded exploration -/

/-- `C` is closed under every enabled firing from its states. -/
def Closed (C : List (State n)) : Prop :=
  ∀ x, x ∈ C → ∀ r : Fin m, N.enabled x r → N.fire x r ∈ C

instance (C : List (State n)) : Decidable (N.Closed C) := by
  unfold Closed; infer_instance

/-- Every state reachable from a member of a closed list stays inside it. -/
theorem mem_of_reachable_of_closed (C : List (State n)) (hC : N.Closed C)
    {x0 x : State n} (hx0 : x0 ∈ C) (hr : N.Reachable x0 x) : x ∈ C := by
  induction hr with
  | refl => exact hx0
  | tail _ hstep ih =>
      obtain ⟨r, hen, hfire⟩ := hstep
      rw [hfire]
      exact hC _ ih r hen

/-- **Closed-set non-reachability.** -/
theorem not_reachable_of_closed (C : List (State n)) (hC : N.Closed C)
    {x0 t : State n} (hx0 : x0 ∈ C) (ht : t ∉ C) : ¬ N.Reachable x0 t :=
  fun hr => ht (N.mem_of_reachable_of_closed C hC hx0 hr)

/-- **Deadlock freedom.**  If every state of a closed list containing `x0` enables
some reaction, no reachable state is a deadlock. -/
theorem deadlock_free_of_closed (C : List (State n)) (hC : N.Closed C)
    {x0 : State n} (hx0 : x0 ∈ C)
    (hlive : ∀ x, x ∈ C → ∃ r : Fin m, N.enabled x r)
    {x : State n} (hx : N.Reachable x0 x) : ∃ r : Fin m, N.enabled x r :=
  hlive x (N.mem_of_reachable_of_closed C hC hx0 hx)

/-- **Unique deadlock.**  If a closed list contains exactly one deadlock state `t`,
then every reachable deadlock equals `t`. -/
theorem deadlock_unique_of_closed (C : List (State n)) (hC : N.Closed C)
    {x0 t : State n} (hx0 : x0 ∈ C)
    (huniq : ∀ x, x ∈ C → (¬ ∃ r : Fin m, N.enabled x r) → x = t)
    {x : State n} (hx : N.Reachable x0 x) (hd : ¬ ∃ r : Fin m, N.enabled x r) :
    x = t :=
  huniq x (N.mem_of_reachable_of_closed C hC hx0 hx) hd

/-- **Universal safety.**  Any decidable property holding on a closed list holds
on every reachable state. -/
theorem safe_of_closed (C : List (State n)) (hC : N.Closed C)
    {x0 : State n} (hx0 : x0 ∈ C) (P : State n → Prop) [DecidablePred P]
    (hP : ∀ x, x ∈ C → P x) {x : State n} (hx : N.Reachable x0 x) : P x :=
  hP x (N.mem_of_reachable_of_closed C hC hx0 hx)

/-- **Inevitable reachability of a property.**  If outside `P` every firing either
enters `P` or strictly decreases a linear potential, and every reachable deadlock
satisfies `P`, then every infinite execution visits `P`, and every reachable
deadlock satisfies `P`.  Unlike `converge`, a global ranking is not required:
states in `P` may be revisited and executions may continue through them. -/
theorem inevitable_of_rankingOutside (P : State n → Prop) [DecidablePred P]
    (w : Fin n → Nat) (c : Nat) (hc : 0 < c)
    (C : List (State n)) (hC : N.Closed C) {x0 : State n} (hx0 : x0 ∈ C)
    (hterm : ∀ x, x ∈ C → (¬ ∃ r : Fin m, N.enabled x r) → P x)
    (hrank : ∀ x, x ∈ C → ¬ P x → ∀ r : Fin m, N.enabled x r →
      P (N.fire x r) ∨ N.potential w (N.fire x r) + c ≤ N.potential w x) :
    (∀ f : Nat → State n, f 0 = x0 → (∀ i, N.Step (f i) (f (i + 1))) → ∃ i, P (f i)) ∧
    (∀ x : State n, N.Reachable x0 x → (¬ ∃ r : Fin m, N.enabled x r) → P x) := by
  constructor
  · intro f h0 hf
    by_cases h : ∃ i, P (f i)
    · exact h
    · exfalso
      have hno : ∀ i, ¬ P (f i) := fun i hi => h ⟨i, hi⟩
      have hreach : ∀ i, N.Reachable x0 (f i) := by
        intro i
        induction i with
        | zero => rw [h0]; exact Reachable.refl
        | succ i ih => exact Reachable.tail ih (hf i)
      have hstep : ∀ i, N.potential w (f (i + 1)) + c ≤ N.potential w (f i) := by
        intro i
        obtain ⟨t, hen, hfire⟩ := hf i
        have hh := hrank (f i) (N.mem_of_reachable_of_closed C hC hx0 (hreach i)) (hno i) t hen
        have hnotP : ¬ P (N.fire (f i) t) := by
          rw [← hfire]
          exact hno (i + 1)
        have hle := hh.resolve_left hnotP
        rw [hfire]
        exact hle
      have hdec : ∀ i, N.potential w (f (i + 1)) < N.potential w (f i) := by
        intro i
        have := hstep i
        omega
      have hbound : ∀ i, N.potential w (f i) + i ≤ N.potential w (f 0) := by
        intro i
        induction i with
        | zero => simp
        | succ i ih =>
            have hlt := hdec i
            omega
      have hcontra := hbound (N.potential w (f 0) + 1)
      omega
  · intro x hx hd
    exact hterm x (N.mem_of_reachable_of_closed C hC hx0 hx) hd

/-- **Inevitable reachability with a state-dependent table rank outside `P`.**
This is the table analogue of `inevitable_of_rankingOutside`: no linear potential
is required; the rank only has to decrease on transitions that stay outside `P`. -/
theorem inevitable_of_tableOutside (P : State n → Prop) [DecidablePred P]
    (C : List (State n)) (hC : N.Closed C) {x0 : State n} (hx0 : x0 ∈ C)
    (l : List (State n × Nat))
    (hterm : ∀ x, x ∈ C → (¬ ∃ r : Fin m, N.enabled x r) → P x)
    (hrank : ∀ x, x ∈ C → ¬ P x → ∀ r : Fin m, N.enabled x r →
      P (N.fire x r) ∨ pairRankOf l (N.fire x r) < pairRankOf l x) :
    (∀ f : Nat → State n, f 0 = x0 → (∀ i, N.Step (f i) (f (i + 1))) → ∃ i, P (f i)) ∧
    (∀ x : State n, N.Reachable x0 x → (¬ ∃ r : Fin m, N.enabled x r) → P x) := by
  constructor
  · intro f h0 hf
    by_cases h : ∃ i, P (f i)
    · exact h
    · exfalso
      have hno : ∀ i, ¬ P (f i) := fun i hi => h ⟨i, hi⟩
      have hreach : ∀ i, N.Reachable x0 (f i) := by
        intro i
        induction i with
        | zero => rw [h0]; exact Reachable.refl
        | succ i ih => exact Reachable.tail ih (hf i)
      have hstep : ∀ i, pairRankOf l (f (i + 1)) < pairRankOf l (f i) := by
        intro i
        obtain ⟨t, hen, hfire⟩ := hf i
        have hh := hrank (f i) (N.mem_of_reachable_of_closed C hC hx0 (hreach i)) (hno i) t hen
        have hnotP : ¬ P (N.fire (f i) t) := by
          rw [← hfire]
          exact hno (i + 1)
        have hlt := hh.resolve_left hnotP
        rw [hfire]
        exact hlt
      have hbound : ∀ i, pairRankOf l (f i) + i ≤ pairRankOf l (f 0) := by
        intro i
        induction i with
        | zero => simp
        | succ i ih =>
            have hlt := hstep i
            omega
      have hcontra := hbound (pairRankOf l (f 0) + 1)
      omega
  · intro x hx hd
    exact hterm x (N.mem_of_reachable_of_closed C hC hx0 hx) hd

/-- There is no infinite sequence of natural numbers that never increases and
strictly drops arbitrarily late. -/
theorem no_infinite_strict_drops (a : Nat → Nat)
    (hnoninc : ∀ i, a (i + 1) ≤ a i)
    (hdrop : ∀ k, ∃ i, k ≤ i ∧ a (i + 1) < a i) : False := by
  have hmono : ∀ {i j : Nat}, i ≤ j → a j ≤ a i := by
    intro i j hij
    induction hij with
    | refl => exact Nat.le_refl (a i)
    | step _ ih => exact Nat.le_trans (hnoninc _) ih
  let g : Nat → Nat := fun k =>
    Nat.rec (Classical.choose (hdrop 0))
      (fun _ prev => Classical.choose (hdrop (prev + 1))) k
  have hgstep : ∀ k, g k + 1 ≤ g (k + 1) ∧
      a (g (k + 1) + 1) < a (g (k + 1)) := by
    intro k
    exact Classical.choose_spec (hdrop (g k + 1))
  have hb : ∀ k, a (g (k + 1) + 1) < a (g k + 1) := by
    intro k
    have hs := hgstep k
    exact Nat.lt_of_lt_of_le hs.2 (hmono hs.1)
  have hbound : ∀ k, a (g k + 1) + k ≤ a (g 0 + 1) := by
    intro k
    induction k with
    | zero => simp
    | succ k ih =>
        have hlt := hb k
        omega
  have hcontra := hbound (a (g 0 + 1) + 1)
  omega

/-- **Weakly fair inevitability with a table rank outside `P`.**

`r` is continuously enabled in every reachable state outside `P`; firing `r`
either reaches `P` or strictly decreases the table rank, while every other
reaction cannot increase the rank outside `P`.  Then every **weakly fair**
labelled execution visits `P`, and every reachable deadlock satisfies `P`.
Without fairness the other reactions could keep the rank constant forever. -/
theorem fair_inevitable_of_tableOutside
    (P : State n → Prop) [DecidablePred P]
    (C : List (State n)) (hC : N.Closed C) {x0 : State n} (hx0 : x0 ∈ C)
    (l : List (State n × Nat)) (r : Fin m)
    (hterm : ∀ x, x ∈ C → (¬ ∃ s : Fin m, N.enabled x s) → P x)
    (hen : ∀ x, x ∈ C → ¬ P x → N.enabled x r)
    (hr : ∀ x, x ∈ C → ¬ P x →
      P (N.fire x r) ∨ pairRankOf l (N.fire x r) < pairRankOf l x)
    (hother : ∀ x, x ∈ C → ¬ P x → ∀ s : Fin m, N.enabled x s → s ≠ r →
      P (N.fire x s) ∨ pairRankOf l (N.fire x s) ≤ pairRankOf l x) :
    (∀ f : Nat → State n, ∀ rho : Nat → Fin m, f 0 = x0 → N.Exec f rho →
      N.WeakFair f rho → ∃ i, P (f i)) ∧
    (∀ x : State n, N.Reachable x0 x → (¬ ∃ s : Fin m, N.enabled x s) → P x) := by
  constructor
  · intro f rho h0 hexec hfair
    apply Classical.byContradiction
    intro hnoExists
    have hno : ∀ i, ¬ P (f i) := fun i hi => hnoExists ⟨i, hi⟩
    have hstep : ∀ i, N.Step (f i) (f (i + 1)) := N.step_of_exec f rho hexec
    have hreach : ∀ i, N.Reachable x0 (f i) := by
      intro i
      induction i with
      | zero => rw [h0]; exact Reachable.refl
      | succ i ih => exact Reachable.tail ih (hstep i)
    have hmem : ∀ i, f i ∈ C := fun i =>
      N.mem_of_reachable_of_closed C hC hx0 (hreach i)
    have hnoninc : ∀ i, pairRankOf l (f (i + 1)) ≤ pairRankOf l (f i) := by
      intro i
      have hi := hexec i
      by_cases hrfire : rho i = r
      · have hhr := hr (f i) (hmem i) (hno i)
        have hfireEq : f (i + 1) = N.fire (f i) r := by
          rw [hi.2, hrfire]
        have hp : ¬ P (N.fire (f i) r) := by
          intro hP
          exact hno (i + 1) (by rw [hfireEq]; exact hP)
        have hlt := hhr.resolve_left hp
        rw [hfireEq]
        exact Nat.le_of_lt hlt
      · have hho := hother (f i) (hmem i) (hno i) (rho i) hi.1 hrfire
        have hp : ¬ P (N.fire (f i) (rho i)) := by
          intro hP
          exact hno (i + 1) (by rw [hi.2]; exact hP)
        have hle := hho.resolve_left hp
        rw [hi.2]
        exact hle
    have hdrops : ∀ k, ∃ i, k ≤ i ∧
        pairRankOf l (f (i + 1)) < pairRankOf l (f i) := by
      intro k
      have hcont : ∃ k0, ∀ i, k0 ≤ i → N.enabled (f i) r :=
        ⟨0, fun i _ => hen (f i) (hmem i) (hno i)⟩
      obtain ⟨i, hik, hrho⟩ := hfair r hcont k
      refine ⟨i, hik, ?_⟩
      have hhr := hr (f i) (hmem i) (hno i)
      have hfireEq : f (i + 1) = N.fire (f i) r := by
        rw [(hexec i).2, hrho]
      have hp : ¬ P (N.fire (f i) r) := by
        intro hP
        exact hno (i + 1) (by rw [hfireEq]; exact hP)
      have hlt := hhr.resolve_left hp
      rw [hfireEq]
      exact hlt
    exact no_infinite_strict_drops (fun i => pairRankOf l (f i)) hnoninc hdrops
  · intro x hx hd
    exact hterm x (N.mem_of_reachable_of_closed C hC hx0 hx) hd

/-- **Universal LTL Release (`P R Q`).**

`C` is the finite set of states reachable before the first `P` (or at the
first `P`), i.e. it contains `x0` and is closed under firing from non-`P`
states.  If every state of `C` satisfies `Q`, then on every infinite execution
`Q` holds as long as `P` has not occurred yet, including at the first state
where `P` occurs.  Once `P` has occurred, no condition on later states is
imposed. -/
theorem release_of_preSet (P Q : State n → Prop)
    (C : List (State n))
    (hC : ∀ x, x ∈ C → ¬ P x → ∀ s : Fin m, N.enabled x s → N.fire x s ∈ C)
    {x0 : State n} (hx0 : x0 ∈ C)
    (hQ : ∀ x, x ∈ C → Q x) :
    ∀ f : Nat → State n, f 0 = x0 → (∀ i, N.Step (f i) (f (i + 1))) →
      ∀ j, (∀ i, i < j → ¬ P (f i)) → Q (f j) := by
  intro f h0 hf j hj
  have hmem : ∀ i, i ≤ j → f i ∈ C := by
    intro i hij
    induction i with
    | zero => rw [h0]; exact hx0
    | succ i ih =>
        have hle : i ≤ j := Nat.le_of_succ_le hij
        have hlt : i < j := Nat.lt_of_succ_le hij
        obtain ⟨r, hen, hfire⟩ := hf i
        have hnext := hC (f i) (ih hle) (hj i hlt) r hen
        rw [hfire]
        exact hnext
  exact hQ (f j) (hmem j (Nat.le_refl j))

/-- **Strongly fair inevitability with two table ranks outside `P`.**

No continuous enabling is required.  `l` is the main rank: firing `r`
reaches `P` or strictly decreases `l`, and other reactions do not increase
`l`.  `avoid` ranks the states outside `P` where `r` is disabled: any step
that remains both outside `P` and with `r` disabled strictly decreases
`avoid`.  Then every **strongly fair** labelled execution visits `P`.

Proof idea: if an execution stays outside `P` forever, then either `r` is
enabled infinitely often (strong fairness gives infinitely many `r` firings,
hence infinitely many strict drops of `l`), or eventually `r` is disabled
forever (then `avoid` strictly decreases at every step).  Both contradict
well-foundedness of `Nat`. -/
theorem strongfair_inevitable_of_tableOutside
    (P : State n → Prop) [DecidablePred P]
    (C : List (State n)) (hC : N.Closed C) {x0 : State n} (hx0 : x0 ∈ C)
    (l : List (State n × Nat)) (r : Fin m)
    (avoid : List (State n × Nat))
    (hterm : ∀ x, x ∈ C → (¬ ∃ s : Fin m, N.enabled x s) → P x)
    (hr : ∀ x, x ∈ C → ¬ P x → N.enabled x r →
      P (N.fire x r) ∨ pairRankOf l (N.fire x r) < pairRankOf l x)
    (hother : ∀ x, x ∈ C → ¬ P x → ∀ s : Fin m, N.enabled x s → s ≠ r →
      P (N.fire x s) ∨ pairRankOf l (N.fire x s) ≤ pairRankOf l x)
    (hdis : ∀ x, x ∈ C → ¬ P x → ¬ N.enabled x r → ∀ s : Fin m, N.enabled x s →
      P (N.fire x s) ∨ N.enabled (N.fire x s) r ∨
        pairRankOf avoid (N.fire x s) < pairRankOf avoid x) :
    (∀ f : Nat → State n, ∀ rho : Nat → Fin m, f 0 = x0 → N.Exec f rho →
      N.StrongFair f rho → ∃ i, P (f i)) ∧
    (∀ x : State n, N.Reachable x0 x → (¬ ∃ s : Fin m, N.enabled x s) → P x) := by
  constructor
  · intro f rho h0 hexec hfair
    apply Classical.byContradiction
    intro hnoExists
    have hno : ∀ i, ¬ P (f i) := fun i hi => hnoExists ⟨i, hi⟩
    have hstep : ∀ i, N.Step (f i) (f (i + 1)) := N.step_of_exec f rho hexec
    have hreach : ∀ i, N.Reachable x0 (f i) := by
      intro i
      induction i with
      | zero => rw [h0]; exact Reachable.refl
      | succ i ih => exact Reachable.tail ih (hstep i)
    have hmem : ∀ i, f i ∈ C := fun i =>
      N.mem_of_reachable_of_closed C hC hx0 (hreach i)
    by_cases hinf : ∀ k, ∃ i, k ≤ i ∧ N.enabled (f i) r
    · have hfires : ∀ k, ∃ i, k ≤ i ∧ rho i = r := fun k => hfair r hinf k
      have hnoninc : ∀ i, pairRankOf l (f (i + 1)) ≤ pairRankOf l (f i) := by
        intro i
        have hi := hexec i
        by_cases hrfire : rho i = r
        · have henr : N.enabled (f i) r := by
            have h := hi.1
            rw [hrfire] at h
            exact h
          have hhr := hr (f i) (hmem i) (hno i) henr
          have hfireEq : f (i + 1) = N.fire (f i) r := by
            rw [hi.2, hrfire]
          have hp : ¬ P (N.fire (f i) r) := by
            intro hP
            exact hno (i + 1) (by rw [hfireEq]; exact hP)
          have hlt := hhr.resolve_left hp
          rw [hfireEq]
          exact Nat.le_of_lt hlt
        · have hho := hother (f i) (hmem i) (hno i) (rho i) hi.1 hrfire
          have hp : ¬ P (N.fire (f i) (rho i)) := by
            intro hP
            exact hno (i + 1) (by rw [hi.2]; exact hP)
          have hle := hho.resolve_left hp
          rw [hi.2]
          exact hle
      have hdrops : ∀ k, ∃ i, k ≤ i ∧
          pairRankOf l (f (i + 1)) < pairRankOf l (f i) := by
        intro k
        obtain ⟨i, hik, hrho⟩ := hfires k
        refine ⟨i, hik, ?_⟩
        have henr : N.enabled (f i) r := by
          have h := (hexec i).1
          rw [hrho] at h
          exact h
        have hhr := hr (f i) (hmem i) (hno i) henr
        have hfireEq : f (i + 1) = N.fire (f i) r := by
          rw [(hexec i).2, hrho]
        have hp : ¬ P (N.fire (f i) r) := by
          intro hP
          exact hno (i + 1) (by rw [hfireEq]; exact hP)
        have hlt := hhr.resolve_left hp
        rw [hfireEq]
        exact hlt
      exact no_infinite_strict_drops (fun i => pairRankOf l (f i)) hnoninc hdrops
    · have hfin : ∃ k, ∀ i, k ≤ i → ¬ N.enabled (f i) r := by
        have h1 : ∃ k, ¬ ∃ i, k ≤ i ∧ N.enabled (f i) r :=
          Classical.not_forall.mp hinf
        obtain ⟨k, hk⟩ := h1
        refine ⟨k, fun i hik hen => hk ⟨i, hik, hen⟩⟩
      obtain ⟨k, hk⟩ := hfin
      have hdec : ∀ i, pairRankOf avoid (f (k + i + 1)) <
          pairRankOf avoid (f (k + i)) := by
        intro i
        have hi := hexec (k + i)
        have hxiNot : ¬ N.enabled (f (k + i)) r := hk (k + i) (by omega)
        have hdisj := hdis (f (k + i)) (hmem (k + i)) (hno (k + i)) hxiNot (rho (k + i)) hi.1
        have hnextP : ¬ P (f (k + i + 1)) := hno (k + i + 1)
        have hnextNot : ¬ N.enabled (f (k + i + 1)) r := hk (k + i + 1) (by omega)
        have hnot1 : ¬ P (N.fire (f (k + i)) (rho (k + i))) := by
          intro hP
          exact hnextP (by rw [hi.2]; exact hP)
        have hnot2 : ¬ N.enabled (N.fire (f (k + i)) (rho (k + i))) r := by
          intro hen
          exact hnextNot (by rw [hi.2]; exact hen)
        have hthird : pairRankOf avoid (N.fire (f (k + i)) (rho (k + i))) <
            pairRankOf avoid (f (k + i)) :=
          (hdisj.resolve_left hnot1).resolve_left hnot2
        rw [hi.2]
        exact hthird
      exact no_infinite_strict_drops (fun i => pairRankOf avoid (f (k + i)))
        (fun i => Nat.le_of_lt (hdec i))
        (fun j => ⟨j, Nat.le_refl j, hdec j⟩)
  · intro x hx hd
    exact hterm x (N.mem_of_reachable_of_closed C hC hx0 hx) hd

end CRN

end Rea
