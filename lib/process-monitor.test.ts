import { describe, it, expect, vi, beforeEach } from "vitest";
import * as bgActions from "./background-tasks/actions";
import { startProcess, finishProcess, isServerBackedProcessType } from "./process-monitor";

describe("lib/process-monitor", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps all browser-local tasks (IMAGE_UPLOAD, PROPERTY_TRANSLATION, AI_DESCRIPTION, SOCIAL_POST, untyped) strictly local-only (0 DB writes)", async () => {
    const createSpy = vi.spyOn(bgActions, "createBackgroundTaskAction").mockResolvedValue({ success: true });
    const updateSpy = vi.spyOn(bgActions, "updateBackgroundTaskAction").mockResolvedValue({ success: true });

    const localTypes = ["IMAGE_UPLOAD", "PROPERTY_TRANSLATION", "AI_DESCRIPTION", "SOCIAL_POST", "SELECTION", undefined];
    for (const type of localTypes) {
      expect(isServerBackedProcessType(type)).toBe(false);
      const id = startProcess(`Task ${type || "untyped"}`, { type });
      finishProcess(id, "PROCESSING", "Working...");
      finishProcess(id, "SUCCESS", "Done");
    }

    await new Promise((r) => setTimeout(r, 30));
    expect(createSpy).not.toHaveBeenCalled();
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("persists server-backed tasks (BLOG_GENERATION) on start and terminal states, skipping intermediate PROCESSING ticks", async () => {
    const createSpy = vi.spyOn(bgActions, "createBackgroundTaskAction").mockResolvedValue({ success: true });
    const updateSpy = vi.spyOn(bgActions, "updateBackgroundTaskAction").mockResolvedValue({ success: true });

    expect(isServerBackedProcessType("BLOG_GENERATION")).toBe(true);
    const id = startProcess("Generate Blog", { type: "BLOG_GENERATION" });
    finishProcess(id, "PROCESSING", "Drafting section 1...");
    finishProcess(id, "PROCESSING", "Drafting section 2...");
    finishProcess(id, "SUCCESS", "Done!");

    await vi.waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ id, status: "SUCCESS", message: "Done!" }),
    );
  });
});
