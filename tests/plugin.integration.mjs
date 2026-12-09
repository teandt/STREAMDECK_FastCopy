import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { appendFile, cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocketServer } from "ws";

test("the packaged plugin discovers and reloads FastCopy jobs in the inspector through the SDK", { timeout: 45_000 }, async () => {
  const project = resolve(import.meta.dirname, "..");
  const artifacts = join(project, "artifacts");
  const id = "com.musicnas.backup";
  const plugin = join(artifacts, `${id}.sdPlugin`);
  const { Version: pluginVersion } = JSON.parse(await readFile(join(plugin, "manifest.json"), "utf8"));
  const { version: npmVersion } = JSON.parse(await readFile(join(project, "package.json"), "utf8"));
  assert.equal(pluginVersion, `${npmVersion}.0`, "The Stream Deck and npm versions must agree");
  const fixture = join(artifacts, "test-bin", "fixture with spaces", "fcp.exe");
  const local = await mkdtemp(join(artifacts, "plugin-test-"));
  const installed = join(local, `${id}.sdPlugin`);
  await cp(plugin, installed, { recursive: true });
  const fastCopyDirectory = join(local, "FastCopy");
  await cp(dirname(fixture), fastCopyDirectory, { recursive: true });
  const runtime = join(local, "MusicNasBackup");
  await mkdir(runtime);
  const testJobPrefix = `Test ${randomUUID()} `;
  const musicName = testJobPrefix + "musicのNASバックアップ";
  const photoName = testJobPrefix + "写真 コピー";
  const iniPath = join(fastCopyDirectory, "FastCopy2.ini");
  await writeFile(iniPath, `[job_0]\r\ntitle="${musicName}"\r\n[job_1]\r\ntitle="${photoName}"\r\n`);
  await writeFile(join(runtime, "config.json"), JSON.stringify({
    fcpPath: join(fastCopyDirectory, "fcp.exe"),
    jobs: {
      music: { jobName: musicName, label: "音楽", progressPattern: "^whole (?<percent>.+)$" },
      alias: { jobName: musicName, label: "音楽の予備キー" },
    },
  }));

  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await once(server, "listening");
  const connection = once(server, "connection");
  const info = JSON.stringify({
    application: { version: "7.6.1", platform: "windows", platformVersion: "10", language: "ja" },
    plugin: { uuid: id, version: pluginVersion },
    devicePixelRatio: 1,
    devices: [{ id: "test-device", name: "Test Stream Deck", type: 0, size: { columns: 5, rows: 3 } }],
    colors: {},
  });
  const child = spawn(process.execPath, [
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
  const exited = once(child, "exit");
  let socket;
  try {
    [socket] = await Promise.race([
      connection,
      exited.then(([code]) => assert.fail(`Plugin exited before registration with code ${code}`)),
    ]);
    const messages = [];
    socket.on("message", (raw) => messages.push(JSON.parse(raw.toString())));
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
    async function selectJob(key, label) {
      event("propertyInspectorDidAppear", key);
      event("sendToPlugin", key, { type: "listJobs" });
      const catalogMessage = (m) => m.event === "sendToPropertyInspector" && m.context === key && m.payload.type === "jobs";
      await waitFor(catalogMessage, "The inspector did not receive a job list");
      const options = messages.find(catalogMessage).payload.jobs;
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
    socket?.terminate();
    await new Promise((done) => server.close(done));
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
    const resolvedDirectory = await realpath(local);
    if (dirname(resolvedDirectory) === await realpath(artifacts)) {
      await rm(resolvedDirectory, { recursive: true, force: true });
    }
  }
});
