"use client";

import { useEffect, useRef, useState } from "react";

export function AuthMediaPanel() {
  const containerRef = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (typeof IntersectionObserver === "undefined") {
      const timeout = window.setTimeout(() => setVisible(true), 0);
      return () => window.clearTimeout(timeout);
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setVisible(true);
        observer.disconnect();
      },
      { threshold: 0.01 },
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <aside ref={containerRef} className="relative min-h-[38rem] overflow-hidden rounded-r-[1.4rem] bg-[#0fd6d0]">
      {visible && (
        <video
          className="absolute inset-0 h-full w-full object-cover"
          src="/videos/login-hero.mp4"
          poster="/posters/login-hero.jpg"
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          aria-hidden="true"
        />
      )}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(15,214,208,0.08),rgba(15,214,208,0.22))]" />
    </aside>
  );
}
