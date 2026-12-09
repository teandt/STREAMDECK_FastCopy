import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

test("the inspector sends requests under its registration UUID and accepts the action's reply", () => {
  const inspectorId = "inspector-registration";
  const actionContext = "assigned-key-instance";
  const action = "com.musicnas.backup.run";
  const packets: Record<string, unknown>[] = [];
  const browserEvents = new Map<string, (event?: { data: string }) => void>();
  const buttonEvents = new Map<string, () => void>();
  const selector = {
    value: "",
    disabled: true,
    addEventListener: (name: string, listener: () => void) => { buttonEvents.set(name, listener); },
    replaceChildren() {},
  };
  const refresh = {
    disabled: true,
    addEventListener: (_name: string, listener: () => void) => { buttonEvents.set("refresh", listener); },
  };
  const message = { textContent: "" };
  const window: { connectElgatoStreamDeckSocket?: (...args: unknown[]) => void } = {};
  const elements: Record<string, unknown> = { job: selector, refresh, message };

  class WebSocket {
    static OPEN = 1;
    readyState = WebSocket.OPEN;

    send(data: string) { packets.push(JSON.parse(data)); }
    addEventListener(name: string, listener: (event?: { data: string }) => void) {
      browserEvents.set(name, listener);
    }
  }

  runInNewContext(readFileSync(new URL("../inspector/settings.js", import.meta.url), "utf8"), {
    window, WebSocket, Option: class {},
    document: { getElementById: (id: string) => elements[id] },
    setTimeout: () => 1, clearTimeout() {},
  });
  window.connectElgatoStreamDeckSocket?.(1234, inspectorId, "registerPropertyInspector", "{}", JSON.stringify({
    action, context: actionContext,
  }));
  browserEvents.get("open")?.();
  assert.deepEqual(packets.shift(), { event: "registerPropertyInspector", uuid: inspectorId });
  assert.deepEqual(packets.shift(), { event: "sendToPlugin", action, context: inspectorId, payload: { type: "listJobs" } });

  const receiveJobs = (context: string, jobs: { id: string; label: string }[], jobId: string) => {
    browserEvents.get("message")?.({ data: JSON.stringify({
      event: "sendToPropertyInspector", context, payload: { type: "jobs", jobs, jobId },
    }) });
  };
  const jobs = [{ id: "music", label: "音楽" }];
  receiveJobs("other-key", jobs, "music");
  assert.equal(selector.disabled, true);
  receiveJobs(actionContext, jobs, "");
  assert.equal(selector.disabled, false);
  selector.value = "music";
  buttonEvents.get("change")?.();
  assert.deepEqual(packets.shift(), {
    event: "sendToPlugin", action, context: inspectorId, payload: { type: "selectJob", jobId: "music" },
  });

  receiveJobs(inspectorId, jobs, "music");
  assert.equal(selector.disabled, false);
  assert.equal(selector.value, "music");
  buttonEvents.get("refresh")?.();
  assert.deepEqual(packets.shift(), { event: "sendToPlugin", action, context: inspectorId, payload: { type: "listJobs" } });

  receiveJobs(actionContext, [], "");
  assert.equal(message.textContent, "config.json の fcpPath と FastCopy の登録ジョブを確認してください。");
  assert.equal(selector.disabled, true);
  assert.equal(refresh.disabled, false);

  receiveJobs(actionContext, [], "music");
  assert.equal(message.textContent, "割り当てたジョブが設定にありません。");
  assert.equal(selector.value, "");

  receiveJobs(actionContext, jobs, "music");
  assert.equal(message.textContent, "");
  assert.equal(selector.disabled, false);
  assert.equal(selector.value, "music");
});
