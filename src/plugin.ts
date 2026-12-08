import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import streamDeck, { action, SingletonAction, type KeyDownEvent, type WillAppearEvent, type WillDisappearEvent } from "@elgato/streamdeck";
import { BackupController, type Snapshot } from "./backup-controller.ts";

const runtimePath = join(process.env.LOCALAPPDATA ?? "", "MusicNasBackup");
const helperPath = join(__dirname, "helper", "MusicNasBackup.Helper.exe");

function readSnapshot(): Snapshot | undefined {
  if (!process.env.LOCALAPPDATA) return undefined;
  try {
    const state: Snapshot | null = JSON.parse(readFileSync(join(runtimePath, "status.json"), "utf8"));
    if (state && typeof state.runId === "string" && Number.isFinite(Date.parse(state.updatedAt))
      && ["preparing", "running", "success", "failure"].includes(state.phase)) return state;
  } catch {
    // A missing state file is expected before the first run.
  }
  return undefined;
}

function invokeHelper(...arguments_: string[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(helperPath, arguments_, { detached: true, windowsHide: true, stdio: "ignore" });
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
    child.unref();
  });
}

const controller = new BackupController({
  read: readSnapshot,
  createId: randomUUID,
  run: (runId) => invokeHelper("run", runId),
  recover: () => invokeHelper("recover"),
  log: (failureKind, runId) => streamDeck.logger.warn(JSON.stringify({ runId, failureKind })),
});

@action({ UUID: "com.musicnas.backup.run" })
class MusicNasBackupAction extends SingletonAction {
  private readonly keys = new Map<string, KeyDownEvent["action"]>();
  private readonly rendered = new Map<string, { image: string; title: string }>();
  private timer?: ReturnType<typeof setInterval>;
  private lastPoll = 0;

  override onWillAppear(event: WillAppearEvent): void {
    if (!event.action.isKey()) return;
    this.keys.set(event.action.id, event.action);
    this.render(true);
    this.timer ??= setInterval(() => this.render(), 250);
  }

  override onWillDisappear(event: WillDisappearEvent): void {
    this.keys.delete(event.action.id);
    this.rendered.delete(event.action.id);
    if (this.keys.size === 0) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  override onKeyDown(_event: KeyDownEvent): void {
    controller.press();
    this.render();
  }

  private render(refresh = false): void {
    const now = Date.now();
    if (refresh || now - this.lastPoll >= 1_000) {
      controller.refresh(now);
      this.lastPoll = now;
    }
    const view = controller.view(now);
    for (const [id, key] of this.keys) {
      const previous = this.rendered.get(id);
      if (view.image === previous?.image && view.title === previous.title) continue;
      this.rendered.set(id, view);
      const changes: Promise<void>[] = [];
      if (view.image !== previous?.image) changes.push(key.setImage(view.image));
      if (view.title !== previous?.title) changes.push(key.setTitle(view.title));
      void Promise.all(changes).catch(() => {
        if (this.rendered.get(id) === view) this.rendered.delete(id);
      });
    }
  }
}

streamDeck.actions.registerAction(new MusicNasBackupAction());
streamDeck.connect();
