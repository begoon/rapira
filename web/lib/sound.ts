/** Plays ЗВОН and ЗВУК with Web Audio, as a plain square wave like the Agat's speaker. */

import { BEEP, type SoundEvent } from '../../src/graphics.ts';

const VOLUME = 0.08;     // a square wave is loud
const FADE_S = 0.005;    // starting or ending abruptly clicks
const LEAD_S = 0.03;     // time to schedule a tone before it is due
const MAX_TONE_S = 3600;

let context: AudioContext | undefined;
/** The run now playing. Disconnecting it silences everything it has scheduled. */
let output: GainNode | undefined;
/** When the last scheduled tone ends, on the context's clock. */
let end = 0;

/** Whether a program mentions sound at all; the others needn't take the audio device. */
export const mayPlay = (program: string): boolean => /звон|звук/i.test(program);

/** Get ready to play. Browsers allow sound only after a click, so call this from one. */
export function startSound(): void {
  stopSound();
  try {
    context ??= new AudioContext();
  } catch {
    return; // no audio device or no support: the program runs in silence
  }
  void context.resume();
  output = context.createGain();
  output.gain.value = VOLUME;
  output.connect(context.destination);
}

export function stopSound(): void {
  output?.disconnect();
  output = undefined;
  end = 0;
}

/** Tones follow one another without gaps, however unevenly their events arrive. */
export function play(event: SoundEvent): void {
  if (!context || !output) return;
  const { freqHz, durationMs } = event.type === 'beep' ? BEEP : event;
  const duration = Math.min(durationMs / 1000, MAX_TONE_S);
  const start = Math.max(end, context.currentTime + LEAD_S);
  end = start + duration;
  if (freqHz === 0 || duration === 0) return; // a rest

  const envelope = context.createGain();
  const fade = Math.min(FADE_S, duration / 2);
  envelope.gain.setValueAtTime(0, start);
  envelope.gain.linearRampToValueAtTime(1, start + fade);
  envelope.gain.setValueAtTime(1, end - fade);
  envelope.gain.linearRampToValueAtTime(0, end);
  envelope.connect(output);

  const oscillator = context.createOscillator();
  oscillator.type = 'square';
  oscillator.frequency.value = Math.min(freqHz, context.sampleRate / 2);
  oscillator.connect(envelope);
  oscillator.start(start);
  oscillator.stop(end);
}
