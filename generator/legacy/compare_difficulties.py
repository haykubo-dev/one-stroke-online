import csv
from pathlib import Path

import matplotlib.pyplot as plt
import networkx as nx

from generator.core.graph import (
    generate_puzzle,
    add_open_path,
    validate_puzzle,
    generate_beginner_puzzle,
    generate_beginner_positions,
    generate_structured_puzzle,
)
from generator.core.layout_optimizer import optimize_layout
from generator.core.layout_validator import validate_layout
from generator.legacy.difficulty import evaluate_difficulty

# ===== 比較設定 =====

CANDIDATES_PER_LEVEL = 2
MAX_GRAPH_ATTEMPTS = 5
MAX_LAYOUT_ATTEMPTS = 100

# Trueにすると各問題の図形を表示する
SHOW_PLOTS = True

# ここでの難易度名は「生成設定の名前」。
# 評価エンジンが判定した難易度とは別。
PRESETS = {
    "BEGINNER": {
        "cycle_count": 1,
        "min_cycle_size": 3,
        "max_cycle_size": 4,
        "path_length": 0,
    },
    "NORMAL": {
        "cycle_count": 2,
        "min_cycle_size": 3,
        "max_cycle_size": 5,
        "path_length": 1,
    },
    "HARD": {
        "cycle_count": 3,
        "min_cycle_size": 3,
        "max_cycle_size": 6,
        "path_length": 2,
    },
    "EXPERT": {
        "cycle_count": 4,
        "min_cycle_size": 4,
        "max_cycle_size": 7,
        "path_length": 3,
    },
    "MASTER": {
        "cycle_count": 6,
        "min_cycle_size": 4,
        "max_cycle_size": 8,
        "path_length": 3,
    },
    "NIGHTMARE": {
        "cycle_count": 8,
        "min_cycle_size": 5,
        "max_cycle_size": 9,
        "path_length": 4,
    },
}


def create_candidate(level, candidate_index, attempt):
    """指定した生成設定で候補を作成する"""

    if level == "BEGINNER":
        shape = "triangle" if candidate_index % 2 == 0 else "square"

        graph = generate_beginner_puzzle(shape)
        positions = generate_beginner_positions(graph)

        return graph, positions, 0

    # EXPERT以上は新しい構造生成方式を使用する
    if level in ("EXPERT", "MASTER", "NIGHTMARE"):

        structured_presets = {
            "EXPERT": {
                "rows": 3,
                "cols": 3,
                "face_count": 4,
                "min_branch_nodes": 1,
                "max_nodes": 16,
            },
            "MASTER": {
                "rows": 3,
                "cols": 4,
                "face_count": 6,
                "min_branch_nodes": 2,
                "max_nodes": 20,
            },
            "NIGHTMARE": {
                "rows": 4,
                "cols": 4,
                "face_count": 8,
                "min_branch_nodes": 3,
                "max_nodes": 25,
            },
        }

        preset = structured_presets[level]

        level_index = list(PRESETS).index(level)

        seed = 20000 + level_index * 1000 + candidate_index * 100 + attempt

        try:
            graph, positions = generate_structured_puzzle(
                rows=preset["rows"],
                cols=preset["cols"],
                face_count=preset["face_count"],
                min_branch_nodes=preset["min_branch_nodes"],
                max_nodes=preset["max_nodes"],
                seed=seed,
                max_attempts=1000,
            )
        except RuntimeError as error:
            print("  構造生成失敗:", error)
            return None

        # 格子座標で品質検査
        issues = validate_layout(graph, positions)

        if issues:
            print(f"  格子レイアウト品質警告: {len(issues)} 件")

            for issue in issues[:5]:
                print("   -", issue)

            return None

        return graph, positions, "grid"

    preset = PRESETS[level]

    # 候補と試行ごとに異なるseedを使用
    level_index = list(PRESETS).index(level)
    seed = 10000 + level_index * 1000 + candidate_index * 100 + attempt

    graph = generate_puzzle(
        cycle_count=preset["cycle_count"],
        min_cycle_size=preset["min_cycle_size"],
        max_cycle_size=preset["max_cycle_size"],
        seed=seed,
    )

    if preset["path_length"] > 0:
        graph = add_open_path(
            graph,
            path_length=preset["path_length"],
            seed=seed + 50000,
        )

    if not validate_puzzle(graph):
        return None

    positions, issues, layout_seed = optimize_layout(
        graph,
        max_attempts=MAX_LAYOUT_ATTEMPTS,
        min_point_distance=0.15,
        min_edge_length=0.15,
        min_point_edge_distance=0.10,
    )

    # 品質基準を満たさなければ候補を不採用

    if issues:
        print(f"  レイアウト品質警告: {len(issues)} 件")

        for issue in issues[:5]:
            print("   -", issue)

        if len(issues) > 5:
            print(f"   ...ほか {len(issues) - 5} 件")

        return None

    return graph, positions, layout_seed


