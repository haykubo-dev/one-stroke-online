import matplotlib.pyplot as plt
import networkx as nx

from generator.core.graph import generate_complex_puzzle
from generator.core.layout_validator import validate_layout
from generator.legacy.difficulty import evaluate_difficulty


def main():
    levels = ["MASTER", "NIGHTMARE"]

    for level in levels:
        print(f"\n===== {level} =====")

        try:
            graph, positions = generate_complex_puzzle(
                level=level,
                seed=42,
            )
        except RuntimeError as error:
            print("生成失敗:", error)
            continue

        # 数学的品質
        connected = nx.is_connected(graph)
        euler_ok = nx.has_eulerian_path(graph)

        # 描画品質
        issues = validate_layout(
            graph,
            positions,
        )

        # 難易度評価
        result = evaluate_difficulty(graph)

        branch_count = sum(1 for _, degree in graph.degree() if degree >= 4)

        print("点数:", graph.number_of_nodes())
        print("線数:", graph.number_of_edges())
        print("分岐点数:", branch_count)
        print("連結:", connected)
        print("一筆書き可能:", euler_ok)
        print("描画品質警告:", len(issues))
        print("難易度判定:", result["difficulty"])
        print("スコア:", result["difficultyScore"])

        for issue in issues[:10]:
            print("  -", issue)

        fig, ax = plt.subplots(figsize=(7, 7))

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
        ax.margins(0.15)

        plt.show()


if __name__ == "__main__":
    main()
