import { createRankingHome } from "./screens/ranking/RankingHome";
import { createRankingScreen } from "./screens/ranking/RankingScreen";
import { newId } from "./features/storage/repository";
import { createRegisterScreen } from "./screens/register/RegisterScreen";
import { sound } from "./features/audio/sound";
import {
  commitClear,
  recoverPendingClear,
} from "./features/puzzle/clearCommit";
import { stageAccess } from "./features/puzzle/stageAccess";
import { createShopScreen } from "./screens/shop/ShopScreen";
import { createSettingsScreen } from "./screens/settings/SettingsScreen";
import "./styles/shop-settings.css";
import { createProfileScreen } from "./screens/profile/ProfileScreen";
import { createRecordsScreen } from "./screens/records/RecordsScreen";
import "./styles/account.css";
import {
  mountHeader,
  mountFooter,
  type MenuPage,
} from "./screens/shared/Navigation";
import {
  nexusUnlockCount,
  loadProgress as loadChallengeProgress,
} from "./features/puzzle/challengeProgress";
import { createDomainScreen } from "./screens/challenge/DomainScreen";
import "./styles/domain.css";
import {
  createChallengeScreen,
  type ChallengeDomain,
} from "./screens/challenge/ChallengeScreen";
import { playerManager } from "./features/player/playerManager";
import "./styles/main.css";
import "./styles/neon.css";
import "./styles/result.css";
import "./styles/dashboard.css";
import "./styles/challenge.css";
import "./styles/common.css";
import "./styles/midnight-velvet.css";
import { createTitleScreen } from "./screens/title/TitleScreen";
import { createResultScreen } from "./screens/result/ResultScreen";
import {
  CLASSIC_STAGES,
  refreshCatalog,
  challengeStages,
  currentSeason,
} from "./features/puzzle/puzzleCatalog";

import { loadPuzzle } from "./services/puzzleLoader";
import { summarizeHomeProgress } from "./screens/home/homeProgress";
import { createHomeScreen } from "./screens/home/HomeScreen";
import { createClassicScreen } from "./screens/classic/ClassicScreen";
import { createPlayScreen } from "./screens/play/PlayScreen";
import { evaluateStars } from "./features/puzzle/starEvaluator";
import { loadProgress } from "./features/puzzle/progressStorage";
import type { StageEntry } from "./features/puzzle/puzzleCatalog";

