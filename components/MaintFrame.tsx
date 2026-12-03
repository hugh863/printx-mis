"use client";
import { useEffect, useState } from "react";

/** Shows the Machine Maintenance app (served at /maint-app) in a full-height frame. */
export default function MaintFrame({ view, defaultHash }: { view: "maint" | "tooling"; defaultHash: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    const h = window.location.hash.slice(1) || defaultHash;
    setSrc(`/maint-app?view=${view}${h ? "#" + h : ""}`);
  }, [view, defaultHash]);
  return (
    <div className="-m-4 sm:-m-6">
      {src && <iframe src={src} title={view === "tooling" ? "Dies & Spare Parts" : "Machine Maintenance"} className="block w-full border-0" style={{ height: "100vh", minHeight: 700 }} />}
    </div>
  );
}
