import { canvas } from './kit.js';
import { mulberry32 } from '../../core/noise.js';
import { FONT_DISPLAY } from '../../cab/textures.js';

/** Lacquered deco mural: a gold kingfisher (the halcyon) over a stepped skyline and sunburst. */
export function muralCanvas() {
  const W = 1024, H = 1512, c = canvas(W, H), ctx = c.getContext('2d');
  const rnd = mulberry32(19);
  const TAU = Math.PI * 2;
  const gold = '#d9b25e', goldD = '#9c7432';
  // lacquer teal ground
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#06191c'); g.addColorStop(0.55, '#0d3a3d'); g.addColorStop(1, '#082427');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // sunburst from the horizon
  const sx = W / 2, sy = 1040;
  for (let i = 0; i < 36; i++) {
    const a0 = Math.PI + (i / 36) * Math.PI, a1 = Math.PI + ((i + 1) / 36) * Math.PI;
    ctx.fillStyle = i % 2 ? 'rgba(217,178,94,0.16)' : 'rgba(0,0,0,0.0)';
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(a0) * 1400, sy + Math.sin(a0) * 1400); ctx.lineTo(sx + Math.cos(a1) * 1400, sy + Math.sin(a1) * 1400); ctx.fill();
  }
  ctx.strokeStyle = gold; ctx.lineWidth = 5;
  for (const r of [150, 190, 230]) { ctx.beginPath(); ctx.arc(sx, sy, r, Math.PI, TAU); ctx.stroke(); }
  ctx.fillStyle = gold; ctx.beginPath(); ctx.arc(sx, sy, 130, Math.PI, TAU); ctx.fill();
  // skyline
  const towers = [[60, 140, 260], [190, 110, 340], [300, 90, 220], [380, 120, 420], [512, 150, 640], [640, 120, 400], [740, 90, 250], [830, 110, 360], [945, 140, 240]];
  for (const [x, w, h] of towers) {
    const top = 1180 - h;
    ctx.fillStyle = '#041214';
    ctx.beginPath();
    ctx.moveTo(x - w / 2, 1180); ctx.lineTo(x - w / 2, top + 60); ctx.lineTo(x - w / 2 + 14, top + 60); ctx.lineTo(x - w / 2 + 14, top + 30);
    ctx.lineTo(x - w / 2 + 30, top + 30); ctx.lineTo(x - w / 2 + 30, top); ctx.lineTo(x + w / 2 - 30, top); ctx.lineTo(x + w / 2 - 30, top + 30);
    ctx.lineTo(x + w / 2 - 14, top + 30); ctx.lineTo(x + w / 2 - 14, top + 60); ctx.lineTo(x + w / 2, top + 60); ctx.lineTo(x + w / 2, 1180); ctx.fill();
    ctx.strokeStyle = goldD; ctx.lineWidth = 2; ctx.stroke();
    if (h > 500) { ctx.fillStyle = '#041214'; ctx.beginPath(); ctx.moveTo(x - 20, top); ctx.lineTo(x, top - 170); ctx.lineTo(x + 20, top); ctx.fill(); ctx.strokeStyle = gold; ctx.stroke(); }
    for (let y = top + 80; y < 1170; y += 26) for (let k = x - w / 2 + 20; k < x + w / 2 - 20; k += 22) if (rnd() < 0.42) { ctx.fillStyle = rnd() < 0.8 ? gold : '#f0dfa8'; ctx.fillRect(k, y, 8, 12); }
  }
  // water with gold wave lines
  ctx.fillStyle = '#051618'; ctx.fillRect(0, 1180, W, H - 1180);
  ctx.strokeStyle = gold; ctx.lineWidth = 3;
  for (let row = 0; row < 9; row++) {
    const y = 1210 + row * 26;
    ctx.beginPath();
    for (let x = -40; x < W + 40; x += 40) { ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 20, y - 14, x + 40, y); }
    ctx.globalAlpha = 0.8 - row * 0.06; ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // kingfisher in flight
  ctx.save();
  ctx.translate(512, 560); ctx.rotate(-0.18); ctx.scale(1.25, 1.25);
  const wing = (dir) => {
    for (let i = 0; i < 7; i++) {
      const a = -0.25 - i * 0.16;
      const len = 250 - i * 18;
      ctx.save(); ctx.scale(dir, 1); ctx.rotate(a);
      ctx.fillStyle = i % 2 ? '#1a7f9c' : '#2aa7c4';
      ctx.beginPath(); ctx.moveTo(20, 0); ctx.quadraticCurveTo(len * 0.5, -36, len, -6); ctx.quadraticCurveTo(len * 0.55, 18, 20, 20); ctx.fill();
      ctx.strokeStyle = gold; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.restore();
    }
  };
  wing(1); wing(-1);
  // body
  ctx.fillStyle = '#1e95b6';
  ctx.beginPath(); ctx.ellipse(0, 30, 52, 110, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = gold; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#d9662a';
  ctx.beginPath(); ctx.ellipse(0, 50, 34, 78, 0, 0, TAU); ctx.fill();
  // tail
  ctx.fillStyle = '#156f88'; ctx.beginPath(); ctx.moveTo(-26, 120); ctx.lineTo(0, 210); ctx.lineTo(26, 120); ctx.fill(); ctx.stroke();
  // head + beak
  ctx.fillStyle = '#1e95b6'; ctx.beginPath(); ctx.arc(0, -84, 44, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#0b0b0b'; ctx.beginPath(); ctx.moveTo(-12, -118); ctx.lineTo(0, -238); ctx.lineTo(12, -118); ctx.fill();
  ctx.strokeStyle = gold; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#f2e7c9'; ctx.beginPath(); ctx.arc(-18, -92, 9, 0, TAU); ctx.arc(18, -92, 9, 0, TAU); ctx.fill();
  ctx.fillStyle = '#d9662a'; ctx.beginPath(); ctx.ellipse(-30, -78, 9, 16, 0.4, 0, TAU); ctx.ellipse(30, -78, 9, 16, -0.4, 0, TAU); ctx.fill();
  ctx.restore();
  // title
  ctx.fillStyle = gold; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `800 92px ${FONT_DISPLAY}`; ctx.letterSpacing = '26px';
  ctx.fillText('HALCYON', W / 2 + 13, 1448);
  ctx.letterSpacing = '0px';
  // border
  ctx.strokeStyle = gold; ctx.lineWidth = 10; ctx.strokeRect(22, 22, W - 44, H - 44);
  ctx.lineWidth = 3; ctx.strokeRect(42, 42, W - 84, H - 84);
  for (const [x, y] of [[42, 42], [W - 42, 42], [42, H - 42], [W - 42, H - 42]]) { ctx.fillStyle = gold; ctx.beginPath(); ctx.arc(x, y, 16, 0, TAU); ctx.fill(); }
  return c;
}
