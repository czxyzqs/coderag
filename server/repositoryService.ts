import { mkdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { nanoid } from "nanoid";
import type { CreateRepositoryBody, Engine, JobRecord, JobType, RepositoryRecord } from "./types.js";
import { runCommand } from "./executor.js";
import type { JsonStore } from "./store.js";

const SUPPORTED_ENGINES: Engine[] = ["gitnexus", "graphify", "codegraph"];
const MAX_CONCURRENT_JOBS = 3;

class AsyncSemaphore {
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly limit: number) {}

  acquire(): Promise<() => void> {
    if (this.active < this.limit) {
      this.active++;
      return Promise.resolve(this.release);
    }
    return new Promise((resolve) => {
      this.queue.push(() => {
        this.active++;
        resolve(this.release);
      });
    });
  }

  private readonly release = () => {
    this.active--;
    const next = this.queue.shift();
    if (next) next();
  };
}

export class RepositoryService {
  private readonly semaphore = new AsyncSemaphore(MAX_CONCURRENT_JOBS);
  private readonly repoLocks = new Map<string, Promise<void>>();
  private graphifyPythonPromise: Promise<string> | undefined;
  private graphifyMergeLock: Promise<void> | undefined;

  private async withRepoLock<T>(repoId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.repoLocks.get(repoId) ?? Promise.resolve();
    const next = previous.then(() => fn());
    this.repoLocks.set(repoId, next.then(() => undefined, () => undefined));
    return next;
  }

  constructor(
    private readonly store: JsonStore,
    private readonly reposDir: string,
    private readonly graphifyDir: string,
    private readonly graphifyScript: string,
    private readonly graphifyMergeScript: string,
    private readonly removeRepositoryMcpServers: (repo: RepositoryRecord) => Promise<void> = async () => undefined
  ) {}

  async createAndRun(body: CreateRepositoryBody) {
    const normalized = normalizeGitUrl(parseGitUrl(body.url.trim()));
    const repositoryPath = body.repositoryPath?.trim() ? path.resolve(body.repositoryPath.trim()) : this.reposDir;
    const engines = resolveEngines(body);

    const now = new Date().toISOString();
    const name = sanitizeRepositoryName(normalized.repositoryName);
    const branch = body.branch?.trim() || normalized.branch;
    const product = body.product ?? "qj";
    if (product !== "qj" && product !== "gj") {
      throw new Error(`Unsupported product: ${product}`);
    }
    const branchFolder = sanitizePathSegment(branch ?? "default");
    const indexName = `/${product}/${branchFolder}/${name}`;
    const id = `${product}-${branchFolder}-${name}`;
    const localPath = path.join(repositoryPath, product, branchFolder, name);
    const repo: RepositoryRecord = {
      id,
      name,
      url: stripCredentials(normalized.cloneUrl),
      branch,
      product,
      engine: engines[0],
      engines,
      indexName,
      localPath,
      createdAt: now,
      updatedAt: now,
      lastStatus: "queued"
    };
    let lastJob: JobRecord | undefined;
    for (const engine of engines) {
      const job = this.createJob(repo, "clone-and-index", engine);
      repo.lastJobId = job.id;
      this.store.upsertRepository(repo);
      this.store.upsertJob(job);
      void this.runJob(repo, job, "clone-and-index");
      lastJob = job;
    }
    return { repository: repo, job: lastJob! };
  }

  async updateCode(id: string) {
    const repo = this.requireRepository(id);
    const job = this.createJob(repo, "update-code");
    this.enqueue(repo, job, "update-code");
    return { job };
  }

  async reindex(id: string) {
    const repo = this.requireRepository(id);
    const engines = repo.engines?.length ? repo.engines : [repo.engine];
    const jobs = engines.map((engine) => this.createJob(repo, "reindex", engine));
    for (const job of jobs) this.enqueue(repo, job, "reindex");
    // Keep the existing response shape for clients that only show the latest
    // job, while exposing every reindex job to newer callers.
    return { job: jobs[jobs.length - 1], jobs };
  }

  async remove(id: string) {
    const repo = this.requireRepository(id);
    const activeJob = this.store
      .listJobs()
      .some((job) => job.repositoryId === id && (job.status === "queued" || job.status === "running"));
    if (activeJob) throw new Error("仓库正在处理中，请稍后再删除");
    // Remove every artifact owned by this repository before dropping its
    // record. Graphify's global graph is also invalidated because it may
    // include nodes from the deleted repository.
    await this.removeRepositoryMcpServers(repo);
    await rm(path.join(this.graphifyDir, repo.id), { recursive: true, force: true });
    await rm(path.join(this.graphifyDir, "_global"), { recursive: true, force: true });
    await this.removeGitnexusIndex(repo);
    await rm(repo.localPath, { recursive: true, force: true });
    if (!this.store.deleteRepository(id)) throw new Error("Repository not found");
    return { id };
  }

