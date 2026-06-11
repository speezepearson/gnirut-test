import { useEffect, useState } from "react";

export default function Countdown({ deadline }: { deadline: number }) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(interval);
  }, []);

  const remaining = Math.max(0, Math.ceil((deadline - now) / 1000));
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  return (
    <span className={`countdown${remaining <= 10 ? " urgent" : ""}`}>
      {minutes}:{seconds.toString().padStart(2, "0")}
    </span>
  );
}
