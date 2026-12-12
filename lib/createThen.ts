// lib/createThen.ts — two writes that belong together (bug round 2,
// 2026-12-12): a new offline client and its package, a new client and their
// sessions, a template and its exercises. When the second write failed, the
// first row stayed behind, and pressing save again made a second copy.
//
// Now, when the second write fails:
//   * the first row is deleted (`undo`), so nothing is left half-made;
//   * if that delete fails too (no connection), or there is no `undo`, the
//     first row's id stays in `slot`, and the next attempt with the same
//     `key` (the same input) reuses it instead of creating another one.
// A different key means different input: the kept row is deleted if it can
// be, and a new one is created.
//
// Pure (no imports), so vitest tests it with fakes (lib/createThen.test.ts).

export type CreateSlot = { current: { key: string; id: string } | null };

export async function createThen<T>(
  slot: CreateSlot,
  key: string,
  steps: {
    create: () => Promise<string>;
    then: (id: string) => Promise<T>;
    /** Leave out when deleting the first row could take other data with it. */
    undo?: (id: string) => Promise<void>;
  },
): Promise<T> {
  const kept = slot.current;
  let id: string;
  if (kept && kept.key === key) {
    id = kept.id;
  } else {
    if (kept && steps.undo) {
      try {
        await steps.undo(kept.id);
      } catch {
        // Still unreachable: leave it, it's a row the trainer can see.
      }
    }
    slot.current = null;
    id = await steps.create();
  }
  slot.current = { key, id };

  try {
    const result = await steps.then(id);
    slot.current = null;
    return result;
  } catch (e) {
    if (steps.undo) {
      try {
        await steps.undo(id);
        slot.current = null;
      } catch {
        // Keep it: the retry reuses this row.
      }
    }
    throw e;
  }
}
