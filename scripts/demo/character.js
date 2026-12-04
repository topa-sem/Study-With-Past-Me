'use strict';
// The demo student, drawn as one 1280×720 SVG webcam frame.
// Same person, same room, same camera angle every day: only the outfit, the light
// and what they are doing change, so every tile in the call is clearly the same "you".

const W = 1280;
const H = 720;
const TAU = Math.PI * 2;

const SKIN = '#e2ad86';
const SKIN_SHADE = '#c98d66';
const HAIR = '#2a1f1b';
const HAIR_HI = '#4a3a33';
const INK = '#2a2321';

const OUTFITS = {
  mustard: { kind: 'crew', base: '#dfa53a', trim: '#c08a25' },
  navyHoodie: { kind: 'hoodie', base: '#2f3d63', trim: '#24304e', strings: '#ece6da' },
  green: { kind: 'crew', base: '#5e8c63', trim: '#4a744f' },
  grayHoodie: { kind: 'hoodie', base: '#8b919c', trim: '#727884', strings: '#f4f4f4' },
  stripes: { kind: 'crew', base: 'url(#stripes)', trim: '#2f4a7a' },
  flannel: { kind: 'flannel', base: 'url(#flannel)', trim: '#5b1f22', tee: '#f3efe6' },
};

const SKIES = {
  morning: { stops: ['#8fcaf7', '#d9efff', '#fff0cf'], city: '#a9bccd' },
  afternoon: { stops: ['#5fa8e8', '#9fd0f7', '#d9efff'], city: '#93a9bf' },
  sunset: { stops: ['#4b3f7f', '#e2766a', '#ffc178'], city: '#5c4766' },
  night: { stops: ['#070b22', '#141c42', '#26305e'], city: '#141a36' },
};

const BULBS = ['#ffd36e', '#ff9e7a', '#9fe0c4', '#a8c8ff'];

// ------------------------------------------------------------------ helpers

const f = (n) => Math.round(n * 10) / 10;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quadPoint(p0, p1, p2, u) {
  const a = (1 - u) * (1 - u);
  const b = 2 * (1 - u) * u;
  const c = u * u;
  return [a * p0[0] + b * p1[0] + c * p2[0], a * p0[1] + b * p1[1] + c * p2[1]];
}

// ------------------------------------------------------------------ defs

function defs(s) {
  const sky = SKIES[s.light];
  return `<defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="${sky.stops[0]}"/><stop offset=".55" stop-color="${sky.stops[1]}"/><stop offset="1" stop-color="${sky.stops[2]}"/>
  </linearGradient>
  <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#e9dccb"/><stop offset="1" stop-color="#dccbb6"/>
  </linearGradient>
  <linearGradient id="wood" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#d2a577"/><stop offset="1" stop-color="#b3855a"/>
  </linearGradient>
  <linearGradient id="lid" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#dde1e7"/><stop offset="1" stop-color="#b4bac5"/>
  </linearGradient>
  <radialGradient id="vignette" cx="640" cy="360" r="820" gradientUnits="userSpaceOnUse">
    <stop offset=".62" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".26"/>
  </radialGradient>
  <radialGradient id="nightShade" cx="322" cy="520" r="1150" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#140f24" stop-opacity="0"/>
    <stop offset=".2" stop-color="#121630" stop-opacity=".26"/>
    <stop offset=".55" stop-color="#0c1030" stop-opacity=".58"/>
    <stop offset="1" stop-color="#070a1e" stop-opacity=".78"/>
  </radialGradient>
  <radialGradient id="lampGlow" cx="330" cy="545" r="560" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#ffc77a" stop-opacity=".5"/><stop offset=".45" stop-color="#ffb866" stop-opacity=".16"/><stop offset="1" stop-color="#ffb866" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="screenGlow" cx="640" cy="470" r="330" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#bfe0ff" stop-opacity=".42"/><stop offset=".6" stop-color="#9ccaff" stop-opacity=".14"/><stop offset="1" stop-color="#9ccaff" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="sunsetTint" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#ff7a3c" stop-opacity=".24"/><stop offset="1" stop-color="#ff7a3c" stop-opacity=".07"/>
  </linearGradient>
  <linearGradient id="beam" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#fff6d8" stop-opacity=".34"/><stop offset="1" stop-color="#fff6d8" stop-opacity="0"/>
  </linearGradient>
  <pattern id="stripes" patternUnits="userSpaceOnUse" width="40" height="34">
    <rect width="40" height="34" fill="#f3efe6"/><rect y="0" width="40" height="11" fill="#2f4a7a"/>
  </pattern>
  <pattern id="flannel" patternUnits="userSpaceOnUse" width="64" height="64">
    <rect width="64" height="64" fill="#a23d3a"/>
    <rect x="0" width="18" height="64" fill="#5b1f22" opacity=".55"/>
    <rect y="0" width="64" height="18" fill="#5b1f22" opacity=".55"/>
    <rect x="36" width="4" height="64" fill="#e9a27a" opacity=".55"/>
    <rect y="36" width="64" height="4" fill="#e9a27a" opacity=".55"/>
  </pattern>
  <clipPath id="win"><rect x="70" y="60" width="310" height="340"/></clipPath>
  <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7"/></filter>
</defs>`;
}

