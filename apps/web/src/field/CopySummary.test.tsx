// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { CopySummary } from "./CopySummary";
import { downloadFile } from "./download";

vi.mock("./download", () => ({ downloadFile: vi.fn() }));

let root: Root;

function mount(writeText = () => Promise.resolve()) {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const box = document.createElement("div");
  root = createRoot(box);
  act(() => root.render(<CopySummary text={() => "Fish"} file="fish.txt" />));
  const button = box.querySelector("button")!;
  return { copy: () => act(async () => button.click()), status: box.querySelector('[role="status"]')! };
}

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("restarts the announcement delay on repeat copies and cancels it on unmount", async () => {
  const { copy, status } = mount();
  await copy();
  act(() => { vi.advanceTimersByTime(50); });
  await copy();
  act(() => { vi.advanceTimersByTime(50); });
  expect(status.textContent).toBe("");
  act(() => { vi.advanceTimersByTime(50); });
  expect(status.textContent).toBe("Summary copied.");
  await copy();
  expect(status.textContent).toBe("");
  act(() => root.render(null));
  expect(vi.getTimerCount()).toBe(0);
});

it("does not schedule an announcement if the clipboard finishes after unmount", async () => {
  let finish!: () => void;
  const promise = new Promise<void>((resolve) => { finish = resolve; });
  const { copy } = mount(() => promise);
  await copy();
  act(() => root.render(null));
  await act(async () => finish());
  expect(vi.getTimerCount()).toBe(0);
});

it("ignores an older clipboard failure after a newer copy succeeds", async () => {
  let fail!: () => void;
  const first = new Promise<void>((_, reject) => { fail = reject; });
  const { copy, status } = mount(vi.fn(() => Promise.resolve()).mockReturnValueOnce(first));
  await copy();
  await copy();
  await act(async () => fail());
  expect(downloadFile).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(1);
  act(() => { vi.advanceTimersByTime(100); });
  expect(status.textContent).toBe("Summary copied.");
});
