import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { connect, createServer } from "node:net";
import path from "node:path";
import { nanoid } from "nanoid";
import { runCommand } from "./executor.js";
import type { JsonStore } from "./store.js";
import type { RepositoryRecord } from "./types.js";

export type McpTool = "gitnexus" | "graphify" | "codegraph";
export type McpTransport = "stdio" | "http";

export interface McpServerInstance {
  id: string;
  tool: McpTool;
  name: string;
  /** graphify: "_global" or graph id; codegraph: repository id; gitnexus: undefined. */
  index?: string;
  transport: McpTransport;
  port?: number;
  host?: string;
  authToken?: string;
  command?: string;
  args?: string[];
  pid?: number;
  startedAt?: string;
}

export interface McpIndexInfo {
  id: string;
  label: string;
  nodes?: number;
  edges?: number;
  communities?: number;
  files?: number;
  createdAt?: string;
  graphPath: string;
}

export interface GitnexusRepoInfo {
  name: string;
  path?: string;
  branch?: string;
}

export interface CodegraphProjectInfo {
  id: string;
  label: string;
  path: string;
}

interface McpState {
  servers: McpServerInstance[];
}

interface SpawnSpec {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function checkPort(host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port, timeout: 1500 });
    socket.once("connect", () => {
      socket.destroy();
      resolve();
    });
    socket.once("error", reject);
    socket.once("timeout", () => {
      socket.destroy();
      reject(new Error("timeout"));
    });
  });
}

async function waitForPort(host: string, port: number, timeoutMs = 30000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      await checkPort(host, port);
      return;
    } catch (error) {
      lastError = error;
      await delay(250);
    }
  }
  throw lastError ?? new Error(`服务未能在 ${timeoutMs}ms 内监听 ${host}:${port}`);
}

function assertPortAvailable(host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE") {
        reject(new Error(`端口已被占用：${host}:${port}`));
        return;
      }
      reject(error);
    });
    probe.listen({ host, port }, () => {
      probe.close((error) => (error ? reject(error) : resolve()));
    });
  });
}

export class McpService {
  private state: McpState = { servers: [] };
  private readonly filePath: string;
  private readonly children = new Map<string, ChildProcess>();
  private graphifyPythonPromise: Promise<string> | undefined;

  constructor(
    private readonly dataDir: string,
    private readonly graphifyDir: string,
    private readonly store: JsonStore
  ) {
    this.filePath = path.join(dataDir, "mcp.json");
  }

