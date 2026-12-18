import json
from pathlib import Path
import networkx as nx


def export_puzzle(graph, positions, puzzle_id, output_dir):
    """NetworkXのグラフをJSONファイルとして保存する"""

    if not nx.is_connected(graph):
        raise ValueError("グラフが連結していません")

    if not nx.has_eulerian_path(graph):
        raise ValueError("一筆書きできない問題です")

    points = [
        {
            "id": int(node),
            "x": round(float(positions[node][0]), 4),
            "y": round(float(positions[node][1]), 4),
        }
        for node in sorted(graph.nodes())
    ]

    edges = [
        {"id": index, "from": int(u), "to": int(v)}
        for index, (u, v) in enumerate(graph.edges())
    ]

    # 正解経路を線IDの順序として保存
    edge_ids = {frozenset((edge["from"], edge["to"])): edge["id"] for edge in edges}

    solution = [edge_ids[frozenset((u, v))] for u, v in nx.eulerian_path(graph)]

    puzzle = {
        "schemaVersion": 1,
        "puzzleId": puzzle_id,
        "points": points,
        "edges": edges,
        "solution": solution,
    }

    output_path = Path(output_dir)
    output_path.mkdir(parents=True, exist_ok=True)

    file_path = output_path / f"{puzzle_id}.json"

    # 既存問題を誤って上書きしない
    with file_path.open("x", encoding="utf-8") as file:
        json.dump(puzzle, file, ensure_ascii=False, indent=2)

    return file_path
