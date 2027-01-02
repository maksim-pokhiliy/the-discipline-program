import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";
import { type UpdateUserResponse } from "@repo/contracts/iam/user";

import { typeInto } from "@app/test/interactions";
import { readMockNavigationCalls, resetMockNavigation, setMockSession } from "@app/test/mocks";
import { OpenLists } from "@app/test/open-lists";
import { render } from "@app/test/render";
import { stubRequests } from "@app/test/request-stub";
import { watchToasts } from "@app/test/toast-watch";
import { emailField, save, settle, typeEmail } from "@app/test/user-form-driver";
import {
  ASSIGNED_COACH,
  makeAthleteView,
  makeUpdateAnswer,
  makeUserView,
  NEW_ADDRESS,
  PRESENT_ADDRESS,
  USER_ID,
  USER_ROUTE,
} from "@app/test/user.fixtures";

import { UserDetailForm } from "./user-detail-form";

import { UserDetailView } from "./index";

const { signOut } = vi.hoisted(() => ({ signOut: vi.fn(async () => undefined) }));

vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());
vi.mock("next-auth/react", async () => ({
  ...(await import("@app/test/mocks")).buildNextAuthMock(),
  signOut,
}));

const UPDATE = `PUT ${USER_ROUTE}`;
const COACHES = "GET /api/admin/users/coaches";
const READS_OF_AN_OPEN_PAGE = [
  `GET ${USER_ROUTE}`,
  "GET /api/admin/users/page-data",
  COACHES,
  "GET /api/admin/dashboard",
];
const WARNING_MS = 10_000;

let requests: ReturnType<typeof stubRequests>;
let toasts: ReturnType<typeof watchToasts>;
let client: QueryClient;

