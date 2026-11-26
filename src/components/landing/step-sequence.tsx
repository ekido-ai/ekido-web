"use client";

import { useRef } from "react";
import { useMotionOn, useSeen } from "@/components/motion/use-seen";

/**
 * "How it works" reads in order: the first time the steps come into view, a line runs above them from step 1 to
 * step 4 and each number lights as the line reaches it. It plays once. On the server, with reduced motion and
 * without script, the line is simply drawn and nothing moves. Styles are in globals.css (`[data-steps]`).
 */
export function StepSequence({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const motion = useMotionOn();
  const seen = useSeen(ref, 0.2);
  return (
    <div ref={ref} className={`relative ${className ?? ""}`} data-steps={motion ? (seen ? "play" : "wait") : undefined}>
      <span aria-hidden className="pointer-events-none absolute inset-x-0 -top-6 hidden h-0.5 overflow-hidden rounded-full bg-line lg:block">
        <span className="steps-fill block h-full origin-left bg-accent" />
      </span>
      {children}
    </div>
  );
}
