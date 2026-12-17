// attach_file: a photo or PDF the owner attached in the chat filed into a note, as the app's own upload would: an
// `attachments` record under the note's id and a line in its body pointing at it. The bytes come from the chat's file part
// (its stored chat file, or an older chat's data URL: chat-files.ts); the model only names the file. Someone else's content: the write is always marked tainted.
// rename_file: a note's file given a new name, its label in the note (a link's text, a picture's alt), which is what the
// owner sees and downloads it as (core photos.ts `downloadName`). The stored file and its name never change: they are the
// file's key (its OCR, its tile picture, every device's copy of the link), so a rename is an edit of the note alone.
import { tool } from "ai";
import { z } from "zod";
import type { Attached } from "@/core/assistant";
import { inheritTags } from "@/core/lens";
import { parseNote, serializeNote, withBody } from "@/core/notes";
import { fileMarkdown, PDF, pdfName, photoMarkdown, photoName, relabelled } from "@/core/photos";
import * as pb from "@/core/client/pocketbase";
import { localDay } from "@/core/days";
import { definedTags, type NoteService } from "./application/notes";
import { fileBytes } from "./chat-files";
import { checkWrite, noteSaved, onlyNote, TAGS } from "./notes";
import { toolModule } from "./tool-policy";

export const ATTACH = z.object({
  file: z.string().min(1).describe("The attached file's name, as the <attached> block lists it"),
  path: z.string().optional().describe("The note to add it to: notes/<file>.md. Omit, with a title, for a new note"),
  title: z.string().min(1).max(80).optional().describe("A new note's title, when no note fits"),
  text: z.string().optional().describe("A line or two above the file: what it is, in the owner's language"),
  tags: TAGS.optional().describe("A new note's tags"),
});
export type AttachInput = z.infer<typeof ATTACH>;

/** Why the call can't go ahead, or null: checked before the owner is asked, so a bad one goes back to the agent. */
export async function attachProblem(notes: NoteService, files: readonly Attached[], i: AttachInput): Promise<string | null> {
  if (!files.some((f) => f.name === i.file)) return files.length
    ? `No attached file "${i.file}". Attached: ${files.map((f) => f.name).join(", ")}.`
    : "Nothing is attached in this chat.";
  if (!!i.path === !!i.title) return "Pass either path (an existing note) or title (a new one).";
  if (i.path) return checkWrite(notes, i.path);
  if (i.tags?.length) {
    const t = await definedTags(notes, i.tags);
    if ("error" in t) return t.error;
  }
  return null;
}

export const RENAME = z.object({
  path: z.string().describe("The note: notes/<file>.md"),
  file: z.string().min(1).describe("The file's stored name, the last part of its link: scan-0042.pdf, 20261201-120000.jpg"),
  name: z.string().min(1).max(120).describe("Its new name, without the extension: what it is, in the owner's language"),
});
export type RenameInput = z.infer<typeof RENAME>;

/** Why the rename can't go ahead, or null: the note must link to the file, and the name must name something. */
export async function renameProblem(notes: NoteService, i: RenameInput): Promise<string | null> {
  const bad = await checkWrite(notes, i.path);
  if (bad) return bad;
  if (!/[\p{L}\p{N}]/u.test(i.name)) return "Give the file a name with words in it.";
  const cur = await notes.read(i.path);
  if (!cur) return `No note ${i.path}.`;
  const n = parseNote(i.path, cur.text);
  return relabelled(n.body, n.id, i.file, i.name) === null ? `${i.path} has no link to a file "${i.file}": name it as the last part of its link.` : null;
}

export const fileModule = toolModule(({ notes, files, fromPage }) => ({
  attach_file: tool({
    description: "File a photo or PDF the owner attached in this chat into a note: the file is saved to the note and shown in it, as if they had added it in the app, with your line on what it is above it. Into a note that fits (path), or a new one (title, tags from list_tags). The owner confirms. Read it first: you have it in the message.",
    inputSchema: ATTACH,
    execute: async (i) => {
      const bad = await attachProblem(notes, files, i);
      if (bad) return { error: bad };
      const f = files.find((x) => x.name === i.file)!;
      let bytes: Uint8Array;
      try { bytes = await fileBytes(notes.server, f.url); } catch (e) { return { error: `${f.name} couldn't be read: ${(e as Error).message}` }; }
      const t = i.tags && await definedTags(notes, i.tags);
      if (t && "error" in t) return t;
      const text = i.text?.trim() ?? "";

      // A new note is made first, with the line, so the file has an id to go under
      let path = i.path!;
      if (i.title) {
        const finalTags = inheritTags(notes.lens, t?.tags ?? []);
        const meta = { title: i.title.trim(), created: localDay(Date.now()), ...(finalTags.length ? { tags: finalTags } : {}) };
        const made = noteSaved(await notes.create(meta.title, () => serializeNote(meta, text ? `${text}\n` : ""), true));
        if ("error" in made) return made;
        path = made.saved;
      }
      const cur = await notes.read(path);
      if (!cur) return { error: `No note ${path}.` };
      const id = parseNote(path, cur.text).id;
      const taken = new Set((await pb.attachments.list(notes.server, id)).map((p) => p.name));
      const pdf = f.mediaType === PDF, name = pdf ? pdfName(f.name, taken) : photoName(Date.now(), taken);
      let rec: string;
      try { rec = (await pb.attachments.upload(notes.server, id, name, new Blob([bytes as Uint8Array<ArrayBuffer>], { type: pdf ? PDF : "image/jpeg" }))).rec; }
      catch (e) { return { error: `Couldn't save ${f.name}: ${(e as Error).message}` }; }

      const line = pdf ? fileMarkdown(id, name, f.name) : photoMarkdown(id, [name]);
      const add = i.title ? line : [text, line].filter(Boolean).join("\n");
      const saved = noteSaved(await notes.change(path, (file) => {
        const n = parseNote(path, file);
        return withBody(file, n, `${n.body.trimEnd()}${n.body.trim() ? "\n\n" : ""}${add}\n`);
      }, { taint: true }));
      if ("error" in saved) await pb.attachments.remove(notes.server, rec).catch(() => {});
      return saved;
    },
  }),

  rename_file: tool({
    description: "Rename a file in a note (a PDF, picture, drawing or code file), only when the owner asked: the name shown in the note and the one it downloads as. Read what the file is first (read_attachment, read_image, read_drawing) and name it for that: specific (what document, from whom, which year), short, in the owner's language, no extension. Every link to the file in the note takes the name; the stored file is untouched. The owner confirms it.",
    inputSchema: RENAME,
    execute: async (i, { messages }) => {
      const bad = await renameProblem(notes, i);
      if (bad) return { error: bad };
      return noteSaved(await notes.change(i.path, (file) => {
        const n = parseNote(i.path, file);
        return withBody(file, n, relabelled(n.body, n.id, i.file, i.name) ?? n.body);
      }, { taint: await fromPage(messages) }));
    },
  }),
}), {
  // Needs a file attached to a chat message, which Talk has none of
  attach_file: { approval: "files", result: "plain", unavailableInTalk: true, check: ({ notes, files }, i) => attachProblem(notes, files, i) },
  rename_file: { approval: "files", result: "plain", check: ({ notes }, i) => renameProblem(notes, i), run: { results: ["edit"], scope: onlyNote } },
});

