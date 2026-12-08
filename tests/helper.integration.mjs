import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const project = resolve(import.meta.dirname, "..");
const dotnet = process.env.MUSIC_NAS_DOTNET || "dotnet";
const output = join(project, "artifacts", "test-bin");

function publish(projectFile, destination) {
  const result = spawnSync(dotnet, ["publish", projectFile, "-o", destination, "--nologo"], { stdio: "inherit" });
  if (result.error) throw result.error;
  assert.equal(result.status, 0);
}

async function eventually(check, description) {
  const deadline = Date.now() + 8_000;
  for (;;) {
    const result = await check();
    if (result) return result;
    if (Date.now() >= deadline) assert.fail(description);
    await delay(45);
  }
}

test("the Windows helper runs, publishes progress, rejects duplicates and recovers after interruption", { timeout: 90_000 }, async () => {
  const helperDir = join(output, "helper");
  const fixtureDir = join(output, "fixture with spaces");
  publish(join(project, "helper", "MusicNasBackup.Helper.csproj"), helperDir);
  publish(join(project, "tests", "fake-fcp", "fcp.csproj"), fixtureDir);
  const exe = join(helperDir, "MusicNasBackup.Helper.exe");
  const fcpPath = join(fixtureDir, "fcp.exe");
  await mkdir(output, { recursive: true });
  const activeDirectory = await mkdtemp(join(output, "run-"));
  const directory = join(activeDirectory, "MusicNasBackup");
  await mkdir(directory, { recursive: true });
  const config = join(directory, "config.json");
  const children = new Set();

  function helper(args, mode = "") {
    const child = spawn(exe, args, {
      env: { ...process.env, LOCALAPPDATA: activeDirectory, BACKUP_FIXTURE_MODE: mode },
      windowsHide: true,
      stdio: ["ignore", "ignore", "inherit"],
    });
    const exit = new Promise((done, reject) => {
      child.once("error", reject);
      child.once("exit", (code) => done(code));
    });
    children.add({ child, exit });
    return { child, exit };
  }
  async function state() {
    try {
      return JSON.parse(await readFile(join(directory, "status.json"), "utf8"));
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "EPERM") return undefined;
      throw error;
    }
  }
  async function snapshot(id, predicate) {
    return eventually(async () => {
      const current = await state();
      return current?.runId === id && predicate(current) && current;
    }, `Missing expected state for ${id}: ${predicate}`);
  }

  try {
    const missingId = randomUUID();
    assert.equal(await helper(["run", missingId]).exit, 1);
    assert.equal((await state()).failureKind, "configuration");
    await writeFile(config, JSON.stringify({ fcpPath, progressPattern: "^whole (?<percent>.+)$" }));

    const failedId = randomUUID();
    assert.equal(await helper(["run", failedId], "fail").exit, 1);
    assert.equal((await state()).exitCode, 37);
    assert.equal((await state()).failureKind, "fastcopy-exit");

    const interruptedId = randomUUID();
    const interrupted = helper(["run", interruptedId], "hold");
    const running = await snapshot(interruptedId, (value) => value.phase === "running");
    assert.equal(await helper(["run", randomUUID()]).exit, 2);
    assert.equal((await state()).runId, interruptedId);
    assert.equal(await helper(["recover"]).exit, 2);
    interrupted.child.kill();
    await interrupted.exit;
    await eventually(async () => (await helper(["recover"]).exit) === 0, "interrupted process remained live");
    assert.equal((await state()).failureKind, "interrupted");
    assert.equal((await state()).processId, running.processId);
    assert.throws(() => process.kill(running.processId, 0), { code: "ESRCH" });

    const workingId = randomUUID();
    const working = helper(["run", workingId], "working");
    await snapshot(workingId, (value) => value.phase === "running" && value.progressPercent === 0);
    await snapshot(workingId, (value) => value.phase === "running" && value.progressPercent === 42.9);
    await snapshot(workingId, (value) => value.phase === "running" && value.progressPercent === null);
    await snapshot(workingId, (value) => value.phase === "running" && value.progressPercent === 98);
    assert.equal(await working.exit, 0);
    assert.equal((await state()).phase, "success");
    assert.equal((await state()).exitCode, 0);
    assert.equal(await helper(["run", randomUUID()]).exit, 2);

    const log = (await readFile(join(directory, "run-log.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    assert.deepEqual(log.map((entry) => entry.failureKind), ["configuration", "fastcopy-exit", "interrupted", null]);
    assert.ok(log.every((entry) => !JSON.stringify(entry).includes(fcpPath)));
  } finally {
    for (const { child, exit } of children) {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await exit.catch(() => {});
    }
    const resolvedDirectory = await realpath(activeDirectory);
    if (dirname(resolvedDirectory) === await realpath(output)) {
      await rm(resolvedDirectory, { recursive: true, force: true });
    }
  }
});
