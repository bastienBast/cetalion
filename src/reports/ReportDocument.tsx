import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import fraunces from "@fontsource/fraunces/files/fraunces-latin-600-normal.woff?url";
import frauncesExt from "@fontsource/fraunces/files/fraunces-latin-ext-600-normal.woff?url";
import regular from "@fontsource/inter/files/inter-latin-400-normal.woff?url";
import regularExt from "@fontsource/inter/files/inter-latin-ext-400-normal.woff?url";
import bold from "@fontsource/inter/files/inter-latin-700-normal.woff?url";
import boldExt from "@fontsource/inter/files/inter-latin-ext-700-normal.woff?url";
import { formatGrade, formatScore } from "../lib/averages";
import { formatLongDate } from "../lib/dates";
import type { ReportContent, ReportSubject } from "./content";
import logo from "./logo.png?url";

Font.register({ family: "Inter", fonts: [{ src: regular }, { src: bold, fontWeight: 700 }] });
Font.register({ family: "Inter Ext", fonts: [{ src: regularExt }, { src: boldExt, fontWeight: 700 }] });
Font.register({ family: "Fraunces", src: fraunces, fontWeight: 600 });
Font.register({ family: "Fraunces Ext", src: frauncesExt, fontWeight: 600 });
// Sans cela, les mots sont coupés selon les règles de l'anglais.
Font.registerHyphenationCallback((word) => [word]);

const INK = "#16233F";
const MUTED = "#5B6478";
const LINE = "#C9CFDA";
const ACCENT = "#A8461A";
// La seconde police contient les lettres que la première n'a pas, comme « ł » ou « ş ».
const TITLE = { fontFamily: ["Fraunces", "Fraunces Ext"], fontWeight: 600 as const };

const s = StyleSheet.create({
  page: { fontFamily: ["Inter", "Inter Ext"], fontSize: 9, lineHeight: 1.4, color: INK, paddingTop: 37, paddingHorizontal: 40, paddingBottom: 72 },
  bold: { fontWeight: 700 },
  // L'interligne se déclare avec la taille : hérité seul, il garderait la hauteur de la page.
  commentText: { fontSize: 8, lineHeight: 1.35 },
  denseText: { fontSize: 7.5, lineHeight: 1.25 },
  subjectText: { fontSize: 9, lineHeight: 1.25, fontWeight: 700 },
  small: { fontSize: 7.5, lineHeight: 1.35, color: MUTED },
  header: { flexDirection: "row", justifyContent: "space-between", minHeight: 76 },
  logo: { width: 60, height: 76, objectFit: "contain" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12, marginBottom: 10 },
  title: { ...TITLE, fontSize: 21, lineHeight: 1.2 },
  draft: { fontSize: 8, fontWeight: 700, color: ACCENT },
  identity: {
    flexDirection: "row", borderTopWidth: 1.5, borderTopColor: "#D9662E", borderBottomWidth: 0.6, borderBottomColor: INK,
    paddingVertical: 7, marginBottom: 15, gap: 8,
  },
  value: { fontSize: 11, fontWeight: 700 },
  head: { flexDirection: "row", alignItems: "flex-end", backgroundColor: INK, color: "#fff", fontSize: 7.5, lineHeight: 1.3, fontWeight: 700, paddingVertical: 4 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: LINE, minHeight: 32 },
  total: { flexDirection: "row", borderTopWidth: 1.2, borderBottomWidth: 1.2, borderColor: INK, minHeight: 36 },
  subject: { width: 162, paddingHorizontal: 5, paddingVertical: 4, justifyContent: "center" },
  number: { width: 42, alignItems: "center", justifyContent: "center", textAlign: "center" },
  own: { width: 54, alignItems: "center", justifyContent: "center", textAlign: "center" },
  ownCell: { backgroundColor: "#FBF0EA" },
  comment: { flex: 1, paddingHorizontal: 6, paddingVertical: 4, justifyContent: "center" },
  // Au-delà de huit matières, les lignes se resserrent pour garder une seule page.
  dense: { minHeight: 25 },
  denseCell: { paddingVertical: 2 },
  general: { marginTop: 15, borderWidth: 0.6, borderColor: INK, paddingVertical: 8, paddingHorizontal: 11, minHeight: 68 },
  signature: { flexDirection: "row", justifyContent: "space-between", marginTop: 14, height: 52 },
  footer: {
    position: "absolute", bottom: 26, left: 40, right: 40, borderTopWidth: 0.5, borderTopColor: LINE, paddingTop: 6,
    textAlign: "center", fontSize: 7, lineHeight: 1.4, color: MUTED,
  },
});

const join = (parts: string[], separator: string) => parts.filter(Boolean).join(separator);

