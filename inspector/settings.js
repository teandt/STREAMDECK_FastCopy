const select = document.getElementById("job");
const refresh = document.getElementById("refresh");
const message = document.getElementById("message");

window.connectElgatoStreamDeckSocket = (port, inspectorId, event, _info, actionInfo) => {
  const { action, context: actionContext } = JSON.parse(actionInfo);
  const socket = new WebSocket(`ws://127.0.0.1:${port}`);
  let responseTimer;

  function request(payload) {
    if (socket.readyState !== WebSocket.OPEN) return;
    select.disabled = true;
    refresh.disabled = true;
    message.textContent = "ジョブ設定を読み込み中…";
    // Stream Deck validates the sender against the UUID that registered this socket.
    socket.send(JSON.stringify({ event: "sendToPlugin", action, context: inspectorId, payload }));
    clearTimeout(responseTimer);
    responseTimer = setTimeout(() => {
      message.textContent = "応答がありません。再読み込みしてください。";
      refresh.disabled = false;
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
    const { jobs, jobId } = response.payload;
    clearTimeout(responseTimer);
    select.replaceChildren(new Option("ジョブを選択", ""), ...jobs.map(({ label, id }) => new Option(label, id)));
    const missing = jobId && !jobs.some(({ id }) => id === jobId);
    select.value = missing ? "" : jobId;
    select.disabled = jobs.length === 0;
    refresh.disabled = false;
    if (missing) {
      message.textContent = "割り当てたジョブが設定にありません。";
    } else {
      message.textContent = jobs.length === 0 ? "config.json の fcpPath と FastCopy の登録ジョブを確認してください。" : "";
    }
  });
  socket.addEventListener("close", () => {
    clearTimeout(responseTimer);
    select.disabled = true;
    refresh.disabled = true;
    message.textContent = "Stream Deck の接続が切れました。";
  });

  select.addEventListener("change", () => request({ type: "selectJob", jobId: select.value }));
  refresh.addEventListener("click", () => request({ type: "listJobs" }));
};
