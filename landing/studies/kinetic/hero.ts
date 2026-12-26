const pin = '<circle r="15" fill="white"/><circle r="11" fill="#e4ff1a" stroke="#1d1d1f" stroke-width="5"/>';

function tiger() {
  return `
  <g fill="#ff9500">
    <!-- Curl of the tail, behind the haunch -->
    <path d="M253 612C85 715 30 601 53 519C81 424 177 486 109 514C75 528 101 633 218 547Z"/>
    <path fill="#1d1d1f" d="M53 519C81 424 177 486 109 514Q81 505 53 519M49 570Q68 552 100 550L109 566Q80 564 56 596M91 637Q90 594 127 575L148 576Q118 603 119 648M159 651Q144 607 176 569L195 559L186 644"/>
    <!-- Chest, flank and far foreleg -->
    <path d="M213 320Q106 426 148 535C58 605 154 716 248 695L458 694Q537 398 416 310Z"/>
    <path fill="#1d1d1f" d="M133 453L224 473L135 484M142 513L207 525L138 544M121 566L182 585L115 599M121 631L180 629L139 659M471 408L386 447L480 439M487 474L410 501L486 518"/>
    <path fill="white" d="M268 368C164 513 252 677 346 670C448 665 429 459 339 366Z"/>
    <path d="M195 410C173 478 168 587 195 661L281 662L272 425Z"/>
    <path fill="#1d1d1f" d="M181 483L241 506L178 513M179 546L231 561L181 575M186 604L236 611L192 632"/>
    <path fill="white" d="M173 696C130 616 297 605 303 676L303 696ZM323 696C285 615 459 612 457 696Z"/>
    <path d="M208 695L211 672M251 695L250 677M358 695L360 672M403 695L402 677" fill="none" stroke="#1d1d1f" stroke-width="7" stroke-linecap="round"/>

    <g transform="rotate(-10 277 240)">
      <path fill="#1d1d1f" d="M99 189C-9 53 173 4 202 125L361 131C419 -19 570 100 462 193Z"/>
      <path fill="#ff7eb6" d="M114 163C42 87 149 65 161 131M394 130C416 53 490 103 440 158"/>
      <path d="M46 293L81 265L53 251L85 232C83 57 448 24 467 234L498 257L470 269L506 302L469 300C444 451 100 450 83 299Z"/>
      <path fill="#1d1d1f" d="M168 115Q192 101 219 96L230 166ZM249 90Q276 85 307 89L275 177ZM336 94L389 113L322 165ZM88 203L155 231L82 235ZM65 261L152 271L97 293ZM112 353L162 338L135 371ZM458 196L389 228L467 234ZM488 264L390 263L450 297ZM438 354L388 333L413 373Z"/>
      <path fill="white" d="M141 312Q146 263 271 279Q407 254 409 318C418 427 132 438 141 312"/>
      <path fill="#1d1d1f" d="M217 310C201 415 341 410 331 310Z"/>
      <path fill="#ff7eb6" d="M244 369Q266 326 313 367Q282 401 244 369"/>
      <g fill="white" stroke="#1d1d1f" stroke-width="7">
        <path d="M164 311Q179 286 273 278Q383 263 383 310Q373 343 320 335Q286 332 274 306Q259 347 200 336Q177 332 164 311" stroke="none"/>
        <path d="M210 335Q263 339 274 305Q290 346 344 332" fill="none"/>
      </g>
      <path fill="#1d1d1f" d="M227 265Q271 252 320 266Q309 300 274 308Q249 304 227 265"/>
      ${[200,350].map(x => `<g transform="translate(${x} 226)">
        <ellipse rx="23" ry="34" fill="#1d1d1f"/>
        <circle cx="-9" cy="-12" r="7" fill="white"/>
      </g>`).join('')}
      <path fill="none" stroke="#1d1d1f" stroke-width="6" stroke-linecap="round" d="M150 297L14 276M142 314L24 328M399 289L534 268M411 308L525 325"/>
      <g fill="#1d1d1f">${[183,210,335,362].map(x => `<circle cx="${x}" cy="295" r="4"/><circle cx="${x+10}" cy="311" r="4"/>`).join('')}</g>
    </g>
  </g>`;
}

