from pathlib import Path

import networkx as nx
import matplotlib.pyplot as plt

from generator.core.graph import (
    generate_puzzle,
    validate_puzzle,
    add_open_path,
)
from generator.core.layout_optimizer import optimize_layout
from generator.legacy.exporter import export_puzzle
from generator.legacy.difficulty import evaluate_difficulty

from generator.core.graph import (
    generate_beginner_puzzle,
    generate_beginner_positions,
)

# ===== 設定 =====

MAX_PUZZLE_ATTEMPTS = 20
MAX_LAYOUT_ATTEMPTS = 100

PUZZLE_ID = "P000009"

# まだ難易度判定前なので仮の保存先
DIFFICULTY_FOLDER = "01_beginner"


def show_puzzle(graph, positions):
    """問題を描画する"""

    plt.figure(figsize=(8, 8))

    nx.draw(
        graph,
        pos=positions,
        with_labels=True,
        node_color="skyblue",
        node_size=700,
        font_size=12,
        width=2,
    )

    plt.axis("equal")
    plt.show()


def generate_quality_puzzle():
    """
    品質警告が0件の問題ができるまで、
    グラフ生成と座標最適化を繰り返す。
    """

    for attempt in range(MAX_PUZZLE_ATTEMPTS):

        print(f"\n問題生成 {attempt + 1}" f"/{MAX_PUZZLE_ATTEMPTS} 回目")

        # ① グラフ生成
        graph = generate_puzzle(
            cycle_count=4,
            min_cycle_size=3,
            max_cycle_size=6,
            seed=42 + attempt,
        )

        # ② 開始点と終了点が異なる経路を追加
        graph = add_open_path(
            graph,
            path_length=3,
            seed=1000 + attempt,
        )

        # ③ 一筆書き可能性の検証
        if not validate_puzzle(graph):
            print("不採用: 一筆書き不可能")
            continue

        # ④ 座標を最適化
        positions, issues, selected_seed = optimize_layout(
            graph,
            max_attempts=MAX_LAYOUT_ATTEMPTS,
            min_point_distance=0.15,
            min_edge_length=0.15,
            min_point_edge_distance=0.10,
        )

        print("採用候補のseed:", selected_seed)
        print("品質警告:", len(issues))

        # ⑤ 品質警告が残っていたら作り直す
        if issues:
            print("不採用: 描画品質基準を満たしていません")
            continue

        print("品質検査合格！")

        return graph, positions

    # 全試行失敗した場合
    raise RuntimeError(
        "品質基準を満たす問題を生成できませんでした。"
        "生成回数や品質基準を確認してください。"
    )


def main():

    # 品質基準を満たす問題を生成

    # BEGINNER専用問題を生成
    puzzle = generate_beginner_puzzle(shape="triangle")

    # BEGINNER専用の座標を生成
    positions = generate_beginner_positions(puzzle)

    # 一筆書き可能か検証
    if not validate_puzzle(puzzle):
        raise ValueError("BEGINNER問題の生成に失敗しました")

    # ===== 難易度評価 =====
    result = evaluate_difficulty(
        puzzle,
        simulations=1000,
    )

    print("\n===== 難易度評価 =====")
    print("推定難易度:", result["difficulty"])
    print("難易度スコア:", result["difficultyScore"])

    metrics = result["metrics"]

    print("点の数:", metrics["nodeCount"])
    print("線の数:", metrics["edgeCount"])
    print("分岐点の数:", metrics["branchNodeCount"])
    print("最大次数:", metrics["maxDegree"])
    print("橋の数:", metrics["bridgeCount"])
    print("独立閉路数:", metrics["cycleRank"])
    print("ランダム成功率:", f'{metrics["randomSuccessRate"]:.1%}')
    print("BEGINNER条件:", metrics["beginnerEligible"])

    print("\n===== 最終結果 =====")
    print("点の数:", puzzle.number_of_nodes())
    print("線の数:", puzzle.number_of_edges())

    odd_nodes = [node for node, degree in puzzle.degree() if degree % 2 == 1]

    print("奇数次数の点:", odd_nodes)
    print("一筆書き可能:", validate_puzzle(puzzle))
    print("正解経路:", list(nx.eulerian_path(puzzle)))

    # JSON保存先
    project_root = Path(__file__).resolve().parents[2]

    output_dir = project_root / "data" / "puzzles" / "classic" / DIFFICULTY_FOLDER

    # 品質検査合格後にのみJSON保存
    saved_path = export_puzzle(
        graph=puzzle,
        positions=positions,
        puzzle_id=PUZZLE_ID,
        output_dir=output_dir,
    )

    print("JSON保存先:", saved_path)

    # 問題を表示
    show_puzzle(puzzle, positions)


if __name__ == "__main__":
    main()
