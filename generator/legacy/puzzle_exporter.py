import json
from pathlib import Path

import networkx as nx

from generator.core.graph import (
    generate_beginner_puzzle,
    generate_beginner_positions,
    generate_polygon_puzzle,
)
from generator.core.layout_validator import validate_layout

# このファイルと同じ場所を基準にする
BASE_DIR = Path(__file__).resolve().parent

# JSONの保存先
OUTPUT_DIR = BASE_DIR / "puzzles" / "classic"

# 最初は4問だけ作成
# seedを固定すると同じ生成条件を再現できる
STAGES = [
    {
        "id": "classic_beginner_001",
        "difficulty": "BEGINNER",
        "shape": "triangle",
    },
    {
        "id": "classic_normal_001",
        "difficulty": "NORMAL",
        "seed": 42,
    },
    {
        "id": "classic_hard_001",
        "difficulty": "HARD",
        "seed": 42,
    },
    {
        "id": "classic_expert_001",
        "difficulty": "EXPERT",
        "seed": 42,
    },
]


def create_puzzle(stage):
    """既存の生成器から問題を1問作成する"""

    difficulty = stage["difficulty"]

    if difficulty == "BEGINNER":
        graph = generate_beginner_puzzle(shape=stage["shape"])
        positions = generate_beginner_positions(graph)

    else:
        graph, positions = generate_polygon_puzzle(
            level=difficulty,
            seed=stage["seed"],
        )

    return graph, positions


def validate_graph(graph, positions):
    """保存前に問題の正しさを確認する"""

    if graph.number_of_nodes() < 3:
        raise ValueError("点が3個未満です")

    if not nx.is_connected(graph):
        raise ValueError("グラフが連結していません")

    if not nx.has_eulerian_path(graph):
        raise ValueError("一筆書きできません")

    if set(graph.nodes()) != set(positions.keys()):
        raise ValueError("点IDと座標の対応が不正です")

    # 既存の描画品質検査
    issues = validate_layout(graph, positions)

    if issues:
        raise ValueError("描画品質の警告:\n" + "\n".join(issues[:5]))


def graph_to_json(stage, graph, positions):
    """NetworkXのグラフをJSON用の辞書に変換する"""

    nodes = []

    for node_id in sorted(graph.nodes()):
        x, y = positions[node_id]

        nodes.append(
            {
                "id": int(node_id),
                "x": round(float(x), 6),
                "y": round(float(y), 6),
            }
        )

    # 無向グラフなので、線の両端を昇順に統一
    edges = []

    for u, v in graph.edges():
        start, end = sorted((int(u), int(v)))

        edges.append(
            {
                "from": start,
                "to": end,
            }
        )

    edges.sort(
        key=lambda edge: (
            edge["from"],
            edge["to"],
        )
    )

    return {
        "schemaVersion": 1,
        "id": stage["id"],
        "mode": "CLASSIC",
        "difficulty": stage["difficulty"],
        "nodes": nodes,
        "edges": edges,
    }


def verify_saved_json(file_path):
    """保存したJSONを読み直して検証する"""

    with file_path.open(
        "r",
        encoding="utf-8",
    ) as file:
        data = json.load(file)

    graph = nx.Graph()

    positions = {}

    for node in data["nodes"]:
        node_id = node["id"]

        if node_id in positions:
            raise ValueError("点IDが重複しています")

        graph.add_node(node_id)

        positions[node_id] = (
            node["x"],
            node["y"],
        )

    for edge in data["edges"]:
        u = edge["from"]
        v = edge["to"]

        if u not in positions or v not in positions:
            raise ValueError("存在しない点への線があります")

        if u == v:
            raise ValueError("自己ループがあります")

        if graph.has_edge(u, v):
            raise ValueError("線が重複しています")

        graph.add_edge(u, v)

    validate_graph(graph, positions)

    return data, graph


def export_puzzle(stage):
    """問題を1問生成してJSON保存する"""

    puzzle_id = stage["id"]

    graph, positions = create_puzzle(stage)

    validate_graph(graph, positions)

    data = graph_to_json(
        stage,
        graph,
        positions,
    )

    OUTPUT_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    file_path = OUTPUT_DIR / f"{puzzle_id}.json"

    # 既存ファイルは上書きしない
    # xモードは、ファイルが存在するとエラーになる
    with file_path.open(
        "x",
        encoding="utf-8",
    ) as file:
        json.dump(
            data,
            file,
            ensure_ascii=False,
            indent=2,
        )
        file.write("\n")

    # 保存後の検証
    try:
        saved_data, saved_graph = verify_saved_json(file_path)

        if saved_data != data:
            raise ValueError("保存前後でJSONの内容が異なります")

        if saved_graph.number_of_edges() != graph.number_of_edges():
            raise ValueError("保存前後で線の数が異なります")

    except Exception:
        # 今回作成した不正なファイルだけ削除
        file_path.unlink()
        raise

    return file_path, graph


def main():
    print("===== CLASSIC JSON EXPORT =====")

    success_count = 0

    for stage in STAGES:
        print(f"\n[{stage['difficulty']}] " f"{stage['id']}")

        try:
            file_path, graph = export_puzzle(stage)

            print("保存成功")
            print(f"ファイル: {file_path}")
            print(f"点: {graph.number_of_nodes()}")
            print(f"線: {graph.number_of_edges()}")
            print("一筆書き可能: True")
            print("保存後の検証: OK")

            success_count += 1

        except FileExistsError:
            print("スキップ: 同じIDのJSONが" "既に存在します")

        except Exception as error:
            print(f"生成失敗: " f"{type(error).__name__}: {error}")

    print("\n===== EXPORT RESULT =====")
    print(f"新規保存: {success_count}/{len(STAGES)}問")


if __name__ == "__main__":
    main()