// ------------------------------------------------------------------ the room

function sky(s) {
  const c = SKIES[s.light];
  const rnd = mulberry32(7);
  let out = `<rect x="70" y="60" width="310" height="340" fill="url(#sky)"/>`;
  if (s.light === 'night') {
    for (let i = 0; i < 26; i++) {
      out += `<circle cx="${f(80 + rnd() * 290)}" cy="${f(70 + rnd() * 180)}" r="${f(0.8 + rnd() * 1.6)}" fill="#fff" opacity="${f(0.4 + rnd() * 0.6)}"/>`;
    }
    out += `<circle cx="300" cy="122" r="24" fill="#f6f0cf"/><circle cx="312" cy="113" r="22" fill="#0b1029"/>`;
  } else if (s.light === 'sunset') {
    out += `<circle cx="300" cy="338" r="44" fill="#ffd98f" opacity=".95"/>`;
    out += `<g fill="#f7b3a0" opacity=".55"><ellipse cx="150" cy="150" rx="60" ry="10"/><ellipse cx="250" cy="196" rx="70" ry="9"/></g>`;
  } else {
    if (s.light === 'morning') out += `<circle cx="140" cy="300" r="34" fill="#fff4c2" filter="url(#soft)"/><circle cx="140" cy="300" r="24" fill="#fffbe6"/>`;
    out += `<g fill="#fff" opacity=".92">
      <ellipse cx="160" cy="140" rx="46" ry="18"/><ellipse cx="190" cy="128" rx="30" ry="20"/><ellipse cx="134" cy="146" rx="26" ry="12"/>
      <ellipse cx="300" cy="200" rx="40" ry="14"/><ellipse cx="322" cy="190" rx="24" ry="15"/>
    </g>`;
  }
  const blocks = [[70, 52, 96], [118, 42, 136], [158, 58, 74], [214, 46, 118], [258, 62, 156], [318, 64, 100]];
  out += `<g fill="${c.city}">`;
  for (const [x, w, h] of blocks) out += `<rect x="${x}" y="${400 - h}" width="${w}" height="${h}"/>`;
  out += '</g>';
  if (s.light === 'night' || s.light === 'sunset') {
    const lit = s.light === 'night' ? '#ffd77a' : '#ffcf8a';
    out += `<g fill="${lit}">`;
    for (const [x, w, h] of blocks) {
      for (let yy = 400 - h + 12; yy < 392; yy += 20) {
        for (let xx = x + 8; xx < x + w - 8; xx += 14) {
          if (rnd() < (s.light === 'night' ? 0.4 : 0.18)) out += `<rect x="${xx}" y="${yy}" width="6" height="8" opacity="${f(0.6 + rnd() * 0.4)}"/>`;
        }
      }
    }
    out += '</g>';
  }
  return `<g clip-path="url(#win)">${out}</g>`;
}

