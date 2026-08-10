import { GitBranch, Trash2 } from "lucide-react";
import { repoStatusLabel } from "../presentation";
import type { JobRecord, RepositoryRecord } from "../types";

interface RepositoryPanelProps {
  repositories: RepositoryRecord[];
  jobs: JobRecord[];
  selectedIds: string[];
  branchFilter: string;
  productFilter: string;
  batchRunning: boolean;
  error: string;
  onBranchFilterChange: (value: string) => void;
  onProductFilterChange: (value: string) => void;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  onBatchAction: (endpoint: "/pull" | "/index", label: string) => void;
  onAction: (repo: RepositoryRecord, endpoint: "/pull" | "/index" | "", method: "POST" | "DELETE", confirmMessage?: string) => void;
}

export function RepositoryPanel(props: RepositoryPanelProps) {
  const { repositories, jobs, selectedIds, branchFilter, productFilter, batchRunning, error } = props;
  const branches = [...new Set(repositories.map((repo) => repo.branch).filter((value): value is string => Boolean(value)))];
  const products = [...new Set(repositories.map((repo) => repo.product).filter((value): value is string => Boolean(value)))];
  const filtered = repositories.filter((repo) => (!productFilter || repo.product === productFilter) && (!branchFilter || repo.branch === branchFilter));
  const allSelected = filtered.length > 0 && filtered.every((repo) => selectedIds.includes(repo.id));
  const runningIds = new Set(jobs.filter((job) => job.status === "queued" || job.status === "running").map((job) => job.repositoryId));

  return (
    <div className="panel repositoryPanel">
      <div className="panelHeader"><div><h2>本地仓库</h2><span>容器内持久化路径可通过卷挂载保留</span></div><div className="panelActions"><select className="filterSelect" value={productFilter} onChange={(event) => props.onProductFilterChange(event.target.value)} aria-label="筛选产品"><option value="">全部产品</option>{products.map((product) => <option key={product} value={product}>{product}</option>)}</select><select className="filterSelect" value={branchFilter} onChange={(event) => props.onBranchFilterChange(event.target.value)} aria-label="筛选分支"><option value="">全部分支</option>{branches.map((branch) => <option key={branch} value={branch}>{branch}</option>)}</select><GitBranch size={20} /></div></div>
      {selectedIds.length > 0 && <div className="batchBar"><span className="batchCount">已选 {selectedIds.length} 项</span><button className="actionBtn" disabled={batchRunning} onClick={() => props.onBatchAction("/pull", "更新代码")}>批量更新代码</button><button className="actionBtn" disabled={batchRunning} onClick={() => props.onBatchAction("/index", "重新索引")}>批量重新索引</button><button className="actionBtn" disabled={batchRunning} onClick={() => props.onToggleAll()}>取消选择</button></div>}
      {error && <div className="error">{error}</div>}
      <div className="repoTableWrap"><table className="repoTable"><thead><tr><th><input className="repoCheck" type="checkbox" checked={allSelected} onChange={props.onToggleAll} aria-label="全选" /></th><th>仓库</th><th>产品 / 分支</th><th>索引引擎</th><th>状态</th><th>操作</th></tr></thead><tbody>{filtered.map((repo) => { const busy = runningIds.has(repo.id); return <tr key={repo.id}><td><input className="repoCheck" type="checkbox" checked={selectedIds.includes(repo.id)} onChange={() => props.onToggle(repo.id)} aria-label={`选择 ${repo.name}`} /></td><td className="repoName"><strong>{repo.name}</strong><span className="repoUrl">{repo.url}</span><code className="repoPath">{repo.localPath}</code></td><td><span className="branchTag">{repo.product ?? "-"}</span><span className="branchTag">{repo.branch ?? "-"}</span></td><td>{repo.engines.join(" · ")}</td><td><span className={`badge ${repo.lastStatus ?? ""}`}>{repoStatusLabel(repo, jobs) ?? "-"}</span></td><td className="repoActions"><button className="actionBtn" disabled={busy} onClick={() => props.onAction(repo, "/pull", "POST")}>更新</button><button className="actionBtn" disabled={busy} onClick={() => props.onAction(repo, "/index", "POST")}>索引</button><button className="actionBtn danger" disabled={busy} onClick={() => props.onAction(repo, "", "DELETE", "确定删除该仓库？本地目录将被一并删除。")}>删除</button></td></tr>; })}</tbody></table></div>
      {repositories.length === 0 && <div className="empty">提交仓库后会显示本地路径和索引状态</div>}
      {repositories.length > 0 && filtered.length === 0 && <div className="empty">该筛选条件下暂无仓库</div>}
    </div>
  );
}
