import { describe, it, expect, vi, beforeEach } from "vitest";
import * as bgActions from "./background-tasks/actions";
import { startProcess, finishProcess } from "./process-monitor";

describe("lib/process-monitor", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps IMAGE_UPLOAD tasks strictly local-only (0 DB writes across start, progress ticks, and finish)", async () => {
    const createSpy = vi.spyOn(bgActions, "createBackgroundTaskAction").mockResolvedValue({ success: true });
    const updateSpy = vi.spyOn(bgActions, "updateBackgroundTaskAction").mockResolvedValue({ success: true });

    const id = startProcess("Uploading images (15)", { type: "IMAGE_UPLOAD" });
    finishProcess(id, "PROCESSING", "Uploaded 1/15");
    finishProcess(id, "PROCESSING", "Uploaded 2/15");
    finishProcess(id, "SUCCESS", "Uploaded 15/15");

    await new Promise((r) => setTimeout(r, 30));
    expect(createSpy).not.toHaveBeenCalled();
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("persists server-backed tasks (e.g. BLOG_GENERATION) on start and terminal states, skipping intermediate PROCESSING ticks", async () => {
    const createSpy = vi.spyOn(bgActions, "createBackgroundTaskAction").mockResolvedValue({ success: true });
    const updateSpy = vi.spyOn(bgActions, "updateBackgroundTaskAction").mockResolvedValue({ success: true });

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
