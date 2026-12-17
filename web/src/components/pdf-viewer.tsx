// A note's PDF read in the app: pdf.js (src/pdf/pages.ts, the same the phone's viewer page runs) in a dialog, the pages one
// under another, a counter that jumps to a page, zoom buttons. In a window and not the browser's own viewer because the
// server serves attachments under a CSP sandbox, which Chrome's viewer can't open. pdf.js is a chunk of its own,
// loaded when the first PDF opens. A page-shaped skeleton stands in until the first pages are drawn, then fades out as they fade in.
import { transition, useTempoTransition } from "@animate-ui/react/utils/motion";
import { Download, Minus, Plus } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Boundary } from "@/components/boundary";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { downloadName } from "@/core/photos";
import { useNarrow } from "@/hooks/media";
import { downloadFile } from "@/lib/export";
import { report } from "@/lib/report";
import { message } from "@/services/api";
import type { PdfPages } from "@/pdf/pages";

const STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

/** `url`: the file on the server; `name`: its stored name; `label`: its name in the note, what the header says and what it
 *  downloads as. Null `url` is closed. */
export function PdfViewer({ url, name, label, onClose }: { url: string | null; name: string; label: string; onClose: () => void }) {
  const narrow = useNarrow();
  return (
    <Dialog open={url !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent aria-describedby={undefined} data-side={narrow ? "bottom" : undefined} className="flex h-[92dvh] w-[min(56rem,96vw)] max-w-none flex-col gap-0 p-0 sm:max-w-none">
        <DialogTitle className="truncate border-b border-line py-3 pr-12 pl-4 text-sm font-semibold">{label || name}</DialogTitle>
        <DialogDescription className="sr-only">The PDF, page by page</DialogDescription>
        {url ? <Boundary what="The PDF" resetKey={url}><Pages key={url} url={url} name={downloadName(label, name)} /></Boundary> : null}
      </DialogContent>
    </Dialog>
  );
}

/** `name`: what it downloads as. */
function Pages({ url, name }: { url: string; name: string }) {
  const host = useRef<HTMLDivElement>(null), pdf = useRef<PdfPages | null>(null);
  const [zoom, setZoom] = useState(2), [state, setState] = useState<"loading" | "shown" | "failed">("loading");
  const [err, setErr] = useState("");
  // The pages can zoom once they are all laid out (`showPdf` resolved): until then the buttons wait, so the label is always the zoom they have
  const [ready, setReady] = useState(false);
  const fade = useTempoTransition(transition.fade), reveal = useTempoTransition(transition.reveal);

  useEffect(() => {
    let live = true;
    (async () => {
      const [{ showPdf }, res] = await Promise.all([import("@/pdf/pages"), fetch(url)]);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (!live) return;
      const shown = await showPdf(host.current!, bytes, () => { if (live) setState("shown"); });
      if (live) { pdf.current = shown; setReady(true); } else shown.destroy();
    })().catch((e) => { if (live) { setState("failed"); setErr(message(e)); } });
    return () => { live = false; pdf.current?.destroy(); pdf.current = null; };
  }, [url]);

  const step = (d: number) => {
    const next = Math.min(Math.max(zoom + d, 0), STEPS.length - 1);
    setZoom(next);
    pdf.current?.zoom(STEPS[next]);
  };

  return (
    <>
      <div className="relative min-h-0 flex-1 overflow-auto p-3">
        <p role="status" className="sr-only">{state === "loading" ? "Opening…" : ""}</p>
        <AnimatePresence initial={false}>
          {state === "loading" ? (
            <motion.div key="page" aria-hidden className="absolute inset-x-3 top-3" exit={{ opacity: 0, transition: fade }}>
              <Skeleton className="mx-auto aspect-[3/4] w-full max-w-xl rounded-sm" />
            </motion.div>
          ) : null}
        </AnimatePresence>
        {state === "failed" ? <p className="p-6 text-center text-down text-sm">Couldn’t open it: {err}</p> : null}
        <motion.div ref={host} initial={false} animate={{ opacity: state === "shown" ? 1 : 0, transition: reveal }} />
      </div>
      <footer className="flex h-12 shrink-0 items-center justify-center gap-2 border-t border-line text-dim text-sm">
        <Button variant="ghost" size="icon" aria-label="Zoom out" disabled={!ready || zoom === 0} onClick={() => step(-1)}><Minus /></Button>
        <span className="w-12 text-center tabular-nums">{Math.round(STEPS[zoom] * 100)}%</span>
        <Button variant="ghost" size="icon" aria-label="Zoom in" disabled={!ready || zoom === STEPS.length - 1} onClick={() => step(1)}><Plus /></Button>
        <Button variant="ghost" size="icon" aria-label="Download" onClick={() => report(downloadFile(url, name))}><Download /></Button>
      </footer>
    </>
  );
}