function room(s) {
  let out = `<rect width="${W}" height="${H}" fill="url(#wall)"/>`;

  // window, frame, sill
  out += sky(s);
  out += `<rect x="70" y="60" width="310" height="340" fill="none" stroke="#f7f2ea" stroke-width="16"/>
  <rect x="217" y="60" width="16" height="340" fill="#f7f2ea"/>
  <rect x="70" y="222" width="310" height="14" fill="#f7f2ea"/>
  <rect x="50" y="398" width="350" height="18" rx="4" fill="#efe7dc"/>
  <rect x="50" y="414" width="350" height="6" fill="#000" opacity=".07"/>`;

  // curtains on a rod
  out += `<line x1="24" y1="46" x2="440" y2="46" stroke="#6b5a4a" stroke-width="6" stroke-linecap="round"/>
  <path d="M34 48 L114 48 C104 160 120 300 100 432 L28 432 C42 300 26 160 34 48 Z" fill="#78a39a"/>
  <path d="M62 52 C58 170 66 300 56 430 M88 52 C84 170 92 300 82 430" stroke="#5f8b82" stroke-width="5" fill="none" opacity=".7"/>
  <path d="M346 48 L428 48 C432 160 420 300 438 432 L362 432 C346 300 360 160 346 48 Z" fill="#78a39a"/>
  <path d="M374 52 C378 170 370 300 384 430 M402 52 C406 170 398 300 412 430" stroke="#5f8b82" stroke-width="5" fill="none" opacity=".7"/>`;

  // fairy lights
  const p0 = [450, 22];
  const p1 = [860, 118];
  const p2 = [1276, 30];
  out += `<path d="M${p0} Q${p1} ${p2}" stroke="#5a4f45" stroke-width="2" fill="none"/>`;
  for (let i = 0; i < 15; i++) {
    const [x, y] = quadPoint(p0, p1, p2, (i + 0.5) / 15);
    const col = BULBS[i % BULBS.length];
    if (s.light === 'night' || s.light === 'sunset') out += `<circle cx="${f(x)}" cy="${f(y + 9)}" r="15" fill="${col}" opacity=".55" filter="url(#soft)"/>`;
    out += `<rect x="${f(x - 2)}" y="${f(y)}" width="4" height="5" fill="#5a4f45"/><ellipse cx="${f(x)}" cy="${f(y + 10)}" rx="5" ry="7" fill="${col}"/>`;
  }

  // top shelf: books + plant
  out += `<rect x="900" y="212" width="340" height="14" rx="2" fill="#a77b52"/><rect x="900" y="224" width="340" height="4" fill="#000" opacity=".08"/>`;
  const books = [[26, 92, '#c4574f'], [22, 82, '#3f6e9e'], [30, 98, '#e3b448'], [20, 76, '#4f8a6b'], [28, 90, '#7d5ba6'], [24, 86, '#d98a4a'], [18, 72, '#3a8fa0']];
  let x = 912;
  for (const [w, h, c] of books) {
    out += `<rect x="${x}" y="${212 - h}" width="${w}" height="${h}" rx="2" fill="${c}"/><rect x="${x + 4}" y="${212 - h + 14}" width="${w - 8}" height="5" fill="#fff" opacity=".35"/>`;
    x += w + 2;
  }
  out += `<g transform="rotate(16 ${x + 10} 212)"><rect x="${x + 2}" y="${212 - 84}" width="22" height="84" rx="2" fill="#b84a6a"/></g>`;
  out += `<path d="M1150 168 L1202 168 L1194 212 L1158 212 Z" fill="#c9714a"/><rect x="1146" y="162" width="60" height="10" rx="3" fill="#b56340"/>
  <g fill="#5d9b62">
    <ellipse cx="1160" cy="138" rx="12" ry="30" transform="rotate(-28 1160 138)"/>
    <ellipse cx="1178" cy="128" rx="12" ry="34"/>
    <ellipse cx="1198" cy="140" rx="12" ry="30" transform="rotate(30 1198 140)"/>
    <ellipse cx="1150" cy="158" rx="9" ry="20" transform="rotate(-60 1150 158)"/>
    <ellipse cx="1208" cy="158" rx="9" ry="20" transform="rotate(60 1208 158)"/>
  </g>`;

  // second shelf: stacked books + framed photo
  out += `<rect x="900" y="352" width="340" height="14" rx="2" fill="#a77b52"/><rect x="900" y="364" width="340" height="4" fill="#000" opacity=".08"/>
  <rect x="916" y="334" width="130" height="18" rx="2" fill="#4a6fa5"/><rect x="924" y="316" width="118" height="18" rx="2" fill="#e0c36a"/><rect x="920" y="298" width="112" height="18" rx="2" fill="#c7655b"/>
  <rect x="1090" y="270" width="78" height="82" rx="3" fill="#6b5a4a"/><rect x="1098" y="278" width="62" height="66" fill="#bfe1f2"/>
  <path d="M1098 344 L1120 306 L1136 326 L1146 314 L1160 344 Z" fill="#6aa071"/><circle cx="1146" cy="294" r="6" fill="#ffe08a"/>`;

  // wall calendar with studied days crossed off
  out += `<rect x="926" y="404" width="168" height="160" rx="6" fill="#fbf8f2"/><rect x="926" y="404" width="168" height="32" rx="6" fill="#d9574f"/><rect x="926" y="426" width="168" height="10" fill="#d9574f"/>
  <text x="1010" y="427" font-family="Segoe UI, Arial, sans-serif" font-size="17" font-weight="700" fill="#fff" text-anchor="middle" letter-spacing="3">DEC</text>
  <circle cx="960" cy="404" r="4" fill="#6b5a4a"/><circle cx="1060" cy="404" r="4" fill="#6b5a4a"/>`;
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 7; c++) {
      const cx = 940 + c * 22;
      const cy = 448 + r * 22;
      out += `<rect x="${cx}" y="${cy}" width="16" height="16" rx="2" fill="#ece5d9"/>`;
      if (r * 7 + c < 4) out += `<path d="M${cx + 3} ${cy + 3} L${cx + 13} ${cy + 13} M${cx + 13} ${cy + 3} L${cx + 3} ${cy + 13}" stroke="#d9574f" stroke-width="2.6" stroke-linecap="round"/>`;
    }
  }
  return out;
}

