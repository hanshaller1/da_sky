import { skyDefaults } from '../reverb-core.js';

export function parameterDefinitions(machines) {
  const d = skyDefaults;
  const control = (key, label, min, max, initial, unit, extra = {}) => ({
    key, label, min, max, default: initial, unit, ...extra
  });
  const button = (key, label) => control(key, label, 0, 1, Number(d[key]), undefined, {
    options: [{ value: 0, label: 'Off' }, { value: 1, label: 'On' }], event: true, button: true
  });
  return [
    control('machine', 'Machine', 0, machines.length - 1, d.machine, undefined, {
      options: machines.map(({ name }, value) => ({ value, label: name })), event: true
    }),
    control('decay', 'Decay', Math.min(...machines.map(m => m.decay[0])),
      Math.max(...machines.map(m => m.decay[1])), d.rt, 'time', { log: true }),
    control('preDelay', 'Pre-Delay', 0, 0.5, d.predelayMs / 1000, 'time', { step: .001 }),
    control('mix', 'Mix', 0, 1, d.mix, 'percent', { role: 'mix' }),
    control('tone', 'Tone', -5, 5, (d.tone - 0.5) * 10, 'db'),
    control('p1', 'Param 1', 0, 1, d.p1),
    control('p2', 'Param 2', 0, 1, d.p2),
    control('mod', 'Mod', 0, 1, d.mod, 'percent'),
    control('lowEnd', 'Bass Decay', 0.35, 1.8, 1, 'percent'),
    control('lowCut', 'Low Cut', 20, 400, d.lowCutHz, 'hz', { log: true }),
    control('highCut', 'High Cut', 1500, 1500 * 13.33, d.highCutHz, 'hz', { log: true }),
    control('width', 'Width', 0, 1.5, d.width, 'percent'),
    button('freeze', 'Infinite'),
    button('killDry', 'Kill Dry'),
  ];
}
