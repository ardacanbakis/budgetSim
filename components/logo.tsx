import Image from "next/image";

/**
 * The app's mark, a neon $ on black: public/icon.svg, the drawing the home
 * screen and tab icons are made from (app/apple-icon.png, app/favicon.ico,
 * public/icon-*.png; change the drawing and those need rendering again).
 * Beside the name it says nothing of its own; alone, `name` is its name.
 */
export function Logo({ size, name = "", className = "" }: { size: number; name?: string; className?: string }) {
  return <Image src="/icon.svg" alt={name} width={size} height={size} priority className={`shrink-0 ${className}`} />;
}
