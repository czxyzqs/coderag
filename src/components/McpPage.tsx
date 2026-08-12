import type { FormEvent } from "react";
import { PlugZap } from "lucide-react";
import { McpServerList } from "./McpServerList";
import type { CodegraphMcpProject, GraphifyMcpIndex, McpForm, McpServer, McpTool } from "../types";

interface McpPageProps {
  form: McpForm;
  servers: McpServer[];
  graphifyIndexes: GraphifyMcpIndex[];
  codegraphProjects: CodegraphMcpProject[];
  submitting: boolean;
  error: string;
  copiedKey?: string;
  onFormChange: (form: McpForm) => void;
  onSubmit: (event: FormEvent) => void;
  onCopy: (key: string, value: string) => void;
  onAction: (id: string, action: "/start" | "/stop") => void;
  onRemove: (id: string) => void;
}

export function McpPage({ form, servers, graphifyIndexes, codegraphProjects, submitting, error, copiedKey, onFormChange, onSubmit, onCopy, onAction, onRemove }: McpPageProps) {
  const setTool = (tool: McpTool) => onFormChange({ ...form, tool, index: "", authToken: tool === "gitnexus" ? "" : form.authToken });
  const gitnexusHttp = form.tool === "gitnexus" && form.transport === "http";
  return (
    <>
      <section className="topbar"><div><div className="eyebrow"><PlugZap size={16} /> MCP</div><h1>MCP 配置</h1><p>为已完成索引启动 MCP 服务，并复制客户端连接配置。</p></div></section>
      <section className="layout">
        <form className="panel intake" onSubmit={onSubmit}>
          <div className="panelHeader"><div><h2>启动 MCP 服务</h2><span>Graphify 与 CodeGraph 需要先完成对应索引</span></div><PlugZap size={20} /></div>
          <label><span>工具</span><div className="enginePicker">{(["gitnexus", "graphify", "codegraph"] as McpTool[]).map((tool) => <button key={tool} type="button" className={form.tool === tool ? "selected" : ""} onClick={() => setTool(tool)}>{tool === "gitnexus" ? "GitNexus" : tool === "graphify" ? "Graphify" : "CodeGraph"}</button>)}</div></label>
          <label><span>服务名称（可选）</span><input value={form.name} onChange={(event) => onFormChange({ ...form, name: event.target.value })} /></label>
          {form.tool === "graphify" && <label><span>Graphify 图谱索引</span><select className="filterSelect mcpSelect" value={form.index} onChange={(event) => onFormChange({ ...form, index: event.target.value })}><option value="">请选择图谱索引</option>{graphifyIndexes.map((index) => <option key={index.id} value={index.id}>{index.label}</option>)}</select></label>}
          {form.tool === "codegraph" && <label><span>CodeGraph 项目目录</span><select className="filterSelect mcpSelect" value={form.index} onChange={(event) => onFormChange({ ...form, index: event.target.value })}><option value="">请选择包含已完成索引项目的目录</option>{codegraphProjects.map((project) => <option key={project.id} value={project.id}>{project.path}</option>)}</select></label>}
          <label><span>传输方式</span><div className="enginePicker"><button type="button" className={form.transport === "stdio" ? "selected" : ""} onClick={() => onFormChange({ ...form, transport: "stdio" })}>stdio</button><button type="button" className={form.transport === "http" ? "selected" : ""} onClick={() => onFormChange({ ...form, transport: "http" })}>HTTP</button></div></label>
          {form.transport === "http" && <>
            <label><span>端口</span><input type="number" min={1} max={65535} placeholder="8091" value={form.port} onChange={(event) => onFormChange({ ...form, port: event.target.value })} /></label>
            {gitnexusHttp ? <>
              <label><span>监听地址</span><input className="readonlyInput" value="0.0.0.0" readOnly /></label>
              <label><span>客户端访问地址</span><input placeholder="127.0.0.1、服务器 IP 或域名" value={form.host} onChange={(event) => onFormChange({ ...form, host: event.target.value })} /></label>
              <div className="warning">Supergateway 会监听所有网络接口，且不提供入站鉴权。请仅在可信网络中使用，并通过防火墙或网络策略限制端口访问。</div>
            </> : <>
              <label><span>监听地址</span><input placeholder="127.0.0.1" value={form.host} onChange={(event) => onFormChange({ ...form, host: event.target.value })} /></label>
              <label><span>鉴权令牌（绑定非本机地址时必填）</span><input value={form.authToken} onChange={(event) => onFormChange({ ...form, authToken: event.target.value })} /></label>
            </>}
          </>}
          {error && <div className="error">{error}</div>}
          <button className="primary" disabled={submitting}>{submitting ? "启动中..." : "启动服务"}</button>
        </form>
        <McpServerList servers={servers} copiedKey={copiedKey} onCopy={onCopy} onAction={onAction} onRemove={onRemove} />
      </section>
    </>
  );
}
