// Movement player: plays a pattern in a loop, smooths transitions. Independent of the three.js scene.
import { BIND, ease, lerpPose, samplePose } from './pose.js';
import { PATTERNS } from './patterns.js';
import { unplant } from './fk.js';

export const BLEND_SECONDS = 0.4;
export const REP_SECONDS = 2.5;

/**
 * @param {{ applyPose: (pose: import('./pose.js').Pose) => void, setEffort: (e: number) => void,
 *           setProps: (specs: import('./patterns.js').PropSpec[]) => void, patterns?: typeof PATTERNS }} sinks
 */
export function createPlayer({ applyPose, setEffort, setProps, patterns = PATTERNS }) {
  /** @type {'idle'|'playing'|'stopping'} */
  let mode = 'idle';
  let motion = null;
  let current = BIND;
  let from = BIND;
  let blend = 0;
  let time = 0;
  let effort = 0;
  let effortFrom = 0;
  let phase = 0;
  let fade = 0;

  const player = {
    /** @type {string|null} */
    playing: null,
    /** Camera suggestion of the playing exercise (null if none). */
    camera: () => motion?.camera ?? null,
    /** Playing motion (key poses, effort curve…) or null. */
    motion: () => motion,
    /** @param {{ id: string, pattern: string, params?: object }} exercise */
    play(exercise) {
      const make = patterns[exercise.pattern];
      if (!make) {
        console.warn(`No movement pattern: ${exercise.pattern}`);
        return false;
      }
      motion = make(exercise.params ?? {}, exercise.id);
      from = current;
      blend = 0;
      time = 0;
      mode = 'playing';
      player.playing = exercise.id;
      setProps(motion.props);
      return true;
    },
    /** For visual review: jumps to the given phase of the rep (0..1) without a blend. */
    seek(p) {
      if (!motion) return;
      mode = 'playing';
      blend = 1;
      time = p * REP_SECONDS;
      phase = p;
      fade = 1;
      current = samplePose(motion.keys, p);
      effort = motion.effort(p);
      applyPose(current);
      setEffort(effort, phase, fade);
    },
    /** While true time does not advance (keeps the review capture still). */
    paused: false,
    stop() {
      if (mode !== 'playing') return;
      from = current;
      blend = 0;
      effortFrom = effort;
      mode = 'stopping';
      player.playing = null;
    },
    /** @param {number} dt seconds */
    update(dt) {
      if (mode === 'idle') return;
      if (player.paused) dt = 0;
      const blending = blend < 1;
      blend = Math.min(1, blend + dt / BLEND_SECONDS);
      if (mode === 'playing') {
        // The rep does not start until the blend ends: the target stays fixed at the first key pose. If the target changed every
        // frame, slerp's short path would flip to the other side halfway and a limb would jump in a single frame.
        if (!blending) time += dt;
        phase = (time % REP_SECONDS) / REP_SECONDS;
        fade = blend;
        const target = samplePose(motion.keys, phase);
        current = blend < 1 ? lerpPose(unplant(from), unplant(target), ease(blend)) : target;
        effort = motion.effort(phase) * blend;
      } else {
        if (blend >= 1) {
          current = BIND;
          effort = 0;
          fade = 0;
          mode = 'idle';
          motion = null;
          setProps([]);
        } else {
          current = lerpPose(unplant(from), unplant(BIND), ease(blend));
          effort = effortFrom * (1 - blend);
          fade = 1 - blend;
        }
      }
      applyPose(current);
      setEffort(effort, phase, fade);
    },
  };
  return player;
}
