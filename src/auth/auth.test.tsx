import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, test, vi } from "vitest";
import { App } from "../App";
import * as api from "./authApi";
import type { Profile } from "./session";

vi.mock("./authApi");
vi.mock("../admin/AdminPage", () => ({ AdminPage: () => <h1>Page administration</h1> }));
vi.mock("../grades/GradesPage", () => ({ GradesPage: () => <h1>Page notes</h1> }));
vi.mock("../student/MyGradesPage", () => ({ MyGradesPage: () => <h1>Page étudiant</h1> }));

const person = (over: Partial<Profile>): Profile => ({
  id: "1",
  login: "E101",
  fullName: "Étudiant Fictif",
  roles: ["student"],
  mustChangePassword: false,
  ...over,
});
const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.mocked(api.onSessionChange).mockReturnValue(() => {});
});

test("un mauvais mot de passe affiche un message clair", async () => {
  vi.mocked(api.loadProfile).mockResolvedValue(null);
  vi.mocked(api.signIn).mockResolvedValue("wrong");
  open("/");
  await userEvent.type(await screen.findByLabelText("Identifiant"), "E101");
  await userEvent.type(screen.getByLabelText("Mot de passe"), "mauvais");
  await userEvent.click(screen.getByRole("button", { name: "Se connecter" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Identifiant ou mot de passe incorrect");
});

test("une panne n'est pas présentée comme un mauvais mot de passe", async () => {
  vi.mocked(api.loadProfile).mockResolvedValue(null);
  vi.mocked(api.signIn).mockResolvedValue("unavailable");
  open("/");
  await userEvent.type(await screen.findByLabelText("Identifiant"), "E101");
  await userEvent.type(screen.getByLabelText("Mot de passe"), "secret{Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent("connexion a échoué");
});

test("un compte neuf doit changer son mot de passe avant tout", async () => {
  vi.mocked(api.loadProfile).mockResolvedValue(person({ mustChangePassword: true }));
  open("/mes-notes");
  expect(await screen.findByRole("heading", { name: "Choisis ton mot de passe" })).toBeInTheDocument();
  expect(screen.queryByText("Page étudiant")).not.toBeInTheDocument();
});

test("deux mots de passe différents ne sont pas envoyés", async () => {
  vi.mocked(api.loadProfile).mockResolvedValue(person({ mustChangePassword: true }));
  open("/");
  await userEvent.type(await screen.findByLabelText("Nouveau mot de passe"), "un-long-secret");
  await userEvent.type(screen.getByLabelText("Répète le mot de passe"), "un-autre-secret{Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent("identiques");
  expect(api.changePassword).not.toHaveBeenCalled();
});

test("un étudiant qui ouvre l'administration revient à son espace", async () => {
  vi.mocked(api.loadProfile).mockResolvedValue(person({}));
  open("/admin");
  expect(await screen.findByText("Page étudiant")).toBeInTheDocument();
  expect(screen.queryByText("Page administration")).not.toBeInTheDocument();
});

test("une personne formatrice et administratrice voit les deux menus", async () => {
  vi.mocked(api.loadProfile).mockResolvedValue(person({ roles: ["admin", "trainer"] }));
  open("/");
  expect(await screen.findByRole("link", { name: "Administration" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Notes" })).toBeInTheDocument();
});

test("un compte sans profil ne reste pas bloqué", async () => {
  vi.mocked(api.loadProfile).mockRejectedValue(new Error("réseau"));
  open("/");
  expect(await screen.findByRole("button", { name: "Réessayer" })).toBeInTheDocument();
});

test.each([
  ["la même personne", person({}), "Page étudiant"],
  ["une autre personne", person({ id: "2", login: "admin", roles: ["admin"] }), "Page administration"],
])("après une déconnexion, %s arrive sur son accueil", async (_who, next, home) => {
  vi.mocked(api.loadProfile).mockResolvedValue(person({}));
  open("/mon-compte");
  await userEvent.click(await screen.findByRole("button", { name: "Se déconnecter" }));
  vi.mocked(api.signIn).mockResolvedValue("ok");
  vi.mocked(api.loadProfile).mockResolvedValue(next);
  await userEvent.type(await screen.findByLabelText("Identifiant"), next.login);
  await userEvent.type(screen.getByLabelText("Mot de passe"), "secret{Enter}");
  expect(await screen.findByText(home)).toBeInTheDocument();
});
