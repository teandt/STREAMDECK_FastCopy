const select = document.getElementById("job");
const refresh = document.getElementById("refresh");
const message = document.getElementById("message");
const pathInput = document.getElementById("fcp-path");
const pathForm = document.getElementById("path-form");
const file = document.getElementById("fcp-file");
const browse = document.getElementById("browse");
const save = document.getElementById("save");
const pathMessage = document.getElementById("path-message");

const pathStatus = {
  unconfigured: "FastCopy の fcp.exe を指定して保存してください。",
  "read-config": "既存の設定ファイルを読み込めません。内容とアクセス権を確認してください。",
  "missing-executable": "指定された fcp.exe を開けません。パスを確認してください。",
};
const saveStatus = {
  saved: "保存しました。",
  "invalid-path": "fcp.exe の絶対パスを指定してください。",
  "write-config": "設定を保存できません。保存先のアクセス権を確認してください。",
  ...pathStatus,
};

window.connectElgatoStreamDeckSocket = (port, inspectorId, event, _info, actionInfo) => {
  const { action, context: actionContext } = JSON.parse(actionInfo);
  const socket = new WebSocket(`ws://127.0.0.1:${port}`);
  let responseTimer;
  let savedPath = "";

  function setPathDisabled(disabled) {
    pathInput.disabled = disabled;
    browse.disabled = disabled;
    save.disabled = disabled;
  }

  function request(payload) {
    if (socket.readyState !== WebSocket.OPEN) return;
    select.disabled = true;
    refresh.disabled = true;
    setPathDisabled(true);
    message.textContent = payload.type === "savePath" ? "設定を保存中…" : "ジョブ設定を読み込み中…";
    // Stream Deck validates the sender against the UUID that registered this socket.
    socket.send(JSON.stringify({ event: "sendToPlugin", action, context: inspectorId, payload }));
    clearTimeout(responseTimer);
    responseTimer = setTimeout(() => {
      message.textContent = "応答がありません。再読み込みしてください。";
      refresh.disabled = false;
      setPathDisabled(false);
    }, 5_000);
  }

  socket.addEventListener("open", () => {
    socket.send(JSON.stringify({ event, uuid: inspectorId }));
    request({ type: "listJobs" });
  });
  socket.addEventListener("message", ({ data }) => {
    const response = JSON.parse(data);
    const currentContext = response.context === actionContext || response.context === inspectorId;
    if (response.event !== "sendToPropertyInspector" || !currentContext || response.payload?.type !== "jobs") return;
    const { jobs, jobId, fcpPath, status, saveResult } = response.payload;
    clearTimeout(responseTimer);
    select.replaceChildren(new Option("ジョブを選択", ""), ...jobs.map(({ label, id }) => new Option(label, id)));
    const missing = jobId && !jobs.some(({ id }) => id === jobId);
    select.value = missing ? "" : jobId;
    select.disabled = jobs.length === 0;
    refresh.disabled = false;
    setPathDisabled(false);
    if (saveResult === "saved" || pathInput.value === savedPath) pathInput.value = fcpPath;
    savedPath = fcpPath;
    pathMessage.textContent = saveStatus[saveResult] ?? pathStatus[status] ?? "";
    if (status === "catalog-error") {
      message.textContent = "ジョブ一覧を取得できません。.NET 10 Runtime を確認して再読み込みしてください。";
    } else if (status === "ini-unavailable") {
      message.textContent = "FastCopy の設定ファイルを読み込めません。ジョブを登録した FastCopy の場所を確認してください。";
    } else if (missing) {
      message.textContent = "割り当てたジョブが設定にありません。";
    } else {
      message.textContent = status === "ready" && jobs.length === 0 ? "FastCopy にジョブを登録して再読み込みしてください。" : "";
    }
  });
  socket.addEventListener("close", () => {
    clearTimeout(responseTimer);
    select.disabled = true;
    refresh.disabled = true;
    setPathDisabled(true);
    message.textContent = "Stream Deck の接続が切れました。";
  });

  select.addEventListener("change", () => request({ type: "selectJob", jobId: select.value }));
  refresh.addEventListener("click", () => request({ type: "listJobs" }));
  const showPathChange = () => {
    pathMessage.textContent = savedPath && pathInput.value !== savedPath
      ? "保存すると、すべてのキーが指定先の FastCopy を使います。" : "";
  };
  pathInput.addEventListener("input", showPathChange);
  browse.addEventListener("click", () => file.click());
  file.addEventListener("change", () => {
    const selected = file.value;
    file.value = "";
    if (!selected) return;
    // Stream Deck's picker can return a URL-encoded absolute path behind Chromium's prefix.
    try {
      const path = selected.replace(/^C:\\fakepath\\(.*)$/i, (_match, encoded) => decodeURIComponent(encoded));
      if (/^(?:[A-Z]:[\\/]|\\\\)/i.test(path)) {
        pathInput.value = path;
        showPathChange();
        return;
      }
    } catch { /* The absolute path can still be pasted. */ }
    pathMessage.textContent = "ファイルの場所を取得できません。fcp.exe の絶対パスを入力してください。";
  });
  pathForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!save.disabled) request({ type: "savePath", fcpPath: pathInput.value });
  });
};
