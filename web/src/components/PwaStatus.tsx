import { useEffect, useState } from "react";
import { Button } from "./ui";

export function PwaStatus() {
  const [update, setUpdate] = useState<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    let registration: ServiceWorkerRegistration | null = null;
    let cancelled = false;
    void navigator.serviceWorker?.ready.then((ready) => {
      if (cancelled) return;
      registration = ready;
      void ready.update();
      if (ready.waiting) setUpdate(ready);
      ready.addEventListener("updatefound", () => {
        const worker = ready.installing;
        if (!worker) return;
        worker.addEventListener("statechange", () => { if (worker.state === "installed" && navigator.serviceWorker.controller) setUpdate(ready); });
      });
    });
    return () => { cancelled = true; registration = null; };
  }, []);

  function applyUpdate() {
    update?.waiting?.postMessage({ type: "SKIP_WAITING" });
    window.location.reload();
  }

  return <>
    {update ? <div className="update-prompt no-print" role="status"><span>Update available</span><Button size="sm" variant="primary" type="button" onClick={applyUpdate}>Reload</Button></div> : null}
  </>;
}
