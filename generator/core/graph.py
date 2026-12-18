import random
import networkx as nx


def generate_puzzle(cycle_count=4, min_cycle_size=3, max_cycle_size=6, seed=None):
    """
    複数の多角形を組み合わせて
    一筆書き可能なグラフを生成する。
    """

    if cycle_count < 1:
        raise ValueError("cycle_countは1以上にしてください")

    if min_cycle_size < 3:
        raise ValueError("多角形は3点以上必要です")

    if max_cycle_size < min_cycle_size:
        raise ValueError("最大サイズが最小サイズより小さいです")

    rng = random.Random(seed)
    graph = nx.Graph()
    next_node = 0

    for cycle_index in range(cycle_count):

        # 三角形・四角形・五角形などを選択
        cycle_size = rng.randint(min_cycle_size, max_cycle_size)

        if cycle_index == 0:
            # 最初の多角形は全点を新規作成
            nodes = list(range(next_node, next_node + cycle_size))
            next_node += cycle_size

        else:
            # 既存の点を1つ共有して多角形を追加
            attach_node = rng.choice(list(graph.nodes()))

            new_nodes = list(range(next_node, next_node + cycle_size - 1))

            next_node += cycle_size - 1

            nodes = [attach_node] + new_nodes

        # 多角形の各点を順番につなぐ
        for i in range(len(nodes)):
            u = nodes[i]
            v = nodes[(i + 1) % len(nodes)]
            graph.add_edge(u, v)

    return graph


def validate_puzzle(graph):
    """一筆書き可能か確認する"""

    return nx.is_connected(graph) and nx.has_eulerian_path(graph)


def add_open_path(graph, path_length=3, seed=None):
    """
    既存の一筆書き可能な閉路グラフに、
    開始点と終了点が異なる経路を追加する。
    """
    if path_length < 1:
        raise ValueError("path_lengthは1以上にしてください")

    if graph.number_of_nodes() == 0:
        raise ValueError("空のグラフには追加できません")

    if not nx.is_eulerian(graph):
        raise ValueError("元のグラフは閉路型である必要があります")

    rng = random.Random(seed)
    result = graph.copy()

    # 既存の点を1つ選択
    attach_node = rng.choice(list(result.nodes()))

    # 新しい点を順番につなげる
    next_node = max(result.nodes()) + 1
    previous = attach_node

    for i in range(path_length):
        new_node = next_node + i
        result.add_edge(previous, new_node)
        previous = new_node

    return result


def generate_beginner_puzzle(shape="triangle"):
    """
    BEGINNER専用の問題を生成する。

    triangle: 三角形
    square: 四角形
    """

    if shape == "triangle":
        node_count = 3

    elif shape == "square":
        node_count = 4

    else:
        raise ValueError("shapeはtriangleまたはsquareを指定してください")

    graph = nx.cycle_graph(node_count)

    return graph


def generate_beginner_positions(graph):
    """
    BEGINNER専用の座標を生成する。
    三角形・四角形を規則的に配置する。
    """

    node_count = graph.number_of_nodes()

    if node_count not in (3, 4):
        raise ValueError("BEGINNERは3点または4点のみ対応しています")

    return nx.circular_layout(graph)


