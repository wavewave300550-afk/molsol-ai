import type { BattleEngine } from './BattleEngine';
import type { ActionResult, BattleEvent, BattleOutcome } from './types';

/**
 * Runs a whole battle with automatic decisions and no animation.
 * Used by unit tests and balance checks. Mirrors the controller's rules:
 * - player ultimates are extra actions used as soon as they are ready;
 * - enemies use their ultimate as their action when ready.
 */
export function simulateBattle(engine: BattleEngine, maxTurns = 500): { outcome: BattleOutcome; turns: number; log: (BattleEvent | ActionResult)[] } {
  const log: (BattleEvent | ActionResult)[] = [...engine.start()];
  let turns = 0;
  while (engine.outcome() === null && turns < maxTurns) {
    for (const p of engine.alive('player')) {
      if (engine.outcome()) break;
      if (engine.isUltimateReady(p)) log.push(engine.performUltimate(p, engine.autoTarget(p)));
    }
    if (engine.outcome()) break;
    const { unit, events } = engine.nextActor();
    log.push(...events);
    if (!unit) break;
    log.push(...engine.beginTurn(unit));
    if (unit.alive && engine.outcome() === null) {
      if (unit.side === 'enemy' && engine.isUltimateReady(unit)) log.push(engine.performUltimate(unit, engine.autoTarget(unit)));
      else log.push(engine.performNormal(unit, engine.autoTarget(unit)));
    }
    log.push(...engine.endTurn(unit));
    turns++;
  }
  return { outcome: engine.outcome(), turns, log };
}
