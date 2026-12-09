import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ save: vi.fn(), getSignedUrl: vi.fn(), getContext: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({
  adminBucket: () => ({ file: (path: string) => ({ path, save: mocks.save, getSignedUrl: mocks.getSignedUrl }) }),
}));
vi.mock("@/lib/auth", () => ({ getContext: mocks.getContext }));

import { MAX_UPLOAD_BYTES, sanitizeFileName, signedUrl, sniffMatches, uploadValidated, validateUpload } from "@/lib/storage";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const imageFile = (bytes: Uint8Array = png, name = "dish.png", type = "image/png") => new File([Uint8Array.from(bytes).buffer], name, { type });

describe("private file storage", () => {
  beforeEach(() => {
    mocks.save.mockReset().mockResolvedValue(undefined);
    mocks.getSignedUrl.mockReset().mockResolvedValue(["https://signed.test/private"]);
    mocks.getContext.mockReset().mockResolvedValue({ memberships: [{ org_id: "org_1" }] });
  });

  it("validates file size, extension and MIME type", () => {
    expect(validateUpload(new File([new Uint8Array(MAX_UPLOAD_BYTES + 1)], "large.pdf", { type: "application/pdf" }))).toContain("4 MB");
    expect(validateUpload(imageFile(png, "spoof.pdf", "image/png"))).toContain("extension");
    expect(validateUpload(imageFile(png, "dish.png", "application/pdf"))).toContain("extension");
  });

  it("rejects mismatched or truncated signatures", async () => {
    expect(sniffMatches(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), "image/png")).toBe(false);
    expect(validateUpload(imageFile(new Uint8Array([0x3c, 0x73, 0x63, 0x72, 0x69, 0x70, 0x74]), "script.png"))).toBeNull();
    expect(await uploadValidated("dish-photos/org_1", imageFile(new Uint8Array([0x3c, 0x73, 0x63, 0x72, 0x69, 0x70, 0x74]), "script.png"))).toMatchObject({ error: expect.stringContaining("content") });
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("stores valid files at generated private paths with private cache metadata", async () => {
    const result = await uploadValidated("dish-photos/org_1", imageFile());
    expect(result.path).toMatch(/^dish-photos\/org_1\/[0-9a-f-]{36}\.png$/);
    expect(mocks.save).toHaveBeenCalledWith(expect.any(Buffer), expect.objectContaining({ metadata: expect.objectContaining({ contentType: "image/png", cacheControl: "private, no-store" }) }));
    expect(await uploadValidated("dish-photos/org_1/../../other", imageFile())).toMatchObject({ error: expect.stringContaining("destination") });
    expect(await uploadValidated("dish-photos/org_2", imageFile())).toMatchObject({ error: expect.stringContaining("access") });
  });

  it("only signs object paths scoped to the authorized organization and resource", async () => {
    const path = "proofs/org_1/payment_1/123e4567-e89b-42d3-a456-426614174000.png";
    expect(await signedUrl(path, { orgId: "org_2", resourceId: "payment_1" })).toBeNull();
    expect(await signedUrl(path, { orgId: "org_1", resourceId: "payment_2" })).toBeNull();
    expect(mocks.getSignedUrl).not.toHaveBeenCalled();
    expect(await signedUrl(path, { orgId: "org_1", resourceId: "payment_1" })).toBe("https://signed.test/private");
  });

  it("sanitizes original names before storing attachment labels", () => {
    expect(sanitizeFileName("../../receipt\u0000<script>.pdf")).toBe("receipt_script_.pdf");
  });
});