def generate_structured_puzzle(
    rows=3,
    cols=3,
    face_count=5,
    min_branch_nodes=2,
    max_nodes=25,
    seed=None,
    max_attempts=1000,
):
    """
    格子状の正方形を組み合わせて、
    分岐を持つ一筆書き問題を生成する。

    戻り値:
        graph: NetworkXのグラフ
        positions: 各点の表示座標
    """

    if rows < 1 or cols < 1:
        raise ValueError("rowsとcolsは1以上にしてください")

    if not 1 <= face_count <= rows * cols:
        raise ValueError("face_countが不正です")

    if min_branch_nodes < 0:
        raise ValueError("min_branch_nodesは0以上にしてください")

    if max_nodes < 3:
        raise ValueError("max_nodesは3以上にしてください")

    if max_attempts < 1:
        raise ValueError("max_attemptsは1以上にしてください")

    rng = random.Random(seed)

    # 選択できる正方形の一覧
    cells = [(row, col) for row in range(rows) for col in range(cols)]

    def cell_edges(row, col):
        """1つの正方形を構成する4本の線"""

        top_left = (row, col)
        top_right = (row, col + 1)
        bottom_right = (row + 1, col + 1)
        bottom_left = (row + 1, col)

        return [
            (top_left, top_right),
            (top_right, bottom_right),
            (bottom_right, bottom_left),
            (bottom_left, top_left),
        ]

    for attempt in range(max_attempts):

        selected_cells = rng.sample(
            cells,
            face_count,
        )

        # 線を集合で管理する。
        # 同じ線が2回登場した場合は打ち消す。
        active_edges = set()

        for row, col in selected_cells:
            for u, v in cell_edges(row, col):

                edge = frozenset((u, v))

                if edge in active_edges:
                    active_edges.remove(edge)
                else:
                    active_edges.add(edge)

        if not active_edges:
            continue

        graph = nx.Graph()

        for edge in active_edges:
            u, v = tuple(edge)
            graph.add_edge(u, v)

        # 分断された問題は採用しない
        if not nx.is_connected(graph):
            continue

        # 一筆書き可能性を確認
        if not nx.is_eulerian(graph):
            continue

        # 点数の上限を確認
        if graph.number_of_nodes() > max_nodes:
            continue

        # 分岐点（次数4以上）の数を確認
        branch_nodes = [node for node, degree in graph.degree() if degree >= 4]

        if len(branch_nodes) < min_branch_nodes:
            continue

        # 座標タプルを整数IDに変換
        sorted_nodes = sorted(graph.nodes())

        node_mapping = {node: index for index, node in enumerate(sorted_nodes)}

        graph = nx.relabel_nodes(
            graph,
            node_mapping,
        )

        # 格子の位置をそのまま使う。
        # 正方形の線は水平・垂直になる。
        scale = 1.8 / max(rows, cols)

        positions = {}

        for original_node, node_id in node_mapping.items():
            row, col = original_node

            x = (col - cols / 2) * scale
            y = (rows / 2 - row) * scale

            positions[node_id] = (x, y)

        return graph, positions

    raise RuntimeError(
        "条件を満たす構造を生成できませんでした。"
        "face_countやmin_branch_nodesを見直してください。"
    )


def generate_polygon_puzzle(level="NORMAL", seed=None):
    """
    外周多角形と、相互接続された内部経路を生成する。

    対象:
        NORMAL / HARD / EXPERT

    戻り値:
        (graph, positions)
    """
    import math
    import random
    import networkx as nx

    presets = {
        "NORMAL": {
            "outer_count": 6,
            "inner_count": 4,
            "connection_centers": [0],
        },
        "HARD": {
            "outer_count": 8,
            "inner_count": 6,
            "connection_centers": [0, 3],
        },
        "EXPERT": {
            "outer_count": 10,
            "inner_count": 8,
            "connection_centers": [0, 2, 4, 6],
        },
    }

    if level not in presets:
        raise ValueError("NORMAL、HARD、EXPERTを指定してください")

    rng = random.Random(seed)
    config = presets[level]

    outer_count = config["outer_count"]
    inner_count = config["inner_count"]
    centers = config["connection_centers"]

    graph = nx.Graph()
    positions = {}

    # 図形全体を回転させる。
    # seedを固定すると同じ図形になる。
    rotation = rng.uniform(-0.12, 0.12)

    # 1. 外周多角形
    for i in range(outer_count):
        angle = -math.pi / 2 + 2 * math.pi * i / outer_count + rotation

        positions[i] = (
            0.95 * math.cos(angle),
            0.95 * math.sin(angle),
        )

        graph.add_edge(
            i,
            (i + 1) % outer_count,
        )

    # 2. 内部に共通の環状経路を作る
    # 外周とは別の点IDを使用する
    for j in range(inner_count):
        node_id = outer_count + j

        angle = -math.pi / 2 + 2 * math.pi * j / inner_count + rotation

        positions[node_id] = (
            0.43 * math.cos(angle),
            0.43 * math.sin(angle),
        )

        next_node = outer_count + (j + 1) % inner_count

        graph.add_edge(node_id, next_node)

    # 3. 外周と内部環状経路を接続する
    #
    # 外周の1点から内部の2点へ接続し、
    # さらに内部の2点同士を結ぶ。
    #
    # この3本の追加により、
    # 接続先の次数が偶数のまま維持される。
    for center in centers:
        left = (center - 1) % inner_count
        right = (center + 1) % inner_count

        left_node = outer_count + left
        right_node = outer_count + right

        outer_node = round(center * outer_count / inner_count) % outer_count

        graph.add_edge(
            outer_node,
            left_node,
        )
        graph.add_edge(
            outer_node,
            right_node,
        )
        graph.add_edge(
            left_node,
            right_node,
        )

    # 4. 一筆書き可能性を検証
    if not nx.is_connected(graph):
        raise RuntimeError("グラフが連結していません")

    if not nx.is_eulerian(graph):
        raise RuntimeError("一筆書き可能ではありません")

    return graph, positions


