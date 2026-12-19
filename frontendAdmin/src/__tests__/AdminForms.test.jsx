import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import axios from "axios";
import App from "../App";
import { ThemeProvider } from "../context/ThemeContext";
import { callApi } from "../utils/api";

vi.mock("axios", () => ({ default: { put: vi.fn() } }));
vi.mock("../utils/api", () => ({ callApi: vi.fn() }));
vi.mock("jwt-decode", () => ({
  jwtDecode: () => ({ role: "admin", exp: Date.now() / 1000 + 600 }),
}));

function renderForm(path) {
  localStorage.setItem("token", "session");
  localStorage.setItem("theme", "light");
  callApi.mockResolvedValue({ data: [] });
  vi.spyOn(window, "confirm").mockReturnValue(false);
  const router = createMemoryRouter([{ path: "*", element: <App /> }], {
    initialEntries: ["/profile", path],
  });
  render(
    <ThemeProvider>
      <RouterProvider router={router} />
    </ThemeProvider>,
  );
  return router;
}

function edit(label, value) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function warnsOnRefresh() {
  return !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  localStorage.clear();
});

describe("admin form protection", () => {
  it("keeps edits after a rejected history change and stops warning if changes are reverted", async () => {
    const router = renderForm("/settings");
    await screen.findByLabelText("Current Password");
    edit("Current Password", "entered");
    expect(warnsOnRefresh()).toBe(true);
    await act(() => router.navigate(-1));
    expect(window.confirm).toHaveBeenCalledOnce();
    expect(router.state.location.pathname).toBe("/settings");
    expect(screen.getByLabelText("Current Password").value).toBe("entered");
    edit("Current Password", "");
    expect(warnsOnRefresh()).toBe(false);
    await act(() => router.navigate("/profile"));
    expect(router.state.location.pathname).toBe("/profile");
    expect(window.confirm).toHaveBeenCalledOnce();
  });

  it("associates invalid passwords with feedback and clears the warning on successful save", async () => {
    renderForm("/settings");
    await screen.findByLabelText("Current Password");
    edit("Current Password", "current");
    edit("New Password", "short");
    edit("Confirm New Password", "short");
    fireEvent.click(screen.getByText("Update Password"));
    expect(screen.getByRole("alert").textContent).toContain("at least 8");
    expect(screen.getByLabelText("New Password").getAttribute("aria-describedby")).toBe(
      "password-error",
    );
    expect(axios.put).not.toHaveBeenCalled();
    edit("New Password", "Valid-123!");
    edit("Confirm New Password", "Valid-123!");
    axios.put.mockResolvedValueOnce({});
    fireEvent.click(screen.getByText("Update Password"));
    await waitFor(() => expect(warnsOnRefresh()).toBe(false));
    expect(axios.put).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Current Password").value).toBe("");
  });

  it("keeps course inputs after a failed submission and only discards them on confirmation", async () => {
    renderForm("/courses");
    fireEvent.click(await screen.findByText("Add Course"));
    edit("Course Title", "My Course");
    callApi.mockRejectedValueOnce(
      Object.assign(new Error("Validation failed"), {
        data: { errors: { title: "Already taken" } },
      }),
    );
    fireEvent.submit(screen.getByLabelText("Course Title").form);
    expect((await screen.findByText("Already taken")).id).toBe(
      screen.getByLabelText("Course Title").getAttribute("aria-describedby"),
    );
    fireEvent.click(screen.getByText("Cancel"));
    expect(screen.getByLabelText("Course Title").value).toBe("My Course");
    expect(warnsOnRefresh()).toBe(true);
    window.confirm.mockReturnValueOnce(true);
    fireEvent.click(screen.getByLabelText("Close course form"));
    expect(screen.queryByLabelText("Course Title")).toBeNull();
    expect(warnsOnRefresh()).toBe(false);
  });
});
