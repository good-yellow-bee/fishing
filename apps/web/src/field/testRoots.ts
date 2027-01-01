import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const roots: Root[] = [];

export function createTestRoot(container: HTMLElement) {
  const root = createRoot(container);
  roots.push(root);
  return root;
}

export async function unmountTestRoots() {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
}