def generate_complex_puzzle(level="MASTER", seed=None):
    """
    MASTER / NIGHTMARE の複合閉路を生成する。

    生成候補をランダム化し、
    失敗した品質検査の理由を集計する。

    戻り値:
        graph, positions
    """
    import random
    from collections import Counter

    import networkx as nx

    from generator.core.layout_optimizer import optimize_layout
    from generator.core.layout_validator import validate_layout

    presets = {
        "MASTER": {
            "outer_nodes": 6,
            "additions": 3,
            "min_branches": 3,
            "max_degree": 6,
        },
        "NIGHTMARE": {
            "outer_nodes": 8,
            "additions": 5,
            "min_branches": 5,
            "max_degree": 8,
        },
    }

    if level not in presets:
        raise ValueError("MASTERまたはNIGHTMAREを指定してください")

    config = presets[level]
    rng = random.Random(seed)

    max_attempts = 60
    failures = Counter()
    examples = {}

    def reject(reason, detail=None):
        failures[reason] += 1
        if detail is not None and reason not in examples:
            examples[reason] = str(detail)

    for attempt in range(max_attempts):

        graph = nx.cycle_graph(config["outer_nodes"])

        next_node = config["outer_nodes"]
        generation_ok = True

        for addition in range(config["additions"]):

            nodes = list(graph.nodes())
            candidates = []

            for i, u in enumerate(nodes):
                for v in nodes[i + 1 :]:

                    if graph.has_edge(u, v):
                        continue

                    if graph.degree(u) + 2 > config["max_degree"]:
                        continue

                    if graph.degree(v) + 2 > config["max_degree"]:
                        continue

                    distance = nx.shortest_path_length(graph, u, v)

                    if distance < 2:
                        continue

                    weight = graph.degree(u) + graph.degree(v)

                    candidates.append((weight, u, v))

            if not candidates:
                reject("接続候補なし")
                generation_ok = False
                break

            # 次数の低い候補を優先しつつ、
            # 同じ形ばかり選ばないようランダム化
            candidates.sort(key=lambda x: x[0])

            best_weight = candidates[0][0]

            preferred = [item for item in candidates if item[0] <= best_weight + 2]

            rng.shuffle(preferred)

            added = False

            for _, u, v in preferred:

                trial = graph.copy()

                a = next_node
                b = next_node + 1
                c = next_node + 2
                d = next_node + 3

                trial.add_edges_from(
                    [
                        (u, a),
                        (a, b),
                        (b, v),
                        (u, c),
                        (c, d),
                        (d, v),
                    ]
                )

                planar, _ = nx.check_planarity(trial)

                if not planar:
                    continue

                graph = trial
                next_node += 4
                added = True
                break

            if not added:
                reject("平面構造を追加できない")
                generation_ok = False
                break

        if not generation_ok:
            continue

        if not nx.is_connected(graph):
            reject("非連結")
            continue

        if not nx.is_eulerian(graph):
            reject("一筆書き不可")
            continue

        if not nx.is_biconnected(graph):
            reject("関節点あり")
            continue

        branch_count = sum(1 for _, degree in graph.degree() if degree >= 4)

        if branch_count < config["min_branches"]:
            reject("分岐不足", f"{branch_count}個")
            continue

        try:
            positions, issues, layout_name = optimize_layout(
                graph,
                max_attempts=60,
            )
        except Exception as error:
            # デバッグ中のみ例外を記録する
            reject("座標最適化エラー", f"{type(error).__name__}: {error}")
            continue

        if positions is None:
            reject("座標なし")
            continue

        if issues:
            if attempt == 0:
                from generator.core.layout_optimizer import diagnose_planar_layout

                diagnose_planar_layout(graph)

            reject("座標最適化の品質NG", issues[:3])
            continue

        final_issues = validate_layout(
            graph,
            positions,
        )

        if final_issues:
            reject("最終描画品質NG", final_issues[:3])
            continue

        print(f"[{level}] 生成成功 " f"({attempt + 1}/{max_attempts}回目)")
        print(f"[{level}] 配置方式: {layout_name}")

        return graph, positions

    print(f"\n[{level}] 失敗理由の集計")

    for reason, count in failures.most_common():
        print(f"  {reason}: {count}回")

        if reason in examples:
            print(f"    例: {examples[reason]}")

    raise RuntimeError(
        f"{level} の品質条件を満たす問題を"
        f"{max_attempts}回の試行で生成できませんでした"
    )


