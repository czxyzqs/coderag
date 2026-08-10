export type Engine = "gitnexus" | "graphify" | "codegraph";
export type Product = "qj" | "gj";
export type JobStatus = "queued" | "running" | "succeeded" | "failed";
export type McpTool = "gitnexus" | "graphify" | "codegraph";
export type McpTransport = "stdio" | "http";

export interface RepositoryRecord {
  id: string;
  name: string;
  alias?: string;
  url: string;
  branch?: string;
  product?: string;
  engine: Engine;
  engines: Engine[];
  indexName?: string;
  localPath: string;
  createdAt: string;
  updatedAt: string;
  lastJobId?: string;
  lastStatus?: JobStatus;
}

export interface JobRecord {
  id: string;
  repositoryId: string;
  type: string;
  engine: Engine;
  status: JobStatus;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  logs: string[];
}

export interface GraphifyIndex {
  repositoryId: string;
  repositoryName: string;
  url: string;
  nodes?: number;
  edges?: number;
  communities?: number;
  files?: number;
  codeFiles?: number;
  words?: number;
  createdAt?: string;
}

export interface GraphifyMerged {
  nodes?: number;
  edges?: number;
  communities?: number;
  files?: number;
  words?: number;
  repositories?: string[];
}

export interface McpServer {
  id: string;
  tool: McpTool;
  name: string;
  index?: string;
  transport: McpTransport;
  port?: number;
  host?: string;
  authToken?: string;
  command?: string;
  args?: string[];
  pid?: number;
  startedAt?: string;
  running: boolean;
  connect: {
    kind: McpTransport;
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    url?: string;
    headers?: Record<string, string>;
    snippet: string;
  };
}

export interface GraphifyMcpIndex {
  id: string;
  label: string;
  nodes?: number;
  edges?: number;
  communities?: number;
  files?: number;
  createdAt?: string;
  graphPath: string;
}

export interface CodegraphMcpProject {
  id: string;
  label: string;
  path: string;
}

export interface RepositoryForm {
  url: string;
  repositoryPath: string;
  branch: string;
  product: Product;
  engines: Engine[];
}

export interface McpForm {
  tool: McpTool;
  name: string;
  index: string;
  transport: McpTransport;
  port: string;
  host: string;
  authToken: string;
}
