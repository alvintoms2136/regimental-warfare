import { useEffect, useRef, useState } from "react";
import { moveStepMs, type BoardFrame } from "./boardPlayback";
import { strikeFeel } from "./combatFeel";
import { Icon } from "./Insignia";

export const AUDIO_MIX_STORAGE_KEY = "regimental-warfare/audio-mix.v1";

export interface AudioMixSettings {
  readonly sfxGain: number;
  readonly musicGain: number;
}

const DEFAULT_AUDIO_MIX: AudioMixSettings = { sfxGain: 80, musicGain: 65 };

function clampPercent(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function readAudioMix(): AudioMixSettings {
  try {
    const raw = window.localStorage.getItem(AUDIO_MIX_STORAGE_KEY);
    if (!raw) return DEFAULT_AUDIO_MIX;
    const parsed = JSON.parse(raw) as Partial<AudioMixSettings>;
    return {
      sfxGain: clampPercent(parsed.sfxGain, DEFAULT_AUDIO_MIX.sfxGain),
      musicGain: clampPercent(parsed.musicGain, DEFAULT_AUDIO_MIX.musicGain),
    };
  } catch {
    return DEFAULT_AUDIO_MIX;
  }
}

function writeAudioMix(settings: AudioMixSettings): void {
  try {
    window.localStorage.setItem(AUDIO_MIX_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

function applyGain(bus: GainNode | null, percent: number) {
  if (!bus) return;
  const level = Math.max(0, Math.min(1, percent / 100));
  try {
    bus.gain.setTargetAtTime(level, bus.context.currentTime, 0.02);
  } catch {
    bus.gain.value = level;
  }
}

// Tiny plucked notes and percussion. Only a player's gesture opens an audio context.
function note(bus: GainNode, hz: number, delay: number, duration: number, level: number, end = hz) {
  const ctx = bus.context;
  const start = ctx.currentTime + delay;
  const source = ctx.createOscillator();
  const envelope = ctx.createGain();
  source.type = end === hz ? "sine" : "triangle";
  source.frequency.setValueAtTime(hz, start);
  source.frequency.exponentialRampToValueAtTime(end, start + duration);
  envelope.gain.setValueAtTime(0, start);
  envelope.gain.linearRampToValueAtTime(level, start + 0.012);
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  source.connect(envelope).connect(bus);
  source.start(start);
  source.stop(start + duration);
}

function score(bus: GainNode) {
  // Four bars of a D minor theme with a slow bass pulse.
  const melody = [294, 440, 523, 494, 392, 330, 294, 220, 262, 392, 440, 330, 294, 220, 196, 220];
  [147, 98, 131, 110].forEach((root, i) => {
    note(bus, root, i * 4, 4.5, .05);
    note(bus, root * 1.5, i * 4 + .4, 3.7, .03);
  });
  melody.forEach((pitch, i) => {
    note(bus, pitch, i, 2.7, .026);
    note(bus, pitch * 2, i + .08, 1.5, .008);
  });
}

export function Sound({ frame, winner, defeat = false }: { frame?: BoardFrame; winner?: string; defeat?: boolean }) {
  const context = useRef<AudioContext | null>(null);
  const mix = useRef<DynamicsCompressorNode | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [music, setMusic] = useState<GainNode | null>(null);
  const [effects, setEffects] = useState<GainNode | null>(null);
  const [levels, setLevels] = useState<AudioMixSettings>(() => readAudioMix());
  const [mixOpen, setMixOpen] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  function toggle(bus: GainNode | null, assign: (value: GainNode | null) => void, initialPercent: number) {
    if (bus) {
      bus.disconnect();
      assign(null);
      return;
    }
    try {
      const ctx = context.current ??= new AudioContext();
      void ctx.resume().catch(() => setUnavailable(true));
      if (!mix.current) {
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -12;
        limiter.knee.value = 10;
        limiter.ratio.value = 12;
        limiter.attack.value = .003;
        limiter.release.value = .16;
        limiter.connect(ctx.destination);
        mix.current = limiter;
      }
      const channel = ctx.createGain();
      channel.gain.value = Math.max(0, Math.min(1, initialPercent / 100));
      channel.connect(mix.current);
      assign(channel);
      if (assign === setEffects && initialPercent > 0) note(channel, 523, 0, .36, .07);
    } catch {
      setUnavailable(true);
    }
  }

  function updateMix(patch: Partial<AudioMixSettings>) {
    setLevels((prev) => {
      const next: AudioMixSettings = {
        sfxGain: patch.sfxGain !== undefined ? clampPercent(patch.sfxGain, prev.sfxGain) : prev.sfxGain,
        musicGain: patch.musicGain !== undefined ? clampPercent(patch.musicGain, prev.musicGain) : prev.musicGain,
      };
      writeAudioMix(next);
      return next;
    });
  }

  useEffect(() => () => { void context.current?.close(); }, []);
  useEffect(() => { applyGain(effects, levels.sfxGain); }, [effects, levels.sfxGain]);
  useEffect(() => { applyGain(music, levels.musicGain); }, [music, levels.musicGain]);

  useEffect(() => {
    if (!mixOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setMixOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMixOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mixOpen]);

  useEffect(() => {
    if (!music) return;
    let timer: number | undefined;
    let channel: GainNode | undefined;
    function syncMusic() {
      window.clearInterval(timer);
      channel?.disconnect();
      if (!music || document.hidden) return;
      const output = music.context.createGain();
      output.connect(music);
      channel = output;
      score(output);
      timer = window.setInterval(() => {
        if (!document.hidden) score(output);
      }, 16000);
    }
    syncMusic();
    document.addEventListener("visibilitychange", syncMusic);
    return () => {
      document.removeEventListener("visibilitychange", syncMusic);
      window.clearInterval(timer);
      channel?.disconnect();
    };
  }, [music]);
  useEffect(() => {
    if (!effects) return;
    if (winner) {
      const cadence = defeat ? [587, 440, 349, 294] : [294, 370, 440, 588];
      cadence.forEach((pitch, i) => note(effects, pitch, i * .14, 1.4, .08));
    } else if (frame?.type === "move") {
      // Alternate footfalls without drawing from the game RNG.
      frame.path.slice(1).forEach((hex, i) => {
        const variation = Math.sin(hex.charCodeAt(0) * 7 + Number(hex.slice(1)) + i * 2.8);
        note(effects, 125 + 6 * variation, i * moveStepMs / 1000, .13, .085 + .009 * variation, 58);
      });
    } else if (frame?.type === "resonance") {
      if (frame.cue === "Ward expired" || frame.cue === "Aura faded") {
        note(effects, 523, 0, .46, .045, 262);
      } else {
        const chord = frame.cue === "Tune"
          ? [440, 660, 880]
          : frame.cue === "Conduct"
            ? [294, 440, 588, 740, 880]
            : frame.cue === "Bridge Memory"
              ? [330, 494, 659]
              : [294, 370, 440, 588];
        chord.forEach((hz, i) => note(effects, hz, i * .035, .75, .045));
      }
    } else if (frame?.type === "strike") {
      const feel = strikeFeel(frame.strike);
      const impactDelay = feel.hitStopMs / 1000;
      if (frame.fracture) {
        [1175, 1760, 2349, 2490].forEach((hz, i) => note(effects, hz, i * .013, .31 - .04 * i, .036));
      }
      if (frame.scattered) note(effects, 440, impactDelay + .1, .43, .054, 185);
      if (frame.wardBurned) note(effects, 880, impactDelay + .04, .32, .045, 440);
      if (feel.tier === "miss") {
        note(effects, frame.ranged ? 360 : 210, 0, .14, .06, 115);
      } else {
        const gain = feel.tier === "rout" ? .18 : feel.tier === "heavy" ? .16 : .12;
        note(effects, frame.ranged ? 470 : 280, 0, .19, gain, 65);
        note(effects, feel.tier === "light" ? 132 : 112, impactDelay, .34, gain + .03, 34);
        note(effects, feel.tier === "light" ? 1046 : 1175, impactDelay, .28, .04);
        if (frame.strike.bonusHits > 0) note(effects, 880, .02, .24, .035, 990);
        if (feel.tier === "rout") {
          note(effects, 330, impactDelay + .08, .28, .085, 220);
          note(effects, 196, impactDelay + .2, .42, .075, 147);
        }
      }
    }
  }, [effects, frame, winner, defeat]);

  if (unavailable) return <span className="field-help">Audio unavailable</span>;
  return <div ref={wrapRef} className="sound-mix-wrap">
    <button type="button" className="tool" aria-pressed={!!effects} aria-label="Sound effects" title="Sound effects"
      onClick={() => toggle(effects, setEffects, levels.sfxGain)}><Icon name={effects ? "sound" : "mute"} /></button>
    <button type="button" className="tool" aria-pressed={!!music} aria-label="Music" title="Music"
      onClick={() => toggle(music, setMusic, levels.musicGain)}><Icon name="music" /></button>
    <button type="button" className="tool" data-testid="audio-mix-btn" aria-expanded={mixOpen}
      aria-label="Audio mix controls" title="Audio mix" onClick={() => setMixOpen((open) => !open)}>
      <Icon name="sliders" />
    </button>
    {mixOpen && (
      <div className="audio-mix-panel" data-testid="audio-mix-panel" role="group" aria-label="Audio volume mix">
        <label className="audio-mix-row">
          <span>SFX <b data-testid="sfx-volume-value">{levels.sfxGain}%</b></span>
          <input
            type="range"
            min={0}
            max={100}
            value={levels.sfxGain}
            data-testid="sfx-volume-slider"
            aria-label="Sound effects volume"
            onChange={(event) => updateMix({ sfxGain: Number(event.target.value) })}
          />
        </label>
        <label className="audio-mix-row">
          <span>Music <b data-testid="music-volume-value">{levels.musicGain}%</b></span>
          <input
            type="range"
            min={0}
            max={100}
            value={levels.musicGain}
            data-testid="music-volume-slider"
            aria-label="Music volume"
            onChange={(event) => updateMix({ musicGain: Number(event.target.value) })}
          />
        </label>
      </div>
    )}
  </div>;
}
