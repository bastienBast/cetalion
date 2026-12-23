import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, test, vi } from "vitest";
import { App } from "../App";
import * as api from "./authApi";
import type { Profile } from "./session";

vi.mock("./authApi");
vi.mock("../student/MyGradesPage", () => ({ MyGradesPage: () => <h1>Page étudiant</h1> }));

const student: Profile = { id: "1", login: "E101", fullName: "Étudiant Fictif", roles: ["student"], mustChangePassword: false };
const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
async function choose(password: string) {
  for (const label of ["Nouveau mot de passe", "Répète le mot de passe"]) {
    const field = await screen.findByLabelText(label);
    await userEvent.clear(field);
    await userEvent.type(field, password);
  }
  await userEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
}

beforeEach(() => {
  vi.mocked(api.onSessionChange).mockReturnValue(() => {});
  vi.mocked(api.loadProfile).mockResolvedValue(null);
});

test("change son mot de passe depuis son compte, avec l'actuel", async () => {
  vi.mocked(api.loadProfile).mockResolvedValue(student);
  vi.mocked(api.replacePassword).mockResolvedValueOnce("wrong").mockResolvedValueOnce("ok");
  open("/");
  await userEvent.click(await screen.findByRole("link", { name: /Mon compte/ }));
  await userEvent.type(screen.getByLabelText("Mot de passe actuel"), "ancien-secret");
  await choose("nouveau-secret");
  expect(await screen.findByRole("alert")).toHaveTextContent("actuel est incorrect");
  await choose("nouveau-secret");
  expect(await screen.findByRole("status")).toHaveTextContent("Ton mot de passe est changé");
  expect(api.replacePassword).toHaveBeenLastCalledWith("E101", "ancien-secret", "nouveau-secret");
  expect(screen.getByLabelText("Mot de passe actuel")).toHaveValue("");
});

test("demande un lien sans révéler si le compte existe", async () => {
  vi.mocked(api.requestResetLink).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  open("/");
  await userEvent.click(await screen.findByRole("link", { name: "Mot de passe oublié ?" }));
  await userEvent.type(screen.getByLabelText("Identifiant"), " E101 ");
  await userEvent.click(screen.getByRole("button", { name: "Recevoir un lien" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("La demande a échoué");
  await userEvent.click(screen.getByRole("button", { name: "Recevoir un lien" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Si ce compte existe");
  expect(api.requestResetLink).toHaveBeenLastCalledWith("E101");
});

test("le lien n'est utilisé qu'à l'envoi, et une seule fois même si le mot de passe est refusé", async () => {
  vi.mocked(api.openResetLink).mockResolvedValue("ok");
  vi.mocked(api.changePassword).mockResolvedValueOnce("weak").mockResolvedValueOnce("ok");
  open("/nouveau-mot-de-passe#jeton=abc");
  await screen.findByRole("heading", { name: "Nouveau mot de passe" });
  expect(api.openResetLink).not.toHaveBeenCalled();
  await choose("facile-facile");
  expect(await screen.findByRole("alert")).toHaveTextContent("trop facile");
  vi.mocked(api.loadProfile).mockResolvedValue(student);
  await choose("plus-difficile");
  expect(await screen.findByText("Page étudiant")).toBeInTheDocument();
  expect(api.openResetLink).toHaveBeenCalledExactlyOnceWith("abc");
});

test("un lien périmé ou incomplet propose d'en demander un autre", async () => {
  vi.mocked(api.openResetLink).mockResolvedValue("expired");
  const { unmount } = open("/nouveau-mot-de-passe#jeton=abc");
  await choose("nouveau-secret");
  expect(await screen.findByRole("link", { name: "Demander un nouveau lien" })).toBeInTheDocument();
  expect(api.changePassword).not.toHaveBeenCalled();
  unmount();
  open("/nouveau-mot-de-passe");
  expect(await screen.findByRole("heading", { name: "Ce lien ne fonctionne plus" })).toBeInTheDocument();
});
