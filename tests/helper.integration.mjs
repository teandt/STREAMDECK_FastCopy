import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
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

function fixtureIni(titles) {
  return '\uFEFF[jobhist_0]\r\ntitle="history"\r\n' + titles.map((title, index) =>
    `[job_${index}]\r\n title = "${title}"\r\nsrc="C:\\private-fixture\\source"\r\n`).join("")
    + '[job_10]\r\ntitle="stale numbered entry"\r\n';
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

async function withCleanup(verify, cleanup) {
  const failures = [];
  try {
    await verify();
  } catch (error) {
    failures.push(error);
  }
  try {
    await cleanup();
  } catch (error) {
    failures.push(error);
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, "Test and cleanup both failed");
}

test("retains both verification and cleanup failures", async () => {
  const assertionFailure = new assert.AssertionError({ message: "The fixture state did not match" });
  const cleanupFailure = Object.assign(new Error("Could not stop the fixture"), { code: "EPERM" });
  const failVerification = () => { throw assertionFailure; };
  const failCleanup = () => { throw cleanupFailure; };

  await assert.rejects(withCleanup(failVerification, failCleanup), (error) => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [assertionFailure, cleanupFailure]);
    return true;
  });
  await assert.rejects(withCleanup(failVerification, () => {}), (error) => error === assertionFailure);
  await assert.rejects(withCleanup(() => {}, failCleanup), (error) => error === cleanupFailure);
});