beforeEach(() => {
  setMockSession(UserRole.ADMIN);
  resetMockNavigation();
  signOut.mockClear();
  requests = stubRequests();
  toasts = watchToasts();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  requests.reply(COACHES, { body: [ASSIGNED_COACH] });
  requests.reply("GET /api/admin/users/page-data", { body: { users: [] } });
  requests.reply("GET /api/admin/dashboard", { body: {} });
  requests.reply(`GET ${USER_ROUTE}`, { body: makeUserView() });
});
afterEach(() => {
  client.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const answerWith = (
  letter: UpdateUserResponse["letter"],
  overrides?: Partial<UpdateUserResponse>,
): void => requests.reply(UPDATE, { body: makeUpdateAnswer(letter, overrides) });

const openPage = async (): Promise<void> => {
  render(
    <QueryClientProvider client={client}>
      <OpenLists />
      <UserDetailView id={USER_ID} />
    </QueryClientProvider>,
  );
  await screen.findByLabelText("Email");
  await waitFor(() => {
    for (const read of READS_OF_AN_OPEN_PAGE) {
      expect(requests.sentTo(read)).toHaveLength(1);
    }
  });
};

describe("what the form of a user sends", () => {
  it("sends an edited address with the rest of the form", async () => {
    answerWith("SENT", { name: "Aria S.", role: UserRole.ATHLETE });
    render(<UserDetailForm user={makeAthleteView()} />);
    typeInto("Name", "Aria S.");
    typeEmail(NEW_ADDRESS);
    await save();

    await waitFor(() => expect(requests.sentTo(UPDATE)).toHaveLength(1));
    expect(requests.sentTo(UPDATE)).toEqual([
      {
        email: NEW_ADDRESS,
        name: "Aria S.",
        role: "ATHLETE",
        timezone: "Europe/Warsaw",
        coachIds: [ASSIGNED_COACH.id],
      },
    ]);
  });

  it("sends the name, the role, the timezone and the coaches without the address nobody edited", async () => {
    answerWith("NOT_DUE", { email: PRESENT_ADDRESS, role: UserRole.ATHLETE });
    render(<UserDetailForm user={makeAthleteView()} />);
    typeInto("Name", "Aria S.");
    await save();

    await waitFor(() => expect(requests.sentTo(UPDATE)).toHaveLength(1));
    expect(requests.sentTo(UPDATE)).toEqual([
      {
        name: "Aria S.",
        role: "ATHLETE",
        timezone: "Europe/Warsaw",
        coachIds: [ASSIGNED_COACH.id],
      },
    ]);
  });

  it.each([
    { kind: "capitals and spaces alone", edits: ["  ARIA@Example.com "] },
    { kind: "an edit that was undone", edits: [NEW_ADDRESS, PRESENT_ADDRESS] },
  ])("takes $kind for no edit of the address", async ({ edits }) => {
    answerWith("NOT_DUE", { email: PRESENT_ADDRESS });
    render(<UserDetailForm user={makeUserView()} />);

    for (const edit of edits) {
      typeEmail(edit);
    }

    await save();

    await waitFor(() => expect(requests.sentTo(UPDATE)).toHaveLength(1));
    expect(requests.sentTo(UPDATE)).toEqual([
      { name: "Aria Stone", role: "COACH", timezone: "Europe/Warsaw" },
    ]);
  });

  it("does not send back the old address when another admin changed it behind the open form", async () => {
    answerWith("NOT_DUE", { name: "Aria S." });
    await openPage();
    requests.reply(`GET ${USER_ROUTE}`, { body: makeUserView({ email: NEW_ADDRESS }) });
    await act(async () => {
      await client.refetchQueries();
    });
    await screen.findAllByText(NEW_ADDRESS);
    typeInto("Name", "Aria S.");
    await save();

    await waitFor(() => expect(requests.sentTo(UPDATE)).toHaveLength(1));
    expect(requests.sentTo(UPDATE)).toEqual([
      { name: "Aria S.", role: "COACH", timezone: "Europe/Warsaw" },
    ]);
  });
});

describe("what an answer to the change of an address brings", () => {
  const changeAddress = async (): Promise<void> => {
    typeEmail(" Aria.Stone@Example.COM ");
    await save();
    await waitFor(() => expect(requests.sentTo(UPDATE)).toHaveLength(1));
  };

  it.each([
    {
      kind: "a letter that went",
      letter: "SENT" as const,
      hasPassword: true,
      toast: {
        kind: "success",
        text: "User updated successfully. A letter went to aria.stone@example.com.",
      },
    },
    {
      kind: "an unconfirmed letter, no password",
      letter: "NOT_CONFIRMED" as const,
      hasPassword: false,
      toast: {
        kind: "warning",
        text: "The email is changed, but we could not confirm that the letter to aria.stone@example.com went out. Open the user and press “Resend invite”.",
        duration: WARNING_MS,
      },
    },
    {
      kind: "an unconfirmed letter, a password",
      letter: "NOT_CONFIRMED" as const,
      hasPassword: true,
      toast: {
        kind: "warning",
        text: "The email is changed, but we could not confirm that the letter to aria.stone@example.com went out. Tell the person yourself to sign in with this address.",
        duration: WARNING_MS,
      },
    },
  ])("tells of $kind, reads the lists again and goes to them", async (row) => {
    requests.reply(`GET ${USER_ROUTE}`, { body: makeUserView({ hasPassword: row.hasPassword }) });
    answerWith(row.letter);
    await openPage();
    await changeAddress();

    await waitFor(() => expect(toasts).toMatchObject([row.toast]));
    await waitFor(() =>
      expect(readMockNavigationCalls()).toEqual({ push: ["/users"], replace: [] }),
    );
    await waitFor(() => {
      for (const read of READS_OF_AN_OPEN_PAGE) {
        expect(requests.sentTo(read)).toHaveLength(2);
      }
    });
    expect(signOut).not.toHaveBeenCalled();
  });

  it("says no more than today when no letter was due", async () => {
    answerWith("NOT_DUE", { email: PRESENT_ADDRESS, name: "Aria S." });
    await openPage();
    typeInto("Name", "Aria S.");
    await save();

    await waitFor(() =>
      expect(toasts).toMatchObject([{ kind: "success", text: "User updated successfully" }]),
    );
    await waitFor(() =>
      expect(readMockNavigationCalls()).toEqual({ push: ["/users"], replace: [] }),
    );
    await waitFor(() => {
      for (const read of READS_OF_AN_OPEN_PAGE) {
        expect(requests.sentTo(read)).toHaveLength(2);
      }
    });
    expect(signOut).not.toHaveBeenCalled();
  });
});

describe("an admin in his own form", () => {
  beforeEach(() => {
    setMockSession(UserRole.ADMIN, USER_ID);
    requests.reply(`GET ${USER_ROUTE}`, { body: makeUserView({ role: UserRole.ADMIN }) });
  });

  it.each(["SENT", "NOT_CONFIRMED"] as const)(
    "is only signed out after he changed his own address, the letter being %s",
    async (letter) => {
      answerWith(letter, { role: UserRole.ADMIN });
      await openPage();

      const readsBefore = requests.countReads();

      typeEmail(NEW_ADDRESS);
      await save();

      await waitFor(() =>
        expect(signOut).toHaveBeenCalledExactlyOnceWith({ callbackUrl: "/login" }),
      );
      await settle();
      expect(toasts).toEqual([]);
      expect(readMockNavigationCalls()).toEqual({ push: [], replace: [] });
      expect(requests.countReads()).toBe(readsBefore);
    },
  );

  it("stays signed in after he changed his name alone", async () => {
    answerWith("NOT_DUE", { email: PRESENT_ADDRESS, name: "Aria S.", role: UserRole.ADMIN });
    await openPage();
    typeInto("Name", "Aria S.");
    await save();

    await waitFor(() =>
      expect(toasts).toMatchObject([{ kind: "success", text: "User updated successfully" }]),
    );
    await settle();
    await waitFor(() =>
      expect(readMockNavigationCalls()).toEqual({ push: ["/users"], replace: [] }),
    );
    expect(signOut).not.toHaveBeenCalled();
  });

  it("is refused a taken address under the field and stays signed in", async () => {
    requests.reply(UPDATE, {
      status: 409,
      body: {
        error: {
          code: "ALREADY_EXISTS",
          message: "User with this email already exists",
          details: { field: "email" },
        },
      },
    });
    await openPage();
    typeEmail(NEW_ADDRESS);
    await save();

    await waitFor(() =>
      expect(emailField()).toHaveAccessibleDescription("Another account already uses this email"),
    );
    expect(signOut).not.toHaveBeenCalled();
  });
});
