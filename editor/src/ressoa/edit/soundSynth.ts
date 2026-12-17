// RESSOA (Fase 6c): SONS PRÓPRIOS, sintetizados em código (nenhuma gravação ou arquivo de terceiros).
// Mesmo formato dos sons do ReaCut: PCM 16 bits, mono, 48 kHz, determinístico (sempre os mesmos bytes).

export type SynthSoundId = "ressoa-boom" | "ressoa-riser" | "ressoa-swoosh" | "ressoa-tick" | "ressoa-hit";

export const SYNTH_DURATIONS: Record<SynthSoundId, number> = {
  "ressoa-boom": 1.6,
  "ressoa-riser": 1.3,
  "ressoa-swoosh": 0.7,
  "ressoa-tick": 0.09,
  "ressoa-hit": 0.4,
};

const RATE = 48_000;
const LEVEL = 0.6;
const LIMIT = 0.92;

/** Ruído branco determinístico (mesma semente do gerador do ReaCut). */
function noiseSource(seed = 87452) {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2147483648 - 1;
  };
}

/** Coeficiente de um passa-baixa de um polo para a frequência de corte `fc`. */
const lowpass = (fc: number) => 1 - Math.exp((-2 * Math.PI * fc) / RATE);

function samples(id: SynthSoundId): Float32Array {
  const duration = SYNTH_DURATIONS[id];
  const count = Math.round(duration * RATE);
  const out = new Float32Array(count);
  const noise = noiseSource();
  let phase = 0;
  let lp1 = 0;
  let lp2 = 0;
  for (let i = 0; i < count; i++) {
    const t = i / RATE;
    const u = t / duration;
    const n = noise();
    let v = 0;
    if (id === "ressoa-boom") {
      // Grave de cinema: seno que desce de 70 para 32 Hz, com um sopro de ruído no ataque.
      phase += (2 * Math.PI * (70 - 38 * Math.min(1, u * 1.5))) / RATE;
      lp1 += lowpass(400) * (n - lp1);
      v = Math.sin(phase) * Math.exp(-t * 2.2) + 0.5 * lp1 * Math.exp(-t * 9);
    } else if (id === "ressoa-riser") {
      // Subida: ruído que abre e um tom que sobe; termina no ponto mais alto (é ali a troca).
      phase += (2 * Math.PI * (180 + 820 * u * u)) / RATE;
      lp1 += lowpass(300 + 5000 * u * u) * (n - lp1);
      v = (1.5 * lp1 + 0.4 * Math.sin(phase)) * u * u;
    } else if (id === "ressoa-swoosh") {
      // Passagem de ar mais grave e cheia que o whoosh do ReaCut: o filtro abre e fecha.
      const fc = 250 + 2200 * Math.sin(Math.PI * u);
      lp1 += lowpass(fc) * (n - lp1);
      lp2 += lowpass(fc) * (lp1 - lp2);
      v = lp2 * 3.2 * Math.sin(Math.PI * u) ** 2;
    } else if (id === "ressoa-tick") {
      // Toque discreto para destaque em vídeo calmo.
      v = (0.8 * Math.sin(2 * Math.PI * 2400 * t) + 0.2 * n) * Math.exp(-t * 90);
    } else if (id === "ressoa-hit") {
      // Batida curta: bumbo (150 → 50 Hz) com estalo de ruído.
      phase += (2 * Math.PI * (50 + 100 * Math.exp(-t * 30))) / RATE;
      v = Math.sin(phase) * Math.exp(-t * 12) + 0.45 * n * Math.exp(-t * 30);
    }
    const fade = Math.min(1, t / 0.004, (duration - t) / 0.015);
    out[i] = Math.max(-LIMIT, Math.min(LIMIT, v * LEVEL * fade));
  }
  return out;
}

/** Arquivo WAV completo (cabeçalho + dados) do som. */
export function synthesizeWav(id: SynthSoundId): Uint8Array {
  const data = samples(id);
  const bytes = new Uint8Array(44 + data.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, s: string) => [...s].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + data.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, data.length * 2, true);
  data.forEach((s, i) => view.setInt16(44 + i * 2, Math.round(s * 32767), true));
  return bytes;
}

export const isSynthSound = (id: string): id is SynthSoundId => id in SYNTH_DURATIONS;
