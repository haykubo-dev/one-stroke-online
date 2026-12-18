import { mountStageDetail } from "../shared/StageDetailModal";
import {galleryHeader,galleryOrbit,gallerySummary} from "../shared/StageGallery";
import { stageAccess } from "../../features/puzzle/stageAccess";
import { mountHeader, mountFooter, type MenuNavigation } from "../shared/Navigation";
import { loadProgress } from "../../features/puzzle/progressStorage";
import {
  CLASSIC_STAGES,
  type StageEntry,
  type Difficulty,
} from "../../features/puzzle/puzzleCatalog";

type ClassicScreenOptions = {
  navigate: MenuNavigation;
  onSelectStage: (stage: StageEntry) => void;
  onBack: () => void;
  message?: string;
};

const DIFFICULTIES: Difficulty[] = [
  "BEGINNER",
  "NORMAL",
  "HARD",
  "EXPERT",
  "MASTER",
];

const UNLOCK_REQUIREMENTS: Record<
  Difficulty,
  { difficulty: Difficulty; count: number } | null
> = {
  BEGINNER: null,
  NORMAL: { difficulty: "BEGINNER", count: 5 },
  HARD: { difficulty: "NORMAL", count: 5 },
  EXPERT: { difficulty: "HARD", count: 5 },
  MASTER: null,
};

export function createClassicScreen(
  container: HTMLElement,
  options: ClassicScreenOptions,
): void {
  container.replaceChildren();

  const records = loadProgress().filter(record => CLASSIC_STAGES.some(stage => stage.id === record.puzzleId));
  const clearedIds = new Set(records.map((r) => r.puzzleId));

  const {count: clearedCount, difficultyUnlocked: isDifficultyUnlocked, unlocked: isStageUnlocked, playable} = stageAccess(CLASSIC_STAGES, clearedIds, true);
  function requirementText(difficulty: Difficulty): string {
    if (difficulty === "BEGINNER") {
      return "最初から解放";
    }

    if (difficulty === "MASTER") {
      return "BEGINNER〜EXPERT 全85問クリアで解放";
    }

    const requirement = UNLOCK_REQUIREMENTS[difficulty]!;

    return `${requirement.difficulty}を${requirement.count}問クリアで解放`;
  }

  const root = document.createElement("main");
  root.className = "classic-screen neon-classic neon-gallery";
  root.innerHTML = `
    <header class="classic-header">
      <p class="classic-eyebrow">✦ FIND YOUR FLOW ✦</p>
      <h1>CLASSIC</h1>
      ${gallerySummary(clearedIds.size,CLASSIC_STAGES.length,records.reduce((sum,r)=>sum+r.bestStars,0))}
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
    void showDetail({stage, record: recordMap.get(stage.id), playable: playable(stage), onPlay: () => options.onSelectStage(stage)});
  }

  for (const difficulty of DIFFICULTIES) {
    const stages = CLASSIC_STAGES.filter(stage => stage.difficulty === difficulty);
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
  if (options.message) {
    const notice = document.createElement("p");
    notice.className = "classic-resource-notice";
    notice.setAttribute("role", "status");
    notice.textContent = options.message;
    root.querySelector(".classic-header")!.after(notice);
  }
  container.append(root);
  mountHeader(root,()=>options.navigate('home'),()=>options.navigate('shop'));
  mountFooter(root,null,options.navigate);
  const initial = CLASSIC_STAGES.find(stage => playable(stage) && !clearedIds.has(stage.id)) ?? CLASSIC_STAGES.find(playable) ?? CLASSIC_STAGES.find(isStageUnlocked);
  if (initial) {
    const section = list.querySelector<HTMLDetailsElement>(`[data-difficulty="${initial.difficulty}"]`);
    if(section) section.open=true;
  }

}
