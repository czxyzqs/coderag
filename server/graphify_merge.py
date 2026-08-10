#!/usr/bin/env python3
"""Merge per-repository graphify indexes into one namespaced global graph.

Each repo's out_dir must contain extraction.json (node/edge IDs already
prefixed by the repo key, written by graphify_index.py). If it is missing,
the repo is re-extracted from its localPath and namespaced on the fly.

Usage: graphify_merge.py <global_out_dir> <repo_path> <out_dir> [<repo_path> <out_dir> ...]
Writes graph.json / graph.html / GRAPH_REPORT.md / index.json into global_out_dir.
Exit codes: 0 = ok, 1 = no extractable repo / empty graph, 2 = usage error
"""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path


def absolutize_sources(extraction: dict, repo_path: Path) -> dict:
    """Rewrite repo-relative ``source_file`` entries to absolute paths.

    The merged graph is served to MCP clients that expect clickable
    filesystem locations. ``extraction.json`` stays repo-relative so it
    remains portable; the resolution to the current clone location happens
    here at merge time. Idempotent for already-absolute entries.
    """
    root = str(repo_path).rstrip("/") + "/"
    for node in extraction.get("nodes", []):
        sf = node.get("source_file")
        if sf and not sf.startswith("/"):
            node["source_file"] = root + sf
    for edge in extraction.get("edges", []):
        sf = edge.get("source_file")
        if sf and not sf.startswith("/"):
            edge["source_file"] = root + sf
    return extraction


def namespaced_extraction(repo_key: str, extraction: dict) -> dict:
    return {
        "nodes": [{**node, "id": f"{repo_key}__{node['id']}"} for node in extraction.get("nodes", [])],
        "edges": [
            {
                **edge,
                "source": f"{repo_key}__{edge['source']}",
                "target": f"{repo_key}__{edge['target']}",
            }
            for edge in extraction.get("edges", [])
        ],
        "hyperedges": extraction.get("hyperedges", []),
        "input_tokens": extraction.get("input_tokens", 0),
        "output_tokens": extraction.get("output_tokens", 0),
    }


def load_extraction(repo_path: Path, out_dir: Path) -> tuple[dict | None, int, int]:
    repo_key = out_dir.name
    cache_path = out_dir / "extraction.json"
    if cache_path.exists():
        print(f"Loading cached extraction for {repo_key}")
        extraction = json.loads(cache_path.read_text(encoding="utf-8"))
        index_path = out_dir / "index.json"
        files = words = 0
        if index_path.exists():
            try:
                meta = json.loads(index_path.read_text(encoding="utf-8"))
                files = meta.get("files", 0)
                words = meta.get("words", 0)
            except Exception:
                pass
        return extraction, files, words

    print(f"No cached extraction for {repo_key}, re-extracting")
    from graphify.detect import detect
    from graphify.extract import extract

    detection = detect(repo_path)
    code_files = [Path(p) for p in detection.get("files", {}).get("code", [])]
    if not code_files:
        print(f"No code files for {repo_key}; skipping", file=sys.stderr)
        return None, 0, 0
    extraction = extract(code_files)
    return namespaced_extraction(repo_key, extraction), detection["total_files"], detection["total_words"]


def main() -> int:
    args = sys.argv[1:]
    if len(args) < 2 or (len(args) - 1) % 2 != 0:
        print("usage: graphify_merge.py <global_out_dir> <repo_path> <out_dir> [<repo_path> <out_dir> ...]", file=sys.stderr)
        return 2

    global_out = Path(args[0])
    pairs = list(zip(args[1::2], args[2::2]))

    extractions: list[dict] = []
    total_files = 0
    total_words = 0
    for repo_path, out_dir in pairs:
        extraction, files, words = load_extraction(Path(repo_path), Path(out_dir))
        if extraction is None:
            continue
        absolutize_sources(extraction, Path(repo_path))
        extractions.append(extraction)
        total_files += files
        total_words += words

    if not extractions:
        print("No extractable repositories; nothing to merge", file=sys.stderr)
        return 1

    from graphify.build import build
    from graphify.cluster import cluster, score_all
    from graphify.export import to_json, to_html
    from graphify.report import generate

    print(f"Merging {len(extractions)} extraction(s)")
    G = build(extractions)
    if G.number_of_nodes() == 0:
        print("Empty merged graph", file=sys.stderr)
        return 1

    communities = cluster(G)
    cohesion = score_all(G, communities)
    print(f"Merged graph: {G.number_of_nodes()} nodes, {G.number_of_edges()} edges, {len(communities)} communities")

    community_labels = {cid: f"Community {cid}" for cid in communities}
    god_nodes = sorted(G.degree(), key=lambda item: item[1], reverse=True)[:10]
    god_node_list = [{"label": node, "degree": degree} for node, degree in god_nodes]
    token_cost = {
        "input": sum(ex.get("input_tokens", 0) for ex in extractions),
        "output": sum(ex.get("output_tokens", 0) for ex in extractions),
    }
    detection_result = {"total_files": total_files, "total_words": total_words, "warning": None}
    root_label = " + ".join(Path(p).name for p, _ in pairs)

    global_out.mkdir(parents=True, exist_ok=True)
    to_json(G, communities, str(global_out / "graph.json"))
    print(f"Wrote {global_out / 'graph.json'}")
    if G.number_of_nodes() <= 5000:
        to_html(G, communities, str(global_out / "graph.html"), community_labels=community_labels)
        print(f"Wrote {global_out / 'graph.html'}")
    report = generate(G, communities, cohesion, community_labels, god_node_list, [], detection_result, token_cost, root_label)
    (global_out / "GRAPH_REPORT.md").write_text(report, encoding="utf-8")
    print(f"Wrote {global_out / 'GRAPH_REPORT.md'}")
    (global_out / "index.json").write_text(
        json.dumps(
            {
                "nodes": G.number_of_nodes(),
                "edges": G.number_of_edges(),
                "communities": len(communities),
                "files": total_files,
                "words": total_words,
                "repositories": [Path(p).name for p, _ in pairs],
                "createdAt": datetime.now(timezone.utc).isoformat(),
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"Wrote {global_out / 'index.json'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
