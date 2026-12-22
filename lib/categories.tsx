import {
  House, Zap, ShoppingCart, Pizza, Coffee, Fuel, Sofa, Pill, Shirt, Tv, Camera, Gift, Ellipsis,
  Banknote, Clapperboard, PiggyBank, type LucideIcon,
} from "lucide-react";

export type Cat = { key: string; name: string; color: string; Icon: LucideIcon };

export const EXPENSE: Cat[] = [
  { key: "kirija", name: "Kirija", color: "#5e5ce6", Icon: House },
  { key: "racuni", name: "Računi", color: "#0a84ff", Icon: Zap },
  { key: "namirnice", name: "Namirnice", color: "#30b35a", Icon: ShoppingCart },
  { key: "takeout", name: "Takeout", color: "#ff375f", Icon: Pizza },
  { key: "izlasci", name: "Kafe i izlasci", color: "#ff9f0a", Icon: Coffee },
  { key: "prevoz", name: "Gorivo i prevoz", color: "#bf5af2", Icon: Fuel },
  { key: "kuca", name: "Kuća", color: "#40c8e0", Icon: Sofa },
  { key: "zdravlje", name: "Zdravlje", color: "#ff453a", Icon: Pill },
  { key: "odjeca", name: "Odjeća", color: "#ff6482", Icon: Shirt },
  { key: "pretplate", name: "Pretplate", color: "#7d7aff", Icon: Tv },
  { key: "posao", name: "Oprema za posao", color: "#636366", Icon: Camera },
  { key: "pokloni", name: "Pokloni", color: "#ff8a3d", Icon: Gift },
  { key: "ostalo", name: "Ostalo", color: "#8e8e93", Icon: Ellipsis },
];

export const INCOME: Cat[] = [
  { key: "plata", name: "Plata", color: "#30b35a", Icon: Banknote },
  { key: "klijenti", name: "Klijenti", color: "#0a84ff", Icon: Clapperboard },
  { key: "ostalop", name: "Ostalo", color: "#8e8e93", Icon: PiggyBank },
];

/** Kategorije za koje je obavezan PDF dokaz o uplati */
export const RECEIPT_REQUIRED = ["kirija", "racuni"];
export const needsReceipt = (type: string, category: string) => type === "exp" && RECEIPT_REQUIRED.includes(category);

const ALL: Record<string, Cat> = Object.fromEntries([...EXPENSE, ...INCOME].map((c) => [c.key, c]));
export const cat = (k: string): Cat => ALL[k] || { key: k, name: k, color: "#8e8e93", Icon: Ellipsis };

/** Obojena ikonica kategorije (kvadrat ili krug) */
export function CatIcon({ k, size = 34, round = false }: { k: string; size?: number; round?: boolean }) {
  const c = cat(k);
  return (
    <span className="ic" style={{ background: c.color, width: size, height: size, borderRadius: round ? "50%" : size * 0.27 }} aria-hidden>
      <c.Icon size={Math.round(size * 0.52)} strokeWidth={2.2} color="#fff" />
    </span>
  );
}
