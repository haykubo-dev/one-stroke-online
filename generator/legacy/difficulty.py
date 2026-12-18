import random

import networkx as nx

SIMULATION_COUNT = 1000
RANDOM_SEED = 42


def validate_graph(graph):
    """難易度評価できるグラフか確認する"""

    if graph.is_directed() or graph.is_multigraph():
        raise ValueError("無向の単純グラフのみ対応しています")

    if graph.number_of_edges() == 0:
        raise ValueError("線がありません")

    if not nx.is_connected(graph):
        raise ValueError("グラフが連結していません")

    if not nx.has_eulerian_path(graph):
        raise ValueError("一筆書きできないグラフです")


def is_beginner_graph(graph):
    """
    BEGINNERは三角形または四角形だけ。

    ・点数3または4
    ・すべての点の次数が2
    ・閉路が1つ
    """

    if graph.is_directed() or graph.is_multigraph():
        return False

    node_count = graph.number_of_nodes()
    edge_count = graph.number_of_edges()

    if node_count not in (3, 4):
        return False

    if edge_count != node_count:
        return False

    if not nx.is_connected(graph):
        return False

    return all(degree == 2 for _, degree in graph.degree())


def simulate_random_play(
    graph,
    simulations=SIMULATION_COUNT,
    seed=RANDOM_SEED,
):
    """
    ランダムに線を選んだ場合のクリア率。

    ・奇数次数の点が2個なら、そのどちらかから開始
    ・すべて偶数なら、どの点からでも開始
    ・使用済みの線は再使用しない
    ・行き止まりになったら終了
    ・全線を通過したら成功

    戻り値: 0.0～1.0
    """

    validate_graph(graph)

    if simulations < 1:
        raise ValueError("simulationsは1以上必要です")

    rng = random.Random(seed)

    odd_nodes = [node for node, degree in graph.degree() if degree % 2 == 1]

    start_nodes = odd_nodes if odd_nodes else list(graph.nodes())

    total_edges = graph.number_of_edges()
    success_count = 0

    for _ in range(simulations):
        current = rng.choice(start_nodes)
        used_edges = set()

        while True:
            candidates = []

            for neighbor in graph.neighbors(current):
                edge_key = frozenset((current, neighbor))

                if edge_key not in used_edges:
                    candidates.append((neighbor, edge_key))

            if not candidates:
                break

            next_node, edge_key = rng.choice(candidates)

            used_edges.add(edge_key)
            current = next_node

        if len(used_edges) == total_edges:
            success_count += 1

    return success_count / simulations


def evaluate_difficulty(
    graph,
    simulations=SIMULATION_COUNT,
):
    """
    一筆書き問題の暫定難易度を評価する。

    スコア配分:
        ランダム失敗率: 最大55
        分岐: 最大20
        橋: 最大10
        規模: 最大10
        閉路: 最大5

    合計: 0～100点
    """

    validate_graph(graph)

    node_count = graph.number_of_nodes()
    edge_count = graph.number_of_edges()

    degrees = dict(graph.degree())

    branch_nodes = [node for node, degree in degrees.items() if degree >= 4]

    max_degree = max(degrees.values())

    bridge_count = len(list(nx.bridges(graph)))

    cycle_rank = edge_count - node_count + 1

    success_rate = simulate_random_play(
        graph,
        simulations=simulations,
        seed=RANDOM_SEED,
    )

    # ① ランダム操作での失敗しやすさ
    choice_score = 55.0 * (1.0 - success_rate)

    # ② 分岐の多さ
    branch_score = min(
        20.0,
        len(branch_nodes) * 4.0 + max(0, max_degree - 2) * 1.5,
    )

    # ③ 橋の数
    bridge_score = min(
        10.0,
        bridge_count * 2.0,
    )

    # ④ 規模
    size_score = min(
        10.0,
        node_count * 0.2 + edge_count * 0.2,
    )

    # ⑤ 独立した閉路数
    cycle_score = min(
        5.0,
        cycle_rank * 1.0,
    )

    score = round(
        choice_score + branch_score + bridge_score + size_score + cycle_score,
        2,
    )

    beginner_eligible = is_beginner_graph(graph)

    # 難易度区分（暫定）
    if beginner_eligible:
        difficulty = "BEGINNER"
    elif score < 15:
        difficulty = "NORMAL"
    elif score < 30:
        difficulty = "HARD"
    elif score < 45:
        difficulty = "EXPERT"
    elif score < 60:
        difficulty = "MASTER"
    else:
        difficulty = "NIGHTMARE"

    return {
        "difficulty": difficulty,
        "difficultyScore": score,
        "metrics": {
            "nodeCount": node_count,
            "edgeCount": edge_count,
            "branchNodeCount": len(branch_nodes),
            "maxDegree": max_degree,
            "bridgeCount": bridge_count,
            "cycleRank": cycle_rank,
            "randomSuccessRate": round(success_rate, 4),
            "visualComplexityScore": None,
            "beginnerEligible": beginner_eligible,
            "scoreBreakdown": {
                "choice": round(choice_score, 2),
                "branch": round(branch_score, 2),
                "bridge": round(bridge_score, 2),
                "size": round(size_score, 2),
                "cycle": round(cycle_score, 2),
            },
        },
    }
