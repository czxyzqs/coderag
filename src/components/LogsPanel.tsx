import { ShieldCheck, Trash2 } from "lucide-react";
import { jobStatusLabel, repoLabel } from "../presentation";
import type { JobRecord, RepositoryRecord } from "../types";

interface LogsPanelProps {
  jobs: JobRecord[];
  repositories: RepositoryRecord[];
  selectedJob?: JobRecord;
  onSelectJob: (id: string) => void;
  onClearLogs: () => void;
}

export function LogsPanel({ jobs, repositories, selectedJob, onSelectJob, onClearLogs }: LogsPanelProps) {
  return (
    <div className="panel logPanel">
      <div className="panelHeader">
        <div>
          <h2>实时日志</h2>
          <span>{selectedJob ? `${repoLabel(repositories, selectedJob)} · ${jobStatusLabel(selectedJob)}` : "等待任务"}</span>
        </div>
        <div className="panelActions">
          {jobs.length > 0 && (
            <select className="filterSelect" value={selectedJob?.id} onChange={(event) => onSelectJob(event.target.value)} aria-label="选择任务">
              {jobs.map((job) => <option key={job.id} value={job.id}>{job.id}</option>)}
            </select>
          )}
          <button className="iconButton iconButtonSmall" type="button" onClick={onClearLogs} disabled={!selectedJob || selectedJob.logs.length === 0} title="清空日志" aria-label="清空日志">
            <Trash2 size={16} />
          </button>
          <ShieldCheck size={20} />
        </div>
      </div>
      <pre>{selectedJob?.logs.join("\n") || "暂无日志"}</pre>
    </div>
  );
}
