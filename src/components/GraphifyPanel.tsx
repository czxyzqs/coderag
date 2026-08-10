import { Merge, Network } from "lucide-react";
import type { GraphifyIndex, GraphifyMerged } from "../types";

interface GraphifyPanelProps {
  indexes: GraphifyIndex[];
  selectedIds: string[];
  merging: boolean;
  error: string;
  mergedResult?: GraphifyMerged;
  onToggleAll: () => void;
  onToggle: (repositoryId: string) => void;
  onMerge: () => void;
  onClearSelection: () => void;
}

export function GraphifyPanel({ indexes, selectedIds, merging, error, mergedResult, onToggleAll, onToggle, onMerge, onClearSelection }: GraphifyPanelProps) {
  const allSelected = indexes.length > 0 && indexes.every((index) => selectedIds.includes(index.repositoryId));

  return (
    <div className="panel repositoryPanel">
      <div className="panelHeader">
        <div>
          <h2>Graphify 全局图谱合并</h2>
          <span>勾选多个已完成的图谱，生成一个跨仓库的全局知识图谱</span>
        </div>
        <div className="panelActions"><Network size={20} /></div>
      </div>
      {selectedIds.length > 0 && (
        <div className="batchBar">
          <span className="batchCount">已选 {selectedIds.length} 项</span>
          <button className="actionBtn" type="button" disabled={merging} onClick={onMerge}>{merging ? "合并中..." : "合并选中图谱"}</button>
          <button className="actionBtn" type="button" disabled={merging} onClick={onClearSelection}>取消选择</button>
        </div>
      )}
      {error && <div className="error">{error}</div>}
      {mergedResult && (
        <div className="mergeResult">
          <strong>合并完成</strong>
          <span>
            全局图谱：{mergedResult.nodes ?? "-"} 节点 · {mergedResult.edges ?? "-"} 边 · {mergedResult.communities ?? "-"} 社区（{mergedResult.files ?? "-"} 文件 / {(mergedResult.words ?? 0).toLocaleString()} 词）
            {mergedResult.repositories && mergedResult.repositories.length > 0 && <> · 来自 {mergedResult.repositories.join(" + ")}</>}
          </span>
          <a className="actionBtn viewGraph" href="/graphify/_global/graph.html" target="_blank" rel="noreferrer">查看全局图谱</a>
        </div>
      )}
      <div className="repoTableWrap">
        <table className="repoTable">
          <thead><tr><th><input className="repoCheck" type="checkbox" checked={allSelected} onChange={onToggleAll} aria-label="全选" /></th><th>仓库</th><th>节点</th><th>边</th><th>社区</th><th>代码文件</th><th>索引时间</th></tr></thead>
          <tbody>
            {indexes.map((item) => (
              <tr key={item.repositoryId}>
                <td><input className="repoCheck" type="checkbox" checked={selectedIds.includes(item.repositoryId)} onChange={() => onToggle(item.repositoryId)} aria-label={`选择 ${item.repositoryName}`} /></td>
                <td className="repoName"><strong>{item.repositoryName}</strong><span className="branchTag">{item.repositoryId}</span></td>
                <td>{item.nodes ?? "-"}</td><td>{item.edges ?? "-"}</td><td>{item.communities ?? "-"}</td><td>{item.codeFiles ?? item.files ?? "-"}</td><td>{item.createdAt ? new Date(item.createdAt).toLocaleString() : "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {indexes.length === 0 && <div className="empty">暂无 graphify 图谱，请先在「代码索引」中用 Graphify 索引仓库</div>}
    </div>
  );
}
