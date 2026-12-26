import { Document, Image, Page, Path, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import { formatLongDate } from "../lib/dates";
import { ACCENT, INK, LINE, MUTED, TEXT_FONTS, TITLE } from "../lib/pdfTheme";
import { minutes } from "../planning/lessons";
import type { School } from "../reports/content";
import logo from "../reports/logo.png?url";
import { PAD, signedDateTime } from "./attendance";
import type { SignedSheet } from "./attendanceApi";

const s = StyleSheet.create({
  page: { fontFamily: TEXT_FONTS, fontSize: 9, lineHeight: 1.4, color: INK, paddingTop: 37, paddingHorizontal: 40, paddingBottom: 66 },
  header: { flexDirection: "row", justifyContent: "space-between", minHeight: 70 },
  logo: { width: 55, height: 70, objectFit: "contain" },
  title: { ...TITLE, fontSize: 20, lineHeight: 1.2, marginTop: 8, marginBottom: 8 },
  bold: { fontWeight: 700 },
  small: { fontSize: 7.5, lineHeight: 1.35, color: MUTED },
  identity: {
    flexDirection: "row", flexWrap: "wrap", borderTopWidth: 1.5, borderTopColor: "#D9662E", borderBottomWidth: 0.6, borderBottomColor: INK,
    paddingVertical: 7, marginBottom: 12, rowGap: 6,
  },
  field: { width: "33.33%", paddingRight: 8 },
  value: { fontSize: 10, fontWeight: 700 },
  head: { flexDirection: "row", backgroundColor: INK, color: "#fff", fontSize: 7.5, fontWeight: 700, paddingVertical: 4 },
  row: { flexDirection: "row", alignItems: "center", borderBottomWidth: 0.5, borderBottomColor: LINE, minHeight: 30 },
  name: { flex: 1.5, paddingHorizontal: 5 },
  drawing: { width: 110, paddingHorizontal: 5 },
  time: { flex: 1.2, paddingHorizontal: 5 },
  closing: { marginTop: 14, borderWidth: 0.6, borderColor: INK, padding: 10, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  pages: { position: "absolute", top: 20, right: 40, fontSize: 7, color: MUTED },
  footer: {
    position: "absolute", bottom: 24, left: 40, right: 40, borderTopWidth: 0.5, borderTopColor: LINE, paddingTop: 5,
    textAlign: "center", fontSize: 7, lineHeight: 1.4, color: MUTED,
  },
});

function Field({ label, value }: { label: string; value: string }) {
  return <View style={s.field}><Text style={s.small}>{label}</Text><Text style={s.value}>{value}</Text></View>;
}

function Drawing({ path, height }: { path: string; height: number }) {
  return (
    <Svg viewBox={`0 0 ${PAD.width} ${PAD.height}`} style={{ width: height * 3, height }}>
      <Path d={path} stroke={INK} strokeWidth={2.5} fill="none" />
    </Svg>
  );
}

function duration(startsAt: string, endsAt: string): string {
  const total = minutes(endsAt) - minutes(startsAt);
  const rest = total % 60;
  return `${Math.floor(total / 60)} h${rest ? ` ${String(rest).padStart(2, "0")}` : ""}`;
}

function SheetPage({ school, item: { lesson, sheet, answers } }: { school: School; item: SignedSheet }) {
  const present = answers.filter((answer) => !answer.absent).length;
  const absent = answers.length - present;
  return (
    <Page size="A4" style={s.page}>
      <View style={s.header}>
        <View>
          <Text style={[s.bold, { fontSize: 10.5 }]}>{school.name}</Text>
          {[school.address, school.postalCity, school.email, school.phone].filter(Boolean).map((line) => <Text key={line}>{line}</Text>)}
        </View>
        <Image src={logo} style={s.logo} />
      </View>
      <Text style={s.title}>Feuille d'émargement</Text>
      <View style={s.identity}>
        <Field label="Matière" value={lesson.subject} />
        <Field label="Classe" value={lesson.classes.map((item) => `${item.name} (${item.session})`).join(", ")} />
        <Field label="Formateur" value={sheet.trainerName ?? ""} />
        <Field label="Date" value={formatLongDate(lesson.date)} />
        <Field label="Horaires" value={`${lesson.startsAt} – ${lesson.endsAt} (${duration(lesson.startsAt, lesson.endsAt)})`} />
        <Field label="Lieu" value={lesson.room ? `Salle ${lesson.room}` : school.postalCity} />
      </View>
      <View style={s.head} fixed>
        <Text style={s.name}>Étudiant</Text><Text style={s.drawing}>Signature</Text><Text style={s.time}>Enregistré le</Text>
      </View>
      {answers.map((answer) => (
        <View key={answer.studentId} style={s.row} wrap={false}>
          <View style={s.name}>
            <Text style={s.bold}>{answer.studentName}</Text>
            {lesson.classes.length > 1 && <Text style={s.small}>{answer.className}</Text>}
          </View>
          <View style={s.drawing}>
            {answer.signature ? <Drawing path={answer.signature} height={26} /> : <Text style={{ fontWeight: 700, color: ACCENT }}>Absent</Text>}
          </View>
          <View style={s.time}>
            <Text>{signedDateTime(answer.recordedAt!)}</Text>
            {answer.onTrainerDevice && <Text style={s.small}>Sur l'appareil du formateur</Text>}
          </View>
        </View>
      ))}
      <View style={s.closing} wrap={false}>
        <View>
          <Text style={s.bold}>{present} {present > 1 ? "présents" : "présent"}, {absent} {absent > 1 ? "absents" : "absent"}</Text>
          <Text>Signé par {sheet.trainerName}, formateur, le {signedDateTime(sheet.closedAt!)}</Text>
        </View>
        <Drawing path={sheet.trainerSignature!} height={40} />
      </View>
      <View style={s.footer} fixed>
        <Text>
          Signatures électroniques recueillies dans l'application de l'établissement : compte personnel et code affiché en salle, ou
          appareil du formateur. Date et heure du serveur, heure de Paris.
        </Text>
        {school.legal !== "" && <Text>{school.legal}</Text>}
      </View>
      <Text style={s.pages} fixed render={({ pageNumber, totalPages }) => `Page ${pageNumber} sur ${totalPages}`} />
    </Page>
  );
}

export function AttendanceDocument({ school, sheets }: { school: School; sheets: SignedSheet[] }) {
  return (
    <Document title="Feuille d'émargement" author={school.name} language="fr">
      {sheets.map((item) => <SheetPage key={item.lesson.id} school={school} item={item} />)}
    </Document>
  );
}
