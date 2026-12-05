import { RawMessage } from "@minecraft/server";

/** Localised text: every user-facing string lives in the resource pack's .lang files under `mythos.`. */
export function T(key: string, ...args: (string | number | RawMessage)[]): RawMessage {
  if (!args.length) return { translate: `mythos.${key}` };
  return {
    translate: `mythos.${key}`,
    with: { rawtext: args.map((a) => (typeof a === "object" ? a : { text: String(a) })) },
  };
}

/** Concatenate literal (formatting) strings and translated messages. */
export function join(...parts: (string | RawMessage)[]): RawMessage {
  return { rawtext: parts.map((p) => (typeof p === "string" ? { text: p } : p)) };
}
