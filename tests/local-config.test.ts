import assert from "node:assert/strict";
import test from "node:test";
import { saveFastCopyPath } from "../src/local-config.ts";

test("saving requires an absolute path to fcp.exe", () => {
  const invalidPaths = ["fcp.exe", "C:fcp.exe", String.raw`C:\FastCopy\FastCopy.exe`];
  for (const path of invalidPaths) {
    assert.equal(saveFastCopyPath("unused-config.json", path), "invalid-path", path);
  }
});