  async listGraphifyIndexes() {
    const indexes: Array<Record<string, unknown>> = [];
    for (const repo of this.store.listRepositories()) {
      const outDir = path.join(this.graphifyDir, repo.id);
      if (!(await fileExists(path.join(outDir, "graph.json")))) continue;
      let stats: Record<string, unknown> = {};
      try {
        stats = JSON.parse(await readFile(path.join(outDir, "index.json"), "utf8")) as Record<string, unknown>;
      } catch {
        // index.json may be absent for indexes created before it was introduced.
      }
      indexes.push({
        repositoryId: repo.id,
        repositoryName: repo.name ?? repo.alias ?? repo.id,
        url: repo.url,
        ...stats
      });
    }
    return indexes;
  }

  async mergeGraphifyIndexes(repositoryIds: string[]) {
    const unique = [...new Set(repositoryIds)];
    if (unique.length === 0) throw new Error("请选择至少一个仓库");
    const args: string[] = [];
    for (const id of unique) {
      const repo = this.requireRepository(id);
      const outDir = path.join(this.graphifyDir, id);
      if (!(await fileExists(path.join(outDir, "graph.json")))) {
        throw new Error(`仓库「${repo.name ?? repo.id}」没有 graphify 图谱`);
      }
      args.push(repo.localPath, outDir);
    }
    return this.withGraphifyMergeLock(async () => {
      const lines: string[] = [];
      const python = await this.resolveGraphifyPython();
      const result = await runCommand(python, [this.graphifyMergeScript, path.join(this.graphifyDir, "_global"), ...args], {
        cwd: this.graphifyDir,
        onLog: (line) => {
          lines.push(line);
        }
      });
      if (result.code !== 0) {
        throw new Error(`graphify 合并失败（exit ${result.code}）：\n${lines.join("\n")}`);
      }
      let merged: Record<string, unknown> = {};
      try {
        merged = JSON.parse(await readFile(path.join(this.graphifyDir, "_global", "index.json"), "utf8")) as Record<string, unknown>;
      } catch {
        // Fall back to empty stats if the metadata write was missed.
      }
      return { globalIndexName: "_global", merged };
    });
  }

