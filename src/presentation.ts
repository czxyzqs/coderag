import type { JobRecord, JobStatus, RepositoryRecord } from "./types";

export const statusText: Record<JobStatus, string> = {
  queued: "排队中",
  running: "索引中",
  succeeded: "已完成",
  failed: "失败"
};

const jobTypeRunningLabel: Record<string, string> = {
  "clone-and-index": "索引中",
  "update-code": "更新中",
  reindex: "重新索引中"
};

export function repoLabel(repositories: RepositoryRecord[], job: JobRecord): string {
  const repo = repositories.find((item) => item.id === job.repositoryId);
  return repo?.name ?? repo?.alias ?? job.repositoryId;
}

export function jobStatusLabel(job: JobRecord): string {
  return job.status === "running" ? (jobTypeRunningLabel[job.type] ?? "处理中") : statusText[job.status];
}

export function repoStatusLabel(repo: RepositoryRecord, jobs: JobRecord[]): string | undefined {
  if (!repo.lastStatus) return undefined;
  if (repo.lastStatus === "running") {
    const lastJob = jobs.find((job) => job.id === repo.lastJobId);
    return (lastJob && jobTypeRunningLabel[lastJob.type]) || "处理中";
  }
  return statusText[repo.lastStatus];
}

export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  document.body.removeChild(textarea);
  return copied;
}