function lamp(s) {
  const on = s.light === 'night' || s.light === 'sunset';
  return `<g>
  <ellipse cx="230" cy="628" rx="48" ry="12" fill="#2f3542"/>
  <path d="M230 622 L262 520 L320 486" stroke="#2f3542" stroke-width="9" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="262" cy="520" r="8" fill="#3b4252"/>
  <path d="M296 462 L342 468 L366 518 L280 510 Z" fill="#3d7ab5"/>
  <ellipse cx="323" cy="514" rx="34" ry="8" fill="${on ? '#fff3c4' : '#e7dfcc'}"/>
  ${on ? '<ellipse cx="323" cy="520" rx="44" ry="16" fill="#ffe6a6" opacity=".55" filter="url(#soft)"/>' : ''}
</g>`;
}

function desk(s) {
  let out = `<rect x="0" y="626" width="${W}" height="${H - 626}" fill="url(#wood)"/>
  <rect x="0" y="626" width="${W}" height="7" fill="#e2b98d"/>
  <path d="M0 668 Q 400 660 1280 672" stroke="#a7784f" stroke-width="2" fill="none" opacity=".4"/>
  <path d="M0 700 Q 600 690 1280 704" stroke="#a7784f" stroke-width="2" fill="none" opacity=".35"/>`;
  // the same pencil cup and textbook stack every day
  out += `<path d="M1120 566 L1112 520 M1136 566 L1142 514 M1150 566 L1166 524" stroke-linecap="round" stroke-width="7" fill="none" stroke="#f2c14e"/>
  <path d="M1136 566 L1142 514" stroke="#e06c5c" stroke-width="7" stroke-linecap="round"/>
  <path d="M1150 566 L1166 524" stroke="#5aa27a" stroke-width="7" stroke-linecap="round"/>
  <rect x="1106" y="560" width="62" height="70" rx="8" fill="#4b6e8f"/><rect x="1106" y="572" width="62" height="8" fill="#fff" opacity=".18"/>
  <rect x="924" y="598" width="164" height="26" rx="3" fill="#5b7fb3"/><rect x="928" y="602" width="154" height="5" fill="#f3efe6" opacity=".9"/>
  <rect x="936" y="574" width="140" height="24" rx="3" fill="#e6c15a"/><rect x="940" y="578" width="130" height="5" fill="#f3efe6" opacity=".9"/>`;
  if (s.bottle) {
    out += `<rect x="854" y="514" width="44" height="116" rx="16" fill="#63b3a5"/><rect x="862" y="498" width="28" height="22" rx="6" fill="#2f6f66"/><rect x="862" y="540" width="8" height="60" rx="4" fill="#fff" opacity=".3"/>`;
  }
  return out;
}

// ------------------------------------------------------------------ the person

function torso(s) {
  const o = OUTFITS[s.outfit];
  const body = 'M396 720 C400 636 424 566 516 528 L600 502 Q640 514 680 502 L764 528 C856 566 880 636 884 720 Z';
  let out = `<path d="${body}" fill="${o.base}"/>`;
  out += `<path d="M420 720 C424 650 440 590 500 556" stroke="#000" stroke-width="18" opacity=".07" fill="none"/>
  <path d="M860 720 C856 650 840 590 780 556" stroke="#000" stroke-width="18" opacity=".07" fill="none"/>`;
  if (o.kind === 'hoodie') {
    out += `<path d="M544 524 C554 466 596 444 640 444 C684 444 726 466 736 524 C716 506 680 494 640 494 C600 494 564 506 544 524 Z" fill="${o.trim}"/>`;
  }
  if (o.kind === 'flannel') {
    out += `<path d="M598 500 L640 600 L682 500 Z" fill="${o.tee}"/>`;
  }
  // neck, shadow under the jaw
  out += `<path d="M612 404 L668 404 L668 506 Q640 526 612 506 Z" fill="${SKIN}"/>
  <path d="M612 420 L668 420 L668 428 Q640 470 612 428 Z" fill="${SKIN_SHADE}"/>`;
  if (o.kind === 'crew') {
    out += `<path d="M598 502 Q640 536 682 502" stroke="${o.trim}" stroke-width="13" fill="none" stroke-linecap="round"/>`;
  } else if (o.kind === 'hoodie') {
    out += `<path d="M596 503 Q640 542 684 503" stroke="${o.trim}" stroke-width="11" fill="none" stroke-linecap="round"/>
    <path d="M620 522 L614 604 M660 522 L666 598" stroke="${o.strings}" stroke-width="5" stroke-linecap="round"/>
    <rect x="610" y="600" width="8" height="14" rx="2" fill="#bfb8aa"/><rect x="662" y="594" width="8" height="14" rx="2" fill="#bfb8aa"/>`;
  } else if (o.kind === 'flannel') {
    out += `<path d="M606 506 Q640 530 674 506" stroke="#dcd5c8" stroke-width="7" fill="none" stroke-linecap="round"/>
    <path d="M598 496 L640 600 L616 606 L572 520 Z" fill="${o.trim}"/>
    <path d="M682 496 L640 600 L664 606 L708 520 Z" fill="${o.trim}"/>`;
  }
  return out;
}

