export function tiger() {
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
    <path stroke="#8b5a2b" stroke-width="3" fill="white" d="M173 696C130 616 297 605 303 676L303 696ZM323 696C285 615 459 612 457 696Z"/>
    <path d="M208 695L211 672M251 695L250 677M358 695L360 672M403 695L402 677" fill="none" stroke="#1d1d1f" stroke-width="7" stroke-linecap="round"/>

    <g transform="rotate(-10 277 240)">
      <path fill="#1d1d1f" d="M99 189C-9 53 173 4 202 125L361 131C419 -19 570 100 462 193Z"/>
      <path fill="#ff7eb6" d="M114 163C42 87 149 65 161 131M394 130C416 53 490 103 440 158"/>
      <path stroke="#8b5a2b" stroke-width="4" d="M46 293L81 265L53 251L85 232C83 57 448 24 467 234L498 257L470 269L506 302L469 300C444 451 100 450 83 299Z"/>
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

export function paw() {
  return `<g stroke="#8b5a2b" stroke-width="4"><path fill="#ff9500" d="M-34 -23Q-26 -52 75 -62L94 -123L182 -94Q170 48 13 45Q-40 43 -34 -23"/></g>
            <path fill="#1d1d1f" d="M24 -51L55 -58L55 -15M56 41L90 29L83 -8M118 15L142 -6L120 -49"/>
            <g transform="translate(138 -145) rotate(22)" fill="white">
              <path stroke="#8b5a2b" stroke-width="4" d="M-60 27C-111 1 -86 -49 -56 -25C-93 -90 -42 -107 -23 -69C-25 -120 39 -118 26 -62C56 -108 92 -64 60 -22C108 -54 103 9 65 22Q71 80 4 80Q-59 76 -60 27"/>
              <g fill="#ff7eb6">
                <path d="M-31 16Q-2 -35 32 13C66 56 -56 65 -31 16"/>
                <ellipse cx="-44" cy="-43" rx="12" ry="16"/>
                <ellipse cy="-59" rx="14" ry="18"/>
                <ellipse cx="45" cy="-40" rx="12" ry="16"/>
              </g>
            </g>`;
}

// One drawing unit is 2/3 mm. The solver measures up from the wheel axle.
const degrees = 180 / Math.PI;
export function pawAngle([,, u, v]: readonly number[]) {
  return Math.atan2(160 - v, u) * degrees;
}

function transforms(frame: readonly number[]) {
  const [x, y, u, v] = frame;
  return {
    wheel: `rotate(${Math.atan2(-y, x) * degrees})`,
    arm: `rotate(${pawAngle(frame)})`,
    rod: `translate(${1.5*x} ${-1.5*y}) rotate(${Math.atan2(y - v, u - x) * degrees})`,
  };
}

export function moveToy(svg: SVGSVGElement, frame: readonly number[]) {
  for (const [part, transform] of Object.entries(transforms(frame))) {
    svg.querySelector(`[data-tiger-${part}]`)!.setAttribute('transform', transform);
  }
}

const brad = `<circle r="15" fill="white"/>
  <circle r="10.5" fill="#e4ff1a" stroke="#1d1d1f" stroke-width="4"/>
  <circle cx="-3" cy="-3" r="3" fill="white"/>`;

function strip(length: number, color: string) {
  const beam = `d="M0 0H${length}" stroke-linecap="round"`;
  return `<path ${beam} transform="translate(0 5)" stroke="#6f3f1c" stroke-width="35"/>
    <path ${beam} stroke="#e7c48a" stroke-width="36"/>
    <path ${beam} stroke="${color}" stroke-width="31"/>`;
}

export function toy(frame: readonly number[]) {
  const {wheel, arm, rod} = transforms(frame);
  return `${tiger()}
    <g transform="translate(482 360)">
      <path d="M0 0V240" stroke="#8b5a2b" stroke-width="49" stroke-linecap="round"/>
      <path d="M0 0V240" stroke="#e7c48a" stroke-width="41" stroke-linecap="round"/>
      ${Array.from({length:7},(_,i)=>`<circle cy="${30*(i+1)}" r="6" fill="#8b5a2b"/>`).join('')}
      <g data-tiger-arm transform="${arm}">
        ${paw()}
        ${strip(120, '#7c3aed')}
        ${brad}
        <circle cx="138" cy="-145" r="12" fill="white" stroke="#1d1d1f" stroke-width="3"/>
        <circle cx="138" cy="-145" r="7" fill="#7c3aed"/>
      </g>
      <g transform="translate(0 240)">
        <circle cy="7" r="103" stroke="#8b5a2b" stroke-width="4" fill="#d8b077"/>
        <g data-tiger-wheel transform="${wheel}">
          <circle r="101" stroke="white" stroke-width="5" fill="#225ebf"/>
          <circle r="91" stroke="white" stroke-width="5" stroke-dasharray="2 12.3" fill="none"/>
          <path d="M-68 -33A76 76 0 0 1 60 -46L41 -49M60 -46L63 -65M68 33A76 76 0 0 1 -60 46L-41 49M-60 46L-63 65" stroke="white" fill="none" stroke-linecap="round" stroke-width="7"/>
          <path d="M0 0H60" stroke="#60a5fa" stroke-width="30" stroke-linecap="round"/>
          <circle cx="30" r="7" fill="#1d1d1f"/>
          <circle cx="60" r="7" fill="#1d1d1f"/>
          ${brad}
        </g>
        <g data-tiger-rod transform="${rod}">
          ${strip(240, '#10b981')}
          <g transform="translate(240)">${brad}</g>${brad}
        </g>
      </g>
    </g>`;
}

// The slider follows the violet dot's circle about the shoulder.
export const initialStar = -10;
export function arc(start: number, end: number) {
  const radius = Math.hypot(138,145);
  function point(angle: number) {
    const t = angle * Math.PI / 180;
    return `${138*Math.cos(t)+145*Math.sin(t)} ${138*Math.sin(t)-145*Math.cos(t)}`;
  }
  return `M${point(start)} A${radius} ${radius} 0 0 1 ${point(end)}`;
}
