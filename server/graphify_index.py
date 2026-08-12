#!/usr/bin/env python3
"""Build a graphify index for a code repository.

Runs the installed graphify pipeline (AST-only, no LLM):
detect -> extract -> build -> cluster -> score -> export graph.json/graph.html
and writes GRAPH_REPORT.md. Progress lines are printed to stdout so the
server can surface them in job logs.

Usage: graphify_index.py <repo_path> <output_dir>
Exit codes: 0 = ok, 1 = no indexable code, 2 = usage error
"""
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path


def namespaced_extraction(repo_key: str, extraction: dict) -> dict:
    """Prefix every node/edge ID with the repo key so cross-repo merges
    never collide same-named symbols from different repositories."""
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


def main() -> int:
    if len(sys.argv) != 3:
        print("usage: graphify_index.py <repo_path> <output_dir>", file=sys.stderr)
        return 2

    repo_path = Path(sys.argv[1])
    out_dir = Path(sys.argv[2])

    from graphify.detect import detect
    from graphify.extract import extract
    from graphify.build import build_from_json
    from graphify.cluster import cluster, score_all
    from graphify.export import to_json, to_html
    from graphify.report import generate
    from graphify.analyze import god_nodes

    detection = detect(repo_path)
    print(f"Detected {detection['total_files']} files (~{detection['total_words']:,} words)")

    code_files = [Path(p) for p in detection.get("files", {}).get("code", [])]
    if not code_files:
        print("No code files found; nothing to index", file=sys.stderr)
        return 1

    raw_max_workers = os.environ.get("GRAPHIFY_MAX_WORKERS", "1")
    try:
        max_workers = int(raw_max_workers)
        if max_workers < 1:
            raise ValueError
    except ValueError:
        max_workers = 1
        print(
            f"Invalid GRAPHIFY_MAX_WORKERS={raw_max_workers!r}; using 1",
            file=sys.stderr,
        )

    print(f"Extracting AST from {len(code_files)} code files ({max_workers} worker(s))")
    extraction = extract(code_files, max_workers=max_workers)
    nodes = extraction.get("nodes", [])
    edges = extraction.get("edges", [])
    print(f"AST: {len(nodes)} nodes, {len(edges)} edges")

    G = build_from_json(extraction)
    if G.number_of_nodes() == 0:
        print("Empty graph; nothing to index", file=sys.stderr)
        return 1

    communities = cluster(G)
    cohesion = score_all(G, communities)
    print(f"Graph: {G.number_of_nodes()} nodes, {G.number_of_edges()} edges, {len(communities)} communities")

    community_labels = {cid: f"Community {cid}" for cid in communities}

    god_node_list = god_nodes(G)

    token_cost = {
        "input": extraction.get("input_tokens", 0),
        "output": extraction.get("output_tokens", 0),
    }

    out_dir.mkdir(parents=True, exist_ok=True)
    repo_key = out_dir.name
    (out_dir / "extraction.json").write_text(
        json.dumps(namespaced_extraction(repo_key, extraction), ensure_ascii=False),
        encoding="utf-8",
    )
    print(f"Wrote {out_dir / 'extraction.json'}")
    (out_dir / "index.json").write_text(
        json.dumps(
            {
                "repositoryId": repo_key,
                "nodes": G.number_of_nodes(),
                "edges": G.number_of_edges(),
                "communities": len(communities),
                "files": detection["total_files"],
                "codeFiles": len(code_files),
                "words": detection["total_words"],
                "createdAt": datetime.now(timezone.utc).isoformat(),
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"Wrote {out_dir / 'index.json'}")
    to_json(G, communities, str(out_dir / "graph.json"))
    print(f"Wrote {out_dir / 'graph.json'}")

    if G.number_of_nodes() <= 5000:
        to_html(G, communities, str(out_dir / "graph.html"), community_labels=community_labels)
        print(f"Wrote {out_dir / 'graph.html'}")

    report = generate(
        G,
        communities,
        cohesion,
        community_labels,
        god_node_list,
        [],
        detection,
        token_cost,
        str(repo_path),
    )
    (out_dir / "GRAPH_REPORT.md").write_text(report, encoding="utf-8")
    print(f"Wrote {out_dir / 'GRAPH_REPORT.md'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
