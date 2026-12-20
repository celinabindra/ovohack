import { Star } from "lucide-react";
import type { Edit, Inquiry } from "../models/inquiry";

export function StarButton({ m, save }: { m: Inquiry; save: (patch: Edit) => void }) {
  return (
    <button
      className="plain starButton"
      aria-label={(m.edit.star ? "Unstar " : "Star ") + m.brand + " · " + m.subject}
      aria-pressed={!!m.edit.star}
      onClick={() => save({ star: !m.edit.star })}
    >
      <Star />
    </button>
  );
}
