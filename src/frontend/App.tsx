import { useEffect, useState } from "react";

export default function App() {
  const [status, setStatus] = useState("Checking API…");

  useEffect(() => {
    async function checkHealth() {
      try {
        const response = await fetch("/api/health");
        if (!response.ok || (await response.json()).status !== "ok") {
          throw new Error("Health check failed");
        }
        setStatus("API connected");
      } catch {
        setStatus("API unavailable");
      }
    }

    void checkHealth();
  }, []);

  return (
    <main>
      <h1>ovohack</h1>
      <p role="status">{status}</p>
    </main>
  );
}
