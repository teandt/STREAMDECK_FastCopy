import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/release-version-from-tag.mjs", import.meta.url));

test("release tags produce the npm package version", () => {
  for (const version of ["1.3.0", "10.22.3", "0.0.0"]) {
    const result = spawnSync(process.execPath, [script, `v${version}`], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), version);
  }
});

test("only three-part release tags are accepted", () => {
  for (const tag of ["", "1.3.0", "v1.3", "v1.3.0.0", "v1.3.0-rc.1", "v01.3.0", "v1.3.0/extra"]) {
    const result = spawnSync(process.execPath, [script, tag], { encoding: "utf8" });
    assert.equal(result.status, 1, tag);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /vMAJOR\.MINOR\.PATCH/);
  }
});
