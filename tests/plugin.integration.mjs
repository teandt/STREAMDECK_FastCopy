import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocketServer } from "ws";

test("the packaged plugin updates multiple keys through the Stream Deck SDK", { timeout: 30_000 }, async () => {
  const artifacts = resolve(import.meta.dirname, "..", "artifacts");
  const id = "com.musicnas.backup";
  const plugin = join(artifacts, `${id}.sdPlugin`);
  const fixture = join(artifacts, "test-bin", "fixture with spaces", "fcp.exe");
  const local = await mkdtemp(join(artifacts, "plugin-test-"));
  const installed = join(local, `${id}.sdPlugin`);
  await cp(plugin, installed, { recursive: true });
  const runtime = join(local, "MusicNasBackup");
  await mkdir(runtime);
  await writeFile(join(runtime, "config.json"), JSON.stringify({
    fcpPath: fixture, progressPattern: "^whole (?<percent>.+)$",
  }));

  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await once(server, "listening");
  const connection = once(server, "connection");
  const info = JSON.stringify({
    application: { version: "7.6.1", platform: "windows", platformVersion: "10", language: "ja" },
    plugin: { uuid: id, version: "1.0.0.0" },
    devicePixelRatio: 1,
    devices: [{ id: "test-device", name: "Test Stream Deck", type: 0, size: { columns: 5, rows: 3 } }],
    colors: {},
  });
  const child = spawn(process.execPath, [
    "bin/plugin.cjs", "-port", String(server.address().port), "-pluginUUID", id,
    "-registerEvent", "registerPlugin", "-info", info,
  ], {
    cwd: installed,
    env: { ...process.env, LOCALAPPDATA: local, BACKUP_FIXTURE_MODE: "working" },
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
    function event(name, context) {
      socket.send(JSON.stringify({
        event: name, context, action: `${id}.run`, device: "test-device",
        payload: { controller: "Keypad", coordinates: { column: 0, row: 0 }, state: 0, settings: {}, isInMultiAction: false },
      }));
    }
    async function waitFor(check, description, from = 0) {
      const deadline = Date.now() + 8_000;
      while (!messages.slice(from).some(check)) {
        if (Date.now() >= deadline) assert.fail(description);
        await delay(35);
      }
    }
    const title = (key, value) => (m) => m.event === "setTitle" && m.context === key && m.payload.title === value;
    const image = (key, value) => (m) => m.event === "setImage" && m.context === key && m.payload.image === value;

    await waitFor((m) => m.event === "registerPlugin" && m.uuid === id, "Plugin did not register");
    event("willAppear", "key-one");
    event("willAppear", "key-two");
    await waitFor(image("key-two", "icon/idle.svg"), "Idle state was not displayed");
    event("keyDown", "key-one");
    event("keyDown", "key-two");
    await waitFor(title("key-two", "準備中"), "The second key did not show preparation");
    await waitFor(title("key-one", "処理中 42%"), "The first key did not show percentage progress");
    event("willDisappear", "key-one");
    event("willAppear", "key-three");
    const afterPercent = messages.length;
    await waitFor((m) => m.event === "setTitle" && m.context === "key-three"
      && /^処理中 \d+:\d{2}$/.test(m.payload.title), "The new key did not restore elapsed-time fallback", afterPercent);
    await waitFor(title("key-three", "成功"), "The new key did not show success");
    await waitFor(image("key-three", "icon/idle.svg"), "The key did not return to idle after success");

    const completed = (await readFile(join(runtime, "run-log.jsonl"), "utf8")).trim().split(/\r?\n/).map(JSON.parse);
    assert.equal(completed.length, 1);
    assert.equal(completed[0].exitCode, 0);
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
