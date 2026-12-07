import "./style.css";

type Language = "zh" | "en";
const key = "f117-tactical-command-system:language:v1";

function initialLanguage(): Language {
  try {
    const saved = localStorage.getItem(key);
    return saved === "en" || (saved === null && localStorage.getItem("usaf-terminal:language") === '"en"') ? "en" : "zh";
  } catch {
    return "zh";
  }
}

const chapters = [
  {
    id: "f117",
    aircraft: "F-117",
    title: ["单机航线指挥", "Single-aircraft routing"],
    unit: ["美国空军", "U.S. AIR FORCE"],
    description: ["在有限情报下规划一架飞机的航线，完成任务并抵达撤离区。", "Plot one aircraft’s route with incomplete intelligence, complete the objective, and reach extraction."],
    theme: "stealth",
  },
  {
    id: "f35a",
    aircraft: "F-35A",
    title: ["多轮机群出动", "Multi-sortie command"],
    unit: ["美国空军", "U.S. AIR FORCE"],
    description: ["配置出动数量，分配多个目标。飞机返航整备后可自动执行下一轮指令。", "Assign aircraft across several objectives and set their orders for the next sortie after recovery."],
    theme: "fleet",
  },
  {
    id: "f35b",
    aircraft: "F-35B",
    title: ["分布式前进基地", "Forward base network"],
    unit: ["海军陆战队联合席位", "U.S. MARINE CORPS · JOINT STATION"],
    description: ["开放前进基地，预留跨基地回收位，并把有限的保障包送到下一轮出动地点。", "Open forward bases, reserve recovery elsewhere, and deliver limited service packs to where the next flight will depart."],
    theme: "bases",
  },
] as const;

let language = initialLanguage();
const root = document.getElementById("root")!;
const base = import.meta.env.DEV ? "./apps/" : "./";

function render() {
  const t = (zh: string, en: string) => language === "zh" ? zh : en;
  const title = t("美国空军战术指挥系统", "U.S. Air Force Tactical Command System");
  const heroTitle = language === "zh" ? "<span>美国空军</span><span>战术指挥系统</span>" : title;
  document.title = title;
  document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
  root.innerHTML = `
    <main class="portal">
      <header class="site-header">
        <span class="platform">${t("美国空军 · 航空指挥终端", "U.S. AIR FORCE · AIR OPERATIONS TERMINAL")}</span>
        <div class="languages" aria-label="Language / 语言">
          <button type="button" data-language="zh" aria-pressed="${language === "zh"}">简体中文</button>
          <button type="button" data-language="en" aria-pressed="${language === "en"}">English</button>
        </div>
      </header>
      <section class="intro">
        <div class="intro-copy">
          <h1>${heroTitle}</h1>
          <p>${t("选择你的指挥席位。", "Choose your command station.")}</p>
        </div>
        <div class="hero-plot" aria-hidden="true">
          <div class="plot-ring one"></div><div class="plot-ring two"></div><div class="plot-ring three"></div>
          <div class="plot-cross"></div><span class="plot-signal"></span>
        </div>
      </section>
      <section class="chapters" aria-label="${t("任务篇章", "Campaigns")}">
        ${chapters.map((chapter) => `
          <a class="chapter ${chapter.theme}" href="${base}${chapter.id}/">
            <span class="unit">${t(chapter.unit[0], chapter.unit[1])}</span>
            <span class="aircraft">${chapter.aircraft}</span>
            <span class="chapter-title">${t(chapter.title[0], chapter.title[1])}</span>
            <p>${t(chapter.description[0], chapter.description[1])}</p>
            <span class="enter"><span>${t("进入篇章", "Enter campaign")}</span><span aria-hidden="true">↗</span></span>
          </a>`).join("")}
      </section>
    </main>
  `;
}

root.addEventListener("click", (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-language]");
  if (!button) return;
  language = button.dataset.language === "en" ? "en" : "zh";
  try {
    localStorage.setItem(key, language);
  } catch {
    // 单次会话仍可切换语言。
  }
  render();
  root.querySelector<HTMLButtonElement>('[data-language="' + language + '"]')?.focus();
});

render();
