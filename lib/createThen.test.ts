import { describe, expect, it, vi } from "vitest";

import { createThen, type CreateSlot } from "./createThen";

function fakes(opts: { thenFails?: number; undoFails?: number } = {}) {
  let ids = 0;
  let thenFails = opts.thenFails ?? 0;
  let undoFails = opts.undoFails ?? 0;
  const rows = new Set<string>();
  return {
    rows,
    create: vi.fn(async () => {
      const id = `row-${++ids}`;
      rows.add(id);
      return id;
    }),
    then: vi.fn(async (id: string) => {
      if (thenFails > 0) {
        thenFails -= 1;
        throw new Error("second write failed");
      }
      return `done ${id}`;
    }),
    undo: vi.fn(async (id: string) => {
      if (undoFails > 0) {
        undoFails -= 1;
        throw new Error("offline");
      }
      rows.delete(id);
    }),
  };
}

describe("createThen", () => {
  it("creates, then runs the second write and clears the slot", async () => {
    const slot: CreateSlot = { current: null };
    const f = fakes();
    await expect(createThen(slot, "k", f)).resolves.toBe("done row-1");
    expect(f.create).toHaveBeenCalledTimes(1);
    expect(f.undo).not.toHaveBeenCalled();
    expect(slot.current).toBeNull();
    expect([...f.rows]).toEqual(["row-1"]);
  });

  it("a failed second write deletes the first row: nothing is left half-made", async () => {
    const slot: CreateSlot = { current: null };
    const f = fakes({ thenFails: 1 });
    await expect(createThen(slot, "k", f)).rejects.toThrow("second write failed");
    expect(f.undo).toHaveBeenCalledWith("row-1");
    expect(f.rows.size).toBe(0);
    expect(slot.current).toBeNull();
    // Saving again starts clean and leaves exactly one row.
    await expect(createThen(slot, "k", f)).resolves.toBe("done row-2");
    expect([...f.rows]).toEqual(["row-2"]);
  });

  it("when the delete fails too, the retry reuses the row instead of making a copy", async () => {
    const slot: CreateSlot = { current: null };
    const f = fakes({ thenFails: 1, undoFails: 1 });
    await expect(createThen(slot, "k", f)).rejects.toThrow("second write failed");
    expect(slot.current).toEqual({ key: "k", id: "row-1" });
    await expect(createThen(slot, "k", f)).resolves.toBe("done row-1");
    expect(f.create).toHaveBeenCalledTimes(1);
    expect([...f.rows]).toEqual(["row-1"]);
    expect(slot.current).toBeNull();
  });

  it("without undo the row is kept for the retry", async () => {
    const slot: CreateSlot = { current: null };
    const f = fakes({ thenFails: 1 });
    await expect(createThen(slot, "k", { create: f.create, then: f.then })).rejects.toThrow();
    expect(slot.current).toEqual({ key: "k", id: "row-1" });
    await expect(createThen(slot, "k", { create: f.create, then: f.then })).resolves.toBe("done row-1");
    expect(f.create).toHaveBeenCalledTimes(1);
  });

  it("changed input: the kept row is deleted and a new one is created", async () => {
    const slot: CreateSlot = { current: { key: "old name", id: "row-0" } };
    const f = fakes();
    f.rows.add("row-0");
    await expect(createThen(slot, "new name", f)).resolves.toBe("done row-1");
    expect(f.undo).toHaveBeenCalledWith("row-0");
    expect([...f.rows]).toEqual(["row-1"]);
  });

  it("a failed create leaves the slot empty", async () => {
    const slot: CreateSlot = { current: null };
    const create = vi.fn(async () => {
      throw new Error("offline");
    });
    await expect(createThen(slot, "k", { create, then: vi.fn() })).rejects.toThrow("offline");
    expect(slot.current).toBeNull();
  });
});
