"use client";

import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, type ReactNode, type RefObject } from "react";
import { cn } from "@/lib/utils";
import styles from "./reels-viewer.module.css";

export function ReelSurface({ stage, kind, open, onClose, title, finalFocus, playlistHeader, children }: {
  stage: RefObject<HTMLDivElement | null>;
  kind: "playlist" | "purchase" | "settings";
  open: boolean;
  onClose: () => void;
  title: string;
  finalFocus: () => HTMLElement | null;
  playlistHeader?: { categories?: ReactNode; sort: ReactNode };
  children: ReactNode;
}) {
  const drag = useRef<number | null>(null);
  const t = useTranslations("ReelsPage");
  const sheet = kind !== "settings";
  const heading = (
    <div className={playlistHeader ? styles.playlistTabRow : "flex items-center justify-between gap-2"}>
      <Dialog.Title className={playlistHeader?.categories ? "sr-only" : cn("m-0 min-w-0 flex-1 font-sans text-sm font-semibold", playlistHeader && "pl-3")}>
        {title}
      </Dialog.Title>
      {playlistHeader?.categories}
      <Dialog.Close type="button" aria-label={t("closePanel", { title })} className={styles.closeButton}>
        <X size={18} aria-hidden />
      </Dialog.Close>
    </div>
  );

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal container={stage}>
        <Dialog.Backdrop className={styles.backdrop} data-kind={kind} />
        <Dialog.Popup className={styles.popup} data-kind={kind} finalFocus={finalFocus}>
          <div className={playlistHeader ? styles.playlistHeader : "shrink-0"}>
            <div className={playlistHeader ? styles.playlistDragArea : styles.surfaceHeader}
              onPointerDown={(event) => {
                if (!sheet || event.button !== 0 || (event.target instanceof Element && event.target.closest("button"))) return;
                drag.current = event.clientY;
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerUp={(event) => {
                if (drag.current !== null && event.clientY - drag.current > 42) onClose();
                drag.current = null;
              }}
              onPointerCancel={() => { drag.current = null; }}>
              {sheet && <span aria-hidden className={styles.handle} />}
              {!playlistHeader && heading}
            </div>
            {playlistHeader && heading}
            {playlistHeader?.sort}
          </div>
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
