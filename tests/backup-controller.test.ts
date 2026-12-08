import assert from "node:assert/strict";
import test from "node:test";
import { BackupController, runningTitle, type Snapshot } from "../src/backup-controller.ts";

const started = "2026-12-08T03:00:00.000Z";
const startTime = Date.parse(started);

function harness() {
  let state: Snapshot | undefined;
  let complete: (code: number) => void = () => {};
  let launches = 0;
  let recoveries = 0;
  const selectedJobs: string[] = [];
  const app = new BackupController({
    read: () => state,
    createId: () => `run-${launches + 1}`,
    run: (jobId) => {
      selectedJobs.push(jobId);
      launches++;
      return new Promise((resolve) => { complete = resolve; });
    },
    recover: async () => { recoveries++; return 0; },
    log: () => {},
  });
  return {
    app,
    setState: (next: Snapshot) => { state = next; },
    complete: (code: number) => complete(code),
    launches: () => launches,
    recoveries: () => recoveries,
    selectedJobs,
  };
}

test("the same controller ignores repeat inputs until completion and restores the idle icon", async () => {
  const { app, setState, complete, launches, selectedJobs } = harness();
  assert.equal(app.press("music", startTime), true);
  assert.equal(app.view(startTime).title, "準備中");
  assert.equal(app.press("alias", startTime), false);
  setState({ runId: "run-1", phase: "running", updatedAt: started, startedAt: started });
  app.refresh(startTime);
  assert.equal(app.view(startTime).title, "処理中 00:00");
  assert.notEqual(app.view(startTime).image, app.view(startTime + 250).image);
  assert.equal(app.press("alias", startTime), false);
  assert.equal(launches(), 1);
  setState({ runId: "run-1", phase: "success", updatedAt: started, finishedAt: started });
  complete(0);
  await Promise.resolve();
  assert.equal(app.view(startTime + 4_999).title, "成功");
  assert.equal(app.press("alias", startTime + 4_999), false);
  assert.equal(app.view(startTime + 5_000).image, "icon/idle.svg");
  assert.equal(app.view(startTime + 5_000, "音楽").title, "音楽");
  assert.equal(app.press("alias", startTime + 5_000), true);
  assert.deepEqual(selectedJobs, ["music", "alias"]);
});

test("progress switches between valid percentages and elapsed time", () => {
  const running: Snapshot = { runId: "other-run", phase: "running", updatedAt: started, startedAt: started };
  const later = startTime + 48_000;
  assert.equal(runningTitle(running, later), "処理中 00:48");
  assert.equal(runningTitle({ ...running, progressPercent: 0 }, later), "処理中 0%");
  assert.equal(runningTitle({ ...running, progressPercent: 42.99 }, later), "処理中 42%");
  for (const value of [101, -1, NaN, Infinity, null]) {
    assert.equal(runningTitle({ ...running, progressPercent: value }, later), "処理中 00:48");
  }
  assert.equal(runningTitle({ ...running, progressPercent: 100 }, later), "処理中 100%");
});

test("an interrupted state can be recovered and retried only by pressing the key", async () => {
  const { app, setState, launches, recoveries } = harness();
  setState({ runId: "interrupted", phase: "running", updatedAt: started, startedAt: started });
  app.refresh(startTime);
  assert.equal(app.press("music", startTime), false);
  app.refresh(startTime + 4_000);
  app.refresh(startTime + 4_250);
  assert.equal(recoveries(), 1);
  await Promise.resolve();
  setState({ runId: "interrupted", phase: "failure", updatedAt: started });
  app.refresh(startTime);
  assert.equal(app.view(startTime).title, "失敗");
  assert.equal(launches(), 0);
  assert.equal(app.press("music", startTime), true);
});

test("a helper that produces no state displays failure and allows retry", async () => {
  const { app, complete } = harness();
  assert.equal(app.press("music", startTime), true);
  complete(1);
  await Promise.resolve();
  assert.equal(app.view(startTime).title, "失敗");
  assert.equal(app.press("music", startTime), true);
});
