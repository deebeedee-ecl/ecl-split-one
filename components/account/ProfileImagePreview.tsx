import { Expand, X } from "lucide-react";
import type { ReactNode } from "react";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type ProfileImagePreviewProps = {
  src: string;
  label: string;
  children: ReactNode;
};

export function ProfileImagePreview({ src, label, children }: ProfileImagePreviewProps) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={`View full ${label}`}
          className="group relative block h-full w-full cursor-zoom-in rounded-[inherit] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#36D7FF]"
        >
          {children}
          <span className="pointer-events-none absolute top-3 right-3 rounded-full bg-black/65 p-1.5 text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
            <Expand size={16} aria-hidden="true" />
          </span>
        </button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={false}
        overlayClassName="z-[210] bg-black/90"
        className="z-[211] w-fit max-w-[calc(100vw-2rem)] gap-0 rounded-none bg-transparent p-0 ring-0 sm:max-w-[calc(100vw-2rem)]"
      >
        <DialogTitle className="sr-only">{label}</DialogTitle>
        <DialogClose
          type="button"
          aria-label="Close image"
          className="mb-1 flex size-11 items-center justify-center justify-self-end rounded-full bg-white/10 text-white hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-[#36D7FF]"
        >
          <X size={22} aria-hidden="true" />
        </DialogClose>
        {/* Profile uploads may use data URLs. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={label}
          className="block h-auto max-h-[calc(100dvh-5rem)] w-auto max-w-[calc(100vw-2rem)] object-contain"
        />
      </DialogContent>
    </Dialog>
  );
}