def find_quality_candidate(level, candidate_index):
    """品質基準を満たす候補を探す"""

    for attempt in range(MAX_GRAPH_ATTEMPTS):
        result = create_candidate(
            level,
            candidate_index,
            attempt,
        )

        if result is None:
            print(f"  試行 {attempt + 1}: " "生成候補が品質基準を通過できませんでした")
            continue

        graph, positions, layout_seed = result

        issues = validate_layout(graph, positions)

        if issues:
            print(f"  試行 {attempt + 1}: " f"品質警告 {len(issues)} 件")
            continue

        return graph, positions, layout_seed

    return None


def show_candidate(graph, positions, level, result, number):
    """生成した問題を表示する"""

    plt.figure(figsize=(6, 6))

    nx.draw(
        graph,
        pos=positions,
        with_labels=True,
        node_color="skyblue",
        node_size=500,
        font_size=10,
        width=2,
    )

    title = (
        f"{level} #{number} / "
        f"Evaluated: {result['difficulty']} / "
        f"Score: {result['difficultyScore']}"
    )

    plt.title(title)
    plt.axis("equal")
    plt.tight_layout()
    plt.show()


def create_row(level, number, graph, layout_seed, result):
    """比較用CSVの1行を作成する"""

    metrics = result["metrics"]

    return {
        "generationPreset": level,
        "candidateNumber": number,
        "evaluatedDifficulty": result["difficulty"],
        "difficultyScore": result["difficultyScore"],
        "nodeCount": metrics["nodeCount"],
        "edgeCount": metrics["edgeCount"],
        "branchNodeCount": metrics["branchNodeCount"],
        "maxDegree": metrics["maxDegree"],
        "bridgeCount": metrics["bridgeCount"],
        "cycleRank": metrics["cycleRank"],
        "randomSuccessRate": metrics["randomSuccessRate"],
        "beginnerEligible": metrics["beginnerEligible"],
        "layoutSeed": layout_seed,
    }


def save_csv(rows):
    """比較結果をCSVに保存する"""

    project_root = Path(__file__).resolve().parents[2]

    output_dir = project_root / "data" / "analysis"
    output_dir.mkdir(parents=True, exist_ok=True)

    output_path = output_dir / "difficulty_comparison.csv"

    with output_path.open(
        "w",
        encoding="utf-8-sig",
        newline="",
    ) as file:

        writer = csv.DictWriter(
            file,
            fieldnames=list(rows[0].keys()),
        )

        writer.writeheader()
        writer.writerows(rows)

    return output_path


def main():
    rows = []

    print("===== 難易度比較開始 =====")

    for level in PRESETS:

        print(f"\n===== 生成設定: {level} =====")

        for index in range(CANDIDATES_PER_LEVEL):

            candidate = find_quality_candidate(
                level,
                index,
            )

            if candidate is None:
                print(
                    f"候補 {index + 1}: " "品質基準を満たす問題が見つかりませんでした"
                )
                continue

            graph, positions, layout_seed = candidate

            result = evaluate_difficulty(
                graph,
                simulations=1000,
            )

            row = create_row(
                level,
                index + 1,
                graph,
                layout_seed,
                result,
            )

            rows.append(row)

            print(
                f"候補 {index + 1}: "
                f"判定={result['difficulty']}, "
                f"スコア={result['difficultyScore']}, "
                f"点={graph.number_of_nodes()}, "
                f"線={graph.number_of_edges()}, "
                f"ランダム成功率="
                f"{result['metrics']['randomSuccessRate']:.1%}"
            )

            if SHOW_PLOTS:
                show_candidate(
                    graph,
                    positions,
                    level,
                    result,
                    index + 1,
                )

    if not rows:
        print("\n有効な候補がありませんでした")
        return

    saved_path = save_csv(rows)

    print("\n===== 比較完了 =====")
    print("評価できた候補数:", len(rows))
    print("CSV保存先:", saved_path)


if __name__ == "__main__":
    main()
