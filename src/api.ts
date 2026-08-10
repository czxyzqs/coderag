import type {
  CodegraphMcpProject,
  GraphifyIndex,
  GraphifyMcpIndex,
  GraphifyMerged,
  JobRecord,
  McpForm,
  McpServer,
  RepositoryRecord
} from "./types";

interface CreateRepositoryInput {
  url: string;
  repositoryPath?: string;
  branch?: string;
  product: "qj" | "gj";
  engines: Array<"gitnexus" | "graphify" | "codegraph">;
}

interface CreateMcpServerInput {
  tool: McpForm["tool"];
  name?: string;
  index?: string;
  transport: McpForm["transport"];
  port?: number;
  host?: string;
  authToken?: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? "请求失败");
  return payload as T;
}

export const api = {
  getDashboard: async () => {
    const [repositories, jobs, graphify, mcp, config] = await Promise.all([
      request<{ repositories: RepositoryRecord[] }>("/api/repositories"),
      request<{ jobs: JobRecord[] }>("/api/jobs"),
      request<{ indexes: GraphifyIndex[] }>("/api/graphify/indexes"),
      request<{ servers: McpServer[]; graphifyIndexes: GraphifyMcpIndex[]; codegraphProjects: CodegraphMcpProject[] }>("/api/mcp"),
      request<{ repositoryRoot?: string }>("/api/config")
    ]);
    return { repositories, jobs, graphify, mcp, config };
  },
  createRepository: (form: CreateRepositoryInput) =>
    request<{ job: JobRecord }>("/api/repositories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form)
    }),
  repositoryAction: (id: string, endpoint: "/pull" | "/index" | "", method: "POST" | "DELETE") =>
    request(`/api/repositories/${id}${endpoint}`, { method }),
  clearJobLogs: (id: string) => request(`/api/jobs/${id}/logs`, { method: "DELETE" }),
  clearFinishedJobs: () => request("/api/jobs", { method: "DELETE" }),
  mergeGraphify: (repositoryIds: string[]) =>
    request<{ merged: GraphifyMerged }>("/api/graphify/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repositoryIds })
    }),
  createMcpServer: (form: CreateMcpServerInput) =>
    request<McpServer>("/api/mcp/servers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form)
    }),
  mcpAction: (id: string, action: "/start" | "/stop") =>
    request(`/api/mcp/servers/${id}${action}`, { method: "POST" }),
  removeMcpServer: (id: string) => request(`/api/mcp/servers/${id}`, { method: "DELETE" })
};
