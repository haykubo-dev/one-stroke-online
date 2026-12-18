import math

import networkx as nx

from generator.core.layout_validator import (
    validate_layout,
    point_to_segment_distance,
)

# 描画領域は縦横とも -0.9 ～ 0.9
# 画面端には余白を残す
DRAWING_SIZE = 1.8


def normalize_positions(positions):
    """
    図形全体を一定の描画領域に収める。

    ・縦横比を維持
    ・中央に配置
    ・点数によって表示領域を広げない
    """

    if not positions:
        raise ValueError("座標がありません")

    xs = [float(p[0]) for p in positions.values()]
    ys = [float(p[1]) for p in positions.values()]

    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)

    center_x = (min_x + max_x) / 2
    center_y = (min_y + max_y) / 2

    width = max_x - min_x
    height = max_y - min_y

    longest_side = max(width, height)

    if longest_side <= 1e-12:
        raise ValueError("すべての点が同じ位置にあります")

    scale = DRAWING_SIZE / longest_side

    return {
        node: (
            (float(p[0]) - center_x) * scale,
            (float(p[1]) - center_y) * scale,
        )
        for node, p in positions.items()
    }


def calculate_spacing_score(graph, positions):
    """
    点と線の間隔を評価する。

    品質警告が同数の場合に、
    より余裕のある配置を優先するための指標。
    """

    nodes = list(graph.nodes())
    edges = list(graph.edges())

    distances = []

    # 点同士の距離
    for i, u in enumerate(nodes):
        for v in nodes[i + 1 :]:
            distances.append(math.dist(positions[u], positions[v]))

    # 点と無関係な線との距離
    for node in nodes:
        for u, v in edges:
            if node in (u, v):
                continue

            distances.append(
                point_to_segment_distance(
                    positions[node],
                    positions[u],
                    positions[v],
                )
            )

    if not distances:
        return 0.0

    # 最小距離を重視
    return min(distances)


def generate_layout_candidates(graph, max_attempts):
    """
    複数の配置アルゴリズムから候補を生成する。
    """

    # ① spring_layout
    # 初期配置と反発距離を変えて試す
    node_count = graph.number_of_nodes()

    base_k = 1.0 / math.sqrt(max(1, node_count))

    k_factors = [0.8, 1.0, 1.3, 1.6]

    for attempt in range(max_attempts):
        factor = k_factors[attempt % len(k_factors)]

        positions = nx.spring_layout(
            graph,
            seed=attempt,
            k=base_k * factor,
            iterations=300,
        )

        yield (
            f"spring_seed_{attempt}",
            normalize_positions(positions),
        )

    # ② Kamada-Kawai配置
    # グラフ上の距離を考慮する方式
    try:
        positions = nx.kamada_kawai_layout(graph)

        yield (
            "kamada_kawai",
            normalize_positions(positions),
        )

    except (ValueError, nx.NetworkXException):
        pass

    # ③ 平面グラフ配置
    # 線を交差させずに配置できるグラフ向け
    is_planar, _ = nx.check_planarity(graph)

    if is_planar:
        try:
            positions = nx.planar_layout(graph)

            yield (
                "planar",
                normalize_positions(positions),
            )

        except (ValueError, nx.NetworkXException):
            pass


def optimize_layout(
    graph,
    max_attempts=100,
    min_point_distance=0.15,
    min_edge_length=0.15,
    min_point_edge_distance=0.10,
):
    """
    描画品質を評価し、最良の座標配置を返す。

    戻り値:
        best_positions
        best_issues
        best_layout_name

    合格条件:
        品質警告が0件
    """

    if max_attempts < 1:
        raise ValueError("max_attemptsは1以上必要です")

    if graph.number_of_nodes() < 2:
        raise ValueError("点が2個以上必要です")

    best_positions = None
    best_issues = None
    best_layout_name = None
    best_spacing_score = -1.0

    for layout_name, positions in generate_layout_candidates(
        graph,
        max_attempts,
    ):

        issues = validate_layout(
            graph,
            positions,
            min_point_distance=min_point_distance,
            min_edge_length=min_edge_length,
            min_point_edge_distance=min_point_edge_distance,
        )

        spacing_score = calculate_spacing_score(
            graph,
            positions,
        )

        # 警告件数が少ない候補を優先。
        # 同数なら、最小距離に余裕がある候補を優先。
        is_better = (
            best_issues is None
            or len(issues) < len(best_issues)
            or (len(issues) == len(best_issues) and spacing_score > best_spacing_score)
        )

        if is_better:
            best_positions = positions
            best_issues = issues
            best_layout_name = layout_name
            best_spacing_score = spacing_score

    return (
        best_positions,
        best_issues,
        best_layout_name,
    )


def diagnose_planar_layout(graph):
    """
    平面配置そのものの品質を調べる。
    """
    is_planar, _ = nx.check_planarity(graph)

    print(f"平面グラフ: {is_planar}")

    if not is_planar:
        return

    positions = normalize_positions(nx.planar_layout(graph))

    issues = validate_layout(graph, positions)

    print(f"平面配置の警告数: {len(issues)}")

    categories = {
        "線の交差": 0,
        "点同士の接近": 0,
        "点と線の接近": 0,
        "線の長さ": 0,
        "その他": 0,
    }

    for issue in issues:
        if "交差" in issue:
            categories["線の交差"] += 1
        elif "点が近すぎ" in issue:
            categories["点同士の接近"] += 1
        elif "線が短すぎ" in issue:
            categories["線の長さ"] += 1
        elif "近すぎ" in issue:
            categories["点と線の接近"] += 1
        else:
            categories["その他"] += 1

    for name, count in categories.items():
        print(f"{name}: {count}")

    print("警告の例:")
    for issue in issues[:5]:
        print(f"  {issue}")