function eyes(s, state) {
  let out = '';
  for (const cx of [601, 679]) {
    if (state === 'closed') {
      out += `<path d="M${cx - 10} 336 Q${cx} 342 ${cx + 10} 336" stroke="${INK}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
    } else if (state === 'down') {
      out += `<path d="M${cx - 8} 337 Q${cx} 347 ${cx + 8} 337 Z" fill="${INK}"/>
      <path d="M${cx - 11} 336 Q${cx} 330 ${cx + 11} 336" stroke="${INK}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
    } else {
      const dx = state === 'side' ? 5 : state === 'up' ? -3 : 0;
      const dy = state === 'up' ? -4 : 0;
      out += `<ellipse cx="${cx + dx}" cy="${334 + dy}" rx="6.5" ry="8.5" fill="${INK}"/><circle cx="${cx + dx + 2.5}" cy="${330.5 + dy}" r="2.3" fill="#fff"/>`;
    }
  }
  return out;
}

function head(s, t, eyeState) {
  const browLift = s.activity === 'think' ? 5 : 0;
  const mouth = {
    smile: 'M622 398 Q640 412 658 398',
    focus: 'M628 402 Q640 406 652 402',
    hmm: 'M628 404 Q642 402 655 396',
  }[s.mouth || 'smile'];
  let out = `
  <ellipse cx="550" cy="344" rx="15" ry="24" fill="${SKIN}"/><path d="M548 334 Q542 346 550 356" stroke="${SKIN_SHADE}" stroke-width="3.5" fill="none" stroke-linecap="round"/>
  <ellipse cx="730" cy="344" rx="15" ry="24" fill="${SKIN}"/><path d="M732 334 Q738 346 730 356" stroke="${SKIN_SHADE}" stroke-width="3.5" fill="none" stroke-linecap="round"/>
  <ellipse cx="640" cy="330" rx="92" ry="108" fill="${SKIN}"/>
  <path d="M546 344 C530 300 536 236 580 212 C616 190 672 188 706 208 C744 230 752 290 734 344 C730 318 724 290 716 268 C690 280 652 278 622 262 C602 254 588 248 578 236 C566 262 558 300 556 344 Z" fill="${HAIR}"/>
  <path d="M636 196 C646 176 666 170 676 178 C662 182 654 188 650 200 Z" fill="${HAIR}"/>
  <path d="M598 214 Q640 198 692 214" stroke="${HAIR_HI}" stroke-width="6" fill="none" stroke-linecap="round" opacity=".8"/>
  <path d="M580 294 Q600 284 622 291" stroke="${HAIR}" stroke-width="7" fill="none" stroke-linecap="round"/>
  <path d="M658 ${291 - browLift} Q680 ${284 - browLift} 700 ${294 - browLift}" stroke="${HAIR}" stroke-width="7" fill="none" stroke-linecap="round"/>
  ${eyes(s, eyeState)}
  <g fill="#fff" fill-opacity=".14" stroke="#2b2b2b" stroke-width="5">
    <circle cx="601" cy="334" r="31"/><circle cx="679" cy="334" r="31"/>
  </g>
  <path d="M632 330 Q640 322 648 330 M570 330 L552 336 M710 330 L728 336" stroke="#2b2b2b" stroke-width="5" fill="none" stroke-linecap="round"/>
  <path d="M642 348 Q633 370 645 375" stroke="${SKIN_SHADE}" stroke-width="4" fill="none" stroke-linecap="round"/>
  <ellipse cx="584" cy="380" rx="14" ry="8" fill="#ef8a78" opacity=".35"/><ellipse cx="696" cy="380" rx="14" ry="8" fill="#ef8a78" opacity=".35"/>
  <path d="${mouth}" stroke="#8c4a3e" stroke-width="4.5" fill="none" stroke-linecap="round"/>`;
  if (s.headphones) {
    out += `<path d="M538 336 C528 222 588 178 640 178 C692 178 752 222 742 336" stroke="#2f3542" stroke-width="16" fill="none" stroke-linecap="round"/>
    <rect x="522" y="300" width="36" height="78" rx="15" fill="#3b4252"/><rect x="722" y="300" width="36" height="78" rx="15" fill="#3b4252"/>
    <rect x="528" y="312" width="8" height="54" rx="4" fill="#fff" opacity=".12"/>`;
  }
  return out;
}

