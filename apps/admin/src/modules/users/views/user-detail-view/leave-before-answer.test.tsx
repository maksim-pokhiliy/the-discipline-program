import { waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";

import { typeInto } from "@app/test/interactions";
import { readMockNavigationCalls, resetMockNavigation, setMockSession } from "@app/test/mocks";
import { OpenLists } from "@app/test/open-lists";
import { render } from "@app/test/render";
import { refusal, stubRequests } from "@app/test/request-stub";
import { watchToasts } from "@app/test/toast-watch";
import { emailField, save, settle, typeEmail } from "@app/test/user-form-driver";
import {
  makeUpdateAnswer,
  makeUserView,
  NEW_ADDRESS,
  PRESENT_ADDRESS,
  USER_ID,
  USER_ROUTE,
} from "@app/test/user.fixtures";

import { UserDetailForm } from "./user-detail-form";

const { signOut } = vi.hoisted(() => ({ signOut: vi.fn(async () => undefined) }));

vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());
vi.mock("next-auth/react", async () => ({
  ...(await import("@app/test/mocks")).buildNextAuthMock(),
  signOut,
}));

const UPDATE = `PUT ${USER_ROUTE}`;
const LISTS = [
  "GET /api/admin/users/page-data",
  "GET /api/admin/users/coaches",
  "GET /api/admin/dashboard",
];
const REPEATS_MS = 8_000;
const OTHER_USER = makeUserView({ id: "clz00000000000000000usr3", email: "bruno@example.com" });

let requests: ReturnType<typeof stubRequests>;
let toasts: ReturnType<typeof watchToasts>;

