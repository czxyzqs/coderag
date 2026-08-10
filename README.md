# CodeRAG Console

一个用于克隆 Git 仓库、建立代码索引并管理本地 MCP 服务的 Web 控制台。它支持 GitNexus、Graphify 和 CodeGraph 三种索引引擎，前端静态资源由 Fastify 托管。

> 安全边界：本项目面向受信任的单用户本地环境。它会执行 `git clone` 和索引器命令，并可启动 MCP 服务；请勿直接暴露到公网。公网或团队部署必须在应用外配置认证、网络隔离和出站访问限制。

## 功能

- 从 HTTPS、SSH 或 Git URL 克隆指定分支，并在后续任务中执行 fast-forward 更新
- 为仓库建立 GitNexus、Graphify 或 CodeGraph 索引
- 合并多个 Graphify 图谱
- 启动和管理 GitNexus、Graphify、CodeGraph 的本地 MCP 服务
- 记录任务状态和日志；代码与索引通过 Docker 卷持久化

## 快速开始（推荐）

前提：Docker Engine 与 Docker Compose v2。

```bash
git clone <your-fork-or-repository-url> coderag-console
cd coderag-console
cp .env.example .env
docker compose up --build
```

打开 `http://localhost:8790`，在页面中提交仓库 URL、分支和要使用的索引引擎。首次构建会下载 Node、Python 和索引器依赖。

停止服务：

```bash
docker compose down
```

停止并删除所有本地索引数据：

```bash
docker compose down --volumes
```

## 配置

复制 `.env.example` 为 `.env`；该文件不会被 Git 提交。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `CODERAG_HOST` | `127.0.0.1` | 宿主机绑定地址；默认只允许本机访问。 |
| `CODERAG_PORT` | `8790` | 发布到宿主机的端口。 |
| `CODERAG_CORS_ORIGIN` | 空 | 允许跨域调用 API 的可信 Origin，多个值用逗号分隔。为空时仅允许同源访问。 |

容器中的数据位置固定为：

- `/data/coderag/data`：任务状态、MCP 配置、Graphify 结果
- `/data/coderag/repos`：克隆的仓库；CodeGraph 索引保存在各仓库的 `.codegraph/`

Compose 默认使用具名卷 `coderag-data` 和 `coderag-repos`，因此不依赖你的用户名或宿主机目录。可通过 `docker volume ls` 查看和备份它们。

## 私有仓库

请在部署环境中配置仅具有所需只读权限的 Git 凭据。建议使用部署密钥、短期 Token 或凭据管理器；不要将 Token、SSH 私钥、`known_hosts`、私有 URL 或克隆结果提交到本仓库。若在容器中使用 SSH，需要自行以只读方式挂载受限的 SSH 配置，并评估其访问范围。

## 本地开发

要求 Node.js 22、GitNexus、CodeGraph、Supergateway；Graphify 还要求 Python 解释器中安装 `graphifyy`。Docker 镜像已包含这些运行时依赖。

```bash
npm ci
npm run dev
```

前端为 `http://localhost:5173`，API 为 `http://localhost:8790`。开发代理使用同源 `/api` 路径，不需要设置 CORS。

验证：

```bash
npm run typecheck
npm run build
docker compose up --build
curl http://localhost:8790/api/health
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

迁移 Docker 数据前，先停止容器，然后分别导出 `coderag-data` 与 `coderag-repos` 卷。恢复时应将两者恢复到同名卷中，再启动服务。状态文件保存了仓库容器内路径；不要手工将旧版 `/data/coderag/repository/...` 状态文件与新版 `/data/coderag/repos/...` 卷混用。

仅迁移应用本身时，克隆源码、复制 `.env`（不含敏感值）并在新机器执行 `docker compose up --build` 即可；无需迁移 `node_modules`、`dist`、日志或任何索引目录。

## 贡献与安全

- 贡献指南见 [CONTRIBUTING.md](CONTRIBUTING.md)。
- 社区规范见 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。
- 安全模型和漏洞报告方式见 [SECURITY.md](SECURITY.md)。
- 本项目使用 [MIT License](LICENSE)。
