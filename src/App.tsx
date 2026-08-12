import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Braces, ChevronsLeft, ChevronsRight, GitBranch, Merge, PlugZap, RefreshCw, SearchCode, Terminal } from "lucide-react";
import { createRoot } from "react-dom/client";
import { api } from "./api";
import { GraphifyPanel } from "./components/GraphifyPanel";
import { IndexPage } from "./components/IndexPage";
import { LogsPanel } from "./components/LogsPanel";
import { McpPage } from "./components/McpPage";
import { RepositoryPanel } from "./components/RepositoryPanel";
import { copyText } from "./presentation";
import type { CodegraphMcpProject, GraphifyIndex, GraphifyMerged, GraphifyMcpIndex, JobRecord, McpForm, McpServer, RepositoryForm, RepositoryRecord } from "./types";
import "./styles.css";

const menuItems = [
  { key: "index", label: "代码索引", Icon: SearchCode },
  { key: "repos", label: "本地仓库", Icon: GitBranch },
  { key: "graphify", label: "Graphify全局图谱合并", Icon: Merge },
  { key: "mcp", label: "MCP 配置", Icon: PlugZap },
  { key: "logs", label: "实时日志", Icon: Terminal }
] as const;
type PageKey = (typeof menuItems)[number]["key"];

function App() {
  const [repositories, setRepositories] = useState<RepositoryRecord[]>([]);
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [graphifyIndexes, setGraphifyIndexes] = useState<GraphifyIndex[]>([]);
  const [mcpServers, setMcpServers] = useState<McpServer[]>([]);
  const [graphifyMcpIndexes, setGraphifyMcpIndexes] = useState<GraphifyMcpIndex[]>([]);
  const [codegraphMcpProjects, setCodegraphMcpProjects] = useState<CodegraphMcpProject[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>();
  const [selectedRepoIds, setSelectedRepoIds] = useState<string[]>([]);
  const [selectedGraphifyIds, setSelectedGraphifyIds] = useState<string[]>([]);
  const [page, setPage] = useState<PageKey>("index");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [error, setError] = useState("");
  const [repoError, setRepoError] = useState("");
  const [graphifyError, setGraphifyError] = useState("");
  const [mcpError, setMcpError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);
  const [merging, setMerging] = useState(false);
  const [mcpSubmitting, setMcpSubmitting] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string>();
  const [mergedResult, setMergedResult] = useState<GraphifyMerged>();
  const [branchFilter, setBranchFilter] = useState("");
  const [productFilter, setProductFilter] = useState("");
  const [form, setForm] = useState<RepositoryForm>({ url: "", repositoryPath: "", branch: "master", product: "qj", engines: ["gitnexus"] });
  const [mcpForm, setMcpForm] = useState<McpForm>({ tool: "gitnexus", name: "", index: "", transport: "stdio", port: "", host: "127.0.0.1", authToken: "" });
  const selectedJob = useMemo(() => jobs.find((job) => job.id === selectedJobId) ?? jobs[0], [jobs, selectedJobId]);

  const refresh = async () => {
    try {
      const { repositories: repositoryData, jobs: jobData, graphify, mcp, config } = await api.getDashboard();
      setRepositories(repositoryData.repositories ?? []); setJobs(jobData.jobs ?? []); setGraphifyIndexes(graphify.indexes ?? []);
      setMcpServers(mcp.servers ?? []); setGraphifyMcpIndexes(mcp.graphifyIndexes ?? []); setCodegraphMcpProjects(mcp.codegraphProjects ?? []);
      if (config.repositoryRoot) setForm((current) => current.repositoryPath ? current : { ...current, repositoryPath: config.repositoryRoot! });
    } catch (refreshError) { setError(refreshError instanceof Error ? refreshError.message : String(refreshError)); }
  };
  useEffect(() => { void refresh(); const timer = window.setInterval(() => void refresh(), 2500); return () => window.clearInterval(timer); }, []);

  const submitRepository = async (event: FormEvent) => {
    event.preventDefault(); const urls = form.url.split("\n").map((url) => url.trim()).filter(Boolean); if (!urls.length) return setError("请输入至少一个仓库地址");
    setSubmitting(true); setError("");
    try { let lastJobId: string | undefined; for (const url of urls) { const { job } = await api.createRepository({ url, repositoryPath: form.repositoryPath.trim() || undefined, branch: form.branch.trim() || undefined, product: form.product, engines: form.engines }); lastJobId = job.id; } if (lastJobId) setSelectedJobId(lastJobId); await refresh(); }
    catch (submitError) { setError(submitError instanceof Error ? submitError.message : String(submitError)); } finally { setSubmitting(false); }
  };
  const repositoryAction = async (repo: RepositoryRecord, endpoint: "/pull" | "/index" | "", method: "POST" | "DELETE", confirmMessage?: string) => {
    if (confirmMessage && !window.confirm(confirmMessage)) return; setRepoError("");
    try { await api.repositoryAction(repo.id, endpoint, method); await refresh(); } catch (actionError) { setRepoError(actionError instanceof Error ? actionError.message : String(actionError)); }
  };
  const batchAction = async (endpoint: "/pull" | "/index", label: string) => {
    const targets = repositories.filter((repo) => selectedRepoIds.includes(repo.id)); if (!targets.length || !window.confirm(`确定对选中的 ${targets.length} 个仓库执行「${label}」？`)) return;
    setBatchRunning(true); setRepoError(""); try { await Promise.all(targets.map((repo) => api.repositoryAction(repo.id, endpoint, "POST"))); await refresh(); } catch (actionError) { setRepoError(actionError instanceof Error ? actionError.message : String(actionError)); } finally { setBatchRunning(false); }
  };
  const mergeGraphify = async () => {
    if (!selectedGraphifyIds.length || !window.confirm(`确定合并选中的 ${selectedGraphifyIds.length} 个 graphify 图谱？`)) return;
    setMerging(true); setGraphifyError(""); try { const { merged } = await api.mergeGraphify(selectedGraphifyIds); setMergedResult(merged); await refresh(); } catch (mergeError) { setGraphifyError(mergeError instanceof Error ? mergeError.message : String(mergeError)); } finally { setMerging(false); }
  };
  const submitMcp = async (event: FormEvent) => {
    event.preventDefault(); if ((mcpForm.tool === "graphify" || mcpForm.tool === "codegraph") && !mcpForm.index) return setMcpError("请选择要暴露的索引");
    if (mcpForm.transport === "http" && (!Number.isInteger(Number(mcpForm.port)) || Number(mcpForm.port) < 1 || Number(mcpForm.port) > 65535)) return setMcpError("请提供有效的 HTTP 端口 (1-65535)");
    setMcpSubmitting(true); setMcpError(""); try { await api.createMcpServer({ tool: mcpForm.tool, name: mcpForm.name.trim() || undefined, index: mcpForm.tool === "gitnexus" ? undefined : mcpForm.index, transport: mcpForm.transport, port: mcpForm.transport === "http" ? Number(mcpForm.port) : undefined, host: mcpForm.transport === "http" ? mcpForm.host.trim() || "127.0.0.1" : undefined, authToken: mcpForm.tool !== "gitnexus" && mcpForm.transport === "http" ? mcpForm.authToken.trim() || undefined : undefined }); setMcpForm((current) => ({ ...current, name: "", index: "", port: "", authToken: "" })); await refresh(); } catch (actionError) { setMcpError(actionError instanceof Error ? actionError.message : String(actionError)); } finally { setMcpSubmitting(false); }
  };
  const copy = async (key: string, value: string) => { try { if (!(await copyText(value))) return; setCopiedKey(key); window.setTimeout(() => setCopiedKey((current) => current === key ? undefined : current), 1500); } catch { setMcpError("复制失败，请手动复制配置"); } };

  return (
    <div className={`appFrame ${sidebarCollapsed ? "sidebarCollapsed" : ""}`}>
      <aside className="sidebar" aria-label="主菜单">
        <div className="sidebarBrand"><Braces size={22} /><span>CodeRAG</span></div>
        <nav className="menuList">
          {menuItems.map(({ key, label, Icon }) => (
            <button key={key} className={`menuItem ${page === key ? "active" : ""}`} onClick={() => setPage(key)}>
              <Icon size={19} /><span>{label}</span>
            </button>
          ))}
        </nav>
        <button className="iconButton" type="button" onClick={() => void refresh()} title="刷新"><RefreshCw size={18} /></button>
        <button className="collapseButton" type="button" onClick={() => setSidebarCollapsed((value) => !value)}>
          {sidebarCollapsed ? <ChevronsRight size={18} /> : <ChevronsLeft size={18} />}
          <span>{sidebarCollapsed ? "展开" : "折叠"}</span>
        </button>
      </aside>
      <main className="shell">
        {page === "index" && <IndexPage form={form} jobs={jobs} repositories={repositories} selectedJobId={selectedJob?.id} submitting={submitting} error={error} onFormChange={setForm} onSubmit={submitRepository} onSelectJob={setSelectedJobId} onClearFinished={() => { if (window.confirm("确定清空所有已结束任务？")) void api.clearFinishedJobs().then(refresh); }} />}
        {page === "repos" && <RepositoryPanel repositories={repositories} jobs={jobs} selectedIds={selectedRepoIds} branchFilter={branchFilter} productFilter={productFilter} batchRunning={batchRunning} error={repoError} onBranchFilterChange={setBranchFilter} onProductFilterChange={setProductFilter} onToggle={(id) => setSelectedRepoIds((ids) => ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id])} onToggleAll={() => setSelectedRepoIds((ids) => ids.length ? [] : repositories.map((repo) => repo.id))} onBatchAction={batchAction} onAction={repositoryAction} />}
        {page === "graphify" && <GraphifyPanel indexes={graphifyIndexes} selectedIds={selectedGraphifyIds} merging={merging} error={graphifyError} mergedResult={mergedResult} onToggleAll={() => setSelectedGraphifyIds((ids) => ids.length === graphifyIndexes.length ? [] : graphifyIndexes.map((index) => index.repositoryId))} onToggle={(id) => setSelectedGraphifyIds((ids) => ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id])} onMerge={() => void mergeGraphify()} onClearSelection={() => setSelectedGraphifyIds([])} />}
        {page === "mcp" && <McpPage form={mcpForm} servers={mcpServers} graphifyIndexes={graphifyMcpIndexes} codegraphProjects={codegraphMcpProjects} submitting={mcpSubmitting} error={mcpError} copiedKey={copiedKey} onFormChange={setMcpForm} onSubmit={submitMcp} onCopy={(key, value) => void copy(key, value)} onAction={(id, action) => void api.mcpAction(id, action).then(refresh).catch((actionError) => setMcpError(actionError instanceof Error ? actionError.message : String(actionError)))} onRemove={(id) => { if (window.confirm("确定删除该 MCP 服务？运行中的进程将被一并停止。")) void api.removeMcpServer(id).then(refresh).catch((actionError) => setMcpError(actionError instanceof Error ? actionError.message : String(actionError))); }} />}
        {page === "logs" && <LogsPanel jobs={jobs} repositories={repositories} selectedJob={selectedJob} onSelectJob={setSelectedJobId} onClearLogs={() => selectedJob && void api.clearJobLogs(selectedJob.id).then(refresh)} />}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
