#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$project_root"

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

if [ ! -d node_modules ] || [ ! -x .venv/bin/python ]; then
  echo "Local runtime is not initialized. Run: npm run setup:local" >&2
  exit 1
fi

export PORT="${PORT:-${CODERAG_PORT:-8790}}"
export CODERAG_HOST="${CODERAG_HOST:-127.0.0.1}"
export CODERAG_VITE_HOST="${CODERAG_VITE_HOST:-127.0.0.1}"
export CODERAG_DATA_DIR="${CODERAG_DATA_DIR:-$project_root/data}"
export CODERAG_REPOS_DIR="${CODERAG_REPOS_DIR:-$project_root/repos}"
export GITNEXUS_HOME="${GITNEXUS_HOME:-$CODERAG_DATA_DIR/gitnexus}"
export GRAPHIFY_PYTHON="${GRAPHIFY_PYTHON:-$project_root/.venv/bin/python}"

exec npm run dev
