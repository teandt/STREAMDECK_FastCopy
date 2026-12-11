import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { appendFile, chmod, cp, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocketServer } from "ws";

const project = resolve(import.meta.dirname, "..");
const artifacts = join(project, "artifacts");
const id = "com.musicnas.backup";
const plugin = join(artifacts, `${id}.sdPlugin`);

test("the built manifest derives the release version from package.json", async () => {
  const template = JSON.parse(await readFile(join(project, "manifest.template.json"), "utf8"));
  const { Version, ...metadata } = JSON.parse(await readFile(join(plugin, "manifest.json"), "utf8"));
  const { version } = JSON.parse(await readFile(join(project, "package.json"), "utf8"));
  const lockfile = JSON.parse(await readFile(join(project, "package-lock.json"), "utf8"));

  assert.deepEqual(metadata, template, "The template must supply the manifest metadata without a version");
  assert.equal(Version, `${version}.0`, "The Stream Deck and npm versions must agree");
  assert.equal(lockfile.version, version, "The lockfile version must match the npm version");
  assert.equal(lockfile.packages[""].version, version, "The lockfile root package must match the npm version");
});

test("the packaged plugin discovers and reloads FastCopy jobs in the inspector through the SDK", { timeout: 45_000 }, async () => {
  const { Version: pluginVersion } = JSON.parse(await readFile(join(plugin, "manifest.json"), "utf8"));
  const fixture = join(artifacts, "test-bin", "fixture with spaces", "fcp.exe");
  const local = await mkdtemp(join(artifacts, "plugin-test-"));
  const installed = join(local, `${id}.sdPlugin`);
  await cp(plugin, installed, { recursive: true });
  const fastCopyDirectory = join(local, "FastCopy 検証");
  await cp(dirname(fixture), fastCopyDirectory, { recursive: true });
  const runtime = join(local, "MusicNasBackup");
  const configPath = join(runtime, "config.json");
  const executable = join(fastCopyDirectory, "fcp.exe");
  const testJobPrefix = `Test ${randomUUID()} `;
  const musicName = testJobPrefix + "musicのNASバックアップ";
  const photoName = testJobPrefix + "写真 コピー";
  const iniPath = join(fastCopyDirectory, "FastCopy2.ini");
  const registeredJobs = `[job_0]\r\ntitle="${musicName}"\r\n[job_1]\r\ntitle="${photoName}"\r\n`;
  await writeFile(iniPath, registeredJobs);
  const jobs = {
    music: { jobName: musicName, label: "音楽", progressPattern: "^whole (?<percent>.+)$" },
    alias: { jobName: musicName, label: "音楽の予備キー" },
  };

  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await once(server, "listening");
  const info = JSON.stringify({
    application: { version: "7.6.1", platform: "windows", platformVersion: "10", language: "ja" },
    plugin: { uuid: id, version: pluginVersion },
    devicePixelRatio: 1,
    devices: [{ id: "test-device", name: "Test Stream Deck", type: 0, size: { columns: 5, rows: 3 } }],
    colors: {},
  });
  const messages = [];
  let child;
  let exited;
  let socket;
  async function startPlugin() {
    const connection = once(server, "connection");
    child = spawn(process.execPath, [
      "bin/plugin.cjs", "-port", String(server.address().port), "-pluginUUID", id,
      "-registerEvent", "registerPlugin", "-info", info,
    ], {
      cwd: installed,
      env: {
        ...process.env, LOCALAPPDATA: local,
        BACKUP_FIXTURE_MODE: "working", BACKUP_FIXTURE_JOB_PREFIX: testJobPrefix,
      },
      stdio: ["ignore", "ignore", "inherit"],
      windowsHide: true,
    });
    exited = once(child, "exit");
    [socket] = await Promise.race([
      connection,
      exited.then(([code]) => assert.fail(`Plugin exited before registration with code ${code}`)),
    ]);
    socket.on("message", (raw) => messages.push(JSON.parse(raw.toString())));
  }
  async function stopPlugin() {
    socket?.terminate();
    if (child?.exitCode === null && child.signalCode === null) child.kill();
    await exited;
  }
  try {
    await startPlugin();
    function event(name, context, payload = {}) {
      socket.send(JSON.stringify({
        event: name, context, action: `${id}.run`, device: "test-device",
        payload: { controller: "Keypad", coordinates: { column: 0, row: 0 }, settings: {}, ...payload },
      }));
    }
    async function waitFor(check, description, from = 0) {
      const deadline = Date.now() + 8_000;
      while (!messages.slice(from).some((message) => check(message))) {
        if (Date.now() >= deadline) assert.fail(description);
        await delay(35);
      }
    }
    const title = (key, value) => (m) => m.event === "setTitle" && m.context === key && m.payload.title === value;
    const image = (key, value) => (m) => m.event === "setImage" && m.context === key && m.payload.image === value;
    const catalogMessage = (key) => (m) => m.event === "sendToPropertyInspector" && m.context === key && m.payload.type === "jobs";
    async function inspectorRequest(key, request, expected) {
      const from = messages.length;
      event("sendToPlugin", key, request);
      const matches = (message) => catalogMessage(key)(message) && expected(message.payload);
      await waitFor(matches, `The inspector did not receive the expected ${request.type} result`, from);
      return messages.slice(from).find(matches).payload;
    }
    async function selectJob(key, label) {
      event("propertyInspectorDidAppear", key);
      const { jobs: options } = await inspectorRequest(key, { type: "listJobs" }, (payload) => payload.status === "ready");
      assert.deepEqual(options.map((job) => job.label), ["音楽", "音楽の予備キー", photoName]);
      const jobId = options.find((job) => job.label === label)?.id;
      assert.ok(jobId);
      event("sendToPlugin", key, { type: "selectJob", jobId });
      await waitFor((m) => m.event === "setSettings" && m.context === key && m.payload.jobId === jobId,
        "The inspector did not save the job ID");
      await waitFor(title(key, label), "The key did not display the job label");
      event("propertyInspectorDidDisappear", key);
      return jobId;
    }

    await waitFor((message, ...extraArguments) => {
      assert.equal(extraArguments.length, 0, "Expected the predicate to receive only the SDK message");
      return message.event === "registerPlugin" && message.uuid === id;
    }, "Plugin did not register");
    event("willAppear", "key-one");
    event("willAppear", "key-two");
    event("willAppear", "key-alias", { settings: { jobId: "alias" } });
    await waitFor(title("key-two", "未設定"), "The unassigned key did not show its state");
    event("keyDown", "key-one");
    await waitFor(title("key-one", "失敗"), "Unassigned key did not report failure");
    await assert.rejects(readdir(join(runtime, "jobs")), { code: "ENOENT" });

    event("propertyInspectorDidAppear", "key-one");
    const fresh = await inspectorRequest("key-one", { type: "listJobs" }, (p) => p.status === "unconfigured");
    assert.equal(fresh.fcpPath, "");
    assert.deepEqual(fresh.jobs, []);
    await inspectorRequest("key-one", { type: "savePath", fcpPath: "fcp.exe" },
      (p) => p.saveResult === "invalid-path");
    await inspectorRequest("key-one", { type: "savePath", fcpPath: join(local, "fcp.exe") },
      (p) => p.saveResult === "missing-executable");
    await assert.rejects(readFile(configPath), { code: "ENOENT" });

    const created = await inspectorRequest("key-one", { type: "savePath", fcpPath: `"${executable}"` },
      (p) => p.saveResult === "saved");
    assert.equal(created.fcpPath, executable);
    assert.deepEqual(created.jobs.map(({ label }) => label), [musicName, photoName]);
    assert.deepEqual(JSON.parse(await readFile(configPath, "utf8")), { fcpPath: executable });
    await rename(iniPath, join(fastCopyDirectory, "fixture.ini"));
    const unreadable = await inspectorRequest("key-one", { type: "listJobs" }, (p) => p.status === "ini-unavailable");
    assert.deepEqual(unreadable.jobs, []);
    await writeFile(iniPath, "");
    const empty = await inspectorRequest("key-one", { type: "listJobs" }, (p) => p.status === "ready" && !p.jobs.length);
    assert.equal(empty.fcpPath, executable);
    await writeFile(iniPath, registeredJobs);

    await stopPlugin();
    messages.length = 0;
    await startPlugin();
    await waitFor((m) => m.event === "registerPlugin", "Plugin did not register after restarting");
    event("willAppear", "key-one");
    event("willAppear", "key-two");
    event("willAppear", "key-alias", { settings: { jobId: "alias" } });
    event("propertyInspectorDidAppear", "key-one");
    const restored = await inspectorRequest("key-one", { type: "listJobs" }, (p) => p.fcpPath === executable && p.status === "ready");
    assert.deepEqual(restored.jobs.map(({ label }) => label), [musicName, photoName]);
    event("propertyInspectorDidDisappear", "key-one");

    // Exercise an update with legacy overrides and an already bound key.
    event("propertyInspectorDidAppear", "key-alias");
    const malformed = `{ "fcpPath":`;
    await writeFile(configPath, malformed);
    await inspectorRequest("key-alias", { type: "savePath", fcpPath: executable }, (p) => p.saveResult === "read-config");
    assert.equal(await readFile(configPath, "utf8"), malformed);
    const legacyPath = join(fastCopyDirectory, "FCP.EXE");
    const previous = { FcpPath: legacyPath, jobs };
    await writeFile(configPath, JSON.stringify(previous));
    await inspectorRequest("key-alias", { type: "listJobs" }, (p) => p.fcpPath === legacyPath && p.jobId === "alias");
    await chmod(configPath, 0o444);
    try {
      await inspectorRequest("key-alias", { type: "savePath", fcpPath: executable }, (p) => p.saveResult === "write-config");
      assert.deepEqual(JSON.parse(await readFile(configPath, "utf8")), previous);
      assert.deepEqual(await readdir(runtime), ["config.json"]);
    } finally {
      await chmod(configPath, 0o666);
    }
    const updated = await inspectorRequest("key-alias", { type: "savePath", fcpPath: executable }, (p) => p.saveResult === "saved");
    assert.equal(updated.jobId, "alias");
    assert.equal(updated.fcpPath, executable);
    assert.deepEqual(JSON.parse(await readFile(configPath, "utf8")), { fcpPath: executable, jobs });
    event("propertyInspectorDidDisappear", "key-alias");

    assert.equal(await selectJob("key-one", "音楽"), "music");
    const photoId = await selectJob("key-two", photoName);
    assert.match(photoId, /^fastcopy:[a-f0-9]{64}$/);

    const reloaded = messages.length;
    const newTitle = "追加した検証ジョブ";
    await appendFile(iniPath, `[job_2]\r\ntitle="${newTitle}"\r\n`);
    event("propertyInspectorDidAppear", "key-two");
    event("sendToPlugin", "key-two", { type: "listJobs" });
    await waitFor((m) => m.event === "sendToPropertyInspector" && m.context === "key-two"
      && m.payload.jobId === photoId && m.payload.jobs.some(({ label }) => label === newTitle),
    "The inspector did not reload the INI or retain the selected job", reloaded);
    event("propertyInspectorDidDisappear", "key-two");

    const started = messages.length;
    event("keyDown", "key-one");
    event("keyDown", "key-alias");
    event("keyDown", "key-two");
    await waitFor(title("key-alias", "準備中"), "An alias did not share the preparation state", started);
    await waitFor(title("key-two", "失敗"), "The other job could not fail independently", started);
    await waitFor(title("key-one", "処理中 42%"), "The first key did not show percentage progress", started);
    await waitFor(title("key-alias", "処理中 42%"), "An alias did not share percentage progress", started);
    event("willDisappear", "key-one");
    event("willAppear", "key-three", { settings: { jobId: "music" } });
    const afterPercent = messages.length;
    await waitFor((m) => m.event === "setTitle" && m.context === "key-three"
      && /^処理中 \d+:\d{2}$/.test(m.payload.title), "The new key did not restore elapsed-time fallback", afterPercent);
    await waitFor(title("key-three", "成功"), "The new key did not show success");
    await waitFor(image("key-three", "icon/idle.svg"), "The key did not return to idle after success", afterPercent);
    await waitFor(title("key-three", "音楽"), "The job label was not restored after success", afterPercent);
    await waitFor(title("key-alias", "音楽の予備キー"), "The alias did not restore its own label", afterPercent);
    assert.equal(messages.slice(started).filter(title("key-alias", "処理中 42%")).length, 1,
      "The alias received duplicate updates for the same progress title");
    assert.equal(messages.findLast((m) => m.event === "setTitle" && m.context === "key-two")?.payload.title, "失敗");

    const jobDirectories = await readdir(join(runtime, "jobs"));
    const logs = await Promise.all(jobDirectories.map((key) => readFile(join(runtime, "jobs", key, "run-log.jsonl"), "utf8")));
    const completed = logs.flatMap((log) => log.trim().split(/\r?\n/).map(JSON.parse));
    assert.deepEqual(completed.map(({ jobId, exitCode }) => [jobId, exitCode]).sort(), [[photoId, 52], ["music", 0]]);
  } finally {
    await stopPlugin();
    await new Promise((done) => server.close(done));
    const resolvedDirectory = await realpath(local);
    if (dirname(resolvedDirectory) === await realpath(artifacts)) {
      await rm(resolvedDirectory, { recursive: true, force: true });
    }
  }
});
