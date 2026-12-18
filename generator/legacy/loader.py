import json
from pathlib import Path

import networkx as nx
import matplotlib.pyplot as plt


def load_puzzle(file_path):
    """JSONから問題を読み込み、検証する"""

    with Path(file_path).open("r", encoding="utf-8") as file:
        puzzle = json.load(file)

    if puzzle.get("schemaVersion") != 1:
        raise ValueError("未対応のスキーマバージョンです")

    graph = nx.Graph()
    positions = {}

    # 点を復元
    for point in puzzle["points"]:
        node_id = point["id"]

        if node_id in positions:
            raise ValueError("点IDが重複しています")

        positions[node_id] = (point["x"], point["y"])
        graph.add_node(node_id)

    # 線を復元
    edge_map = {}

    for edge in puzzle["edges"]:
        edge_id = edge["id"]
        u = edge["from"]
        v = edge["to"]

        if edge_id in edge_map:
            raise ValueError("線IDが重複しています")

        if u not in positions or v not in positions:
            raise ValueError("存在しない点を参照しています")

        if u == v:
            raise ValueError("自己ループは現在未対応です")

        if graph.has_edge(u, v):
            raise ValueError("同じ点同士の重複線は未対応です")

        graph.add_edge(u, v)
        edge_map[edge_id] = (u, v)

    # 一筆書き可能性を確認
    if not nx.is_connected(graph):
        raise ValueError("グラフが連結していません")

    if not nx.has_eulerian_path(graph):
        raise ValueError("一筆書き不可能な問題です")

    # 保存された正解経路を検証
    solution = puzzle["solution"]

    if len(solution) != len(edge_map):
        raise ValueError("正解経路の線数が一致しません")

    if set(solution) != set(edge_map):
        raise ValueError("正解経路に重複または不足があります")

    # 線が連続してつながっているか確認
    first_u, first_v = edge_map[solution[0]]

    def follows_path(start_node):
        current = start_node

        for edge_id in solution:
            u, v = edge_map[edge_id]

            if current == u:
                current = v
            elif current == v:
                current = u
            else:
                return False

        return True

    if not (follows_path(first_u) or follows_path(first_v)):
        raise ValueError("正解経路が連続していません")

    return puzzle, graph, positions


def display_puzzle(graph, positions):
    """JSONに保存された座標で図形を表示する"""

    plt.figure(figsize=(7, 7))

    nx.draw(
        graph,
        pos=positions,
        with_labels=True,
        node_color="skyblue",
        node_size=800,
        font_size=14,
        width=2,
    )

    plt.axis("equal")
    plt.show()


if __name__ == "__main__":

    project_root = Path(__file__).resolve().parents[2]

    file_path = (
        project_root / "data" / "puzzles" / "classic" / "01_beginner" / "P000002.json"
    )

    puzzle, graph, positions = load_puzzle(file_path)

    print("問題ID:", puzzle["puzzleId"])
    print("点の数:", graph.number_of_nodes())
    print("線の数:", graph.number_of_edges())
    print("正解経路: OK")
    print("一筆書き可能: True")

    display_puzzle(graph, positions)
