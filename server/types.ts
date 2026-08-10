export type Engine = "gitnexus" | "graphify" | "codegraph";

export type Product = "qj" | "gj";

export type JobStatus = "queued" | "running" | "succeeded" | "failed";

export type JobType = "clone-and-index" | "update-code" | "reindex";

export interface RepositoryRecord {
  id: string;
  name: string;
  alias?: string;
  url: string;
  branch?: string;
  product?: string;
  engine: Engine;
  /**
   * All index engines selected for this repository. `engine` remains the
   * primary engine for compatibility with state written by earlier versions.
   */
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
  type: JobType;
  engine: Engine;
  status: JobStatus;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  logs: string[];
}

export interface CreateRepositoryBody {
  url: string;
  repositoryPath?: string;
  branch?: string;
  product?: Product;
  engine?: Engine;
  engines?: Engine[];
}