  private withGraphifyMergeLock<T>(fn: () => Promise<T>): Promise<T> {
    const previous = this.graphifyMergeLock ?? Promise.resolve();
    const next = previous.then(fn, fn);
    this.graphifyMergeLock = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  private requireRepository(id: string) {
    const repo = this.store.getRepository(id);
    if (!repo) throw new Error("Repository not found");
    return repo;
  }

  private createJob(
    repo: RepositoryRecord,
    type: JobRecord["type"],
    engine: Engine = repo.engine
  ): JobRecord {
    return {
      id: nanoid(12),
      repositoryId: repo.id,
      type,
      engine,
      status: "queued",
      logs: []
    };
  }

  private enqueue(repo: RepositoryRecord, job: JobRecord, task: JobType) {
    repo.lastJobId = job.id;
    this.store.upsertRepository(repo);
    this.store.upsertJob(job);
    void this.runJob(repo, job, task);
  }

  private async runJob(repo: RepositoryRecord, job: JobRecord, task: JobType) {
    return this.withRepoLock(repo.id, async () => {
      const append = (line: string) => {
        job.logs.push(`[${new Date().toISOString()}] ${line}`);
        this.store.upsertJob(job);
      };

      let release: (() => void) | undefined;
      try {
        release = await this.semaphore.acquire();
        job.status = "running";
        job.startedAt = new Date().toISOString();
        this.updateRepoStatus(repo, job.status);
        append("Preparing workspace");

        const workspaceExists = await directoryExists(repo.localPath);
        if (!workspaceExists && task !== "clone-and-index") {
          throw new Error(`Workspace not found: ${repo.localPath}`);
        }

        if (task === "update-code" || (task === "clone-and-index" && workspaceExists)) {
          if (!(await gitWorkspaceExists(repo.localPath))) {
            throw new Error(`Workspace exists but is not a Git repository: ${repo.localPath}`);
          }
          append("Workspace exists, pulling latest code");
          const pull = await runCommand("git", ["pull", "--ff-only"], {
            cwd: repo.localPath,
            onLog: append
          });
          if (pull.code !== 0) throw new Error(`git pull exited with code ${pull.code}`);
        } else if (task === "clone-and-index") {
          append("Workspace not found, cloning repository");
          await mkdir(path.dirname(repo.localPath), { recursive: true });
          const cloneArgs = ["clone", "--progress"];
          if (repo.branch) cloneArgs.push("--branch", repo.branch, "--single-branch");
          cloneArgs.push(repo.url, repo.localPath);

          const clone = await runCommand("git", cloneArgs, {
            onLog: append
          });
          if (clone.code !== 0) throw new Error(`git clone exited with code ${clone.code}`);
        }

        if (task !== "update-code") {
          if (job.engine === "graphify") {
            append("Running Graphify analysis");
            const python = await this.resolveGraphifyPython();
            const analyze = await runCommand(
              python,
              [this.graphifyScript, repo.localPath, path.join(this.graphifyDir, repo.id)],
              { cwd: repo.localPath, onLog: append }
            );
            if (analyze.code !== 0) throw new Error(`graphify index exited with code ${analyze.code}`);
          } else if (job.engine === "codegraph") {
            append("Running CodeGraph analysis");
            const analyze = await runCommand("codegraph", ["init", repo.localPath], {
              cwd: repo.localPath,
              onLog: append
            });
            if (analyze.code !== 0) throw new Error(`codegraph index exited with code ${analyze.code}`);
          } else {
            append("Running GitNexus analysis");
            const analyze = await runCommand(
              "gitnexus",
              ["analyze", "--index-only", "--name", repo.indexName ?? repo.name ?? repo.alias ?? "repo", repo.localPath],
              { cwd: repo.localPath, onLog: append }
            );
            if (analyze.code !== 0) throw new Error(`gitnexus analyze exited with code ${analyze.code}`);
          }
        }

        job.status = "succeeded";
        job.finishedAt = new Date().toISOString();
        append("Repository is ready for CodeRAG queries");
      } catch (error) {
        job.status = "failed";
        job.finishedAt = new Date().toISOString();
        job.error = error instanceof Error ? error.message : String(error);
        append(`Failed: ${job.error}`);
      } finally {
        this.store.upsertJob(job);
        this.updateRepoStatus(repo, job.status);
        release?.();
      }
    });
  }

  private updateRepoStatus(repo: RepositoryRecord, status: JobRecord["status"]) {
    repo.lastStatus = status;
    repo.updatedAt = new Date().toISOString();
    this.store.upsertRepository(repo);
  }

  private async removeGitnexusIndex(repo: RepositoryRecord) {
    const target = repo.indexName ?? repo.name ?? repo.alias ?? repo.id;
    try {
      // GitNexus stores indexes outside the cloned workspace, so deleting the
      // directory alone leaves a stale entry in its registry.
      await runCommand("gitnexus", ["remove", target], { onLog: () => undefined });
    } catch {
      // Local workspace cleanup must still succeed when GitNexus is absent.
    }
  }

  private resolveGraphifyPython(): Promise<string> {
    if (!this.graphifyPythonPromise) {
      this.graphifyPythonPromise = this.detectGraphifyPython();
    }
    return this.graphifyPythonPromise;
  }

  private async detectGraphifyPython(): Promise<string> {
    const candidates = [
      process.env.GRAPHIFY_PYTHON,
      "python3",
      "python",
      "/home/zhuqs/.hermes/hermes-agent/venv/bin/python"
    ].filter((value): value is string => Boolean(value));

    for (const candidate of candidates) {
      try {
        const probe = await runCommand(candidate, ["-c", "import graphify"], { onLog: () => undefined });
        if (probe.code === 0) return candidate;
      } catch {
        // Interpreter missing or not executable - try the next candidate.
      }
    }
    throw new Error(
      "Graphify is not available: no Python interpreter with the 'graphify' module found. " +
        "Install it (pip install graphifyy) or set GRAPHIFY_PYTHON to the interpreter."
    );
  }
}

function resolveEngines(body: CreateRepositoryBody): Engine[] {
  const engines: Engine[] = body.engines?.length
    ? body.engines
    : body.engine
      ? [body.engine]
      : ["gitnexus"];
  const unique = [...new Set(engines)];
  for (const engine of unique) {
    if (!SUPPORTED_ENGINES.includes(engine)) {
      throw new Error(`Unsupported engine: ${engine}`);
    }
  }
  return unique;
}

function parseGitUrl(value: string) {
  try {
    const url = new URL(value);
    if (!["https:", "http:", "ssh:", "git:"].includes(url.protocol)) {
      throw new Error("Only http(s), ssh, and git protocols are supported.");
    }
    return url;
  } catch {
    throw new Error("Please provide a valid Git repository URL.");
  }
}

function getRepositoryName(url: URL) {
  return path.posix.basename(url.pathname).replace(/\.git$/i, "") || "repo";
}

function normalizeGitUrl(url: URL) {
  const parts = url.pathname.split("/").filter(Boolean);
  if (url.hostname === "github.com" && parts.length >= 2) {
    const repositoryName = parts[1].replace(/\.git$/i, "");
    const branchMarkerIndex = parts.findIndex((part) => part === "tree" || part === "blob");
    return {
      cloneUrl: `${url.protocol}//${url.host}/${parts[0]}/${repositoryName}.git`,
      repositoryName,
      branch: branchMarkerIndex >= 0 ? parts.slice(branchMarkerIndex + 1).join("/") || undefined : undefined
    };
  }

  return {
    cloneUrl: url.toString(),
    repositoryName: getRepositoryName(url),
    branch: undefined
  };
}

function sanitizeRepositoryName(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "repo";
}

function sanitizePathSegment(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "default";
}

async function directoryExists(value: string) {
  try {
    return (await stat(value)).isDirectory();
  } catch {
    return false;
  }
}

async function fileExists(value: string) {
  try {
    return (await stat(value)).isFile();
  } catch {
    return false;
  }
}

async function gitWorkspaceExists(value: string) {
  try {
    await stat(path.join(value, ".git"));
    return true;
  } catch {
    return false;
  }
}

function stripCredentials(value: string) {
  try {
    const url = new URL(value);
    url.username = "";
    url.password = "";
    return url.toString();
  } catch {
    return value;
  }
}