  async load() {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      const raw = await readFile(this.filePath, "utf8");
      this.state = JSON.parse(raw) as McpState;
    } catch {
      this.state = { servers: [] };
    }
    for (const server of this.state.servers) {
      if (server.tool === "gitnexus" && server.transport === "http") {
        server.command = "supergateway";
        server.args = this.gitnexusHttpGatewayArgs(server.port!);
        server.authToken = undefined;
      }
      if (server.tool === "graphify" && server.index && server.args) {
        const indexDir = path.join(this.graphifyDir, server.index);
        const graphPath = path.join(indexDir, "graph.json");
        server.args = server.args.map((arg) => (arg === indexDir ? graphPath : arg));
      }
      if (server.tool === "codegraph" && server.index) {
        // Migrate configurations created before CodeGraph directories were grouped.
        const repo = this.store.getRepository(server.index);
        if (repo) {
          const projectDirectory = path.dirname(repo.localPath);
          server.index = projectDirectory;
          server.args = ["serve", "--mcp", "--path", projectDirectory];
        }
      }
      if (server.pid && !isAlive(server.pid)) {
        server.pid = undefined;
        server.startedAt = undefined;
      }
    }
    await this.persist();
  }

  listServers(): Array<McpServerInstance & { running: boolean; connect: ConnectInfo }> {
    return this.state.servers.map((server) => ({
      ...server,
      running: Boolean(server.pid && isAlive(server.pid)),
      connect: this.connectInfo(server)
    }));
  }

  getServer(id: string) {
    return this.state.servers.find((server) => server.id === id);
  }

  async listGraphifyIndexes(): Promise<McpIndexInfo[]> {
    const indexes: McpIndexInfo[] = [];
    let entries: string[] = [];
    try {
      entries = await readdir(this.graphifyDir, { withFileTypes: true }).then((items) =>
        items.filter((item) => item.isDirectory()).map((item) => item.name)
      );
    } catch {
      return indexes;
    }
    for (const dir of entries) {
      const graphPath = path.join(this.graphifyDir, dir, "graph.json");
      let stats: Record<string, unknown> = {};
      try {
        stats = JSON.parse(
          await readFile(path.join(this.graphifyDir, dir, "index.json"), "utf8")
        ) as Record<string, unknown>;
      } catch {
        // index.json may be absent for indexes created before it was introduced.
      }
      indexes.push({
        id: dir,
        label: dir === "_global" ? "全局合并图谱 (_global)" : dir,
        nodes: numberOrUndefined(stats.nodes),
        edges: numberOrUndefined(stats.edges),
        communities: numberOrUndefined(stats.communities),
        files: numberOrUndefined(stats.files),
        createdAt: stringOrUndefined(stats.createdAt),
        graphPath
      });
    }
    indexes.sort((a, b) => (a.id === "_global" ? -1 : b.id === "_global" ? 1 : a.label.localeCompare(b.label)));
    return indexes;
  }

  async listGitnexusRepos(): Promise<GitnexusRepoInfo[]> {
    let lines: string[] = [];
    try {
      const result = await runCommand("gitnexus", ["list"], { onLog: (line) => lines.push(line) });
      if (result.code !== 0) return [];
    } catch {
      return [];
    }
    const repos: GitnexusRepoInfo[] = [];
    let current: GitnexusRepoInfo | undefined;
    for (const line of lines) {
      const nameMatch = line.match(/^\s{2}(\S.*?)\s*$/);
      if (nameMatch && !/^Indexed Repositories/.test(line.trim())) {
        current = { name: nameMatch[1].trim() };
        repos.push(current);
        continue;
      }
      const pathMatch = line.match(/^\s{4}Path:\s*(.+?)\s*$/);
      if (pathMatch && current) current.path = pathMatch[1].trim();
      const branchMatch = line.match(/^\s{4}Branch:\s*(.+?)\s*$/);
      if (branchMatch && current) current.branch = branchMatch[1].trim();
    }
    return repos;
  }

  async listCodegraphProjects(): Promise<CodegraphProjectInfo[]> {
    const projects = new Map<string, CodegraphProjectInfo>();
    for (const repo of this.store.listRepositories()) {
      try {
        if (!(await stat(path.join(repo.localPath, ".codegraph"))).isDirectory()) continue;
        const projectDirectory = path.dirname(repo.localPath);
        projects.set(projectDirectory, {
          id: projectDirectory,
          label: projectDirectory,
          path: projectDirectory
        });
      } catch {
        // The repository has not been indexed with CodeGraph yet.
      }
    }
    return [...projects.values()].sort((a, b) => a.path.localeCompare(b.path));
  }

  async start(input: {
    tool: McpTool;
    name?: string;
    index?: string;
    transport?: McpTransport;
    port?: number;
    host?: string;
    authToken?: string;
  }): Promise<McpServerInstance & { running: boolean; connect: ConnectInfo }> {
    const tool = input.tool;
    const transport = input.transport ?? "stdio";
    if (tool !== "gitnexus" && tool !== "graphify" && tool !== "codegraph") {
      throw new Error(`Unsupported MCP tool: ${tool}`);
    }
    if (transport !== "stdio" && transport !== "http") {
      throw new Error(`Unsupported transport: ${transport}`);
    }
    if (tool === "graphify") {
      if (!input.index) throw new Error("请选择 graphify 要暴露的图谱索引");
      if (!(await this.graphIndexExists(input.index))) {
        throw new Error(`Graphify 图谱索引不存在：${input.index}`);
      }
    }
    if (tool === "codegraph") {
      if (!input.index) throw new Error("请选择包含 CodeGraph 索引项目的目录");
      if (!(await this.codegraphDirectoryExists(input.index))) {
        throw new Error(`该目录下没有已完成的 CodeGraph 索引：${input.index}`);
      }
      if (transport === "http") {
        const host = input.host?.trim() || "127.0.0.1";
        if (host !== "127.0.0.1" && host !== "localhost" && host !== "::1") {
          throw new Error("CodeGraph HTTP 网关仅允许绑定本机地址；该网关不提供入站鉴权");
        }
        if (input.authToken?.trim()) {
          throw new Error("CodeGraph HTTP 网关不支持入站鉴权令牌，请留空并仅使用本机地址");
        }
      }
    }
    if (transport === "http") {
      const port = Number(input.port);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("请提供有效的 HTTP 端口 (1-65535)");
      }
      if (tool === "gitnexus" && input.authToken?.trim()) {
        throw new Error("GitNexus HTTP 网关不支持入站鉴权令牌，请留空并通过网络策略限制访问");
      }
      const host = input.host?.trim() || "127.0.0.1";
      const nonLoopback = host === "0.0.0.0" || host === "::" || host.startsWith("0.0.0.0:") || host.startsWith("::");
      if (tool === "graphify" && nonLoopback && !input.authToken?.trim()) {
        throw new Error("绑定非本机地址 (0.0.0.0) 时必须设置鉴权令牌");
      }
    }

    const spec = await this.spawnSpec(tool, input.index, transport, input);
    const server: McpServerInstance = {
      id: nanoid(12),
      tool,
      name: input.name?.trim() || defaultServerName(tool, input.index),
      index: tool === "graphify" || tool === "codegraph" ? input.index : undefined,
      transport,
      port: transport === "http" ? Number(input.port) : undefined,
      host: transport === "http" ? input.host?.trim() || "127.0.0.1" : undefined,
      authToken: tool !== "gitnexus" && transport === "http" && input.authToken?.trim() ? input.authToken.trim() : undefined,
      command: spec.command,
      args: spec.args
    };

    this.state.servers.push(server);
    if (tool === "codegraph" && transport === "stdio") {
      await this.persist();
      return { ...server, running: false, connect: this.connectInfo(server) };
    }
    try {
      await this.boot(server);
    } catch (error) {
      this.state.servers = this.state.servers.filter((item) => item.id !== server.id);
      await this.persist();
      throw error;
    }
    return { ...server, running: true, connect: this.connectInfo(server) };
  }

  async restart(id: string): Promise<McpServerInstance & { running: boolean; connect: ConnectInfo }> {
    const server = this.state.servers.find((item) => item.id === id);
    if (!server) throw new Error("MCP 服务不存在");
    if (server.tool === "codegraph" && server.transport === "stdio") {
      return { ...server, running: false, connect: this.connectInfo(server) };
    }
    if (server.pid && isAlive(server.pid)) throw new Error("服务已在运行");
    if (!server.command) throw new Error("服务配置缺少启动命令");
    await this.boot(server);
    return { ...server, running: true, connect: this.connectInfo(server) };
  }

  private async boot(server: McpServerInstance) {
    const healthHost = server.tool === "gitnexus" ? "127.0.0.1" : server.host!;
    const listenHost = server.tool === "graphify" ? server.host! : "0.0.0.0";
    if (server.transport === "http") {
      await assertPortAvailable(listenHost, server.port!);
    }

    const spec: SpawnSpec = { command: server.command!, args: server.args ?? [] };
    const startedAt = new Date().toISOString();
    const { child, pid } = await this.spawnManaged(spec);
    this.children.set(server.id, child);
    server.pid = pid;
    server.startedAt = startedAt;
    await this.persist();

    child.on("exit", () => {
      if (server.pid && isAlive(server.pid)) return;
      this.children.delete(server.id);
      server.pid = undefined;
      server.startedAt = undefined;
      void this.persist();
    });

    if (server.transport === "http") {
      try {
        await waitForPort(healthHost, server.port!);
        if (!isAlive(pid)) {
          throw new Error(`MCP 服务启动后立即退出：${server.name}`);
        }
      } catch (error) {
        await this.stop(server.id).catch(() => undefined);
        throw error;
      }
    }
  }

  async stop(id: string): Promise<void> {
    const server = this.state.servers.find((item) => item.id === id);
    if (!server) throw new Error("MCP 服务不存在");
    const child = this.children.get(id);
    if (child && !child.killed) {
      child.kill("SIGTERM");
    } else if (server.pid && isAlive(server.pid)) {
      try {
        process.kill(server.pid, "SIGTERM");
      } catch {
        // Process already gone.
      }
    }
    await delay(1200);
    if (server.pid && isAlive(server.pid)) {
      try {
        process.kill(server.pid, "SIGKILL");
      } catch {
        // Process already gone.
      }
    }
    this.children.delete(id);
    server.pid = undefined;
    server.startedAt = undefined;
    await this.persist();
  }

  async remove(id: string): Promise<void> {
    await this.stop(id).catch(() => undefined);
    this.state.servers = this.state.servers.filter((item) => item.id !== id);
    await this.persist();
  }

  async removeServersForRepository(repo: RepositoryRecord): Promise<void> {
    const codegraphProject = path.dirname(repo.localPath);
    const hasOtherCodegraphRepository = this.store.listRepositories().some(
      (candidate) => candidate.id !== repo.id && path.dirname(candidate.localPath) === codegraphProject
    );
    const matching = this.state.servers.filter((server) => {
      if (server.tool === "graphify") {
        // A repository deletion invalidates its own graph and the merged graph.
        return server.index === repo.id || server.index === "_global";
      }
      // CodeGraph is served per parent project directory. Leave a shared
      // server running when another managed repository still belongs to it.
      return server.tool === "codegraph" && !hasOtherCodegraphRepository && server.index === codegraphProject;
    });
    for (const server of matching) {
      await this.stop(server.id).catch(() => undefined);
    }
    if (matching.length === 0) return;
    this.state.servers = this.state.servers.filter((server) => !matching.includes(server));
    await this.persist();
  }

  connectInfo(server: McpServerInstance): ConnectInfo {
    if (server.transport === "http") {
      const url = `http://${server.host}:${server.port}/mcp`;
      const headers = server.authToken ? { Authorization: `Bearer ${server.authToken}` } : undefined;
      return {
        kind: "http",
        url,
        headers,
        snippet: JSON.stringify(
          {
            mcpServers: {
              [server.name]: {
                type: "http",
                url,
                ...(headers ? { headers } : {})
              }
            }
          },
          null,
          2
        )
      };
    }
    const command = server.command ?? "";
    const args = server.args ?? [];
    return {
      kind: "stdio",
      command,
      args,
      snippet: JSON.stringify(
        {
          mcpServers: {
            [server.name]: { command, args }
          }
        },
        null,
        2
      )
    };
  }

  private async spawnSpec(
    tool: McpTool,
    index: string | undefined,
    transport: McpTransport,
    input: { port?: number; host?: string; authToken?: string }
  ): Promise<SpawnSpec> {
    if (tool === "gitnexus") {
      if (transport === "http") {
        return {
          command: "supergateway",
          args: this.gitnexusHttpGatewayArgs(Number(input.port))
        };
      }
      return { command: "gitnexus", args: ["mcp"] };
    }
    if (tool === "codegraph") {
      if (transport === "stdio") {
        return { command: "codegraph", args: ["serve", "--mcp", "--path", index!] };
      }
      return {
        command: "supergateway",
        args: [
          "--stdio",
          `codegraph serve --mcp --path ${index!}`,
          "--outputTransport",
          "streamableHttp",
          "--port",
          String(Number(input.port)),
          "--streamableHttpPath",
          "/mcp",
          "--stateful"
        ]
      };
    }
    const python = await this.resolveGraphifyPython();
    const args = ["-m", "graphify.serve", path.join(this.graphifyDir, index!, "graph.json")];
    if (transport === "http") {
      args.push(
        "--transport",
        "http",
        "--host",
        input.host?.trim() || "127.0.0.1",
        "--port",
        String(Number(input.port))
      );
      if (input.authToken?.trim()) {
        args.push("--api-key", input.authToken.trim());
      }
    }
    return { command: python, args };
  }

  private gitnexusHttpGatewayArgs(port: number): string[] {
    return [
      "--stdio",
      "gitnexus mcp",
      "--outputTransport",
      "streamableHttp",
      "--port",
      String(port),
      "--streamableHttpPath",
      "/mcp",
      "--stateful"
    ];
  }

  private spawnManaged(spec: SpawnSpec): Promise<{ child: ChildProcess; pid: number }> {
    return new Promise((resolve, reject) => {
      const child = spawn(spec.command, spec.args, {
        stdio: ["ignore", "pipe", "pipe"],
        detached: true,
        env: { ...process.env, ...spec.env }
      });
      let stderr = "";
      child.stderr.on("data", (chunk: Buffer) => {
        stderr = `${stderr}${chunk.toString()}`.slice(-4000);
      });
      child.on("error", reject);
      child.on("spawn", () => {
        child.unref();
        resolve({ child, pid: child.pid! });
      });
      // Surface immediate boot failures (e.g. missing executable / bad graph path).
      setTimeout(() => {
        if (child.pid && !isAlive(child.pid) && stderr.trim()) {
          reject(new Error(stderr.trim().split("\n").slice(-3).join("\n")));
        }
      }, 800);
    });
  }

  private async graphIndexExists(id: string): Promise<boolean> {
    try {
      return (await stat(path.join(this.graphifyDir, id, "graph.json"))).isFile();
    } catch {
      return false;
    }
  }

  private async codegraphDirectoryExists(directory: string): Promise<boolean> {
    const target = path.resolve(directory);
    return (await this.listCodegraphProjects()).some((project) => project.path === target);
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

  private async persist() {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, JSON.stringify(this.state, null, 2), "utf8");
  }
}

export interface ConnectInfo {
  kind: "stdio" | "http";
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  snippet: string;
}

function defaultServerName(tool: McpTool, index?: string): string {
  if (tool === "graphify") return `graphify-${index}`;
  if (tool === "codegraph") return `codegraph-${path.basename(index ?? "mcp")}`;
  return "gitnexus-mcp";
}

function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined;
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
