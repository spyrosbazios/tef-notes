// A file's two names: the stored one, its key, and the label in the note it downloads under.
import { describe, expect, it } from "bun:test";
import { downloadName, relabelled } from "../src/photos";

describe("downloadName", () => {
  it("is the label with the stored file's extension, once", () => {
    expect(downloadName("Lease agreement 2026", "scan-0042.pdf")).toBe("Lease agreement 2026.pdf");
    expect(downloadName("Lease agreement 2026.PDF", "scan-0042.pdf")).toBe("Lease agreement 2026.pdf");
    expect(downloadName("Μισθωτήριο", "document.pdf")).toBe("Μισθωτήριο.pdf");
    expect(downloadName("Kitchen plan", "kitchen.png")).toBe("Kitchen plan.png");
  });
  it("takes out what a file system refuses, and keeps it short", () => {
    expect(downloadName(' a/b: "c"? \n', "x.ts")).toBe("a b c.ts");
    expect(downloadName("..hidden..", "x.pdf")).toBe("hidden.pdf");
    expect(downloadName("y".repeat(300), "x.pdf")).toBe(`${"y".repeat(120)}.pdf`);
  });
  it("is the stored name when the label names nothing", () => {
    expect(downloadName("", "20261201-120000.jpg")).toBe("20261201-120000.jpg");
    expect(downloadName(" .. ", "a.pdf")).toBe("a.pdf");
  });
});

describe("relabelled", () => {
  const body = [
    "Before [scan 0042.pdf](../attachments/n1/scan-0042.pdf) after",
    "![](../attachments/n1/20261201-120000.jpg)",
    "[other](../attachments/n1/other.pdf) and [same](attachments/n1/scan-0042.pdf)",
  ].join("\n");

  it("labels every link to the file, and nothing else", () => {
    expect(relabelled(body, "n1", "scan-0042.pdf", "Lease [2026]")).toBe([
      "Before [Lease \\[2026\\]](../attachments/n1/scan-0042.pdf) after",
      "![](../attachments/n1/20261201-120000.jpg)",
      "[other](../attachments/n1/other.pdf) and [Lease \\[2026\\]](attachments/n1/scan-0042.pdf)",
    ].join("\n"));
  });
  it("gives a picture its alt", () => {
    expect(relabelled(body, "n1", "20261201-120000.jpg", "Receipt\nfrom the shop")?.split("\n")[1])
      .toBe("![Receipt from the shop](../attachments/n1/20261201-120000.jpg)");
  });
  it("takes a label with escapes in it as one", () => {
    expect(relabelled("[a \\] b](../attachments/n1/x.pdf)", "n1", "x.pdf", "c")).toBe("[c](../attachments/n1/x.pdf)");
  });
  it("is null when nothing points at the file, or at another note's", () => {
    expect(relabelled(body, "n1", "nope.pdf", "x")).toBeNull();
    expect(relabelled(body, "n2", "other.pdf", "x")).toBeNull();
  });
});
