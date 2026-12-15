// Squishy sound effects made on the fly.
let ac = null,
  master = null,
  muted = false;
let lastPlay = {};

export function initAudio() {
  if (ac) return;
  try {
    ac = new AudioContext();
    master = ac.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ac.destination);
  } catch {
    ac = null;
  }
}

export function setMuted(m) {
  muted = m;
  if (master) master.gain.value = m ? 0 : 0.5;
}
export const isMuted = () => muted;

export function suspend(on) {
  if (!ac) return;
  if (on) ac.suspend().catch(() => {});
  else ac.resume().catch(() => {});
}

function tone({ f0 = 440, f1 = f0, dur = 0.15, type = "sine", vol = 0.3, delay = 0 }) {
  const t = ac.currentTime + delay;
  const o = ac.createOscillator(),
    g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g);
  g.connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise({ dur = 0.1, vol = 0.3, freq = 1200, q = 1, delay = 0 }) {
  const t = ac.currentTime + delay;
  const len = Math.floor(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const f = ac.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ac.createGain();
  g.gain.value = vol;
  src.connect(f);
  f.connect(g);
  g.connect(master);
  src.start(t);
}

const SFX = {
  hit: () => {
    tone({ f0: 180, f1: 60, dur: 0.12, type: "triangle", vol: 0.35 });
    noise({ dur: 0.07, vol: 0.25, freq: 900 });
  },
  bigHit: () => {
    tone({ f0: 120, f1: 40, dur: 0.22, type: "sine", vol: 0.5 });
    noise({ dur: 0.15, vol: 0.35, freq: 400 });
  },
  slam: () => {
    tone({ f0: 90, f1: 35, dur: 0.25, type: "sine", vol: 0.5 });
    noise({ dur: 0.2, vol: 0.3, freq: 250, q: 0.7 });
  },
  spit: () => {
    noise({ dur: 0.09, vol: 0.25, freq: 2400, q: 2 });
    tone({ f0: 600, f1: 300, dur: 0.08, vol: 0.12 });
  },
  squelch: () => {
    tone({ f0: 300, f1: 50, dur: 0.4, type: "sawtooth", vol: 0.18 });
    noise({ dur: 0.3, vol: 0.25, freq: 500 });
  },
  heal: () => {
    tone({ f0: 700, f1: 1100, dur: 0.18, vol: 0.12 });
    tone({ f0: 1000, f1: 1500, dur: 0.18, vol: 0.08, delay: 0.06 });
  },
  coin: () => {
    tone({ f0: 900, f1: 900, dur: 0.06, type: "square", vol: 0.08 });
    tone({ f0: 1350, f1: 1350, dur: 0.12, type: "square", vol: 0.08, delay: 0.06 });
  },
  place: () => {
    tone({ f0: 320, f1: 220, dur: 0.07, type: "triangle", vol: 0.25 });
  },
  pickup: () => {
    tone({ f0: 260, f1: 380, dur: 0.07, type: "triangle", vol: 0.2 });
  },
  bad: () => {
    tone({ f0: 200, f1: 150, dur: 0.15, type: "square", vol: 0.1 });
  },
  bubble: () => {
    for (let i = 0; i < 5; i++) tone({ f0: 300 + i * 120, f1: 600 + i * 160, dur: 0.08, vol: 0.12, delay: i * 0.07 });
  },
  win: () => {
    [523, 659, 784, 1046].forEach((f, i) =>
      tone({ f0: f, f1: f, dur: 0.22, type: "triangle", vol: 0.2, delay: i * 0.11 }),
    );
  },
  lose: () => {
    [392, 330, 262, 196].forEach((f, i) =>
      tone({ f0: f, f1: f * 0.97, dur: 0.28, type: "triangle", vol: 0.18, delay: i * 0.14 }),
    );
  },
  click: () => {
    tone({ f0: 500, f1: 420, dur: 0.04, type: "triangle", vol: 0.12 });
  },
  flip: () => {
    tone({ f0: 250, f1: 700, dur: 0.18, type: "triangle", vol: 0.25 });
    tone({ f0: 700, f1: 200, dur: 0.2, type: "triangle", vol: 0.2, delay: 0.16 });
  },
  hop: () => {
    tone({ f0: 200, f1: 420, dur: 0.1, vol: 0.1 });
  },
};

export function sfx(name, minGap = 0.04) {
  if (!ac || muted || ac.state !== "running") return;
  const now = ac.currentTime;
  if (lastPlay[name] && now - lastPlay[name] < minGap) return;
  lastPlay[name] = now;
  try {
    SFX[name]?.();
  } catch {
    /* ignore */
  }
}
