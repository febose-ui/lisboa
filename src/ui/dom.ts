import type { BoundsXZ } from "../contracts";

/** Small DOM helpers shared by the overlay components. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function uiButton(
  text: string,
  action: string,
  className = "lisboa-btn",
): HTMLButtonElement {
  const node = el("button", className, text);
  node.type = "button";
  node.dataset.action = action;
  return node;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Avoid redundant DOM writes when the host updates the pose every frame. */
export function setText(node: HTMLElement, value: string): void {
  if (node.textContent !== value) node.textContent = value;
}

export function asBounds(value: unknown): BoundsXZ | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const minX = record.minX;
  const minZ = record.minZ;
  const maxX = record.maxX;
  const maxZ = record.maxZ;
  if (
    typeof minX !== "number" ||
    typeof minZ !== "number" ||
    typeof maxX !== "number" ||
    typeof maxZ !== "number" ||
    ![minX, minZ, maxX, maxZ].every((entry) => Number.isFinite(entry))
  ) {
    return null;
  }
  return { minX, minZ, maxX, maxZ };
}
