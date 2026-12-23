import { useSearchParams } from "react-router";
import { AccountsTab } from "./AccountsTab";
import { ClassesTab } from "./ClassesTab";
import { ImportTab } from "./ImportTab";
import { MailsTab } from "./MailsTab";
import { SchoolTab } from "./SchoolTab";

const TABS = [
  { id: "classes", label: "Classes et matières", content: <ClassesTab /> },
  { id: "comptes", label: "Comptes", content: <AccountsTab /> },
  { id: "import", label: "Import et export", content: <ImportTab /> },
  { id: "etablissement", label: "Établissement", content: <SchoolTab /> },
  { id: "mails", label: "Mails", content: <MailsTab /> },
];

export function AdminPage() {
  const [params, setParams] = useSearchParams();
  const active = TABS.find((tab) => tab.id === params.get("onglet")) ?? TABS[0];
  return (
    <>
      <h1>Administration</h1>
      <div className="tabs" role="group" aria-label="Rubrique">
        {TABS.map((tab) => (
          <button key={tab.id} aria-pressed={tab === active} onClick={() => setParams({ onglet: tab.id })}>
            {tab.label}
          </button>
        ))}
      </div>
      {active.content}
    </>
  );
}
