import math
from itertools import combinations


def distance(a, b):
    """2点間の距離を計算する"""
    return math.dist(a, b)


def orientation(a, b, c):
    """3点の位置関係を外積で判定する"""
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def segments_intersect(a, b, c, d):
    """2本の線分が交差・接触するか判定する"""

    eps = 1e-9

    def on_segment(p, q, r):
        return (
            min(p[0], r[0]) - eps <= q[0] <= max(p[0], r[0]) + eps
            and min(p[1], r[1]) - eps <= q[1] <= max(p[1], r[1]) + eps
        )

    o1 = orientation(a, b, c)
    o2 = orientation(a, b, d)
    o3 = orientation(c, d, a)
    o4 = orientation(c, d, b)

    # 線分が互いを横切る場合
    if ((o1 > eps and o2 < -eps) or (o1 < -eps and o2 > eps)) and (
        (o3 > eps and o4 < -eps) or (o3 < -eps and o4 > eps)
    ):
        return True

    # 線分が接触・重複する場合
    if abs(o1) <= eps and on_segment(a, c, b):
        return True

    if abs(o2) <= eps and on_segment(a, d, b):
        return True

    if abs(o3) <= eps and on_segment(c, a, d):
        return True

    if abs(o4) <= eps and on_segment(c, b, d):
        return True

    return False


def point_to_segment_distance(p, a, b):
    """点pから線分abまでの最短距離を計算する"""

    ax, ay = a
    bx, by = b
    px, py = p

    dx = bx - ax
    dy = by - ay

    length_squared = dx * dx + dy * dy

    if length_squared == 0:
        return distance(p, a)

    # 点pを直線abへ投影する位置
    t = ((px - ax) * dx + (py - ay) * dy) / length_squared

    # 線分の範囲内に制限
    t = max(0.0, min(1.0, t))

    nearest = (
        ax + t * dx,
        ay + t * dy,
    )

    return distance(p, nearest)


def validate_layout(
    graph,
    positions,
    min_point_distance=0.15,
    min_edge_length=0.15,
    min_point_edge_distance=0.10,
):
    """グラフの描画品質を4種類の条件で検査する"""

    issues = []

    # ① 点同士が近すぎないか
    for u, v in combinations(graph.nodes(), 2):
        d = distance(positions[u], positions[v])

        if d < min_point_distance:
            issues.append(f"点が近すぎます: {u} と {v} " f"(距離={d:.3f})")

    # ② 線が短すぎないか
    for u, v in graph.edges():
        d = distance(positions[u], positions[v])

        if d < min_edge_length:
            issues.append(f"線が短すぎます: {u}-{v} " f"(長さ={d:.3f})")

    # ③ 接続していない線同士が交差していないか
    edges = list(graph.edges())

    for (u, v), (a, b) in combinations(edges, 2):

        # 同じ点を共有する線は除外
        if len({u, v, a, b}) < 4:
            continue

        if segments_intersect(
            positions[u],
            positions[v],
            positions[a],
            positions[b],
        ):
            issues.append(f"線が交差しています: " f"{u}-{v} と {a}-{b}")

    # ④ 点と無関係な線が近すぎないか
    for node in graph.nodes():
        for u, v in graph.edges():

            # 線の端点は除外
            if node in (u, v):
                continue

            d = point_to_segment_distance(
                positions[node],
                positions[u],
                positions[v],
            )

            if d < min_point_edge_distance:
                issues.append(
                    f"点と線が近すぎます: " f"点{node} と 線{u}-{v} " f"(距離={d:.3f})"
                )

    return issues
