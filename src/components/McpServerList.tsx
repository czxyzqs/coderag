import { PlugZap } from "lucide-react";
import type { McpServer } from "../types";

interface McpServerListProps {
  servers: McpServer[];
  copiedKey?: string;
  onCopy: (key: string, value: string) => void;
  onAction: (id: string, action: "/start" | "/stop") => void;
  onRemove: (id: string) => void;
}

export function McpServerList({ servers, copiedKey, onCopy, onAction, onRemove }: McpServerListProps) {
  return (
    <section className="panel">
      <div className="panelHeader"><div><h2>已配置服务</h2><span>{servers.length} 个 MCP 服务 · 复制连接配置即可接入客户端</span></div><PlugZap size={20} /></div>
      <div className="mcpServerList">
        {servers.length === 0 && <div className="empty">还没有 MCP 服务，先在左侧表单启动一个</div>}
        {servers.map((server) => (
          <div className="mcpServer" key={server.id}>
            <div className="mcpServerHead"><div><strong>{server.name}</strong><span className={`badge ${server.running ? "succeeded" : ""}`}>{server.tool === "codegraph" && server.transport === "stdio" ? "客户端启动" : server.running ? "运行中" : "已停止"}</span><span className="branchTag">{server.tool === "gitnexus" ? "GitNexus" : server.tool === "graphify" ? "Graphify" : "CodeGraph"}</span><span className="branchTag">{server.transport.toUpperCase()}</span></div><div className="panelActions">{(server.tool !== "codegraph" || server.transport === "http") && (server.running ? <button className="actionBtn" onClick={() => onAction(server.id, "/stop")}>停止</button> : <button className="actionBtn" onClick={() => onAction(server.id, "/start")}>启动</button>)}<button className="actionBtn danger" onClick={() => onRemove(server.id)}>删除</button></div></div>
            <div className="mcpServerMeta">{server.transport === "http" ? <><span>URL：{server.connect.url}</span>{server.authToken && <span> · Bearer 鉴权已启用</span>}</> : <span>命令：{server.command} {server.args?.join(" ")}</span>}</div>
            <div className="mcpSnippet"><pre>{server.connect.snippet}</pre><button className="actionBtn copySnippet" type="button" onClick={() => onCopy(`mcp:${server.id}`, server.connect.snippet)}>{copiedKey === `mcp:${server.id}` ? "已复制" : "复制配置"}</button></div>
          </div>
        ))}
      </div>
    </section>
  );
}
