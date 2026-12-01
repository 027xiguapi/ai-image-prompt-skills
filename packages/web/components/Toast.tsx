"use client";

import { useCallback, useRef, useState } from "react";

export function useToast() {
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const timer = useRef<number | null>(null);

  const toast = useCallback((text: string, err = false) => {
    setMsg({ text, err });
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(null), err ? 3200 : 1900);
  }, []);

  const view = msg ? <div className={`toast${msg.err ? " err" : ""}`}>{msg.text}</div> : null;

  return { toast, toastView: view };
}