# PHASE 7-1: topology generation (layout and difficulty calibration follow).
TOPOLOGY_PRESETS = {
    'BEGINNER': (3, 4, 0, 0),
    'NORMAL': (4, 6, 1, 2),
    'HARD': (5, 8, 2, 4),
    'EXPERT': (6, 9, 4, 6),
    'MASTER': (8, 11, 6, 9),
}


def solution_route(graph):
    """Return a verified list of node IDs, including the starting node."""
    if (graph.is_directed() or graph.is_multigraph() or
            graph.number_of_edges() == 0 or nx.number_of_selfloops(graph) or
            not validate_puzzle(graph)):
        raise ValueError('Expected a connected simple Euler-traversable graph')
    odd = sorted(n for n, d in graph.degree() if d % 2)
    start = odd[0] if odd else min(graph.nodes())
    # Canonical insertion order makes route independent of edge insertion order.
    canonical = nx.Graph()
    canonical.add_nodes_from(sorted(graph.nodes()))
    canonical.add_edges_from(sorted(tuple(sorted(e)) for e in graph.edges()))
    route = [start] + [v for _, v in nx.eulerian_path(canonical, source=start)]
    if not validate_solution_route(graph, route):
        raise RuntimeError('Generated route failed verification')
    return route


def validate_solution_route(graph, route):
    """Check continuity and exact once-only coverage of every real edge."""
    if graph.is_directed() or graph.is_multigraph() or nx.number_of_selfloops(graph):
        return False
    if graph.number_of_edges() == 0 or len(route) != graph.number_of_edges() + 1:
        return False
    expected = {frozenset(e) for e in graph.edges()}
    used = [frozenset((u, v)) for u, v in zip(route, route[1:])]
    return len(set(used)) == len(used) and set(used) == expected


def generate_topology(level='NORMAL', seed=None, open_path=None, max_attempts=100):
    """Generate a planar simple graph and verified route; no layout guarantee.

    Levels are provisional topology presets, not measured difficulty ratings.
    open_path=None randomly selects open/closed (BEGINNER always closed).
    """
    if level not in TOPOLOGY_PRESETS:
        raise ValueError('Unknown topology level: ' + str(level))
    if max_attempts < 1:
        raise ValueError('max_attempts must be positive')
    if level == 'BEGINNER' and open_path:
        raise ValueError('BEGINNER requires a closed polygon')
    rng = random.Random(seed)
    low, high, min_add, max_add = TOPOLOGY_PRESETS[level]
    for _ in range(max_attempts):
        graph = nx.cycle_graph(rng.randint(low, high))
        additions = rng.randint(min_add, max_add)
        for _ in range(additions):
            nodes = sorted(graph.nodes())
            pairs = [(u, v) for i, u in enumerate(nodes) for v in nodes[i+1:]
                     if graph.degree(u) <= 4 and graph.degree(v) <= 4]
            rng.shuffle(pairs)
            added = False
            for u, v in pairs:
                trial = graph.copy()
                a = max(nodes) + 1
                # Two distinct paths between existing nodes preserve parity.
                trial.add_edges_from([(u, a), (a, v)])
                if not trial.has_edge(u, v) and rng.random() < .5:
                    trial.add_edge(u, v)
                else:
                    trial.add_edges_from([(u, a+1), (a+1, v)])
                if nx.check_planarity(trial)[0]:
                    graph = trial
                    added = True
                    break
            if not added:
                break
        else:
            want_open = level != 'BEGINNER' and (rng.random() < .5 if open_path is None else open_path)
            if want_open:
                graph = add_open_path(graph, rng.randint(1, 3), seed=rng.getrandbits(64))
            return graph, solution_route(graph)
    raise RuntimeError('Unable to generate topology within attempt limit')
