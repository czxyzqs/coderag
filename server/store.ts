import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Engine, JobRecord, RepositoryRecord } from "./types.js";

interface State {
  repositories: RepositoryRecord[];
  jobs: JobRecord[];
}

function branchFromLocalPath(localPath: string): string | undefined {
  const parts = localPath.split("/").filter(Boolean);
  return parts.length >= 2 ? parts[parts.length - 2] : undefined;
}

export class JsonStore {
  private state: State = { repositories: [], jobs: [] };
  private readonly filePath: string;
  private saveQueue = Promise.resolve();

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, "state.json");
  }

  async load() {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      const raw = await readFile(this.filePath, "utf8");
      this.state = JSON.parse(raw) as State;
      // State files from versions before multi-engine support only have
      // `engine`. Normalize them on load so a reindex does not silently drop
      // previously selected engines after upgrading.
      for (const repo of this.state.repositories) {
        const engines = Array.isArray(repo.engines) && repo.engines.length > 0
          ? repo.engines
          : [repo.engine ?? "gitnexus"];
        repo.engines = [...new Set(engines)] as Engine[];
        repo.engine = repo.engines[0];
      }
      await this.persist();
    } catch {
      await this.persist();
    }
  }

  listRepositories() {
    return [...this.state.repositories]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((repo) => {
        if (repo.branch) return repo;
        const branch = branchFromLocalPath(repo.localPath);
        return branch ? { ...repo, branch } : repo;
      });
  }

  getRepository(id: string) {
    return this.state.repositories.find((repo) => repo.id === id);
  }

  upsertRepository(record: RepositoryRecord) {
    const index = this.state.repositories.findIndex((repo) => repo.id === record.id);
    if (index >= 0) {
      this.state.repositories[index] = record;
    } else {
      this.state.repositories.push(record);
    }
    void this.persist();
  }

  deleteRepository(id: string): boolean {
    const index = this.state.repositories.findIndex((repo) => repo.id === id);
    if (index < 0) return false;
    this.state.repositories.splice(index, 1);
    this.state.jobs = this.state.jobs.filter((job) => job.repositoryId !== id);
    void this.persist();
    return true;
  }

  listJobs() {
    return [...this.state.jobs].sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""));
  }

  getJob(id: string) {
    return this.state.jobs.find((job) => job.id === id);
  }

  upsertJob(record: JobRecord) {
    const index = this.state.jobs.findIndex((job) => job.id === record.id);
    if (index >= 0) {
      this.state.jobs[index] = record;
    } else {
      this.state.jobs.push(record);
    }
    void this.persist();
  }

  clearJobLogs(id: string): JobRecord | undefined {
    const job = this.state.jobs.find((item) => item.id === id);
    if (!job) return undefined;
    job.logs = [];
    void this.persist();
    return job;
  }

  clearFinishedJobs(): number {
    const before = this.state.jobs.length;
    this.state.jobs = this.state.jobs.filter(
      (job) => job.status === "queued" || job.status === "running"
    );
    void this.persist();
    return before - this.state.jobs.length;
  }

  recoverOrphanedJobs() {
    const now = new Date().toISOString();
    const orphanedIds = new Set(
      this.state.jobs
        .filter((job) => job.status === "queued" || job.status === "running")
        .map((job) => job.id)
    );
    if (orphanedIds.size === 0) return;
    for (const job of this.state.jobs) {
      if (!orphanedIds.has(job.id)) continue;
      job.status = "failed";
      job.finishedAt = now;
      job.error = "服务重启，任务中断";
      job.logs.push(`[${now}] Failed: 服务重启，任务中断`);
    }
    for (const repo of this.state.repositories) {
      if (repo.lastJobId && orphanedIds.has(repo.lastJobId)) {
        repo.lastStatus = "failed";
        repo.updatedAt = now;
      }
    }
    void this.persist();
  }

  private async persist() {
    this.saveQueue = this.saveQueue.then(() =>
      writeFile(this.filePath, JSON.stringify(this.state, null, 2), "utf8")
    );
    return this.saveQueue;
  }
}
