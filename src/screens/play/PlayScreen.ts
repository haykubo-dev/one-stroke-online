import { flushStorage,storageHealthy } from "../../features/storage/repository";
import { message as tr } from "../../features/i18n/message";
import { sound } from "../../features/audio/sound";
import "../../styles/play-layout.css";
import { icon } from "../shared/icons";
import { recordAttempt } from "../../features/puzzle/recordHistory";
import { loadProgress } from "../../features/puzzle/progressStorage";
import { loadProgress as loadChallenge } from "../../features/puzzle/challengeProgress";
import { findHint, type PuzzleHint } from "../../features/puzzle/hintSolver";
import { playerManager } from "../../features/player/playerManager";
import type { Puzzle, PlayResult } from "../../features/puzzle/puzzleTypes";
import { legalEdges } from "../../features/puzzle/puzzleRules";
import { PuzzleEngine } from "../../features/puzzle/puzzleEngine";

export type CompetitionAction=['s'|'m',number,number]|['u'|'h'|'r',number];
export function createPlayScreen(
  container: HTMLElement,
  puzzle: Puzzle,
  onClear?: (result: PlayResult) => void,
  stageNumber = 1,
  competition?: { onScore: (points: number) => void; onClear: (result: PlayResult, hints: number, retries: number) => void; onAction?: (action:CompetitionAction)=>void; totalElapsed?:()=>number },
): void {
  const engine = new PuzzleEngine(puzzle);

  const portalCount = new Set(puzzle.nodes.flatMap(n=>n.warpId===undefined?[]:[n.warpId])).size;
  const keyCount = puzzle.nodes.filter(n=>n.keyId!==undefined).length;
  const orderCount = puzzle.nodes.filter(n=>n.order!==undefined).length;
  const nodes = new Map(puzzle.nodes.map((node) => [node.id, node]));

  if (puzzle.nodes.length === 0 || puzzle.edges.length === 0) {
    throw new Error("問題に点または線がありません");
  }

  // 問題の座標に合わせて表示範囲を自動調整
  const xs = puzzle.nodes.map((node) => node.x);
  const ys = puzzle.nodes.map((node) => -node.y);

  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  const span = Math.max(maxX - minX, maxY - minY, 0.5);
  const size = span * 1.35;
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  const viewBox = [centerX - size / 2, centerY - size / 2, size, size].join(
    " ",
  );

  container.innerHTML = `
    <main class="play-screen" data-domain="${puzzle.mode === "CHALLENGE" ? puzzle.domain ?? "CLASSIC" : "CLASSIC"}">
      

      <section class="play-info">
        <div>
          <small class="play-difficulty">${puzzle.difficulty}</small><strong>STAGE ${String(stageNumber).padStart(3, "0")}</strong>
        </div>
        <div style="text-align:right">
          <small class="play-time-label">TIME</small><div id="timer">00:00.00</div>
          
          ${portalCount ? `<div id="portal-progress" style="color:#63e6dc;font-size:12px">PORTALS 0 / ${portalCount}</div>` : ""}
          ${keyCount ? `<div id="access-progress" style="color:#8de0c2;font-size:12px">KEYS 0 / ${keyCount}</div>` : ""}
          ${orderCount ? `<div id="sequence-progress" style="color:#ffd166;font-size:12px">ORDER 0 / ${orderCount}</div>` : ""}
        </div>
      </section>

      <section class="play-progress"><div><span>PROGRESS</span><strong id="progress">0%</strong></div><div id="progress-bar" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div></section>
      <section class="puzzle-area">
        <svg
          id="puzzle-board"
          viewBox="${viewBox}"
          aria-label="一筆書きパズル"
          style="touch-action:none;user-select:none"
        ></svg>
      </section>

      <p id="message" class="message">
        ${tr("タッチして開始","TOUCH TO BEGIN")}
      </p>

      <footer class="play-actions">
        <button id="undo-button" type="button"><span class="play-action-orb">${icon("undo")}</span><span>UNDO × <b id="undo-stock"></b></span></button>
        <button id="retry-button" type="button"><span class="play-action-orb"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11a9 9 0 1 1 3 7M3 4v7h7"/></svg></span><span>RETRY</span></button>
        <button id="hint-button" type="button"><span class="play-action-orb">${icon("hint")}</span><span>HINT × <b id="hint-stock"></b></span></button>
      </footer>

    </main>
  `;

  const board = container.querySelector<SVGSVGElement>("#puzzle-board")!;

  const progressElement = container.querySelector<HTMLElement>("#progress")!;

  const messageElement = container.querySelector<HTMLElement>("#message")!;

  const timerElement = container.querySelector<HTMLElement>("#timer")!;

  const undoButton =
    container.querySelector<HTMLButtonElement>("#undo-button")!;

  const retryButton =
    container.querySelector<HTMLButtonElement>("#retry-button")!;

  const hintButton = container.querySelector<HTMLButtonElement>("#hint-button")!;
  const ranking = ["DAILY", "ENDLESS", "RANKING"].includes(puzzle.mode);
  const credited = new Set<number>();
  let savingItem = false;
  let retries = 0, hints = 0;
  let hint: PuzzleHint | null = null;
  let hintStock: number | null = null;
  try { hintStock = playerManager.count("hint"); } catch (error) { console.error(error); }

  const svgNS = "http://www.w3.org/2000/svg";

  let activePointer: number | null = null;

  // 経過時間は指を離している間も進める
  let elapsedBefore = 0;
  let startedAt: number | null = competition ? performance.now() : null;
  let finalElapsed: number | null = null;
  let undoCount = 0;
  let undoStock: number | null = null;
  try { undoStock = playerManager.count("undo"); }
  catch (error) { console.error("UNDO data unavailable", error); }
  let hintUsed = false;
  let clearNotified = false;

  function elapsedMs(): number {
    if (finalElapsed !== null) {
      return finalElapsed;
    }

    if (startedAt === null) {
      return elapsedBefore;
    }

    return elapsedBefore + performance.now() - startedAt;
  }

  function proof(op:CompetitionAction[0],node?:number){if(competition?.onAction){const t=Math.max(0,Math.floor(elapsedMs()));competition.onAction(node===undefined?[op as 'u'|'h'|'r',t]:[op as 's'|'m',t,node]);}}

  function formatTime(ms: number): string {
    const totalCentiseconds = Math.floor(ms / 10);
    const minutes = Math.floor(totalCentiseconds / 6000);
    const seconds = Math.floor((totalCentiseconds % 6000) / 100);
    const centiseconds = totalCentiseconds % 100;

    return (
      String(minutes).padStart(2, "0") +
      ":" +
      String(seconds).padStart(2, "0") +
      "." +
      String(centiseconds).padStart(2, "0")
    );
  }

  function updateTimer(): void {
    timerElement.textContent = formatTime(competition?.totalElapsed?.() ?? elapsedMs());
  }

  // SVG要素を安全に生成する
  function createSvgElement(
    tag: "line" | "circle" | "path" | "rect" | "text" | "defs" | "linearGradient" | "stop",
    attributes: Record<string, string>,
  ): SVGElement {
    const element = document.createElementNS(svgNS, tag);

    for (const [key, value] of Object.entries(attributes)) {
      element.setAttribute(key, value);
    }

    return element;
  }

  let previewLines: SVGElement[] = [];
  const progressBar = container.querySelector<HTMLElement>("#progress-bar")!;
  const progressFill = progressBar.querySelector<HTMLElement>("i")!;
  function showProgress(partial = 0): void {
    const percent = Math.min(engine.state === "CLEARED" ? 100 : 99.99, (engine.progress + partial) / engine.total * 100);
    progressFill.style.transform = `scaleX(${percent / 100})`;
    progressElement.textContent = `${Math.floor(percent)}%`;
    progressBar.setAttribute("aria-valuenow", String(Math.floor(percent)));
  }
  function partialProgress(point: DOMPoint, node: {x:number;y:number}, matrix: DOMMatrix): number {
    const snapshot = engine.snapshot;
    const dx = point.x - node.x, dy = point.y + node.y;
    const scale = Math.hypot(matrix.a, matrix.b);
    let best = 0, bestDistance = Infinity;
    for (const index of legalEdges(puzzle, snapshot)) {
      const edge = puzzle.edges[index];
      const target = nodes.get(edge.from === snapshot.currentNode ? edge.to : edge.from);
      if (!target) continue;
      const x = target.x - node.x, y = -target.y + node.y;
      const length = Math.hypot(x,y);
      if (!length) continue;
      const t = (dx*x + dy*y)/(length*length);
      if (t <= 0 || t > 1.15) continue;
      const distance = Math.abs(dx*y-dy*x)/length;
      if (distance * scale > 24 || distance >= bestDistance) continue;
      bestDistance = distance;
      best = Math.min(.999, t);
    }
    return best;
  }

  function updatePreview(event?: PointerEvent): void {
    const node = engine.currentNode === null ? undefined : nodes.get(engine.currentNode);
    const matrix = board.getScreenCTM();
    const visible = !!event && !!node && !!matrix && activePointer !== null && engine.state === "DRAWING";
    for (const line of previewLines) {
      line.style.display = visible ? "" : "none";
    }
    if (!visible || !event || !node || !matrix) { showProgress(); return; }
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    showProgress(partialProgress(point, node, matrix));
    for (const line of previewLines) {
      line.setAttribute("x1", String(node.x));
      line.setAttribute("y1", String(-node.y));
      line.setAttribute("x2", String(point.x));
      line.setAttribute("y2", String(point.y));
    }
  }

  function draw(): void {
    board.replaceChildren();
    // A single board-space gradient keeps the PRISM colors continuous across edges.
    if (puzzle.domain === "NEXUS") {
      const defs = createSvgElement("defs", {});
      const gradient = createSvgElement("linearGradient", {
        id: "nexus-prism", gradientUnits: "userSpaceOnUse",
        x1: String(centerX - size / 2), y1: String(centerY + size / 2),
        x2: String(centerX + size / 2), y2: String(centerY - size / 2),
      });
      ["#ff82b8", "#ffdb79", "#8bffdb", "#65dce8", "#c3a1ff"].forEach((color, index) => {
        gradient.appendChild(createSvgElement("stop", { offset: String(index / 4), "stop-color": color }));
      });
      defs.appendChild(gradient);
      board.appendChild(defs);
    }
    const snapshot=engine.snapshot;

    // 発光を先に描き、すべての芯線をその上に重ねる。
    const segments = puzzle.edges.map((edge, index) => {
      const from = nodes.get(edge.from);
      const to = nodes.get(edge.to);
      if (!from || !to) throw new Error("線の接続先が存在しません");
      return {
        used: engine.isEdgeUsed(index),
        locked: edge.lockId!==undefined && !snapshot.acquiredKeys.has(edge.lockId),
        coordinates: {
          x1: String(from.x), y1: String(-from.y),
          x2: String(to.x), y2: String(-to.y),
        },
      };
    });
    for (const layer of ["outer", "middle", "inner"]) {
      for (const segment of segments) {
        if(segment.locked) continue;
        board.appendChild(createSvgElement("line", {
          ...segment.coordinates,
          class: `edge-glow glow-${layer}${segment.used ? " glow-used" : ""}`,
          "aria-hidden": "true",
        }));
      }
    }
    for (const segment of segments) {
      if(segment.locked){
        board.appendChild(createSvgElement("line", {...segment.coordinates, stroke:"#8de0c2", "stroke-width":"2.5", "stroke-dasharray":"5 5", "vector-effect":"non-scaling-stroke"}));
        continue;
      }
      board.appendChild(createSvgElement("line", {
        ...segment.coordinates,
        class: segment.used ? "edge used" : "edge",
      }));
    }

    if (hint?.kind === "edge") {
      const segment = segments[hint.edgeIndex];
      if (segment && !segment.used) {
        for (const [width, opacity] of [[15, .12], [8, .3], [3, 1]]) {
          const line = createSvgElement("line", {...segment.coordinates, stroke: width === 3 ? "#fff0bc" : "#ffd166", "stroke-width": String(width), opacity: String(opacity), "vector-effect": "non-scaling-stroke", "stroke-linecap": "round", "pointer-events": "none"});
          board.appendChild(line);
        }
      }
    }
    for (const [i, edge] of puzzle.edges.entries()) {
      if(edge.lockId!==undefined && !snapshot.acquiredKeys.has(edge.lockId)){
        const a=nodes.get(edge.from)!,b=nodes.get(edge.to)!;
        const x=(a.x+b.x)/2,y=-(a.y+b.y)/2,r=span*.045;
        board.appendChild(createSvgElement("rect",{x:String(x-r),y:String(y-r),width:String(2*r),height:String(2*r),rx:String(r*.25),fill:"#173c33",stroke:"#8de0c2","stroke-width":"1","vector-effect":"non-scaling-stroke","pointer-events":"none"}));
        const label=createSvgElement("text",{x:String(x),y:String(y),"text-anchor":"middle","dominant-baseline":"central","font-size":String(r*1.2),fill:"#8de0c2","pointer-events":"none"});label.textContent=edge.lockId;board.appendChild(label);
      }
      if (!edge.direction || engine.isEdgeUsed(i)) continue;
      const a=nodes.get(edge.direction==='forward'?edge.from:edge.to)!;
      const b=nodes.get(edge.direction==='forward'?edge.to:edge.from)!;
      const dx=b.x-a.x, dy=a.y-b.y, len=Math.hypot(dx,dy);
      if(!len)continue;
      const ux=dx/len,uy=dy/len, x=(a.x+b.x)/2,y=-(a.y+b.y)/2, w=size*.025;
      board.appendChild(createSvgElement('path',{d:`M ${x-ux*w-uy*w} ${y-uy*w+ux*w} L ${x+ux*w} ${y+uy*w} L ${x-ux*w+uy*w} ${y-uy*w-ux*w}`,fill:'none',stroke:'#ff80b6','stroke-width':'2.5','stroke-linecap':'round','stroke-linejoin':'round','vector-effect':'non-scaling-stroke','pointer-events':'none'}));
    }
    // 仮の追従線は確定線の上、点の下に配置する。
    previewLines = ["outer", "middle", "inner", "core"].map(layer => {
      const line = createSvgElement("line", {
        class: layer === "core" ? "edge used preview-line" : `edge-glow glow-${layer} glow-used preview-line`,
        "aria-hidden": "true",
      });
      line.style.display = "none";
      board.appendChild(line);
      return line;
    });

    const nextOrder = engine.snapshot.nextOrder;
    // 点を描画
    for (const node of puzzle.nodes) {
      const current = engine.currentNode === node.id;

      const circle = createSvgElement("circle", {
        cx: String(node.x),
        cy: String(-node.y),
        r: current ? "0.06" : "0.045",
        class: current ? "node current" : "node",
      });



      if (hint?.kind === "start" && hint.nodeId === node.id) {
        for (const [radius, opacity] of [[.11,.12],[.08,.3]]) {
          board.appendChild(createSvgElement("circle", {cx:String(node.x),cy:String(-node.y),r:String(radius),fill:"#ffd166",opacity:String(opacity),"pointer-events":"none"}));
        }
        circle.style.fill = "#fff0bc";
        circle.style.stroke = "#ffd166";
      }
      if(node.order!==undefined){
        const achieved=node.order<nextOrder, next=node.order===nextOrder;
        const radius=span*.045;
        circle.setAttribute("r",String(radius));
        circle.style.fill=achieved?"#30283c":next?"#66501e":"#20182d";
        circle.style.stroke=current?"var(--trail-point)":"#ffd166";
        circle.style.opacity=achieved||next||current?"1":"0.65";
        if(next)board.appendChild(createSvgElement("circle",{cx:String(node.x),cy:String(-node.y),r:String(radius*1.5),fill:"#ffd166",opacity:"0.16","pointer-events":"none"}));
        board.appendChild(circle);
        const label=createSvgElement("text",{x:String(node.x),y:String(-node.y),"text-anchor":"middle","dominant-baseline":"central","font-size":String(radius*1.25),fill:achieved?"#c9b6dd":"#ffd166","pointer-events":"none"});
        label.textContent=achieved?"✓":String(node.order);board.appendChild(label);
      }else if(node.keyId!==undefined && !snapshot.acquiredKeys.has(node.keyId)){
        const r=span*.045;circle.setAttribute("r",String(r));circle.style.fill="#173c33";circle.style.stroke="#8de0c2";board.appendChild(circle);
        const label=createSvgElement("text",{x:String(node.x),y:String(-node.y),"text-anchor":"middle","dominant-baseline":"central","font-size":String(r*1.2),fill:"#8de0c2","pointer-events":"none"});label.textContent=node.keyId;board.appendChild(label);
      }else if(node.warpId!==undefined && !snapshot.usedPortals.has(node.warpId)){
        const r=span*.045;
        board.appendChild(createSvgElement("circle",{cx:String(node.x),cy:String(-node.y),r:String(r*1.6),fill:"#63e6dc",opacity:"0.15","pointer-events":"none"}));
        circle.setAttribute("r",String(r));circle.style.fill="#153a43";circle.style.stroke="#63e6dc";board.appendChild(circle);
        const label=createSvgElement("text",{x:String(node.x),y:String(-node.y),"text-anchor":"middle","dominant-baseline":"central","font-size":String(r*1.1),fill:"#63e6dc","pointer-events":"none"});label.textContent=node.warpId;board.appendChild(label);
      }else board.appendChild(circle);
    }

    const portalProgress=container.querySelector("#portal-progress");
    if(portalProgress)portalProgress.textContent=`PORTALS ${snapshot.usedPortals.size} / ${portalCount}`;
    const keyProgress=container.querySelector("#access-progress");
    if(keyProgress)keyProgress.textContent=`KEYS ${snapshot.acquiredKeys.size} / ${keyCount}`;
    const orderProgress=container.querySelector("#sequence-progress");
    if(orderProgress)orderProgress.textContent=`ORDER ${nextOrder-1} / ${orderCount}`;
    showProgress();

    container.querySelector("#undo-stock")!.textContent = competition ? String(undoCount) : String(undoStock ?? "--");
    undoButton.disabled =
      (!competition && (undoStock === null || undoStock <= 0 || ranking)) ||
      engine.state === "READY" ||
      engine.state === "CLEARED" ||
      engine.progress === 0 ||
      activePointer !== null ||
      (!competition && puzzle.rules?.undoLimit != null && undoCount >= puzzle.rules.undoLimit);

    container.querySelector("#hint-stock")!.textContent = competition ? String(2-hints) : String(hintStock ?? "--");
    hintButton.disabled = (competition !== undefined && hints >= 2) || (!competition && (ranking || hintStock === null || hintStock <= 0)) || activePointer !== null || engine.state === "CLEARED" || hint !== null;
    if (engine.state === "CLEARED") {
      messageElement.textContent = tr("クリア！","PERFECT FLOW");
      messageElement.dataset.flow = "cleared";
      messageElement.style.color = "#ffe2a3";
    } else if (engine.isDeadEnd) {
      messageElement.textContent = tr("行き止まり！ 1手戻すかリトライ","Dead end! Undo or retry.");
      messageElement.dataset.flow = "notice";
      messageElement.style.color = "#ffd166";
    } else if (engine.state === "WAITING") {
      messageElement.textContent = tr("続きの点からなぞろう","CONTINUE YOUR STROKE");
      messageElement.dataset.flow = "waiting";
      messageElement.style.color = "#ff92c5";
    } else if (engine.state === "DRAWING") {
      messageElement.textContent = "";
      messageElement.dataset.flow = "drawing";
      messageElement.style.color = "";
    } else {
      messageElement.textContent = tr("タッチして開始","TOUCH TO BEGIN");
      messageElement.dataset.flow = "ready";
      messageElement.style.color = "";
    }

    updateTimer();
  }

  // 指やマウスの位置から最も近い点を探す
  function findNode(event: PointerEvent): number | null {
    const matrix = board.getScreenCTM();
    if (!matrix) return null;

    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      matrix.inverse(),
    );

    // 画面上で約24px以内なら点に触れたと判定
    const scale = Math.hypot(matrix.a, matrix.b);
    const hitRadius = scale > 0 ? 24 / scale : 0.1;

    let closestId: number | null = null;
    let closestDistance = Infinity;

    for (const node of puzzle.nodes) {
      const distance = Math.hypot(point.x - node.x, point.y + node.y);

      if (distance < closestDistance) {
        closestDistance = distance;
        closestId = node.id;
      }
    }

    return closestDistance <= hitRadius ? closestId : null;
  }

  function movePointer(event: PointerEvent): void {
    if (activePointer !== event.pointerId) return;

    const nodeId = findNode(event);
    const keysBefore = engine.snapshot.acquiredKeys.size;
    if (nodeId !== null && engine.moveTo(nodeId)) {
      proof("m",nodeId);
      if (competition) { for (const i of engine.snapshot.usedEdges) credited.add(i); competition.onScore(credited.size * 137); }
      sound.point(engine.progress);
      if (engine.snapshot.acquiredKeys.size > keysBefore) sound.access();
      if (engine.isDeadEnd) sound.deadEnd();
      hint = null;
      const warped=engine.currentNode!==nodeId;
      if(warped){
        sound.portal();
        activePointer=null;
        engine.release();
        if(board.hasPointerCapture(event.pointerId))board.releasePointerCapture(event.pointerId);
      }
      if (engine.state === "CLEARED") {
        finalElapsed = elapsedMs();
        activePointer = null;

        if (!clearNotified) {
          clearNotified = true;

          const result: PlayResult = {
            puzzleId: puzzle.id,
            clearTimeMs: finalElapsed,
            undoCount,
            hintUsed,
          };

          draw();
          if (board.hasPointerCapture(event.pointerId)) board.releasePointerCapture(event.pointerId);
          if (competition) competition.onClear(result, hints, retries); else onClear?.(result);
          return;
        }
      }
      draw();
      if(warped && engine.state!=="CLEARED" && !engine.isDeadEnd) messageElement.textContent=tr("ワープ完了！ 光っている点から再開","Warp complete! Resume from the glowing node.");
    }
    updatePreview(event);
  }

  board.addEventListener("pointerdown", (event) => {
    if (savingItem || !storageHealthy() || activePointer !== null) return;

    const nodeId = findNode(event);
    if (nodeId === null) return;

    let accepted = false;

    if (engine.state === "READY") {
      accepted = engine.start(nodeId);
      if (accepted) { proof("s",nodeId); hint = null; sound.start(engine.progress); }
    } else if (engine.state === "WAITING") {
      accepted = engine.resume(nodeId);
    }

    if (!accepted) {
      if(engine.state==="READY" && nodes.get(nodeId)?.warpId!==undefined) messageElement.textContent=tr("ワープ地点以外からスタートしてください","Start from a non-portal node.");
      return;
    }

    if (startedAt === null) {
      startedAt = performance.now();
      if(puzzle.stageId) { try { recordAttempt(puzzle.stageId, (puzzle.domain?loadChallenge():loadProgress()).some(r=>r.puzzleId===puzzle.stageId)); } catch(error) { console.error(error); } }
    }

    activePointer = event.pointerId;

    board.setPointerCapture(event.pointerId);

    draw();
    updatePreview(event);
  });

  board.addEventListener("pointermove", movePointer);

  function releasePointer(event: PointerEvent): void {
    if (activePointer !== event.pointerId) return;

    // 指を離した位置も最後に判定
    if (event.type === "pointerup") movePointer(event);
    if(activePointer!==event.pointerId)return;

    activePointer = null;
    engine.release();

    if (board.hasPointerCapture(event.pointerId)) {
      board.releasePointerCapture(event.pointerId);
    }

    draw();
  }

  board.addEventListener("pointerup", releasePointer);
  board.addEventListener("pointercancel", releasePointer);
  board.addEventListener("lostpointercapture", releasePointer);

  undoButton.addEventListener("click", async () => {
    if (savingItem || !storageHealthy() || activePointer !== null) return;

    const limit = competition ? null : puzzle.rules?.undoLimit ?? null;

    if (limit !== null && undoCount >= limit) {
      return;
    }

    if (undoButton.disabled || engine.state !== "WAITING" || engine.progress === 0 || !engine.canUndo) return;

    if (competition) { if (engine.undo()) { proof("u"); undoCount++; sound.undo(engine.progress); hint = null; } draw(); return; }
    // Await durable item consumption before applying the game effect.
    savingItem=true;container.inert=true;
    try {
      if (!playerManager.spend("undo")) {
        undoStock = 0;
        draw();
        return;
      }
      await flushStorage();
      if (!container.isConnected) return;
    } catch (error) {
      console.error("UNDO payment failed", error);
      undoStock = null;
      draw();
      messageElement.textContent = tr("アイテムの保存に失敗しました","Failed to save item usage.");
      return;
    } finally { savingItem=false; if(storageHealthy())container.inert=false; }
    if (engine.undo()) {
      undoCount++;
      sound.undo(engine.progress);
      hint = null;
    } else {
      // Unexpected rejection after durable consumption: never turn paid stock into free stock.
      messageElement.textContent=tr("UNDO操作が完了しませんでした。","Undo could not be completed.");
    }
    try { undoStock = playerManager.count("undo"); }
    catch (error) { undoStock = null; console.error(error); }

    draw();
  });

  hintButton.addEventListener("click", async () => {
    if (savingItem || !storageHealthy() || hintButton.disabled || (!competition && ranking) || activePointer !== null || engine.state === "CLEARED" || hint) return;
    let next: PuzzleHint | null;
    try { next = findHint(puzzle, engine.currentNode, i => engine.isEdgeUsed(i), engine.snapshot); } catch (error) { messageElement.textContent = error instanceof Error && error.message === "HINT_SEARCH_LIMIT" ? tr("HINT探索上限に達しました（消費なし）","Hint search limit reached (no item used).") : tr("HINT探索に失敗しました（消費なし）","Hint search failed (no item used)."); return; }
    if (!next) {
      messageElement.textContent = tr("クリア可能な経路がありません。UNDOまたはRETRYしてください","No solution remains. Undo or retry.");
      messageElement.style.color = "#ffd166";
      return;
    }
    if (competition) { proof("h"); hint = next; hints++; hintUsed = true; sound.hint(); draw(); return; }
    savingItem=true;container.inert=true;
    try {
      if (!playerManager.spend("hint")) { hintStock = 0; draw(); return; }
      await flushStorage();
      if(!container.isConnected)return;
      hint = next;
      hintUsed = true;
      sound.hint();
      hintStock = Math.max(0, (hintStock ?? 1) - 1);
      try { hintStock = playerManager.count("hint"); } catch (error) { console.error(error); }
      draw();
    } catch (error) {
      console.error(error);
      messageElement.textContent = tr("ヒントの保存に失敗しました","Failed to save hint usage.");
    } finally { savingItem=false; if(storageHealthy())container.inert=false; }
  });

  retryButton.addEventListener("click", () => {
    if (savingItem || !storageHealthy() || activePointer !== null || engine.state === "CLEARED") return;

    engine.retry();
    sound.retry();
    hint = null;

    if (competition) { proof("r"); retries++; draw(); return; }
    elapsedBefore = 0;
    startedAt = null;
    finalElapsed = null;
    undoCount = 0;
    hintUsed = false;
    clearNotified = false;

    draw();
  });

  // 画面が表示されている間、タイマーを更新
  let animationId = 0;

  function tick(): void {
    if (!board.isConnected) return;

    updateTimer();
    animationId = requestAnimationFrame(tick);
  }

  if (competition) { container.querySelector("#undo-button span:last-child")!.firstChild!.textContent = "UNDO · "; container.querySelector("#hint-button span:last-child")!.firstChild!.textContent = "HINT · "; }
  draw();
  animationId = requestAnimationFrame(tick);

  // 将来の画面遷移時に使うため保持
  void animationId;
}
