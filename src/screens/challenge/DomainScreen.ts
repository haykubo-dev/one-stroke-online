import { mountStageDetail } from "../shared/StageDetailModal";
import {galleryHeader,galleryOrbit,gallerySummary} from "../shared/StageGallery";
import { stageAccess } from "../../features/puzzle/stageAccess";
import { loadProgress } from "../../features/puzzle/challengeProgress";
import { mountHeader, mountFooter, type MenuNavigation } from "../shared/Navigation";
import type { ChallengeDomain } from "./ChallengeScreen";
import { challengeStages, type StageEntry, type Difficulty } from "../../features/puzzle/puzzleCatalog";

const settings = {
 VECTOR: ["#ff80b6", "矢印のある線は指定方向にのみ通過できます。"],
 SEQUENCE: ["#ffd166", "番号付きの点を指定順序で訪問します。"],
 ACCESS: ["#8de0c2", "鍵を取得すると対応する線が解錠されます。"],
 PORTAL: ["#63e6dc", "転移地点に到達すると対応地点へ強制転移します。各ペアは一度のみ使用でき、開始点にはできません。"],
 NEXUS: ["#c4a1ff", "複数のギミックを組み合わせた問題です。"],
} as const;
const levels: Difficulty[] = ["BEGINNER", "NORMAL", "HARD", "EXPERT", "MASTER"];
type Options = { navigate: MenuNavigation; domain: ChallengeDomain; onBack: () => void; onSelectStage: (stage: StageEntry) => void; message?: string };
export function createDomainScreen(container: HTMLElement, options: Options): void {
  container.replaceChildren();
  const counts = options.domain === "NEXUS" ? [0,5,15,20,10] : [3,3,3,3,3];
  const DIFFICULTIES = levels.filter((_,i) => counts[i] > 0);
  const stagesForDomain = challengeStages(options.domain);
  // Challenge progress persistence and puzzle files will be connected with the engine.
  const records = loadProgress().filter(r=>stagesForDomain.some(s=>s.id===r.puzzleId));
  const clearedIds = new Set(records.map(r=>r.puzzleId));
  const {count: clearedCount, difficultyUnlocked: isDifficultyUnlocked, unlocked: isStageUnlocked, playable} = stageAccess(stagesForDomain, clearedIds, false);
  const requirementText = (difficulty: Difficulty) => {
    const prev = DIFFICULTIES[DIFFICULTIES.indexOf(difficulty)-1];
    return `${prev}を全${stagesForDomain.filter(s=>s.difficulty===prev).length}問クリアで解放`;
  };
  const root = document.createElement("main");
  root.className = "classic-screen neon-classic neon-gallery domain-screen";
  root.style.setProperty("--domain-color", settings[options.domain][0]);
  root.innerHTML = `
    <nav class="domain-breadcrumb" aria-label="Breadcrumb">
      <button type="button" class="domain-breadcrumb-back" aria-label="Back to Challenge"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg>CHALLENGE</button>
      <svg class="domain-breadcrumb-separator" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg>
      <span aria-current="page">${options.domain}</span>
    </nav>
    <header class="classic-header">
      <p class="classic-eyebrow">✦ FIND YOUR FLOW ✦</p>
      <h1>${options.domain}</h1>
      <p>${stagesForDomain.length} STAGES</p>
      <details class="domain-help"><summary>HOW TO PLAY</summary><p>${settings[options.domain][1]} すべての線を一度ずつ通過するとクリアです。</p></details>
      ${gallerySummary(clearedIds.size,stagesForDomain.length,records.reduce((sum,r)=>sum+r.bestStars,0))}
    </header>
    <div class="classic-list"></div>
`;
  const list = root.querySelector<HTMLElement>(".classic-list")!;
  const showDetail = mountStageDetail(root);
  const recordMap = new Map(records.map(record => [record.puzzleId, record]));

  function stars(count: number): string {
    return Array.from({ length: 3 }, (_, i) =>
      `<span class="${i < count ? "earned" : "empty"}">${i < count ? "★" : "☆"}</span>`
    ).join("");
  }
  function select(stage: StageEntry): void {
    if (!isStageUnlocked(stage)) return;
    void showDetail({stage, record: recordMap.get(stage.id), playable: playable(stage), domain: options.domain, help: settings[options.domain][1], onPlay: () => options.onSelectStage(stage)});
  }
  root.querySelector(".domain-breadcrumb-back")!.addEventListener("click", () => options.onBack());

  for (const difficulty of DIFFICULTIES) {
    const stages = stagesForDomain.filter(stage => stage.difficulty === difficulty);
    const unlocked = isDifficultyUnlocked(difficulty);
    const section = document.createElement("details");
    section.className = `classic-section${unlocked ? "" : " is-locked-section"}`;
    section.innerHTML = galleryHeader(difficulty,clearedCount(difficulty),stages.length,!unlocked);
    section.dataset.difficulty=difficulty;
    if (!unlocked) {
      const condition = document.createElement("p");
      condition.className = "classic-unlock-condition";
      condition.textContent = requirementText(difficulty);
      section.append(condition);
    } else {
      const grid = document.createElement("div");
      grid.className = "classic-grid";
      for (const stage of stages) {
        const button = document.createElement("button");
        const record = recordMap.get(stage.id);
        const locked = !isStageUnlocked(stage);
        button.type = "button";
        button.className = `classic-stage ${locked ? "is-locked" : !stage.file ? "is-unavailable" : record ? "is-cleared" : "is-playable"}`;
        button.disabled = locked;
        const number = String(stage.stage).padStart(3, "0");
        button.innerHTML = `${galleryOrbit(number,locked,Boolean(record))}<span class="classic-tile-stars">${locked ? "—" : !stage.file ? "SOON" : stars(record?.bestStars ?? 0)}</span>`;
        button.setAttribute("aria-label", `Stage ${number}, ${locked ? "locked" : !stage.file ? "coming soon" : record ? `${record.bestStars} stars, cleared` : "not cleared"}`);
        button.setAttribute("aria-haspopup", "dialog");
        button.addEventListener("click", () => select(stage));
        grid.append(button);
      }
      section.append(grid);
    }
    list.append(section);
  }
  if (typeof options.message === "string" && options.message) {
    const notice = document.createElement("p");
    notice.className = "classic-resource-notice";
    notice.setAttribute("role", "status");
    notice.textContent = options.message;
    root.querySelector(".classic-header")!.after(notice);
  }
  container.append(root);
  mountHeader(root,()=>options.navigate('home'),()=>options.navigate('shop'));
  mountFooter(root,null,options.navigate);
  const initial = stagesForDomain.find(stage => playable(stage) && !clearedIds.has(stage.id)) ?? stagesForDomain.find(playable) ?? stagesForDomain.find(isStageUnlocked);
  if (initial) {
    const section = list.querySelector<HTMLDetailsElement>(`[data-difficulty="${initial.difficulty}"]`);
    if(section) section.open=true;
  }

}