test("the Windows helper isolates jobs, rejects aliases of an active job and recovers after interruption", { timeout: 90_000 }, async () => {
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
  const testJobPrefix = `Test ${randomUUID().toUpperCase()} `;
  const jobs = {
    music: { jobName: testJobPrefix + "musicのNASバックアップ", label: "音楽", progressPattern: "^whole (?<percent>.+)$" },
    alias: { jobName: testJobPrefix + "MUSICのNASバックアップ", label: "同じジョブ" },
    photos: { jobName: testJobPrefix + "写真 コピー", label: "写真" },
    special: { jobName: testJobPrefix + '写真 "保管"\\' },
  };

  function catalog(environment = {}) {
    const result = spawnSync(exe, ["catalog"], {
      env: { ...process.env, LOCALAPPDATA: activeDirectory, ...environment }, encoding: "utf8", windowsHide: true,
    });
    assert.equal(result.status, 0, result.stderr);
    return new Map(JSON.parse(result.stdout).map((job) => [job.id, job]));
  }

  function helper(args, mode = "") {
    const child = spawn(exe, args, {
      env: {
        ...process.env, LOCALAPPDATA: activeDirectory,
        BACKUP_FIXTURE_MODE: mode, BACKUP_FIXTURE_JOB_PREFIX: testJobPrefix,
      },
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
  async function state(key) {
    try {
      return JSON.parse(await readFile(join(directory, "jobs", key, "status.json"), "utf8"));
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "EPERM") return undefined;
      throw error;
    }
  }
  async function snapshot(key, id, predicate) {
    return eventually(async () => {
      const current = await state(key);
      return current?.runId === id && predicate(current) && current;
    }, `Missing expected state for ${id}: ${predicate}`);
  }

  await withCleanup(async () => {
    assert.equal(catalog().size, 0);
    await writeFile(config, JSON.stringify({ fcpPath: "", jobs }));
    const available = catalog();
    const music = available.get("music").key;
    const photos = available.get("photos").key;
    const special = available.get("special").key;
    assert.equal(available.get("alias").key, music);
    assert.equal(available.get("special").label, jobs.special.jobName);
    assert.notEqual(photos, music);
    assert.equal(await helper(["run", "unknown", music, randomUUID()]).exit, 1);
    assert.equal(await helper(["run", "photos", music, randomUUID()]).exit, 1);
    assert.equal(await state(music), undefined);
    assert.equal(await helper(["run", "music", music, randomUUID()]).exit, 1);
    assert.equal((await state(music)).failureKind, "configuration");
    await writeFile(config, JSON.stringify({ fcpPath, jobs }));
    const previousPath = join(fixtureDir, "previous", "fcp.exe");
    assert.equal(await helper(["run", "music", music, randomUUID(), previousPath]).exit, 1);
    assert.equal((await state(music)).failureKind, "configuration");

    const failedId = randomUUID();
    assert.equal(await helper(["run", "music", music, failedId], "fail").exit, 1);
    assert.equal((await state(music)).exitCode, 37);
    assert.equal((await state(music)).failureKind, "fastcopy-exit");

    const interruptedId = randomUUID();
    const interrupted = helper(["run", "music", music, interruptedId], "hold");
    const running = await snapshot(music, interruptedId, (value) => value.phase === "running");
    assert.equal(await helper(["run", "alias", music, randomUUID()]).exit, 2);
    assert.equal(await helper(["run", "photos", photos, randomUUID()]).exit, 1);
    assert.equal((await state(photos)).exitCode, 52);
    assert.equal(await helper(["run", "special", special, randomUUID()]).exit, 0);
    assert.equal((await state(music)).runId, interruptedId);
    assert.equal(await helper(["recover", music]).exit, 2);
    interrupted.child.kill();
    await interrupted.exit;
    await eventually(async () => (await helper(["recover", music]).exit) === 0, "interrupted process remained live");
    assert.equal((await state(music)).failureKind, "interrupted");
    assert.equal((await state(music)).processId, running.processId);
    assert.throws(() => process.kill(running.processId, 0), { code: "ESRCH" });

    const workingId = randomUUID();
    const working = helper(["run", "music", music, workingId], "working");
    await snapshot(music, workingId, (value) => value.phase === "running" && value.progressPercent === 0);
    await snapshot(music, workingId, ({ phase, progressPercent }) =>
      phase === "running" && Number.isFinite(progressPercent) && Math.abs(progressPercent - 42.9) < 1e-9);
    await snapshot(music, workingId, (value) => value.phase === "running" && value.progressPercent === null);
    await snapshot(music, workingId, (value) => value.phase === "running" && value.progressPercent === 98);
    assert.equal(await working.exit, 0);
    assert.equal((await state(music)).phase, "success");
    assert.equal((await state(music)).exitCode, 0);
    assert.equal(await helper(["run", "alias", music, randomUUID()]).exit, 2);

    const log = (await readFile(join(directory, "jobs", music, "run-log.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    assert.deepEqual(log.map((entry) => entry.failureKind), ["configuration", "fastcopy-exit", "interrupted", null]);
    assert.ok(log.every((entry) => !JSON.stringify(entry).includes(fcpPath)));
    assert.ok(log.every((entry) => entry.jobId === "music"));

    const portable = join(activeDirectory, "portable");
    await cp(fixtureDir, portable, { recursive: true });
    const portableIni = join(portable, "FastCopy2.ini");
    const portableFcp = join(portable, "fcp.exe");
    const registeredNames = [jobs.photos.jobName, jobs.music.jobName, jobs.special.jobName];
    await writeFile(portableIni, fixtureIni(registeredNames));
    await writeFile(config, JSON.stringify({ fcpPath: portableFcp }));
    const byTitle = () => new Map([...catalog().values()].map((entry) => [entry.label, entry]));
    const discovered = byTitle();
    assert.deepEqual([...discovered.keys()], registeredNames);
    const automaticPhoto = discovered.get(jobs.photos.jobName);
    assert.match(automaticPhoto.id, /^fastcopy:[a-f0-9]{64}$/);
    assert.equal(automaticPhoto.key, photos);
    assert.equal(automaticPhoto.visible, true);
    assert.equal(await helper(["run", automaticPhoto.id, photos, randomUUID()]).exit, 1);
    assert.equal((await state(photos)).exitCode, 52);

    // Reordering FastCopy's sections and adding a label override must preserve existing IDs.
    await writeFile(portableIni, fixtureIni([...registeredNames].reverse()));
    assert.equal(byTitle().get(jobs.photos.jobName).id, automaticPhoto.id);
    await writeFile(config, JSON.stringify({
      fcpPath: portableFcp,
      jobs: { ...jobs, stale: { jobName: "missing from the INI" } },
    }));
    const withOverrides = catalog();
    assert.equal(withOverrides.get("music").label, "音楽");
    assert.equal(withOverrides.get("alias").key, music);
    assert.equal(withOverrides.get(automaticPhoto.id).visible, false);
    assert.equal(withOverrides.get(automaticPhoto.id).label, "写真");
    assert.equal(withOverrides.has("stale"), false);
    assert.equal(await helper(["run", automaticPhoto.id, photos, randomUUID()]).exit, 1);
    assert.equal((await state(photos)).exitCode, 52);

    const foreignId = randomUUID();
    const unrelated = helper(["run", automaticPhoto.id, photos, foreignId], "foreign-report");
    assert.equal(await unrelated.exit, 1);
    assert.equal((await state(photos)).exitCode, 52);

    const logDirectory = join(directory, "fastcopy");
    const savedLogDirectory = join(activeDirectory, "saved-fastcopy-logs");
    await rename(logDirectory, savedLogDirectory);
    await writeFile(logDirectory, "Not a directory");
    assert.equal(await helper(["run", automaticPhoto.id, photos, randomUUID()]).exit, 1);
    assert.equal((await state(photos)).exitCode, 52);
    await rm(logDirectory);
    await rename(savedLogDirectory, logDirectory);

    for (const [mode, phase, code] of [
      ["gui-error", "failure", 1],
      ["gui-aborted", "failure", 1],
      ["gui-success", "success", 0],
    ]) {
      const runId = randomUUID();
      const launched = helper(["run", automaticPhoto.id, photos, runId], mode);
      const active = await snapshot(photos, runId, (value) => value.phase === "running");
      await withCleanup(async () => {
        assert.equal(await launched.exit, code);
        const completed = await state(photos);
        assert.equal(completed.runId, runId);
        assert.equal(completed.phase, phase);
        assert.equal(completed.failureKind, code === 0 ? null : "fastcopy-result");
        assert.equal(completed.exitCode, null);
        assert.doesNotThrow(() => process.kill(active.processId, 0));
      }, () => {
        try {
          process.kill(active.processId);
        } catch (error) {
          if (error.code !== "ESRCH") throw error;
        }
      });
    }

    // A job removed in FastCopy won't be offered or run through a stale key selection.
    const lastPhotoRun = (await state(photos)).runId;
    await writeFile(portableIni, fixtureIni([jobs.music.jobName]));
    assert.equal(catalog().has(automaticPhoto.id), false);
    assert.equal(await helper(["run", automaticPhoto.id, photos, randomUUID()]).exit, 1);
    assert.equal((await state(photos)).runId, lastPhotoRun);

    const roaming = join(activeDirectory, "Roaming");
    await mkdir(join(roaming, "FastCopy"), { recursive: true });
    await writeFile(join(roaming, "FastCopy", "FastCopy2.ini"), fixtureIni([jobs.photos.jobName]));
    for (const folder of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].filter(Boolean)) {
      // Reading a catalog only needs the configured path. All fixture files stay in the test directory.
      await writeFile(config, JSON.stringify({ fcpPath: join(folder, "FastCopy discovery fixture", "fcp.exe") }));
      const roamingCatalog = catalog({ APPDATA: roaming });
      assert.deepEqual([...roamingCatalog.values()].map(({ label }) => label), [jobs.photos.jobName]);
    }
  }, async () => {
    await Promise.all(Array.from(children, async ({ child, exit }) => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await exit.catch(() => {});
    }));
    const resolvedDirectory = await realpath(activeDirectory);
    if (dirname(resolvedDirectory) === await realpath(output)) {
      await rm(resolvedDirectory, { recursive: true, force: true });
    }
  });
});