beforeEach(() => {
  setMockSession(UserRole.ADMIN);
  resetMockNavigation();
  signOut.mockClear();
  vi.spyOn(Math, "random").mockReturnValue(0);
  requests = stubRequests();
  toasts = watchToasts();
  requests.reply("GET /api/admin/users/page-data", { body: { users: [] } });
  requests.reply("GET /api/admin/users/coaches", { body: [] });
  requests.reply("GET /api/admin/dashboard", { body: {} });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const saveNewAddress = async (): Promise<ReturnType<typeof render>> => {
  const page = render(<UserDetailForm key={USER_ID} user={makeUserView()} />);

  typeEmail(NEW_ADDRESS);
  await save();
  await waitFor(() => expect(requests.sentTo(UPDATE)).toHaveLength(1));

  return page;
};

const leaveForLists = async ({ rerender }: ReturnType<typeof render>): Promise<number> => {
  rerender(<OpenLists />);
  await waitFor(() => {
    for (const list of LISTS) {
      expect(requests.sentTo(list)).toHaveLength(1);
    }
  });

  return requests.countReads();
};

const expectOneErrorToast = async (text: string): Promise<void> => {
  await waitFor(() => expect(toasts).toMatchObject([{ kind: "error", text }]), {
    timeout: REPEATS_MS,
  });
  await settle();
  expect(toasts).toMatchObject([{ kind: "error", text }]);
};

describe("a save that fails after the admin has left the form", () => {
  it.each([
    {
      kind: "a taken address",
      answer: refusal(409, "ALREADY_EXISTS", "User with this email already exists", {
        details: { field: "email" },
      }),
      text: "User with this email already exists",
    },
    {
      kind: "a refused shape",
      answer: refusal(400, "VALIDATION_ERROR", "Validation failed", {
        issues: [{ path: "email", message: "Invalid email" }],
      }),
      text: "email: Invalid email",
    },
    {
      kind: "a refused right",
      answer: refusal(403, "FORBIDDEN", "Admin role required"),
      text: "Admin role required",
    },
  ])("is told by one toast for $kind", async ({ answer, text }) => {
    const update = requests.hold(UPDATE);

    await leaveForLists(await saveNewAddress());
    expect(toasts).toEqual([]);
    update.answer(answer);

    await expectOneErrorToast(text);
  });

  it("is told by one toast when the change gave way at each of the client's repeats", async () => {
    requests.reply(
      UPDATE,
      refusal(503, "SERVICE_UNAVAILABLE", "User operation timed out, please retry"),
    );
    await leaveForLists(await saveNewAddress());
    expect(toasts).toEqual([]);

    await expectOneErrorToast("User operation timed out, please retry");
    expect(requests.sentTo(UPDATE)).toHaveLength(3);
  });

  it("is told by one toast when the network is gone", async () => {
    requests.cutOff(UPDATE);
    await leaveForLists(await saveNewAddress());
    expect(toasts).toEqual([]);

    await expectOneErrorToast("Failed to fetch");
  });

  it("is told by a toast and not under the field of another user's form", async () => {
    const update = requests.hold(UPDATE);
    const { rerender } = await saveNewAddress();

    rerender(<UserDetailForm key={OTHER_USER.id} user={OTHER_USER} />);
    update.answer(
      refusal(409, "ALREADY_EXISTS", "User with this email already exists", {
        details: { field: "email" },
      }),
    );

    await expectOneErrorToast("User with this email already exists");
    expect(emailField()).toHaveAttribute("aria-invalid", "false");
  });
});

describe("a save that fails while the form stands", () => {
  it("leaves a refused address to its field alone", async () => {
    requests.reply(
      UPDATE,
      refusal(409, "ALREADY_EXISTS", "User with this email already exists", {
        details: { field: "email" },
      }),
    );
    await saveNewAddress();

    await waitFor(() =>
      expect(emailField()).toHaveAccessibleDescription("Another account already uses this email"),
    );
    await settle();
    expect(toasts).toEqual([]);
  });

  it.each([
    {
      kind: "a refused right",
      fail: () => requests.reply(UPDATE, refusal(403, "FORBIDDEN", "Admin role required")),
      text: "Admin role required",
    },
    {
      kind: "a change that gave way",
      fail: () =>
        requests.reply(
          UPDATE,
          refusal(503, "SERVICE_UNAVAILABLE", "User operation timed out, please retry"),
        ),
      text: "User operation timed out, please retry",
    },
    {
      kind: "a network that is gone",
      fail: () => requests.cutOff(UPDATE),
      text: "Failed to fetch",
    },
  ])("is one toast for $kind, and the address typed stays", async ({ fail, text }) => {
    fail();
    await saveNewAddress();

    await expectOneErrorToast(text);
    expect(emailField()).toHaveValue(NEW_ADDRESS);
    expect(emailField()).toHaveAttribute("aria-invalid", "false");
    expect(readMockNavigationCalls()).toEqual({ push: [], replace: [] });
  });
});

describe("a save that succeeds after the admin has left the form", () => {
  it.each([
    {
      letter: "SENT" as const,
      toast: {
        kind: "success",
        text: "User updated successfully. A letter went to aria.stone@example.com.",
      },
    },
    {
      letter: "NOT_CONFIRMED" as const,
      toast: {
        kind: "warning",
        text: "The email is changed, but we could not confirm that the letter to aria.stone@example.com went out. Tell the person yourself to sign in with this address.",
        duration: 10_000,
      },
    },
  ])("is told as in the form, the letter being $letter", async ({ letter, toast }) => {
    const update = requests.hold(UPDATE);

    await leaveForLists(await saveNewAddress());
    update.answer({ body: makeUpdateAnswer(letter) });

    await waitFor(() => expect(toasts).toMatchObject([toast]));
    await waitFor(() => {
      for (const list of LISTS) {
        expect(requests.sentTo(list)).toHaveLength(2);
      }
    });
    expect(signOut).not.toHaveBeenCalled();
  });

  it("is told as today when no letter was due", async () => {
    const update = requests.hold(UPDATE);
    const page = render(<UserDetailForm user={makeUserView()} />);

    typeInto("Name", "Aria S.");
    await save();
    await leaveForLists(page);
    update.answer({
      body: makeUpdateAnswer("NOT_DUE", { email: PRESENT_ADDRESS, name: "Aria S." }),
    });

    await waitFor(() =>
      expect(toasts).toMatchObject([{ kind: "success", text: "User updated successfully" }]),
    );
    await waitFor(() => {
      for (const list of LISTS) {
        expect(requests.sentTo(list)).toHaveLength(2);
      }
    });
  });

  it("only signs out the admin who changed his own address", async () => {
    setMockSession(UserRole.ADMIN, USER_ID);

    const update = requests.hold(UPDATE);
    const readsBefore = await leaveForLists(await saveNewAddress());

    update.answer({ body: makeUpdateAnswer("SENT", { role: UserRole.ADMIN }) });

    await waitFor(() => expect(signOut).toHaveBeenCalledExactlyOnceWith({ callbackUrl: "/login" }));
    await settle();
    expect(toasts).toEqual([]);
    expect(readMockNavigationCalls()).toEqual({ push: [], replace: [] });
    expect(requests.countReads()).toBe(readsBefore);
  });
});
