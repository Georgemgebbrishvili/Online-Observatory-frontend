import { brand } from "@/brand";

import { BrandMark } from "./brand-mark";

// The name in Archivo Expanded Black (wght 900, wdth 125) as outlines, so no page loads
// an 89 KB variable font for one word. Units are the font's (1000 to the em).
export const wordmarkPath =
  "M468 12Q379 12 302 2Q225 -9 167 -34Q109 -60 76 -106Q43 -151 43 -220Q43 -222 43 -226Q43 -229 44 -233H285Q284 -229 284 -226Q284 -222 284 -219Q284 -189 304 -173Q324 -157 360 -152Q396 -146 443 -146Q462 -146 482 -146Q503 -147 522 -150Q542 -152 558 -157Q573 -162 582 -170Q592 -179 592 -192Q592 -210 570 -220Q547 -230 508 -236Q470 -241 422 -246Q375 -251 324 -259Q273 -267 226 -282Q178 -296 140 -321Q101 -346 78 -385Q56 -424 56 -480Q56 -540 88 -582Q119 -624 173 -650Q227 -676 297 -688Q367 -700 443 -700Q521 -700 590 -688Q658 -677 710 -652Q763 -627 793 -586Q823 -546 823 -488V-476H584V-480Q584 -500 571 -516Q558 -531 529 -540Q500 -550 453 -550Q405 -550 373 -544Q341 -538 326 -528Q310 -517 310 -505Q310 -487 332 -477Q355 -467 394 -462Q432 -456 480 -451Q527 -446 578 -438Q629 -431 676 -418Q724 -404 762 -380Q801 -356 824 -319Q846 -282 846 -228Q846 -143 796 -90Q747 -37 662 -12Q576 12 468 12ZM1197 0V-499H905V-688H1736V-499H1444V0ZM1833 0V-688H2568V-517H2081V-428H2501V-266H2081V-171H2576V0ZM2693 0V-688H2940V-189H3386V0ZM3413 0 3746 -688H4018L4351 0H4086L4045 -91H3708L3668 0ZM3783 -262H3970L3922 -378Q3919 -386 3914 -400Q3909 -413 3903 -430Q3897 -447 3892 -464Q3886 -481 3881 -495H3874Q3868 -478 3860 -456Q3852 -434 3844 -413Q3837 -392 3831 -378ZM4433 0V-688H5029Q5106 -688 5158 -656Q5209 -624 5235 -572Q5261 -520 5261 -460Q5261 -391 5230 -338Q5200 -284 5141 -252L5277 0H4998L4894 -215H4680V0ZM4680 -386H4942Q4970 -386 4989 -404Q5008 -421 5008 -452Q5008 -473 4999 -488Q4990 -502 4976 -510Q4961 -517 4942 -517H4680Z";

type BrandLockupProps = {
  ariaLabel: string;
  /** "by Astroman", shown where the lockup signs off a page: the footer (ADR-052 §3). */
  endorsement?: string;
};

/** The wordmark's box in the font's units, for any svg that draws `wordmarkPath`. */
export const wordmarkViewBox = "43 -700 5234 712";

/** The comet mark beside the name, as the Skychaser site sets its own (ADR-052 §3). */
export function BrandLockup({ ariaLabel, endorsement }: BrandLockupProps) {
  return (
    <span className="brand-lockup" aria-label={ariaLabel}>
      <BrandMark className="brand-mark" />
      <span className="brand-wordmark" lang="en">
        <svg viewBox={wordmarkViewBox} aria-hidden="true" focusable="false">
          <path d={wordmarkPath} />
        </svg>
        <span className="visually-hidden">{brand.en.name}</span>
      </span>
      {endorsement && <span className="brand-endorsement">{endorsement}</span>}
    </span>
  );
}
