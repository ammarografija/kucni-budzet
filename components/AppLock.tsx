"use client";

import { useEffect, useState } from "react";
import { ScanFace } from "lucide-react";
import { lockEnabled, onResume, unlock } from "@/lib/native";

/** Prekriva aplikaciju dok korisnik ne potvrdi Face ID (samo ako je uključeno u Postavkama) */
export default function AppLock() {
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    let off = () => {};
    const tryUnlock = async () => { if (await unlock()) setLocked(false); };
    if (lockEnabled()) { setLocked(true); tryUnlock(); }
    onResume(() => { if (lockEnabled()) { setLocked(true); tryUnlock(); } }).then((f) => (off = f));
    return () => off();
  }, []);

  if (!locked) return null;
  return (
    <div className="lock" role="dialog" aria-label="Aplikacija je zaključana">
      <ScanFace size={64} strokeWidth={1.6} color="var(--blue)" />
      <h1 style={{ fontSize: 24, margin: 0 }}>Kućni budžet je zaključan</h1>
      <button className="btn" style={{ maxWidth: 280 }} onClick={async () => { if (await unlock()) setLocked(false); }}>Otključaj</button>
    </div>
  );
}
