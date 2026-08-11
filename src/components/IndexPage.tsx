import type { FormEvent } from "react";
import { Boxes, Play } from "lucide-react";
import { JobsPanel } from "./JobsPanel";
import type { Engine, JobRecord, Product, RepositoryForm, RepositoryRecord } from "../types";

interface IndexPageProps {
  form: RepositoryForm;
  jobs: JobRecord[];
  repositories: RepositoryRecord[];
  selectedJobId?: string;
  submitting: boolean;
  error: string;
  onFormChange: (form: RepositoryForm) => void;
  onSubmit: (event: FormEvent) => void;
  onSelectJob: (id: string) => void;
  onClearFinished: () => void;
}

const products: Array<{ value: Product; label: string }> = [{ value: "qj", label: "旗舰版" }, { value: "gj", label: "国际版" }];
const engines: Array<{ value: Engine; label: string }> = [{ value: "gitnexus", label: "GitNexus" }, { value: "graphify", label: "Graphify" }, { value: "codegraph", label: "CodeGraph" }];

export function IndexPage({ form, jobs, repositories, selectedJobId, submitting, error, onFormChange, onSubmit, onSelectJob, onClearFinished }: IndexPageProps) {
  const toggleEngine = (engine: Engine) => {
    const selected = form.engines.includes(engine);
    if (selected && form.engines.length === 1) return;
    onFormChange({ ...form, engines: selected ? form.engines.filter((item) => item !== engine) : [...form.engines, engine] });
  };

  return (
    <>
      <section className="topbar"><div><div className="eyebrow"><Boxes size={16} /> CodeRAG Console</div><h1>极狐仓库接入与代码知识图谱索引</h1><p>提交 Git 仓库地址，克隆到指定本地目录后建立可查询的代码索引。</p></div></section>
      <section className="layout">
        <form className="panel intake" onSubmit={onSubmit}>
          <div className="panelHeader"><div><h2>接入仓库</h2><span>代码将克隆到下方配置的本地仓库目录</span></div><Play size={20} /></div>
          <label><span>极狐仓库地址</span><textarea required rows={4} placeholder={"https://jihulab.com/group/project.git\n每行填写一个仓库地址，可同时提交多个"} value={form.url} onChange={(event) => onFormChange({ ...form, url: event.target.value })} /></label>
          <label><span>本地仓库目录</span><input placeholder="/path/to/repository" value={form.repositoryPath} onChange={(event) => onFormChange({ ...form, repositoryPath: event.target.value })} /></label>
          <label><span>分支</span><input placeholder="master" value={form.branch} onChange={(event) => onFormChange({ ...form, branch: event.target.value })} /></label>
          <label><span>产品</span><div className="enginePicker">{products.map((product) => <button key={product.value} type="button" className={form.product === product.value ? "selected" : ""} onClick={() => onFormChange({ ...form, product: product.value })}>{product.label}</button>)}</div></label>
          <label><span>索引引擎</span><div className="enginePicker">{engines.map((engine) => <button key={engine.value} type="button" className={form.engines.includes(engine.value) ? "selected" : ""} onClick={() => toggleEngine(engine.value)}>{engine.label}</button>)}</div></label>
          {error && <div className="error">{error}</div>}
          <button className="primary" disabled={submitting}>{submitting ? "提交中..." : "下载并索引"}</button>
        </form>
        <JobsPanel jobs={jobs} repositories={repositories} selectedJobId={selectedJobId} onSelectJob={onSelectJob} onClearFinished={onClearFinished} />
      </section>
    </>
  );
}
