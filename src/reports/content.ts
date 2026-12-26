import { weightedAverage } from "../lib/averages";

export type School = {
  name: string;
  address: string;
  postalCity: string;
  signingCity: string;
  email: string;
  phone: string;
  legal: string;
};
export type ReportSubject = {
  name: string;
  trainer: string | null;
  coefficient: number;
  average: number | null;
  /** Présent seulement si l'étudiant n'a aucune note et au moins une absence : les bulletins déjà publiés restent identiques. */
  absent?: true;
  classAverage: number;
  comment: string;
};
/** Tout ce qui est imprimé. Un bulletin publié conserve cette copie dans la base. */
export type ReportContent = {
  school: School;
  studentName: string;
  className: string;
  session: string;
  semester: number;
  issuedOn: string;
  subjects: ReportSubject[];
  average: number | null;
  classAverage: number | null;
  comment: string;
};

export type ClassRecords = {
  className: string;
  session: string;
  school: School;
  /** « enrolled » est faux pour un étudiant qui a quitté la classe. */
  students: { id: string; fullName: string; enrolled: boolean }[];
  courses: { id: string; subject: string; coefficient: number; trainer: string | null }[];
  grades: {
    studentId: string;
    courseId: string;
    semester: number;
    score: number | null;
    absent: boolean;
    exempt: boolean;
    maxScore: number;
    coefficient: number;
    published: boolean;
  }[];
  appreciations: { studentId: string; courseId: string; semester: number; comment: string }[];
};
export type Report = { studentId: string; enrolled: boolean; content: ReportContent; missing: string[] };

const isNumber = (value: number | null): value is number => value !== null;
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Prépare les bulletins d'une classe. Seules les évaluations publiées comptent, comme dans « Mes notes ». */
export function buildReports(
  records: ClassRecords,
  semester: number,
  comments: Record<string, string>,
  issuedOn: string,
): { reports: Report[]; unpublished: string[]; emptySubjects: string[] } {
  const { courses } = records;
  const byCell = new Map<string, ClassRecords["grades"]>();
  const unpublishedCourses = new Set<string>();
  for (const grade of records.grades) {
    if (grade.semester !== semester) continue;
    if (!grade.published) {
      unpublishedCourses.add(grade.courseId);
      continue;
    }
    const key = `${grade.studentId}|${grade.courseId}`;
    const cell = byCell.get(key);
    if (cell) cell.push(grade);
    else byCell.set(key, [grade]);
  }
  // Un étudiant parti ne compte que pour les semestres où il a été noté dans cette classe.
  const students = records.students.filter(
    (student) => student.enrolled || courses.some((course) => byCell.has(`${student.id}|${course.id}`)),
  );
  const subjectAverage = (studentId: string, courseId: string) =>
    weightedAverage(byCell.get(`${studentId}|${courseId}`) ?? []);
  const generalAverage = (studentId: string) =>
    weightedAverage(
      courses.map((course) => ({
        score: subjectAverage(studentId, course.id),
        maxScore: 20,
        absent: false,
        coefficient: course.coefficient,
      })),
    );

  // Dispensé partout où il aurait été évalué : la matière n'a pas sa place sur son bulletin.
  const isExempt = (studentId: string, courseId: string) => {
    const entered = (byCell.get(`${studentId}|${courseId}`) ?? []).filter(
      (grade) => grade.exempt || grade.absent || grade.score !== null,
    );
    return entered.length > 0 && entered.every((grade) => grade.exempt);
  };

  const shown = courses
    .map((course) => ({ course, averages: students.map((student) => subjectAverage(student.id, course.id)).filter(isNumber) }))
    .filter(({ averages }) => averages.length > 0);
  const classAverages = students.map((student) => generalAverage(student.id)).filter(isNumber);
  const appreciation = new Map(
    records.appreciations
      .filter((item) => item.semester === semester)
      .map((item) => [`${item.studentId}|${item.courseId}`, item.comment.trim()]),
  );

  const reports = students.map((student): Report => {
    const own = shown.filter(({ course }) => !isExempt(student.id, course.id));
    const subjects = own.map(({ course, averages }): ReportSubject => {
      const average = subjectAverage(student.id, course.id);
      const absent = average === null && (byCell.get(`${student.id}|${course.id}`) ?? []).some((grade) => grade.absent);
      return {
        name: course.subject,
        trainer: course.trainer,
        coefficient: course.coefficient,
        average,
        ...(absent && { absent }),
        classAverage: mean(averages),
        comment: appreciation.get(`${student.id}|${course.id}`) ?? "",
      };
    });
    return {
      studentId: student.id,
      enrolled: student.enrolled,
      missing: subjects.filter((subject) => !subject.comment).map((subject) => subject.name),
      content: {
        school: records.school,
        studentName: student.fullName,
        className: records.className,
        session: records.session,
        semester,
        issuedOn,
        subjects,
        average: generalAverage(student.id),
        classAverage: classAverages.length > 0 ? mean(classAverages) : null,
        comment: (comments[student.id] ?? "").trim(),
      },
    };
  });
  const names = (list: typeof courses) => list.map((course) => course.subject);
  return {
    reports,
    unpublished: names(courses.filter((course) => unpublishedCourses.has(course.id))),
    emptySubjects: names(courses.filter((course) => !shown.some((item) => item.course === course))),
  };
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, item]) => [key, canonical(item)]),
  );
}

/** La base réordonne les clés d'un contenu enregistré. La date et les coordonnées ne justifient pas de republier. */
export function sameContent(a: ReportContent, b: ReportContent): boolean {
  const text = (content: ReportContent) => JSON.stringify(canonical({ ...content, issuedOn: "", school: null }));
  return text(a) === text(b);
}
