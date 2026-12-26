import { Font } from "@react-pdf/renderer";
import fraunces from "@fontsource/fraunces/files/fraunces-latin-600-normal.woff?url";
import frauncesExt from "@fontsource/fraunces/files/fraunces-latin-ext-600-normal.woff?url";
import regular from "@fontsource/inter/files/inter-latin-400-normal.woff?url";
import regularExt from "@fontsource/inter/files/inter-latin-ext-400-normal.woff?url";
import bold from "@fontsource/inter/files/inter-latin-700-normal.woff?url";
import boldExt from "@fontsource/inter/files/inter-latin-ext-700-normal.woff?url";

Font.register({ family: "Inter", fonts: [{ src: regular }, { src: bold, fontWeight: 700 }] });
Font.register({ family: "Inter Ext", fonts: [{ src: regularExt }, { src: boldExt, fontWeight: 700 }] });
Font.register({ family: "Fraunces", src: fraunces, fontWeight: 600 });
Font.register({ family: "Fraunces Ext", src: frauncesExt, fontWeight: 600 });
// Sans cela, les mots sont coupés selon les règles de l'anglais.
Font.registerHyphenationCallback((word) => [word]);

export const INK = "#16233F";
export const MUTED = "#5B6478";
export const LINE = "#C9CFDA";
export const ACCENT = "#A8461A";
// La seconde police contient les lettres que la première n'a pas, comme « ł » ou « ş ».
export const TEXT_FONTS = ["Inter", "Inter Ext"];
export const TITLE = { fontFamily: ["Fraunces", "Fraunces Ext"], fontWeight: 600 as const };
