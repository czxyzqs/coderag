import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fastifyCors from "@fastify/cors";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import type { CreateRepositoryBody } from "./types.js";
import { JsonStore } from "./store.js";
import { RepositoryService } from "./repositoryService.js";
import { McpService, type McpTool, type McpTransport } from "./mcpService.js";

function findProjectRoot(startDir: string): string {
  let dir = startDir;
  while (!existsSync(path.join(dir, "package.json"))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error("无法定位项目根目录");
    dir = parent;
  }
  return dir;
}

const rootDir = findProjectRoot(path.dirname(fileURLToPath(import.meta.url)));
const dataDir = process.env.CODERAG_DATA_DIR ?? path.join(rootDir, "data");
const reposDir = process.env.CODERAG_REPOS_DIR ?? path.join(rootDir, "repos");
const graphifyDir = process.env.CODERAG_GRAPHIFY_DIR ?? path.join(dataDir, "graphify");
process.env.GITNEXUS_HOME ??= path.join(dataDir, "gitnexus");
const port = Number(process.env.PORT ?? 8790);
const host = process.env.CODERAG_HOST ?? "127.0.0.1";
const corsOrigins = process.env.CODERAG_CORS_ORIGIN?.split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const app = Fastify({ logger: true });
const store = new JsonStore(dataDir);
const mcp = new McpService(dataDir, graphifyDir, store);
const service = new RepositoryService(
  store,
  reposDir,
  graphifyDir,
  path.join(rootDir, "server", "graphify_index.py"),
  path.join(rootDir, "server", "graphify_merge.py"),
  (repo) => mcp.removeServersForRepository(repo)
);

await store.load();
store.recoverOrphanedJobs();
await mcp.load();
// Same-origin access is sufficient for the bundled UI. Cross-origin API
// access must be deliberately enabled for the trusted origins that need it.
await app.register(fastifyCors, { origin: corsOrigins?.length ? corsOrigins : false });

app.get("/api/health", async () => ({ ok: true }));

app.get("/api/config", async () => ({ projectRoot: rootDir, repositoryRoot: reposDir }));

app.get("/api/repositories", async () => ({
  repositories: store.listRepositories()
}));

app.post<{ Body: CreateRepositoryBody }>("/api/repositories", async (request, reply) => {
  try {
    const result = await service.createAndRun(request.body);
    return reply.code(202).send(result);
  } catch (error) {
    return reply.code(400).send({
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

app.post<{ Params: { id: string } }>("/api/repositories/:id/pull", async (request, reply) => {
  try {
    const result = await service.updateCode(request.params.id);
    return reply.code(202).send(result);
  } catch (error) {
    return reply.code(404).send({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post<{ Params: { id: string } }>("/api/repositories/:id/index", async (request, reply) => {
  try {
    const result = await service.reindex(request.params.id);
    return reply.code(202).send(result);
  } catch (error) {
    return reply.code(404).send({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.delete<{ Params: { id: string } }>("/api/repositories/:id", async (request, reply) => {
  try {
    const result = await service.remove(request.params.id);
    return reply.code(200).send(result);
  } catch (error) {
    return reply.code(404).send({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/graphify/indexes", async () => ({ indexes: await service.listGraphifyIndexes() }));

app.post<{ Body: { repositoryIds?: string[] } }>("/api/graphify/merge", async (request, reply) => {
  try {
    const result = await service.mergeGraphifyIndexes(request.body?.repositoryIds ?? []);
    return reply.code(200).send(result);
  } catch (error) {
    return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) });
  }
});

interface McpServerBody {
  tool: McpTool;
  name?: string;
  index?: string;
  transport?: McpTransport;
  port?: number;
  host?: string;
  authToken?: string;
}

app.get("/api/mcp", async () => ({
  servers: mcp.listServers(),
  graphifyIndexes: await mcp.listGraphifyIndexes(),
  codegraphProjects: await mcp.listCodegraphProjects()
}));

app.get("/api/mcp/gitnexus-repos", async () => ({ repos: await mcp.listGitnexusRepos() }));

app.post<{ Body: McpServerBody }>("/api/mcp/servers", async (request, reply) => {
  try {
    const server = await mcp.start(request.body);
    return reply.code(200).send(server);
  } catch (error) {
    return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post<{ Params: { id: string } }>("/api/mcp/servers/:id/stop", async (request, reply) => {
  try {
    await mcp.stop(request.params.id);
    return reply.code(200).send({ id: request.params.id });
  } catch (error) {
    return reply.code(404).send({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post<{ Params: { id: string } }>("/api/mcp/servers/:id/start", async (request, reply) => {
  try {
    const server = await mcp.restart(request.params.id);
    return reply.code(200).send(server);
  } catch (error) {
    return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.delete<{ Params: { id: string } }>("/api/mcp/servers/:id", async (request, reply) => {
  try {
    await mcp.remove(request.params.id);
    return reply.code(200).send({ id: request.params.id });
  } catch (error) {
    return reply.code(404).send({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/jobs", async () => ({ jobs: store.listJobs() }));

app.delete("/api/jobs", async () => ({
  removed: store.clearFinishedJobs()
}));

app.get<{ Params: { id: string } }>("/api/jobs/:id", async (request, reply) => {
  const job = store.getJob(request.params.id);
  if (!job) return reply.code(404).send({ error: "Job not found" });
  return { job };
});

app.delete<{ Params: { id: string } }>("/api/jobs/:id/logs", async (request, reply) => {
  const job = store.clearJobLogs(request.params.id);
  if (!job) return reply.code(404).send({ error: "Job not found" });
  return { job };
});

// Served via an explicit handler: @fastify/static streams large files and this
// node build segfaults mid-stream, so read the file fully and send the buffer.
app.get<{ Params: { "*": string } }>("/graphify/*", async (request, reply) => {
  const target = path.normalize(path.join(graphifyDir, request.params["*"]));
  if (target !== graphifyDir && !target.startsWith(graphifyDir + path.sep)) {
    return reply.code(400).send({ error: "Invalid path" });
  }
  try {
    const content = await readFile(target);
    const ext = path.extname(target).toLowerCase();
    const type =
      ext === ".html"
        ? "text/html; charset=utf-8"
        : ext === ".json"
          ? "application/json; charset=utf-8"
          : ext === ".md"
            ? "text/markdown; charset=utf-8"
            : "application/octet-stream";
    return reply.type(type).send(content);
  } catch {
    return reply.code(404).send({ error: "Not found" });
  }
});

const clientDir = path.join(rootDir, "dist/client");
await app.register(fastifyStatic, {
  root: clientDir,
  prefix: "/"
});

app.setNotFoundHandler((request, reply) => {
  if (request.url.startsWith("/api/")) {
    return reply.code(404).send({ error: "Not found" });
  }
  return reply.sendFile("index.html");
});

app.listen({ port, host }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});