// ------------------------------------------------------------------ what they're doing

function sleeve(s, x1, y1, x2, y2, w = 64) {
  const o = OUTFITS[s.outfit];
  return `<path d="M${f(x1)} ${f(y1)} L${f(x2)} ${f(y2)}" stroke="${o.base}" stroke-width="${w}" stroke-linecap="round"/>
  <path d="M${f(x1)} ${f(y1)} L${f(x2)} ${f(y2)}" stroke="#000" stroke-width="${w}" stroke-linecap="round" opacity=".06"/>`;
}

function notebook(dx = 0, written = 1) {
  let out = `<g transform="translate(${dx} 0)">
  <path d="M506 646 L640 641 L640 712 L488 716 Z" fill="#fbfaf6"/>
  <path d="M640 641 L776 646 L794 716 L640 712 Z" fill="#f3f1ea"/>
  <path d="M640 641 L640 712" stroke="#d8d2c4" stroke-width="3"/>
  <g stroke="#c9d6e8" stroke-width="1.6">`;
  for (let i = 0; i < 5; i++) {
    const y = 655 + i * 12;
    out += `<path d="M${504 - i * 3.6} ${y} L634 ${y - 1}"/><path d="M646 ${y - 1} L${778 + i * 3.6} ${y}"/>`;
  }
  out += `</g><g stroke="#4a5568" stroke-width="2.4" fill="none" stroke-linecap="round">`;
  for (let i = 0; i < 4; i++) {
    const y = 652 + i * 12;
    let d = `M${512 - i * 3.6} ${y}`;
    const len = [104, 92, 110, 70][i];
    for (let k = 4; k <= len; k += 8) d += ` Q${512 - i * 3.6 + k - 2} ${y - 4} ${512 - i * 3.6 + k} ${y}`;
    out += `<path d="${d}"/>`;
  }
  const len = 20 + 90 * written;
  let d = 'M652 652';
  for (let k = 4; k <= len; k += 8) d += ` Q${652 + k - 2} 648 ${652 + k} 652`;
  out += `<path d="${d}"/></g></g>`;
  return out;
}

function mug(x, y, t, color = '#e8e4dc', band = '#d9574f') {
  const sway = Math.sin(TAU * t) * 4;
  return `<g>
  <path d="M${x + 14} ${y - 12} q ${8 + sway} -18 0 -34 q ${-8 - sway} -16 2 -32" stroke="#fff" stroke-width="5" fill="none" opacity=".55" stroke-linecap="round"/>
  <path d="M${x + 34} ${y - 14} q ${-6 - sway} -16 2 -30 q ${8 + sway} -14 -2 -28" stroke="#fff" stroke-width="5" fill="none" opacity=".4" stroke-linecap="round"/>
  <path d="M${x + 52} ${y + 14} q 26 2 22 24 q -4 18 -24 16" stroke="${color}" stroke-width="9" fill="none"/>
  <rect x="${x}" y="${y}" width="56" height="64" rx="9" fill="${color}"/>
  <rect x="${x}" y="${y + 18}" width="56" height="12" fill="${band}"/>
  <ellipse cx="${x + 28}" cy="${y + 3}" rx="25" ry="5" fill="#6b4a32"/>
</g>`;
}

