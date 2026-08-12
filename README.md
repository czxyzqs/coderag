# CodeRAG Console

一个用于克隆 Git 仓库、建立代码索引并管理本地 MCP 服务的 Web 控制台。它支持 GitNexus、Graphify 和 CodeGraph 三种索引引擎，前端静态资源由 Fastify 托管。

> 安全边界：本项目面向受信任的单用户本地环境。它会执行 `git clone` 和索引器命令，并可启动 MCP 服务；请勿直接暴露到公网。公网或团队部署必须在应用外配置认证、网络隔离和出站访问限制。

## 功能

- 从 HTTPS、SSH 或 Git URL 克隆指定分支，并在后续任务中执行 fast-forward 更新
- 为仓库建立 GitNexus、Graphify 或 CodeGraph 索引
- 合并多个 Graphify 图谱
- 启动和管理 GitNexus、Graphify、CodeGraph 的本地 MCP 服务
- 记录任务状态和日志；代码与索引保存在项目本地目录中

## 快速开始

前提：Node.js 22+、Python 3.10+、Git。初始化脚本会在项目中安装 Node 依赖、索引器 CLI，并创建 Python 虚拟环境安装 Graphify。

```bash
git clone <your-fork-or-repository-url> coderag-console
cd coderag-console
cp .env.example .env
npm run setup:local
npm run start:local
```

打开 `http://127.0.0.1:8790`，在页面中提交仓库 URL、分支和要使用的索引引擎。首次初始化会下载 Node、Python 和索引器依赖。

开发模式（前端热更新）：

```bash
npm run dev:local
```

开发前端地址为 `http://127.0.0.1:5173`，API 为 `http://127.0.0.1:8790`。

删除本地运行数据：

```bash
rm -rf data repos
```

## 本机运行时安装

执行 `npm run setup:local` 后，所有运行时依赖均安装在项目目录，无需全局安装索引器：

- `node_modules/`：Node.js 依赖，以及 GitNexus `1.6.6`、CodeGraph `1.5.0`、Supergateway `3.4.3` CLI。
- `.venv/`：项目专用 Python 虚拟环境，其中安装包含 HTTP MCP 依赖的 Graphify `graphifyy[mcp]==0.9.37`。
- `data/`、`repos/`：运行时生成的数据和克隆仓库，已被 Git 忽略；GitNexus 全局注册表默认保存在 `data/gitnexus/registry.json`。

Graphify 索引默认使用单进程 AST 提取，以兼容限制 POSIX 信号量的本地或受限运行环境；大型仓库的 Graphify 索引速度可能因此较慢。可设置 `GRAPHIFY_MAX_WORKERS` 为大于 `1` 的值以在允许多进程的环境恢复并行。

初始化或更新依赖：

```bash
npm run setup:local
```

可用以下命令确认索引器来自当前项目：

```bash
./node_modules/.bin/gitnexus --version
./node_modules/.bin/codegraph --version
./node_modules/.bin/supergateway --version
.venv/bin/python -c "import graphify; print(graphify.__file__)"
```

## 配置

复制 `.env.example` 为 `.env`；该文件不会被 Git 提交。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `CODERAG_HOST` | `127.0.0.1` | 宿主机绑定地址；默认只允许本机访问。 |
| `CODERAG_PORT` | `8790` | HTTP 服务端口。 |
| `CODERAG_CORS_ORIGIN` | 空 | 允许跨域调用 API 的可信 Origin，多个值用逗号分隔。为空时仅允许同源访问。 |
| `CODERAG_DATA_DIR` | `./data` | 任务状态、MCP 配置和 Graphify 结果目录。 |
| `CODERAG_REPOS_DIR` | `./repos` | 克隆仓库目录；CodeGraph 索引保存在各仓库的 `.codegraph/`。 |
| `GITNEXUS_HOME` | `$CODERAG_DATA_DIR/gitnexus` | GitNexus 全局数据目录，包含 `registry.json`；可覆盖默认项目内目录。 |
| `GRAPHIFY_MAX_WORKERS` | `1` | Graphify AST 提取并发进程数；受限环境保持默认值，允许多进程时可设为如 `4`。 |
| `GRAPHIFY_PYTHON` | `./.venv/bin/python` | 安装 `graphifyy` 的 Python 解释器路径。 |

