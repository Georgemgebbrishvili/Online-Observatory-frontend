import { brand } from "@/brand";
import type { Locale } from "@/i18n/config";

/** Where the game lives: on this site, full screen (ADR-089). */
export const explorerGamePath = (locale: Locale) => `/${locale}/explorer/play`;
/** The first edition: driving in Tbilisi, the Mars colony's people (ADR-115). */
export const explorerClassicPath = (locale: Locale) => `/${locale}/explorer/classic`;

const [enFirst, enSecond] = brand.en.game.split(" ");
const [kaFirst, kaSecond] = brand.ka.game.split(" ");

export const explorerCopy = {
  en: {
    metadataTitle: `${brand.en.game} · ${brand.en.siteName}`,
    metadataDescription: `${brand.en.game}: fly the solar system, orbit its worlds and land on the Moon. A free game in your browser.`,
    kicker: "A free game in your browser",
    title: enFirst,
    titleAccent: enSecond,
    lede: "Fly the solar system, build a station on any planet and walk inside it. Dock with the ISS and float through it.",
    launch: "Launch the game",
    launching: "Launching",
    note: "Plays right here in your browser. No install.",
    features: [
      {
        title: "Build",
        text: "A control centre, a greenhouse, a security room, on every planet.",
      },
      { title: "Board", text: "Dock with the ISS and float inside, weightless." },
      { title: "Anywhere", text: "A computer, a tablet or a phone." },
    ],
    classic: "First edition: drive in Tbilisi, meet the Mars colony",
    caption: "Game image — not telescope output",
  },
  ka: {
    metadataTitle: `${brand.ka.game} · ${brand.ka.nominative}`,
    metadataDescription: `${brand.ka.game}: იმოგზაურე მზის სისტემაში, შემოუარე პლანეტებს და დაეშვი მთვარეზე. უფასო თამაში ბრაუზერში.`,
    kicker: "უფასო თამაში ბრაუზერში",
    title: kaFirst,
    titleAccent: kaSecond,
    lede: "იფრინე მზის სისტემაში, ააშენე სადგური ნებისმიერ პლანეტაზე და შედი შიგნით. მიუერთდი საერთაშორისო კოსმოსურ სადგურს.",
    launch: "თამაშის დაწყება",
    launching: "იწყება",
    note: "იხსნება ბრაუზერში, დაყენების გარეშე. თამაში ინგლისურადაა.",
    features: [
      {
        title: "ააშენე",
        text: "მართვის ცენტრი, სათბური და დაცვის ოთახი ყველა პლანეტაზე.",
      },
      {
        title: "შედი",
        text: "შედი საერთაშორისო კოსმოსურ სადგურში და იცურე უწონადობაში.",
      },
      { title: "ყველგან", text: "კომპიუტერზე, პლანშეტზე ან ტელეფონზე." },
    ],
    classic: "პირველი ვერსია: მანქანით თბილისში, მარსის კოლონია",
    caption: "თამაშის კადრი — არა ტელესკოპის გამოსახულება",
  },
} as const;
