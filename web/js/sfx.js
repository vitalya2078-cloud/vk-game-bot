// Звуки боя: всё рождается в WebAudio, файлов нет. По умолчанию выключены (settings.sound).
import { settings } from "./core.js";

let ac = null, out = null, noise = null, live = 0;

function ready() {
  if (!settings.sound || document.hidden) return false;
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try { ac = new AC(); } catch { return false; }
    out = ac.createGain();
    out.gain.value = .5;
    const lim = ac.createDynamicsCompressor();
    out.connect(lim);
    lim.connect(ac.destination);
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ac.state === "suspended") ac.resume().catch(() => {});
  return true;
}
document.addEventListener("visibilitychange", () => { if (ac && document.hidden) ac.suspend().catch(() => {}); });

/** Громкость: быстрый подъём и спад. */
function env(t, dur, vol, up = .004) {
  const g = ac.createGain();
  g.gain.setValueAtTime(.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + up);
  g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  g.connect(out);
  return g;
}
/** Нота: f0 → f1 за dur секунд. */
function tone(at, f0, f1, dur, vol, type = "sine", up) {
  const t = ac.currentTime + at, o = ac.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  o.connect(env(t, dur, vol, up));
  o.start(t);
  o.stop(t + dur + .02);
}
/** Шум через полосу f0 → f1. */
function hiss(at, f0, f1, dur, vol, q = 1, type = "bandpass", up) {
  const t = ac.currentTime + at, s = ac.createBufferSource(), f = ac.createBiquadFilter();
  s.buffer = noise;
  s.loop = true;
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
  s.connect(f);
  f.connect(env(t, dur, vol, up));
  s.start(t, Math.random() * .5);
  s.stop(t + dur + .02);
}
const run = (list, step, dur, vol, type) => list.forEach((f, i) => tone(i * step, f, f, dur, vol, type, .01));

const S = {
  hit() { hiss(0, 2600, 500, .09, .5, .8); tone(0, 190, 70, .1, .4, "triangle"); },
  crit() { hiss(0, 3400, 500, .13, .6, .7); tone(0, 160, 50, .16, .5, "triangle"); tone(.02, 1568, 1540, .38, .16); tone(.02, 2350, 2330, .3, .08); },
  hurt() { tone(0, 130, 48, .18, .55, "sine"); hiss(0, 700, 160, .12, .35, .6, "lowpass"); },
  slam() { tone(0, 95, 30, .36, .8, "sine"); hiss(0, 900, 90, .28, .6, .6, "lowpass"); },
  miss() { hiss(0, 700, 2600, .16, .22, 1.6); },
  wind() { tone(0, 62, 165, .28, .28, "sawtooth", .2); hiss(0, 200, 1100, .28, .16, 2, "bandpass", .2); },
  block() { tone(0, 880, 850, .28, .2, "square"); tone(0, 1320, 1290, .22, .1, "triangle"); hiss(0, 4200, 1800, .07, .45, 1.2); },
  heal() { run([523, 659, 784], .07, .26, .14, "sine"); },
  good() { run([660, 990], .07, .2, .15, "triangle"); },
  coin() { run([1319, 1760], .06, .2, .1, "square"); },
  win() { run([392, 523, 659], .12, .42, .2, "triangle"); },
  level() { run([392, 494, 587, 784, 988], .1, .5, .18, "triangle"); },
  lose() { tone(0, 147, 98, 1.1, .3, "triangle", .05); },
  rage() { tone(0, 70, 110, .5, .4, "sawtooth", .1); hiss(0, 300, 900, .5, .25, 1.2, "bandpass", .1); },
  tap() { hiss(0, 1800, 900, .03, .14, 1); },
  warrior() { tone(0, 120, 40, .26, .7, "sine"); tone(.02, 520, 500, .4, .14, "square"); hiss(0, 1800, 300, .16, .5, .8); },
  mage() { hiss(0, 300, 1600, .16, .3, 1.4, "bandpass", .1); tone(.15, 210, 40, .34, .6, "sine"); hiss(.15, 1600, 140, .34, .55, .6, "lowpass"); },
  ranger() { hiss(0, 1200, 4600, .08, .35, 2.4); hiss(.1, 1200, 4600, .08, .35, 2.4); hiss(.13, 1800, 500, .06, .5); hiss(.23, 1800, 500, .06, .5); },
  paladin() { run([523, 784, 1047], .05, .5, .14, "sine"); hiss(.1, 5200, 2400, .3, .14, .9); },
  rogue() { hiss(0, 5200, 1700, .06, .5, 2); hiss(.07, 6000, 1900, .06, .5, 2); hiss(.14, 6800, 1500, .1, .55, 2); },
  necro() { tone(0, 220, 98, .5, .2, "sawtooth", .12); tone(0, 233, 104, .5, .14, "sawtooth", .12); hiss(0, 500, 1300, .4, .14, 3, "bandpass", .15); },
  druid() { tone(0, 98, 147, .3, .4, "triangle", .06); hiss(0, 900, 2600, .32, .26, 1.1, "bandpass", .1); },
  berserk() { tone(0, 110, 36, .32, .75, "sawtooth"); hiss(0, 2200, 240, .24, .6, .6); },
  shot() { hiss(0, 900, 3800, .1, .3, 2); },
  zap() { hiss(0, 6000, 900, .2, .5, .8); tone(0, 900, 90, .2, .2, "sawtooth"); },
};

/** Не больше трёх сразу; звук выключен или вкладка скрыта - тишина. */
export function play(name) {
  if (!S[name] || live >= 3 || !ready()) return;
  live++;
  setTimeout(() => live--, 260);
  try { S[name](); } catch { /* без звука игра та же */ }
}