启动脚本会读取项目根目录的 `.env`，并在变量为空时使用默认目录：

- `data/`：任务状态、MCP 配置、Graphify 结果，以及 `gitnexus/registry.json` 等 GitNexus 全局数据
- `repos/`：克隆的仓库；CodeGraph 索引保存在各仓库的 `.codegraph/`

## MCP HTTP 连接

在控制台的“`MCP 配置`”页面为已建立 GitNexus 索引的仓库创建 HTTP 服务后，控制台会通过 Supergateway 将 GitNexus 的 `stdio` MCP 服务转换为 Streamable HTTP 服务。GitNexus 的 `mcp` 子命令本身只支持 `stdio`，因此不能直接向它传递 HTTP 端口或主机参数。

Supergateway `3.4.3` 不提供监听地址或入站鉴权配置：GitNexus HTTP MCP 实际会监听 `0.0.0.0`，而页面中的“客户端访问地址”只决定生成的连接 URL。可填写 `127.0.0.1`、部署机器的 IP 或域名；不要填写 `0.0.0.0`，它不能作为客户端目标地址。

例如，在本机 `127.0.0.1:7777` 启动名为 `qj-master` 的服务后，客户端可使用以下配置：

```json
{
  "mcpServers": {
    "qj-master": {
      "type": "http",
      "url": "http://127.0.0.1:7777/mcp"
    }
  }
}
```

局域网客户端将 URL 中的回环地址替换为部署机器 IP，例如：

```json
{
  "mcpServers": {
    "qj-master": {
      "type": "http",
      "url": "http://192.168.1.100:7777/mcp"
    }
  }
}
```

`/mcp` 是 Streamable HTTP MCP 端点，需要客户端通过 JSON-RPC `POST` 请求完成 `initialize` 握手；直接以浏览器或 `curl` 发起 `GET /mcp` 返回 `400` 是正常行为，不代表服务不可用。

Graphify 的 HTTP MCP 由 `graphify.serve` 原生提供，依赖 `graphifyy[mcp]` extra 中的 `mcp`、`starlette` 和 `uvicorn`。`npm run setup:local` 会安装这些依赖；如果在更新前已创建虚拟环境，请重新运行该命令后再启动 Graphify MCP 服务。

> 安全提示：GitNexus 的 Supergateway HTTP 网关没有入站鉴权，端口会暴露在所有网络接口。请勿直接暴露到不可信网络；仅在可信内网使用，并通过系统防火墙、网络策略、VPN 或认证反向代理限制访问。若不需要跨机器连接，请改用 `stdio`。

## 私有仓库

请在本机配置仅具有所需只读权限的 Git 凭据。建议使用部署密钥、短期 Token 或凭据管理器；不要将 Token、SSH 私钥、`known_hosts`、私有 URL 或克隆结果提交到本仓库。

## 本地开发

```bash
npm run setup:local
npm run dev:local
```

开发代理使用同源 `/api` 路径，不需要设置 CORS。

验证：

```bash
npm run typecheck
npm run build
npm run start:local
curl http://127.0.0.1:8790/api/health
```

## API

- `GET /api/health`：健康检查
- `GET /api/repositories`：仓库列表
- `POST /api/repositories`：创建 clone + index 任务
- `GET /api/jobs`、`GET /api/jobs/:id`：任务列表和详情

创建任务示例：

```json
{
  "url": "https://github.com/example/project.git",
  "branch": "main",
  "engines": ["gitnexus", "graphify"]
}
```

## 迁移与备份

停止服务后备份 `data/` 和 `repos/` 即可。恢复时将二者复制回项目根目录，再运行 `npm run start:local`。不要提交其中的私有仓库、凭据或索引数据。

## 贡献与安全

- 贡献指南见 [CONTRIBUTING.md](CONTRIBUTING.md)。
- 社区规范见 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。
- 安全模型和漏洞报告方式见 [SECURITY.md](SECURITY.md)。
- 本项目使用 [MIT License](LICENSE)。
