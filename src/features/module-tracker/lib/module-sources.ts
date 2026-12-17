import type { Module } from "../types/module";

/**
 * Which workspace each module is stored in. A combined Module Tracker lists modules from every
 * workspace the QA can reach, and an edit has to be saved where the record actually lives, so
 * every row resolves to its own workspace before it is changed, deleted, or read for progress.
 */
export function moduleSources<S extends { modules: Module[] }>(sources: S[]) {
  const owners = new Map<string, S>();
  for (const source of sources) for (const module of source.modules) owners.set(module.id, source);
  return owners;
}
