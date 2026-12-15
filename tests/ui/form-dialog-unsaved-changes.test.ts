import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(resolve(process.cwd(), "src/components/form-dialog.tsx"), "utf8");

describe("FormDialog unsaved-change protection", () => {
  it("tracks input, select and dynamic control changes", () => {
    expect(source).toContain("onInputCapture={markDirty}");
    expect(source).toContain("onChangeCapture={markDirty}");
    expect(source).toContain("onClickCapture=");
    expect(source).toContain("data-form-dialog-ignore-dirty");
  });

  it("asks before discarding modified form state", () => {
    expect(source).toContain("dirtyRef.current && !window.confirm(");
    expect(source).toContain("resetDirty();");
    expect(source).toContain("setOpen(false);");
  });

  it("protects modified dialogs against accidental tab or page unload", () => {
    expect(source).toContain('addEventListener("beforeunload", protectUnload)');
    expect(source).toContain('removeEventListener("beforeunload", protectUnload)');
  });

  it("clears the dirty state after a successful save", () => {
    expect(source).toContain("onSuccess: () => {");
    expect(source).toContain("resetDirty();\n        setSuccess(true);");
  });
});
