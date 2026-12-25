/**
 * SAQR Continuous Link logo — the single approved mark (spec §3, concept C).
 * Four interlocking pieces separated by one continuous paper channel:
 * forest chevron bands (upper-left, lower-right) with restrained copper
 * wedges (top-right, bottom-left). Colours follow the active theme via
 * CSS variables so one component serves light and dark surfaces.
 */
const G1 = "M4 38 L26 12 L48 12 L68 38 L55 46 L36 24 L17 46 Z";
const G2 = "M92 34 L72 62 L44 62 L54 48 L74 34 Z";
const C1 = "M62 14 L81 14 L93 29 L72 29 L65 21 Z";
const C2 = "M36 32 L20 54 L28 62 L60 62 L50 46 Z";

export function SaqrSymbol({
  className = "h-9 w-12",
  mono = false,
}: {
  className?: string;
  mono?: boolean;
}) {
  const green = mono ? "currentColor" : "var(--logo-green, #173B32)";
  const copper = mono ? "currentColor" : "var(--logo-copper, #B77D51)";
  const piece = (d: string, fill: string) => (
    <path key={d} d={d} fill={fill} stroke={fill} strokeWidth="3" strokeLinejoin="round" />
  );
  return (
    <svg viewBox="0 0 96 72" className={className} role="img" aria-label="SAQR" aria-hidden={false}>
      {piece(C1, copper)}
      {piece(C2, copper)}
      {piece(G1, green)}
      {piece(G2, green)}
    </svg>
  );
}

export default function Logo({
  lang = "en",
  className = "",
  symbolClassName = "h-7 w-9",
}: {
  lang?: "ar" | "en";
  className?: string;
  symbolClassName?: string;
}) {
  const word = (
    <span className="text-lg font-bold leading-none tracking-[0.14em] uppercase">{lang === "ar" ? "صقر" : "SAQR"}</span>
  );
  const divider = <span aria-hidden className="h-7 w-px bg-current opacity-40" />;
  return (
    <span className={`inline-flex items-center gap-3 ${className}`}>
      {lang === "ar" ? (
        <>
          {word}
          {divider}
          <SaqrSymbol className={symbolClassName} />
        </>
      ) : (
        <>
          <SaqrSymbol className={symbolClassName} />
          {divider}
          {word}
        </>
      )}
    </span>
  );
}
