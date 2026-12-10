import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import streamDeck, {
  action, SingletonAction, type DidReceiveSettingsEvent, type KeyDownEvent,
  type PropertyInspectorDidAppearEvent, type SendToPluginEvent, type WillAppearEvent, type WillDisappearEvent,
} from "@elgato/streamdeck";
import { BackupController, type Snapshot } from "./backup-controller.ts";
import { JobCatalog, type ConfiguredJob } from "./job-catalog.ts";
import type { SaveError } from "./local-config.ts";

const runtimePath = join(process.env.LOCALAPPDATA ?? "", "MusicNasBackup");
const helperPath = join(__dirname, "helper", "MusicNasBackup.Helper.exe");

function readSnapshot(jobKey: string): Snapshot | undefined {
  if (!process.env.LOCALAPPDATA) return undefined;
  try {
    const state: Snapshot | null = JSON.parse(readFileSync(join(runtimePath, "jobs", jobKey, "status.json"), "utf8"));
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

type KeySettings = { jobId?: string };
type KeyBinding = { key: KeyDownEvent<KeySettings>["action"]; jobId: string; selectionFailed: boolean };
type InspectorRequest = { type?: string; jobId?: string; fcpPath?: string };

@action({ UUID: "com.musicnas.backup.run" })
class FastCopyJobAction extends SingletonAction<KeySettings> {
  private readonly catalog = new JobCatalog(runtimePath, helperPath);
  private readonly controllers = new Map<string, BackupController>();
  private readonly keys = new Map<string, KeyBinding>();
  private readonly rendered = new Map<string, { image: string; title: string }>();
  private timer?: ReturnType<typeof setInterval>;
  private lastPoll = 0;

  override onWillAppear(event: WillAppearEvent<KeySettings>): void {
    if (!event.action.isKey()) return;
    this.keys.set(event.action.id, {
      key: event.action, jobId: event.payload.settings.jobId ?? "", selectionFailed: false,
    });
    this.render(true);
    this.timer ??= setInterval(() => this.render(), 250);
  }

  override onWillDisappear(event: WillDisappearEvent<KeySettings>): void {
    this.keys.delete(event.action.id);
    this.rendered.delete(event.action.id);
    if (this.keys.size === 0) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  override onKeyDown(event: KeyDownEvent<KeySettings>): void {
    this.catalog.refresh();
    const binding = this.keys.get(event.action.id);
    const job = this.catalog.get(binding?.jobId ?? event.payload.settings.jobId ?? "");
    if (job) this.controllerFor(job.key).press(job.id);
    else if (binding) binding.selectionFailed = true;
    this.render();
  }

  override onDidReceiveSettings(event: DidReceiveSettingsEvent<KeySettings>): void {
    this.updateSelection(event.action.id, event.payload.settings.jobId ?? "");
  }

  override async onPropertyInspectorDidAppear(event: PropertyInspectorDidAppearEvent<KeySettings>): Promise<void> {
    this.catalog.refresh();
    await this.sendJobs(event.action);
  }

  override async onSendToPlugin(event: SendToPluginEvent<InspectorRequest, KeySettings>): Promise<void> {
    const { type, jobId, fcpPath } = event.payload ?? {};
    if (type !== "listJobs" && type !== "selectJob" && type !== "savePath") return;
    try {
      if (type === "savePath") {
        const result = this.catalog.savePath(fcpPath) ?? "saved";
        if (result === "saved") this.render(true);
        await this.sendJobs(event.action, result);
        return;
      }
      this.catalog.refresh(type === "listJobs");
      if (type === "selectJob" && typeof jobId === "string" && (jobId === "" || this.catalog.get(jobId))) {
        await event.action.setSettings(jobId ? { jobId } : {});
        this.updateSelection(event.action.id, jobId);
      }
      await this.sendJobs(event.action);
    } catch {
      streamDeck.logger.warn("job-settings");
    }
  }

  private async sendJobs(action: SendToPluginEvent<null, KeySettings>["action"], saveResult?: SaveError | "saved"): Promise<void> {
    const binding = this.keys.get(action.id);
    const current = binding?.jobId ?? (await action.getSettings()).jobId ?? "";
    if (streamDeck.ui.action?.id === action.id) {
      await streamDeck.ui.sendToPropertyInspector({
        type: "jobs", jobs: this.catalog.options(current), jobId: current, ...this.catalog.settings, saveResult,
      });
    }
  }

  private updateSelection(keyId: string, jobId: string): void {
    const binding = this.keys.get(keyId);
    if (!binding) return;
    if (binding.jobId !== jobId) binding.selectionFailed = false;
    binding.jobId = jobId;
    this.render(true);
  }

  private controllerFor(key: string): BackupController {
    let controller = this.controllers.get(key);
    if (!controller) {
      controller = new BackupController({
        read: () => readSnapshot(key),
        createId: randomUUID,
        run: (jobId, runId) => invokeHelper("run", jobId, key, runId, this.catalog.settings.fcpPath),
        recover: () => invokeHelper("recover", key),
        log: (failureKind, runId) => streamDeck.logger.warn(JSON.stringify({ jobKey: key, runId, failureKind })),
      });
      this.controllers.set(key, controller);
    }
    return controller;
  }

  private viewFor(binding: KeyBinding, job: ConfiguredJob | undefined, now: number): { image: string; title: string } {
    if (job) return this.controllerFor(job.key).view(now, job.label);
    return binding.selectionFailed ? { image: "icon/failure.svg", title: "失敗" }
      : { image: "icon/idle.svg", title: binding.jobId ? "設定を確認" : "未設定" };
  }

  private refreshActiveJobs(now: number): void {
    this.catalog.refresh();
    const activeKeys = new Set<string>();
    for (const { jobId } of this.keys.values()) {
      const job = this.catalog.get(jobId);
      if (job) activeKeys.add(job.key);
    }
    for (const key of activeKeys) this.controllerFor(key).refresh(now);
  }

  private render(refresh = false): void {
    const now = Date.now();
    if (refresh || now - this.lastPoll >= 1_000) {
      this.refreshActiveJobs(now);
      this.lastPoll = now;
    }
    for (const [id, binding] of this.keys) {
      const { key } = binding;
      const view = this.viewFor(binding, this.catalog.get(binding.jobId), now);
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

streamDeck.actions.registerAction(new FastCopyJobAction());
streamDeck.connect();
