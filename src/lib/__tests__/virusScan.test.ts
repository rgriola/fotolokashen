import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { init, scanStream } = vi.hoisted(() => ({
  init: vi.fn(),
  scanStream: vi.fn(),
}));

vi.mock("clamscan", () => ({
  default: class {
    init = init;
  },
}));

describe("virus scanner initialization", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();
    vi.stubEnv("DISABLE_VIRUS_SCAN", "false");
    vi.stubEnv("VIRUS_SCAN_FAIL_CLOSED", "true");
    scanStream.mockResolvedValue({ isInfected: false, viruses: [] });
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([true, false])(
    "waits to scan simultaneous first uploads with fail-closed=%s",
    async (failClosed) => {
      vi.stubEnv("VIRUS_SCAN_FAIL_CLOSED", String(failClosed));
      scanStream
        .mockResolvedValueOnce({ isInfected: false, viruses: [] })
        .mockResolvedValueOnce({
          isInfected: true,
          viruses: ["Synthetic-Test-Signature"],
        });
      let finishInitialization!: (scanner: {
        scanStream: typeof scanStream;
      }) => void;
      init.mockReturnValue(
        new Promise((resolve) => {
          finishInitialization = resolve;
        }),
      );
      const { scanFile } = await import("../virus-scan");

      const first = scanFile(Buffer.from("first"), "first.jpg");
      const second = scanFile(Buffer.from("second"), "second.jpg");
      expect(init).toHaveBeenCalledOnce();
      finishInitialization({ scanStream });

      expect(await Promise.all([first, second])).toEqual([
        { isInfected: false, scannerAvailable: true },
        {
          isInfected: true,
          scannerAvailable: true,
          viruses: ["Synthetic-Test-Signature"],
        },
      ]);
      expect(scanStream).toHaveBeenCalledTimes(2);
    },
  );

  it.each([true, false])(
    "preserves fail-closed=%s when initialization fails",
    async (failClosed) => {
      vi.stubEnv("VIRUS_SCAN_FAIL_CLOSED", String(failClosed));
      init.mockRejectedValue(new Error("Scanner unavailable"));
      const { scanFile } = await import("../virus-scan");

      expect(await scanFile(Buffer.from("test"))).toMatchObject({
        isInfected: failClosed,
        scannerAvailable: false,
      });
      await scanFile(Buffer.from("retry"));
      expect(init).toHaveBeenCalledOnce();
      expect(scanStream).not.toHaveBeenCalled();
    },
  );
});
