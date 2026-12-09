// Optional cloud saves through the claude.ai artifact runtime (db + user capabilities).
// When the page runs elsewhere (or the viewer is signed out) everything here is a no-op
// and the game keeps using local storage only.
import type { GameState } from '../game/types';

type Snap = { exists: boolean; data(): Record<string, unknown> | undefined; id?: string; metadata?: { fromCache?: boolean } };
interface DocRef { get(): Promise<Snap>; set(v: unknown): Promise<void>; delete(): Promise<void> }
interface CollRef { doc(id: string): DocRef; get(): Promise<{ docs: Snap[] }> }
interface DbNs { collection(path: string): CollRef }
interface UserNs { id(): Promise<string | null> }
interface ClaudeRuntime { use(name: string): Promise<unknown> }

export interface CloudSave { slot: string; code: string; savedAt: number; wave: number; coreLevel: number }

export class Cloud {
  private coll: CollRef | null = null;
  private writing = new Map<string, boolean>();
  private pending = new Map<string, CloudSave>();
  available = false;

  /** Resolve the capabilities (may take a while; never throws). */
  async init(): Promise<boolean> {
    try {
      const rt = (window as unknown as { claude?: ClaudeRuntime }).claude;
      if (!rt || typeof rt.use !== 'function') return false;
      const timeout = new Promise<null>((r) => setTimeout(() => r(null), 15000));
      const [db, user] = await Promise.race([Promise.all([rt.use('db'), rt.use('user')]), timeout.then(() => [null, null])]) as [DbNs | null, UserNs | null];
      if (!db || !user) return false;
      const id = await user.id();
      if (!id) return false;
      this.coll = db.collection('data/users/' + id);
      this.available = true;
      return true;
    } catch {
      return false;
    }
  }

  async list(): Promise<CloudSave[]> {
    if (!this.coll) return [];
    try {
      const q = await this.coll.get();
      const out: CloudSave[] = [];
      for (const d of q.docs) {
        const v = d.data();
        if (!v || typeof v.code !== 'string' || typeof v.slot !== 'string') continue;
        out.push({ slot: v.slot as string, code: v.code as string, savedAt: Number(v.savedAt) || 0, wave: Number(v.wave) || 1, coreLevel: Number(v.coreLevel) || 1 });
      }
      return out;
    } catch {
      return [];
    }
  }

  /** Queue a save; one write at a time per slot, the newest wins. */
  save(slot: string, s: GameState, code: string): void {
    if (!this.coll) return;
    this.pending.set(slot, { slot, code, savedAt: s.savedAt || Date.now(), wave: s.wave, coreLevel: s.coreLevel });
    void this.flush(slot);
  }

  private async flush(slot: string): Promise<void> {
    if (!this.coll || this.writing.get(slot)) return;
    const v = this.pending.get(slot);
    if (!v) return;
    this.pending.delete(slot);
    this.writing.set(slot, true);
    try { await this.coll.doc('save-' + slot).set(v); } catch { /* offline / refused: local copy remains */ }
    this.writing.set(slot, false);
    if (this.pending.has(slot)) void this.flush(slot);
  }

  async remove(slot: string): Promise<void> {
    if (!this.coll) return;
    this.pending.delete(slot);
    try { await this.coll.doc('save-' + slot).delete(); } catch { /* ignore */ }
  }
}
