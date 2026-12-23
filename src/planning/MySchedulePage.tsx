import { useMemo } from "react";
import { LoadState, ScheduleControls, ScheduleWeeks } from "./ScheduleView";
import { useSchedule } from "./useSchedule";

/** Le planning de l'étudiant : la semaine en cours et la suivante, puis la période de son choix. */
export function MySchedulePage() {
  const schedule = useSchedule(2);
  const subjects = useMemo(() => [...new Set(schedule.data?.map((lesson) => lesson.subject))].sort(), [schedule.data]);
  return (
    <>
      <h1>Mon planning</h1>
      <ScheduleControls schedule={schedule} />
      <LoadState schedule={schedule} />
      {schedule.data && (
        <ScheduleWeeks schedule={schedule} lessons={schedule.data} colorOf={(lesson) => subjects.indexOf(lesson.subject)} />
      )}
    </>
  );
}
