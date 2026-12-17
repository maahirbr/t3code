import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
let open = false;

function setOpen(next: boolean) {
  if (next === open) return;
  open = next;
  for (const listener of listeners) listener();
}

export function openWorktreeJanitor(): void {
  setOpen(true);
}

export function closeWorktreeJanitor(): void {
  setOpen(false);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const isOpen = () => open;

export function useWorktreeJanitorOpen(): boolean {
  return useSyncExternalStore(subscribe, isOpen, isOpen);
}
