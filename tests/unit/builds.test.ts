import { describe, expect, it } from "vitest";
import { buildFormSchema, isBuildUrl, normalizeBuildUrl } from "@/lib/builds";

const form = (o: Record<string, unknown> = {}) => ({
  appTypeId: "app1",
  environment: "Staging",
  version: " 2.4.1 (182) ",
  url: "https://teams.microsoft.com/l/file/abc",
  sprintId: null,
  notes: "",
  taskIds: [],
  ...o,
});

describe("build links", () => {
  it("adds https:// to a pasted link without one, and trims", () => {
    expect(normalizeBuildUrl("  onedrive.live.com/x  ")).toBe("https://onedrive.live.com/x");
    expect(normalizeBuildUrl("http://intranet.local/app.apk")).toBe("http://intranet.local/app.apk");
    expect(normalizeBuildUrl("")).toBe("");
  });
  it("accepts web links only", () => {
    expect(isBuildUrl("https://drive.google.com/file/d/1")).toBe(true);
    expect(isBuildUrl("https://nodot")).toBe(false);
    expect(isBuildUrl("file:///C:/app.apk")).toBe(false);
    expect(isBuildUrl("https://has space.com")).toBe(false);
  });
});

describe("buildFormSchema", () => {
  it("cleans up a valid build", () => {
    const r = buildFormSchema.safeParse(form({ url: "testflight.apple.com/join/abc" }));
    expect(r.success && r.data).toMatchObject({ version: "2.4.1 (182)", url: "https://testflight.apple.com/join/abc" });
  });
  it("explains what's missing", () => {
    const r = buildFormSchema.safeParse(form({ version: "", url: "", environment: "Production" }));
    expect(r.success).toBe(false);
    const messages = r.success ? [] : r.error.issues.map((i) => i.message);
    expect(messages).toEqual(expect.arrayContaining(["Enter the version, e.g. 2.4.1 (182)", "Paste the Teams link", "Choose Staging or Demo"]));
  });
});
