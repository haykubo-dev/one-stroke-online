import matplotlib.pyplot as plt
import networkx as nx

from generator.core.graph import generate_polygon_puzzle
from generator.core.layout_validator import validate_layout
from generator.legacy.difficulty import evaluate_difficulty


def main():
    levels = ["NORMAL", "HARD", "EXPERT"]

    for level in levels:
        print(f"\n===== {level} =====")

        graph, positions = generate_polygon_puzzle(
            level=level,
            seed=42,
        )

        # 数学的な品質
        euler_ok = nx.is_eulerian(graph)
        connected = nx.is_connected(graph)

        # 描画品質
        issues = validate_layout(
            graph,
            positions,
        )

        # 暫定難易度
        result = evaluate_difficulty(graph)

        print("点数:", graph.number_of_nodes())
        print("線数:", graph.number_of_edges())
        print("連結:", connected)
        print("一筆書き可能:", euler_ok)
        print("描画品質警告:", len(issues))
        print("難易度判定:", result["difficulty"])
        print("スコア:", result["difficultyScore"])

        for issue in issues[:10]:
            print("  -", issue)

        # 図形を描画
        fig, ax = plt.subplots(figsize=(6, 6))

        nx.draw(
            graph,
            pos=positions,
            ax=ax,
            with_labels=True,
            node_color="#38BDF8",
            edge_color="#64748B",
            node_size=400,
            width=2,
            font_size=10,
        )

        ax.set_title(f"{level} / Score: " f"{result['difficultyScore']}")

        ax.set_aspect("equal")
        ax.set_xlim(-1.1, 1.1)
        ax.set_ylim(-1.1, 1.1)

        plt.show()


if __name__ == "__main__":
    main()
