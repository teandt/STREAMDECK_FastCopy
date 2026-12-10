import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

test("the FastCopy file input and browse button have descriptive labels", () => {
  const html = readFileSync(new URL("../inspector/index.html", import.meta.url), "utf8");
  assert.match(html, /<input\b[^>]*\bid="fcp-file"[^>]*\baria-label="FastCopy 実行ファイル"/);
  assert.match(html, /<button\b[^>]*\bid="browse"[^>]*\baria-label="FastCopy 実行ファイルを参照…"/);
});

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
  const pathMessage = { textContent: "" };
  function control(id: string) {
    return {
      value: "", disabled: true,
      addEventListener(name: string, listener: (event: { preventDefault(): void }) => void) {
        buttonEvents.set(`${id}:${name}`, () => listener({ preventDefault() {} }));
      },
    };
  }
  const pathInput = control("path");
  const picker = control("file");
  const save = control("save");
  const window: { connectElgatoStreamDeckSocket?: (...args: unknown[]) => void } = {};
  const elements: Record<string, unknown> = {
    job: selector, refresh, message, "fcp-path": pathInput, "fcp-file": picker, browse: control("browse"),
    save, "path-form": control("form"), "path-message": pathMessage,
  };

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

  const executable = "C:\\検証 フォルダー\\fcp.exe";
  const receiveJobs = (context: string, jobs: { id: string; label: string }[], jobId: string, settings = {}) => {
    browserEvents.get("message")?.({ data: JSON.stringify({
      event: "sendToPropertyInspector", context, payload: { type: "jobs", jobs, jobId, fcpPath: executable, status: "ready", ...settings },
    }) });
  };
  const jobs = [{ id: "music", label: "音楽" }];
  receiveJobs("other-key", jobs, "music");
  assert.equal(selector.disabled, true);
  assert.equal(save.disabled, true);
  receiveJobs(actionContext, [], "", { fcpPath: "", status: "unconfigured" });
  assert.match(pathMessage.textContent, /fcp\.exe を指定して保存/);
  assert.equal(save.disabled, false);

  picker.value = "C:\\fakepath\\fcp.exe";
  buttonEvents.get("file:change")?.();
  assert.match(pathMessage.textContent, /絶対パスを入力/);
  assert.equal(pathInput.value, "");
  picker.value = `C:\\fakepath\\${encodeURIComponent(executable)}`;
  buttonEvents.get("file:change")?.();
  assert.equal(pathInput.value, executable);
  buttonEvents.get("form:submit")?.();
  assert.deepEqual(packets.shift(), {
    event: "sendToPlugin", action, context: inspectorId, payload: { type: "savePath", fcpPath: executable },
  });
  assert.equal(save.disabled, true);
  receiveJobs(actionContext, [], "", { fcpPath: "", status: "unconfigured", saveResult: "write-config" });
  assert.equal(pathInput.value, executable);
  assert.match(pathMessage.textContent, /設定を保存できません/);
  assert.equal(save.disabled, false);
  buttonEvents.get("form:submit")?.();
  assert.equal((packets.shift()?.payload as { type: string }).type, "savePath");
  receiveJobs(actionContext, jobs, "", { saveResult: "saved" });
  assert.equal(pathMessage.textContent, "保存しました。");
  assert.equal(pathInput.value, executable);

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
  assert.equal(message.textContent, "FastCopy にジョブを登録して再読み込みしてください。");
  assert.equal(selector.disabled, true);
  assert.equal(refresh.disabled, false);

  receiveJobs(actionContext, [], "music");
  assert.equal(message.textContent, "割り当てたジョブが設定にありません。");
  assert.equal(selector.value, "");

  receiveJobs(actionContext, [], "", { status: "ini-unavailable" });
  assert.match(message.textContent, /FastCopy の設定ファイルを読み込めません/);

  receiveJobs(actionContext, jobs, "music");
  assert.equal(message.textContent, "");
  assert.equal(selector.disabled, false);
  assert.equal(selector.value, "music");
});
