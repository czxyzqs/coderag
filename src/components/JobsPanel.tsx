import { Server, Trash2 } from "lucide-react";
import { jobStatusLabel, repoLabel } from "../presentation";
import type { JobRecord, RepositoryRecord } from "../types";

interface JobsPanelProps {
  jobs: JobRecord[];
  repositories: RepositoryRecord[];
  selectedJobId?: string;
  onSelectJob: (id: string) => void;
  onClearFinished: () => void;
}

const MAX_VISIBLE_JOBS = 20;

export function JobsPanel({ jobs, repositories, selectedJobId, onSelectJob, onClearFinished }: JobsPanelProps) {
  const visibleJobs = jobs.slice(0, MAX_VISIBLE_JOBS);
  const hasFinishedJobs = jobs.some((job) => job.status === "succeeded" || job.status === "failed");

  return (
    <section className="panel jobs">
      <div className="panelHeader">
        <div>
          <h2>任务流</h2>
          <span>{jobs.length > MAX_VISIBLE_JOBS ? `显示最近 ${MAX_VISIBLE_JOBS} 条 · 共 ${jobs.length} 条` : `${jobs.length} 个任务`}</span>
        </div>
        <div className="panelActions">
          <button className="iconButton iconButtonSmall" type="button" onClick={onClearFinished} disabled={!hasFinishedJobs} title="清空已结束任务" aria-label="清空已结束任务">
            <Trash2 size={16} />
          </button>
          <Server size={20} />
        </div>
      </div>
      <div className="jobList">
        {visibleJobs.map((job) => (
          <button key={job.id} className={`jobItem ${selectedJobId === job.id ? "active" : ""}`} onClick={() => onSelectJob(job.id)}>
            <span className={`dot ${job.status}`} />
            <strong>{repoLabel(repositories, job)}</strong>
            <small>{jobStatusLabel(job)} · {job.engine}</small>
          </button>
        ))}
        {visibleJobs.length === 0 && <div className="empty">还没有索引任务</div>}
      </div>
    </section>
  );
}