async function main(skipPoC = false): Promise<void> {
  const app = document.querySelector<HTMLElement>("#app");

  if (!app) {
    throw new Error("#app が見つかりません");
  }
  // SQLite Technical PoC
  if (!skipPoC && import.meta.env.VITE_SQLITE_POC === "true") {
    const { mountSQLitePoCConsole } = await import("./poc/sqliteConsole.poc");

    mountSQLitePoCConsole(() => main(true));
    return;
  }
  sound.init();
  let navigation = 0;

  function navigate(
    page: MenuPage,
    recordMode?: "CLASSIC" | "CHALLENGE" | "RANKING",
  ): void {
    sound.setTrack("lounge");
    if (page === "home") {
      showHome();
      return;
    }
    navigation++;
    const root = document.createElement("main");
    root.className = "dashboard-screen common-placeholder";
    if (page === "profile") createProfileScreen(root);
    else if (page === "records") createRecordsScreen(root, recordMode);
    else if (page === "shop") createShopScreen(root);
    else if (page === "settings") createSettingsScreen(root);
    app!.replaceChildren(root);
    mountHeader(
      root,
      showHome,
      page === "shop" ? undefined : () => navigate("shop"),
    );
    mountFooter(root, page, navigate);
    window.scrollTo(0, 0);
  }

  function showHome(): void {
    sound.setTrack("lounge");
    navigation++;
    createHomeScreen(app!, {
      navigate,
      onClassic: () => showClassic(),
      onChallenge: showChallenge,
      onRanking: showRankingHome,
      classic: summarizeHomeProgress(CLASSIC_STAGES, loadProgress()),
      challenge: summarizeHomeProgress(
        ["VECTOR", "SEQUENCE", "ACCESS", "PORTAL", "NEXUS"].flatMap(
          challengeStages,
        ),
        loadChallengeProgress(),
      ),
      season: currentSeason,
    });
  }

  function showRankingHome(): void {
    navigation++;
    sound.setTrack("lounge");
    createRankingHome(
      app!,
      navigate,
      showHome,
      (kind) => {
        navigation++;
        createRankingScreen(app!, kind, navigate, showRankingHome);
      },
      () => navigate("records", "RANKING"),
    );
  }

  function showChallenge(): void {
    sound.setTrack("lounge");
    navigation++;
    createChallengeScreen(app!, {
      navigate,
      onBack: showHome,
      onSelectDomain: showDomain,
      onRecords: () => navigate("records", "CHALLENGE"),
    });
  }

  function showDomain(domain: ChallengeDomain, message = ""): void {
    sound.setTrack("lounge");
    if (domain === "NEXUS" && nexusUnlockCount() !== 12) {
      showChallenge();
      return;
    }
    navigation++;
    createDomainScreen(app!, {
      navigate,
      domain,
      message,
      onBack: showChallenge,
      onSelectStage: (stage) => {
        void showPlay(stage, domain);
      },
    });
    window.scrollTo(0, 0);
  }

  function showClassic(message = ""): void {
    sound.setTrack("lounge");
    navigation++;
    createClassicScreen(app!, {
      navigate,
      onBack: showHome,
      message,
      onSelectStage: (stage) => {
        void showPlay(stage);
      },
    });
  }

  async function showPlay(
    stage: StageEntry,
    domain?: ChallengeDomain,
  ): Promise<void> {
    if (!stage.file) return;
    if (domain === "NEXUS" && nexusUnlockCount() !== 12) {
      showChallenge();
      return;
    }

    const records = domain ? loadChallengeProgress : loadProgress;
    try {
      recoverPendingClear();
    } catch (error) {
      console.error(error);
      window.alert(
        "未保存のクリア記録を復元できません。再読み込みしてください。",
      );
      return;
    }
    const back = (message = "") =>
      domain ? showDomain(domain, message) : showClassic(message);
    const stages = domain ? challengeStages(domain) : CLASSIC_STAGES;
    const access = stageAccess(
      stages,
      new Set(records().map((r) => r.puzzleId)),
      !domain,
    );
    if (
      !stages.some((s) => s.id === stage.id && s.file === stage.file) ||
      !access.playable(stage)
    ) {
      back("このステージは未解放です");
      return;
    }
    if (
      !records().some((r) => r.puzzleId === stage.id) &&
      playerManager.get().resources.stamina < 1
    ) {
      back("NOT ENOUGH STAMINA · 回復までお待ちください");
      return;
    }
    const token = ++navigation;
    app!.textContent = "問題を読み込み中...";

    try {
      const puzzle = await loadPuzzle(stage, domain);

      if (token !== navigation) return;
      const outgoing = document.createElement("div");
      outgoing.className = "result-fade-outgoing";
      app!.replaceChildren(outgoing);
      const clearId = newId();
      let handled = false;
      createPlayScreen(
        outgoing,
        puzzle,
        (result) => {
          if (token !== navigation || handled) return;
          handled = true;
          const previous = records().find((r) => r.puzzleId === stage.id);
          let saved = false;
          let growth:
            | ReturnType<typeof playerManager.recordClassicClear>
            | undefined;
          const criteria = puzzle.rules?.starCriteria;

          const stars = criteria ? evaluateStars(result, criteria) : 1;

          try {
            growth = commitClear({
              clearId,
              stageId: stage.id,
              difficulty: stage.difficulty,
              challenge: !!domain,
              result,
              stars,
              previousStars: previous?.bestStars ?? null,
            });
            saved = true;
          } catch (error) {
            console.error("クリア記録の保存に失敗:", error);
          }
          const best = saved
            ? records().find((r) => r.puzzleId === stage.id)
            : previous;
          const nextAccess = stageAccess(
            stages,
            new Set(records().map((r) => r.puzzleId)),
            !domain,
          );
          const next = stages.find(
            (s) =>
              s.seasonId === stage.seasonId &&
              s.difficulty === stage.difficulty &&
              s.stage === stage.stage + 1 &&
              nextAccess.playable(s),
          );
          const personalBest =
            saved &&
            (!previous || Math.round(result.clearTimeMs) < previous.bestTimeMs);
          if (domain === "NEXUS") sound.prism();
          else sound.effect("clear");
          const playRoot = app!.querySelector(".play-screen");
          playRoot?.classList.add("is-celebrating");
          app!
            .querySelectorAll<HTMLButtonElement>("button")
            .forEach((b) => (b.disabled = true));
          const reduced = matchMedia(
            "(prefers-reduced-motion: reduce)",
          ).matches;
          const showResult = (target: HTMLElement) => {
            createResultScreen(
              target,
              {
                stage,
                result,
                criteria,
                stars,
                personalBest,
                bestTimeMs: best?.bestTimeMs,
                saved,
                growth,
                onNext:
                  saved && next
                    ? () => {
                        void showPlay(next, domain);
                      }
                    : undefined,
                onRetry: () => {
                  void showPlay(stage, domain);
                },
                onStages: () => back(),
              },
              target === app,
            );
          };
          if (reduced) {
            showResult(app!);
            return;
          }
          // Keep the original PLAY layout in place throughout the fade.
          outgoing.inert = true;
          const incoming = document.createElement("div");
          incoming.className = "result-fade-incoming";
          incoming.inert = true;
          app!.append(incoming);
          showResult(incoming);
          // Let the final board and incoming layer paint before starting opacity animations.
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              if (token !== navigation || !incoming.isConnected) return;
              const fadeOut = outgoing.animate(
                [{ opacity: 1 }, { opacity: 0 }],
                {
                  duration: 650,
                  delay: 350,
                  easing: "ease-in-out",
                  fill: "both",
                },
              );
              const fadeIn = incoming.animate(
                [{ opacity: 0 }, { opacity: 1 }],
                {
                  duration: 800,
                  delay: 350,
                  easing: "ease-in-out",
                  fill: "both",
                },
              );
              void Promise.all([fadeOut.finished, fadeIn.finished])
                .then(() => {
                  if (token !== navigation || !incoming.isConnected) return;
                  outgoing.remove();
                  incoming.classList.add("is-settled");
                  incoming.inert = false;
                  window.scrollTo({ top: 0, left: 0, behavior: "instant" });
                  fadeIn.cancel();
                })
                .catch(() => {});
            }),
          );
        },
        stage.stage,
      );

      const backButton = document.createElement("button");
      backButton.type = "button";
      backButton.className = "play-crumb-back";
      backButton.textContent = domain ? `‹ CHALLENGE / ${domain}` : `‹ CLASSIC`;
      backButton.addEventListener("click", () => {
        if (window.confirm("プレイを終了してステージ一覧へ戻りますか？"))
          back();
      });

      const playRoot = outgoing.querySelector<HTMLElement>(".play-screen")!;
      mountHeader(playRoot, () => {
        if (window.confirm("プレイを終了してHOMEに戻りますか？")) showHome();
      });
      const crumb = document.createElement("nav");
      crumb.className = "play-breadcrumb";
      crumb.setAttribute("aria-label", "Stage navigation");
      const current = document.createElement("span");
      current.textContent = `› ${String(stage.stage).padStart(3, "0")}`;
      current.setAttribute("aria-current", "page");
      crumb.append(backButton, current);
      playRoot.querySelector(".common-header")!.after(crumb);
      // Charge only after loading and constructing the playable screen.
      if (!records().some((r) => r.puzzleId === stage.id)) {
        if (!playerManager.spend("stamina")) {
          back("NOT ENOUGH STAMINA · 回復までお待ちください");
          return;
        }
      }
      sound.setTrack(domain ? "challenge" : "classic");
    } catch (error) {
      if (token !== navigation) return;
      console.error(error);

      app!.textContent = "問題を読み込めませんでした。";

      const backButton = document.createElement("button");
      backButton.textContent = "← STAGES";
      backButton.addEventListener("click", () => back());

      app!.append(backButton);
    }
  }

  try {
    recoverPendingClear();
  } catch (error) {
    console.error(error);
    app.textContent =
      "未保存のクリア記録を復元できません。再読み込みしてください。";
    return;
  }
  try {
    await refreshCatalog();
  } catch (error) {
    console.error(error);
    app.textContent =
      "問題カタログがありません。STUDIOで移行・登録を実行してください。";
    return;
  }
  function start() {
    try {
      if (playerManager.get().profile.playerName === null) {
        createRegisterScreen(app!, showHome);
        return;
      }
      playerManager.markLogin();
      showHome();
    } catch (error) {
      console.error(error);
      app!.textContent =
        "保存データを読み込めません。データは削除されていません。";
    }
  }
  createTitleScreen(app, start);
}

void main();
