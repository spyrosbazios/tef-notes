// A file link's text, the name its viewer shows and downloads it as (src/editor/files.ts `linkLabel`).
import { expect, test } from "bun:test";
import { linkLabel } from "../src/editor/files";
import { parse } from "../src/editor/markdown";

const PDF = "../attachments/n1/scan-0042.pdf";

test("the link's whole text, bold and all, from its first run", () => {
  const doc = parse(`Before\n\nSee [Lease **2026**](${PDF}) and [another](../attachments/n1/b.pdf)\n\n[later](${PDF})`);
  expect(linkLabel(doc, PDF)).toBe("Lease 2026");
  expect(linkLabel(doc, "../attachments/n1/b.pdf")).toBe("another");
});

test("empty for a file the note doesn't link", () => {
  expect(linkLabel(parse("Nothing here"), PDF)).toBe("");
});
