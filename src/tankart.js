// Painting for the terrarium: the sand backdrop, the wooden rim, the glass shine, and name tags.
import { TAU } from "./shared.js";

// Adds ripples, grain, a soft light and dark edges to the plain sand picture. Draws in map units.
export function polishBackdrop(sc, scale) {
  const g = sc.bg.getContext("2d");
  g.save();
  g.scale(scale, scale);
  const { W, H } = sc;
  // wind ripples: pairs of light and dark wavy lines, like a raked sand garden
  for (let y = 18; y < H; y += 26) {
    const ph = y * 0.37;
    for (const [dy, col] of [
      [0, "rgba(90,66,36,0.10)"],
      [2.5, "rgba(255,248,225,0.16)"],
    ]) {
      g.strokeStyle = col;
      g.lineWidth = 1.6;
      g.beginPath();
      for (let x = 0; x <= W; x += 8) {
        const yy = y + dy + Math.sin(x * 0.028 + ph) * 3.2 + Math.sin(x * 0.011 + ph * 2) * 4;
        if (x === 0) g.moveTo(x, yy);
        else g.lineTo(x, yy);
      }
      g.stroke();
    }
  }
  // fine grain
  for (let i = 0; i < W * H * 0.012; i++) {
    g.fillStyle = Math.random() < 0.5 ? "rgba(70,50,25,0.13)" : "rgba(255,250,235,0.2)";
    g.fillRect(Math.random() * W, Math.random() * H, 1.2, 1.2);
  }
  // warm light from the top left
  const light = g.createLinearGradient(0, 0, W * 0.8, H);
  light.addColorStop(0, "rgba(255,244,205,0.30)");
  light.addColorStop(0.45, "rgba(255,244,205,0)");
  g.fillStyle = light;
  g.fillRect(0, 0, W, H);
  // dark edges
  const vig = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.78);
  vig.addColorStop(0, "rgba(40,24,8,0)");
  vig.addColorStop(1, "rgba(40,24,8,0.42)");
  g.fillStyle = vig;
  g.fillRect(0, 0, W, H);
  g.restore();
}

// The wooden rim around the glass, drawn before the tank contents. Screen pixels.
export function drawRim(ctx, x, y, w, h) {
  ctx.save();
  const wood = ctx.createLinearGradient(0, y - 12, 0, y + h + 12);
  wood.addColorStop(0, "#5a4129");
  wood.addColorStop(0.5, "#3f2c1a");
  wood.addColorStop(1, "#2a1c10");
  ctx.fillStyle = wood;
  ctx.beginPath();
  ctx.roundRect(x - 12, y - 12, w + 24, h + 24, 20);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,225,170,0.22)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x - 11, y - 11, w + 22, h + 22, 19);
  ctx.stroke();
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.roundRect(x - 3, y - 3, w + 6, h + 6, 14);
  ctx.fill();
  ctx.restore();
}

// Glass shine over the tank. Screen pixels.
export function drawGlass(ctx, x, y, w, h) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 12);
  ctx.clip();
  const s = ctx.createLinearGradient(x, y, x + w * 0.5, y + h * 0.5);
  s.addColorStop(0, "rgba(255,255,255,0.14)");
  s.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = s;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w * 0.42, y);
  ctx.lineTo(x, y + h * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x + 1, y + 1, w - 2, h - 2, 11);
  ctx.stroke();
  ctx.restore();
}

// The love tank: a warm pink chamber with a nest of soft hearts. World units, clipped by the caller.
export function drawLoveTank(ctx, x0, w, h, t) {
  const g = ctx.createLinearGradient(x0, 0, x0 + w, h);
  g.addColorStop(0, "rgba(255,160,195,0.28)");
  g.addColorStop(1, "rgba(255,120,170,0.12)");
  ctx.fillStyle = g;
  ctx.fillRect(x0, 0, w, h);
  ctx.fillStyle = "rgba(255,210,225,0.18)";
  for (let i = 0; i < 4; i++) {
    const hx = x0 + 14 + ((i * 29) % (w - 20)),
      hy = ((t * 6 + i * 70) % (h + 20)) - 10;
    ctx.font = "13px system-ui";
    ctx.fillText("♥", hx, h - hy);
  }
  // glass wall
  ctx.fillStyle = "rgba(220,240,255,0.5)";
  ctx.fillRect(x0 - 6, 0, 6, h);
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.fillRect(x0 - 5, 0, 1.5, h);
}

// A small name tag under a bug. World units.
export function drawNameTag(ctx, name, x, y, hungry, resting) {
  ctx.save();
  ctx.font = "bold 10px system-ui";
  ctx.textAlign = "center";
  const tw = ctx.measureText(name).width + 14 + (hungry || resting ? 10 : 0);
  ctx.fillStyle = "rgba(24,18,10,0.62)";
  ctx.beginPath();
  ctx.roundRect(x - tw / 2, y - 8, tw, 15, 7.5);
  ctx.fill();
  ctx.fillStyle = "#fff4d6";
  ctx.fillText(name, x + (hungry || resting ? 5 : 0), y + 3);
  if (hungry || resting) {
    ctx.fillStyle = hungry ? "#ff8a6a" : "#8ac4ff";
    ctx.beginPath();
    ctx.arc(x - tw / 2 + 8, y - 0.5, 2.8, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}
