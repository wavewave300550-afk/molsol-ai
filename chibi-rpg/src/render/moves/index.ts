import { DA_VINCI_MOVES } from './davinciMoves';
import { DRACO_MOVES } from './dracoMoves';
import type { SignatureMoves } from './types';

/** Signature choreography by model id (`UnitModel.charId`). Placeholders use the shared moves. */
const MOVES: Record<string, SignatureMoves> = {
  davinci: DA_VINCI_MOVES,
  draco: DRACO_MOVES,
};

export function signatureMoves(charId: string | undefined): SignatureMoves | null {
  return (charId && MOVES[charId]) || null;
}

export type { MoveStage, SignatureMoves } from './types';
