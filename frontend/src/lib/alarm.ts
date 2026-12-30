let speakingQueue: string[] = [];
let speaking = false;

/** Play a single order alarm: beep + vibration + notification + speech. */
export function playOrderAlarm(code?: string | null, options?: { speak?: boolean; notify?: boolean }) {
  const speak = options?.speak !== false;
  const notify = options?.notify !== false;
  if (typeof window === 'undefined') return;

  try {
    const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioContextCtor) {
      const ctx = new AudioContextCtor();
      const beep = (start: number, freq = 880, dur = 0.25) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.25, start + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + dur + 0.02);
      };
      const t = ctx.currentTime + 0.05;
      beep(t, 880, 0.2);
      beep(t + 0.3, 880, 0.2);
      beep(t + 0.6, 1046, 0.35);
      window.setTimeout(() => ctx.close().catch(() => {}), 1500);
    }
  } catch {
    /* ignore audio errors */
  }

  try {
    if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 300]);
  } catch {
    /* ignore */
  }

  try {
    if (notify && 'Notification' in window && Notification.permission === 'granted') {
      new Notification('Order ready', {
        body: code ? `Order ${code} is supposed to be ready now.` : 'An order is supposed to be ready now.',
        icon: '/logo.png',
        tag: code ? `order-ready-${code}` : 'order-ready',
      });
    }
  } catch {
    /* ignore */
  }

  try {
    if (speak && 'speechSynthesis' in window) {
      const utterance = new SpeechSynthesisUtterance(code ? `Order ${code} is supposed to be ready now.` : 'An order is supposed to be ready now.');
      utterance.rate = 1;
      utterance.pitch = 1;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    }
  } catch {
    /* ignore */
  }
}

/** Announce order codes one at a time, beep + speech for each, then repeat. */
export async function announceOrderCycle(codes: string[]) {
  if (typeof window === 'undefined' || codes.length === 0) return;
  if (speaking) return; // a cycle is already running
  speaking = true;
  try {
    for (const code of codes) {
      // Re-check each iteration: the order may have been dispatched already.
      playOrderAlarm(code);
      await waitForSpeechIdle();
      await new Promise((r) => setTimeout(r, 600));
    }
  } finally {
    speaking = false;
  }
}

function waitForSpeechIdle(): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) { resolve(); return; }
      if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending) { resolve(); return; }
      window.setTimeout(check, 250);
    };
    check();
  });
}

export async function enableOrderAlarms() {
  if (typeof window === 'undefined') return false;
  let ok = false;
  try {
    if ('Notification' in window && Notification.permission !== 'granted') {
      const permission = await Notification.requestPermission();
      ok = permission === 'granted';
    } else {
      ok = Notification.permission === 'granted';
    }
  } catch {
    ok = false;
  }
  try {
    playOrderAlarm(null);
  } catch {
    /* ignore */
  }
  return ok;
}