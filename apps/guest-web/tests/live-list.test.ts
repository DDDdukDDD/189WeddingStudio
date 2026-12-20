import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeFirstPage } from "../src/studio/api.ts";

const list = (ids: string, total = ids.length, next: string | null = null) => ({
  items: [...ids].map((id) => ({ id })),
  total,
  next,
});
const ids = (l: ReturnType<typeof list> | null) => l && l.items.map((x) => x.id).join("");

test("new photos from another device appear first and older pages stay", () =>
  assert.equal(ids(mergeFirstPage(list("cba", 9, "a"), list("edc", 11, "c"))), "edcba"));
test("a photo deleted elsewhere restarts the list", () =>
  assert.equal(mergeFirstPage(list("cba"), list("ca", 2)), null));
test("a burst larger than one page restarts the list instead of leaving a gap", () =>
  assert.equal(mergeFirstPage(list("cba", 9, "a"), list("zyx", 30, "x")), null));