function activity(s, t) {
  const a = s.activity;
  let out = '';
  if (a === 'write') {
    const jx = Math.sin(TAU * 6 * t) * 5;
    const jy = Math.cos(TAU * 12 * t) * 1.5;
    out += notebook(0, (t * 3) % 1);
    if (s.mug) out += mug(808, 560, t, '#f2efe8', '#3d7ab5');
    out += sleeve(s, 440, 646, 556, 676);
    out += `<ellipse cx="572" cy="678" rx="34" ry="18" fill="${SKIN}"/><ellipse cx="600" cy="672" rx="10" ry="7" fill="${SKIN_SHADE}" opacity=".5"/>`;
    out += sleeve(s, 860, 650, 772 + jx * 0.4, 680);
    out += `<g transform="translate(${f(jx)} ${f(jy)})">
      <path d="M742 702 L792 630" stroke="#2d5ba3" stroke-width="8" stroke-linecap="round"/><path d="M742 702 L748 694" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
      <ellipse cx="760" cy="678" rx="30" ry="22" fill="${SKIN}" transform="rotate(-24 760 678)"/>
      <ellipse cx="744" cy="684" rx="9" ry="12" fill="${SKIN_SHADE}" opacity=".45"/>
    </g>`;
  } else if (a === 'read') {
    const bob = Math.sin(TAU * t + 1) * 2;
    out += sleeve(s, 420, 716, 516, 622, 60) + sleeve(s, 860, 716, 764, 622, 60);
    out += `<g transform="translate(0 ${f(bob)}) rotate(-3 640 600)">
      <rect x="534" y="444" width="214" height="12" rx="3" fill="#f4efe4"/>
      <rect x="528" y="452" width="226" height="232" rx="8" fill="${s.cover.color}"/>
      <rect x="528" y="452" width="18" height="232" rx="6" fill="#000" opacity=".18"/>
      <text x="650" y="522" font-family="Segoe UI, Arial, sans-serif" font-size="25" font-weight="800" fill="#fff" text-anchor="middle" letter-spacing="2">${s.cover.lines[0]}</text>
      <text x="650" y="554" font-family="Segoe UI, Arial, sans-serif" font-size="25" font-weight="800" fill="#fff" text-anchor="middle" letter-spacing="2">${s.cover.lines[1]}</text>
      <g stroke="#fff" stroke-width="4.5" fill="none" opacity=".92">
        <path d="M650 576 L676 591 L676 621 L650 636 L624 621 L624 591 Z"/><circle cx="650" cy="606" r="15"/>
      </g>
      <text x="650" y="668" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="600" fill="#fff" opacity=".8" text-anchor="middle">4th edition</text>
      <ellipse cx="528" cy="604" rx="22" ry="34" fill="${SKIN}"/><ellipse cx="546" cy="594" rx="10" ry="17" fill="${SKIN}"/>
      <ellipse cx="754" cy="604" rx="22" ry="34" fill="${SKIN}"/><ellipse cx="736" cy="594" rx="10" ry="17" fill="${SKIN}"/>
    </g>`;
  } else if (a === 'laptop') {
    out += `<rect x="470" y="704" width="340" height="16" rx="4" fill="#9aa0aa"/>
    <rect x="478" y="520" width="324" height="192" rx="12" fill="url(#lid)"/>
    <rect x="478" y="520" width="324" height="10" rx="5" fill="#fff" opacity=".35"/>
    <circle cx="590" cy="604" r="28" fill="#f26d5b"/>
    <text x="590" y="614" font-family="Consolas, monospace" font-size="26" font-weight="700" fill="#fff" text-anchor="middle">{ }</text>
    <rect x="652" y="580" width="88" height="44" rx="10" fill="#3c6fb0"/>
    <text x="696" y="609" font-family="Consolas, monospace" font-size="20" font-weight="700" fill="#fff" text-anchor="middle">&lt;/&gt;</text>
    <rect x="606" y="648" width="70" height="30" rx="15" fill="#5aa27a"/>
    <text x="641" y="669" font-family="Segoe UI, Arial, sans-serif" font-size="15" font-weight="700" fill="#fff" text-anchor="middle">O(n)</text>`;
  } else if (a === 'cards') {
    const rot = Math.sin(TAU * t) * 3;
    out += `<g><rect x="514" y="640" width="112" height="34" rx="4" fill="#f3efe6" transform="rotate(-4 570 657)"/><rect x="518" y="634" width="112" height="34" rx="4" fill="#fffdf6" stroke="#e6dfcf" stroke-width="2"/></g>`;
    out += sleeve(s, 440, 650, 560, 672);
    out += `<ellipse cx="578" cy="672" rx="32" ry="18" fill="${SKIN}"/>`;
    out += sleeve(s, 836, 652, 768, 548, 60);
    out += `<ellipse cx="836" cy="656" rx="32" ry="22" fill="${OUTFITS[s.outfit].base}"/>`;
    out += `<g transform="rotate(${f(rot - 4)} 770 520)">
      <ellipse cx="760" cy="530" rx="26" ry="30" fill="${SKIN}"/>
      <rect x="718" y="404" width="154" height="104" rx="8" fill="#fffdf6" stroke="#e6dfcf" stroke-width="2"/>
      <rect x="718" y="404" width="154" height="8" rx="4" fill="#d9574f" opacity=".8"/>
      <text x="795" y="466" font-family="Yu Gothic UI, Yu Gothic, Meiryo, MS Gothic, sans-serif" font-size="44" font-weight="700" fill="#2b2b2b" text-anchor="middle">勉強</text>
      <text x="795" y="494" font-family="Yu Gothic UI, Yu Gothic, Meiryo, sans-serif" font-size="15" fill="#8a8a8a" text-anchor="middle">べんきょう</text>
      <ellipse cx="740" cy="502" rx="10" ry="15" fill="${SKIN}"/>
    </g>`;
  } else if (a === 'think') {
    const tap = -Math.abs(Math.sin(TAU * 3 * t)) * 6;
    out += notebook(70, 0.4);
    out += mug(500, 566, t);
    out += sleeve(s, 812, 650, 716 + tap * 0.2, 492 + tap, 58);
    out += `<ellipse cx="812" cy="654" rx="32" ry="22" fill="${OUTFITS[s.outfit].base}"/>`;
    out += `<g transform="translate(0 ${f(tap)})">
      <path d="M706 470 L728 392" stroke="#2d5ba3" stroke-width="8" stroke-linecap="round"/><path d="M726 398 L729 388" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
      <ellipse cx="702" cy="474" rx="27" ry="24" fill="${SKIN}"/><ellipse cx="690" cy="466" rx="10" ry="8" fill="${SKIN_SHADE}" opacity=".5"/>
    </g>`;
  }
  return out;
}