function Identity({ label, value, flex }: { label: string; value: string; flex: number }) {
  return <View style={{ flex }}><Text style={s.small}>{label}</Text><Text style={s.value}>{value}</Text></View>;
}

function SubjectRow({ subject, dense }: { subject: ReportSubject; dense: boolean }) {
  return (
    <View style={dense ? [s.row, s.dense] : s.row} wrap={false}>
      <View style={dense ? [s.subject, s.denseCell] : s.subject}>
        <Text style={s.subjectText}>{subject.name}</Text>
        {subject.trainer && <Text style={s.small}>{subject.trainer}</Text>}
      </View>
      <View style={s.number}><Text>{formatGrade(subject.coefficient)}</Text></View>
      <View style={[s.own, s.ownCell]}><Text style={{ fontSize: 10.5, fontWeight: 700 }}>{subject.absent ? "Absent" : formatScore(subject.average)}</Text></View>
      <View style={s.number}><Text>{formatScore(subject.classAverage)}</Text></View>
      <View style={dense ? [s.comment, s.denseCell] : s.comment}><Text style={dense ? s.denseText : s.commentText}>{subject.comment}</Text></View>
    </View>
  );
}

function ReportPage({ content, draft }: { content: ReportContent; draft: boolean }) {
  const { school } = content;
  const coefficients = content.subjects.reduce((sum, item) => sum + (item.average === null ? 0 : item.coefficient), 0);
  return (
    <Page size="A4" style={s.page}>
      <View style={s.header}>
        <View>
          <Text style={[s.bold, { fontSize: 10.5 }]}>{school.name}</Text>
          {[school.address, school.postalCity, school.email, school.phone].filter(Boolean).map((line) => <Text key={line}>{line}</Text>)}
        </View>
        <Image src={logo} style={s.logo} />
      </View>
      <View style={s.titleRow}>
        <Text style={s.title}>Bilan pédagogique</Text>
        {draft && <Text style={s.draft}>Projet, non publié</Text>}
      </View>
      <View style={s.identity}>
        <Identity label="Étudiant" value={content.studentName} flex={2.2} />
        <Identity label="Classe" value={content.className} flex={1.3} />
        <Identity label="Session" value={content.session} flex={1} />
        <Identity label="Période" value={`Semestre ${content.semester}`} flex={1} />
      </View>

      <View>
        <View style={s.head} fixed>
          <View style={[s.subject, { paddingVertical: 0 }]}><Text>Matière et formateur</Text></View>
          <View style={s.number}><Text>Coef.</Text></View>
          <View style={s.own}><Text>Moyenne</Text></View>
          <View style={s.number}><Text>Classe</Text></View>
          <View style={[s.comment, { paddingVertical: 0 }]}><Text>Appréciation</Text></View>
        </View>
        {content.subjects.map((subject) => <SubjectRow key={subject.name} subject={subject} dense={content.subjects.length > 8} />)}
        <View style={s.total} wrap={false}>
          <View style={s.subject}><Text style={s.bold}>Moyenne générale</Text></View>
          <View style={s.number}><Text style={s.bold}>{coefficients > 0 ? formatGrade(coefficients) : ""}</Text></View>
          <View style={[s.own, s.ownCell]}><Text style={{ fontSize: 13, fontWeight: 700, color: ACCENT }}>{formatScore(content.average)}</Text></View>
          <View style={s.number}><Text style={s.bold}>{formatScore(content.classAverage)}</Text></View>
          <View style={s.comment}><Text style={s.commentText}>Moyennes sur 20, pondérées par les coefficients</Text></View>
        </View>
      </View>

      <View wrap={false}>
        <View style={s.general}>
          <Text style={{ ...TITLE, fontSize: 11, marginBottom: 4 }}>Appréciation générale</Text>
          <Text style={{ fontSize: 9.5, lineHeight: 1.4 }}>{content.comment}</Text>
        </View>
        <View style={s.signature}>
          <Text>Fait {school.signingCity && `à ${school.signingCity}, `}le {formatLongDate(content.issuedOn)}</Text>
          <Text style={[s.small, { width: 190 }]}>Signature et cachet de l'établissement</Text>
        </View>
      </View>

      <View style={s.footer} fixed>
        <Text>{join([school.name, school.address, school.postalCity], " · ")}</Text>
        {school.legal !== "" && <Text>{school.legal}</Text>}
        <Text>{join([school.phone && `Tél. : ${school.phone}`, school.email], " · ")}</Text>
      </View>
    </Page>
  );
}

export type PrintedReport = { content: ReportContent; draft: boolean };

export function ReportDocument({ reports }: { reports: PrintedReport[] }) {
  return (
    <Document title="Bilan pédagogique" author={reports[0]?.content.school.name} language="fr">
      {reports.map((report, index) => <ReportPage key={index} {...report} />)}
    </Document>
  );
}