export function hero(): string {
  return `<section class="kinetic" aria-labelledby="kinetic-heading">
    <div class="kinetic-copy">
      <h1 id="kinetic-heading">Motion<br>Craft</h1>
      <p>Draw a motion. Make a character move. Build it out of cardboard.</p>
      <a class="action primary" href="../../app/?lesson=waving-arm">Open Waving arm <span aria-hidden="true">↗</span></a>
    </div>
    <div class="kinetic-toy">
      <svg viewBox="0 0 800 740" aria-label="Paper tiger with a four-bar linkage. Turn the crank to wave its paw." role="group">
        ${tiger()}
        <path id="wave-trail" fill="none" stroke="#7c3aed" stroke-width="7" stroke-linecap="round" stroke-dasharray="7 17"/>
        <g transform="translate(482 360)">
          <path d="M0 0V240" stroke="#8b5a2b" stroke-width="49" stroke-linecap="round"/>
          <path d="M0 0V240" stroke="#e7c48a" stroke-width="41" stroke-linecap="round"/>
          ${Array.from({length:7},(_,i)=>`<circle cy="${30*(i+1)}" r="6" fill="#8b5a2b"/>`).join('')}
          <g id="wave-arm" transform="rotate(3.612)">
            <path fill="#ff9500" d="M-34 -23Q-26 -52 75 -62L94 -123L182 -94Q170 48 13 45Q-40 43 -34 -23"/>
            <path fill="#1d1d1f" d="M24 -51L55 -58L55 -15M56 41L90 29L83 -8M118 15L142 -6L120 -49"/>
            <g transform="translate(138 -145) rotate(22)" fill="white">
              <path d="M-60 27C-111 1 -86 -49 -56 -25C-93 -90 -42 -107 -23 -69C-25 -120 39 -118 26 -62C56 -108 92 -64 60 -22C108 -54 103 9 65 22Q71 80 4 80Q-59 76 -60 27"/>
              <g fill="#ff7eb6">
                <path d="M-31 16Q-2 -35 32 13C66 56 -56 65 -31 16"/>
                <ellipse cx="-44" cy="-43" rx="12" ry="16"/>
                <ellipse cy="-59" rx="14" ry="18"/>
                <ellipse cx="45" cy="-40" rx="12" ry="16"/>
              </g>
            </g>
            <path d="M0 0H120" stroke="#7c3aed" stroke-width="30" stroke-linecap="round"/>
            ${pin}
          </g>
          <g transform="translate(0 240)">
            <g id="wave-wheel">
              <circle r="98" fill="#225ebf"/>
              <path d="M-70 -40A81 81 0 0 1 68 -44L47 -46M68 -44L71 -65M70 40A81 81 0 0 1 -68 44L-47 46M-68 44L-71 65" stroke="white" fill="none" stroke-linecap="round" stroke-width="7"/>
              <path d="M0 0H60" stroke="#60a5fa" stroke-width="30" stroke-linecap="round"/>
              <circle id="wave-hole" cx="30" r="7" fill="#1d1d1f"/>
              ${pin}
            </g>
            <g id="wave-rod" transform="translate(60 0) rotate(-75.582)">
              <path d="M0 0H240" stroke="#10b981" stroke-width="30" stroke-linecap="round"/>
              <g transform="translate(240)">${pin}</g>${pin}
            </g>
            <circle id="wave-handle" r="104" fill="transparent" role="button" tabindex="0" aria-label="Turn crank. Drag, press Enter or use arrow keys."/>
          </g>
        </g>
        <g fill="#1d1d1f" transform="rotate(-8 676 552)">
          <text x="681" y="554" font-size="34" font-weight="800" text-anchor="middle">Turn me</text>
          <path d="M713 572Q681 627 602 604L626 590M602 604L618 628" stroke="#1d1d1f" fill="none" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
        </g>
      </svg>
      <button type="button" class="kinetic-pin" aria-pressed="false">Shorter crank</button>
    </div>
  </section>`;
}