// ------------------------------------------------------------------ light

function lighting(s) {
  let out = '';
  if (s.light === 'morning') {
    out += `<path d="M380 70 L380 400 L940 720 L1180 720 Z" fill="url(#beam)"/><rect width="${W}" height="${H}" fill="#ffe6a8" opacity=".06"/>`;
  } else if (s.light === 'sunset') {
    out += `<rect width="${W}" height="${H}" fill="url(#sunsetTint)"/><path d="M380 160 L380 400 L900 720 L1120 720 Z" fill="#ffb36b" opacity=".12"/>`;
  } else if (s.light === 'night') {
    out += `<rect width="${W}" height="${H}" fill="url(#nightShade)"/><rect width="${W}" height="${H}" fill="url(#lampGlow)"/>`;
    if (s.screenGlow) out += `<rect width="${W}" height="${H}" fill="url(#screenGlow)"/>`;
  }
  return out + `<rect width="${W}" height="${H}" fill="url(#vignette)"/>`;
}

// ------------------------------------------------------------------ frame

/** One frame of a scene at loop position t (0 ≤ t < 1). */
function frameSVG(s, t) {
  const breathe = Math.sin(TAU * t);
  const bodyY = breathe * 2.2;
  let headY = breathe * 1.4 + (s.activity === 'write' || s.activity === 'read' ? 6 : 0);
  let headRot = { write: 4, read: -2, cards: 5, think: -4 }[s.activity] || 0;
  if (s.activity === 'laptop') headY += Math.sin(TAU * 4 * t) * 2.5;
  if (s.activity === 'think') headRot += Math.sin(TAU * t) * 1;
  const blinking = s.blinks.some((b) => t >= b && t < b + 0.035);
  const eyeState = blinking ? 'closed' : s.eyes;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
${defs(s)}
${room(s)}
${lamp(s)}
<rect x="452" y="372" width="376" height="380" rx="46" fill="#434a5f"/><rect x="470" y="386" width="340" height="16" rx="8" fill="#fff" opacity=".07"/>
<g transform="translate(0 ${f(bodyY)})">
  ${torso(s)}
  <g transform="translate(0 ${f(headY - bodyY)}) rotate(${f(headRot)} 640 440)">${head(s, t, eyeState)}</g>
</g>
${desk(s)}
${activity(s, t)}
${lighting(s)}
</svg>`;
}

/** The six demo days: today (live camera) and five past selves. `daysAgo` 0 is today. */
const SCENES = [
  { key: 'today', daysAgo: 0, subject: 'Linear Algebra', startHour: 15.2, plan: [], outfit: 'mustard', light: 'afternoon', activity: 'write', eyes: 'down', mouth: 'smile', bottle: true, blinks: [0.3, 0.82] },
  { key: 'd1', daysAgo: 1, subject: 'Calculus II', startHour: 20.6, plan: [52, 47], outfit: 'navyHoodie', light: 'night', activity: 'think', eyes: 'up', mouth: 'hmm', blinks: [0.18, 0.64] },
  { key: 'd2', daysAgo: 2, subject: 'Organic Chemistry', startHour: 14.1, plan: [60, 45], outfit: 'green', light: 'afternoon', activity: 'read', eyes: 'down', mouth: 'focus', cover: { color: '#2f7f73', lines: ['ORGANIC', 'CHEMISTRY'] }, blinks: [0.45] },
  { key: 'd3', daysAgo: 3, subject: 'Data Structures', startHour: 21.3, plan: [70, 50], outfit: 'grayHoodie', light: 'night', activity: 'laptop', eyes: 'down', mouth: 'focus', headphones: true, screenGlow: true, blinks: [0.25, 0.7] },
  { key: 'd4', daysAgo: 4, subject: 'Japanese N4 vocab', startHour: 8.5, plan: [40, 35], outfit: 'stripes', light: 'morning', activity: 'cards', eyes: 'side', mouth: 'smile', blinks: [0.12, 0.58] },
  { key: 'd5', daysAgo: 5, subject: 'History essay', startHour: 17.1, plan: [55, 33], outfit: 'flannel', light: 'sunset', activity: 'write', eyes: 'down', mouth: 'focus', mug: true, blinks: [0.36, 0.9] },
];

module.exports = { frameSVG, SCENES, W, H, mulberry32 };
