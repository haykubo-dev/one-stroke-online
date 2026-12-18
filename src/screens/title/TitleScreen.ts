import "./title-prompt.css";
export function createTitleScreen(container: HTMLElement, onStart: () => void): void {
  const root = document.createElement("main");
  root.className = "home-screen title-screen";
  root.innerHTML = ` <button type="button" class="title-tap" aria-label="Touch to start"><span class="home-content">      <span class="home-header">
        <span class="home-eyebrow">✦ FIND YOUR FLOW ✦</span>
        <span class="title-heading"><span>ONE STROKE</span>ONLINE</span>
        <span class="home-tagline">一筆書きパズル</span>
      </span>

      <span class="home-art" aria-hidden="true">
        <svg viewBox="0 0 320 180">
          <g fill="none" class="home-art-base">
            <path d="M60 125 L115 35 L205 40 L260 125
                     L160 150 L60 125 L205 40
                     L160 150 L115 35 L260 125"/>
          </g>

          <path
            d="M60 125 L115 35 L205 40 L260 125 L160 150"
            fill="none"
            class="home-art-trail"
            stroke-width="3"
            stroke-linecap="round"
          />

          <g class="home-art-nodes">
            <circle cx="60" cy="125" r="5"/>
            <circle cx="115" cy="35" r="5"/>
            <circle cx="205" cy="40" r="5"/>
            <circle cx="260" cy="125" r="5"/>
          </g>

          <circle cx="160" cy="150" r="6" class="home-art-current"/>
        </svg>
      </span>

<span class="title-start">TOUCH TO START</span></span></button>`;
  container.replaceChildren(root);
  root.querySelector("button")!.addEventListener("click", onStart, { once: true });
}
