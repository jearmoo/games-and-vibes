type SoundName = 'bonk-other' | 'point-3' | 'point-1' | 'skip' | 'bonk-self';

const SOUND_NAMES: SoundName[] = ['bonk-other', 'point-3', 'point-1', 'skip', 'bonk-self'];

/**
 * Web Audio, created and resumed inside the first tap: iOS only lets a page make sound after a user gesture, and a
 * context unlocked that way stays usable for later sounds that arrive from the server outside any tap.
 */
let audio: AudioContext | null = null;
const buffers: Partial<Record<SoundName, AudioBuffer>> = {};

async function loadSound({ ctx, name }: { ctx: AudioContext; name: SoundName }) {
  const res = await fetch(`/sounds/${name}.wav`);
  buffers[name] = await ctx.decodeAudioData(await res.arrayBuffer());
}

function unlock() {
  if (audio) return;
  audio = new AudioContext();
  void audio.resume();
  for (const name of SOUND_NAMES) void loadSound({ ctx: audio, name }).catch(() => {});
}

/** iOS suspends or interrupts the context on a phone call or a trip to the background, and never resumes it itself. */
function resumeIfStopped() {
  if (!audio || audio.state === 'running') return;
  void audio.resume().catch(() => {});
}

/**
 * Call once at startup. Sounds stay silent until the player has tapped somewhere on the page. Every later tap, and the
 * page becoming visible again, resumes a context that iOS stopped.
 */
export function unlockSoundsOnFirstGesture() {
  const onGesture = () => {
    unlock();
    resumeIfStopped();
  };
  window.addEventListener('pointerdown', onGesture);
  window.addEventListener('keydown', onGesture);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') resumeIfStopped();
  });
}

export function playSound(name: SoundName) {
  const buffer = buffers[name];
  if (!audio || !buffer) return;
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.connect(audio.destination);
  source.start();
}

let lastBonkOtherAt = 0;

export function noteBonkOther() {
  lastBonkOtherAt = Date.now();
}

export function shouldSuppressSelfBonk() {
  return Date.now() - lastBonkOtherAt < 2000;
}
