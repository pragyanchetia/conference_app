import { expect, test } from "@playwright/test";

test.describe("Confo Core User & Security Flows (#44, #48)", () => {
  test("renders landing page and enforces middleware redirect on protected room/user routes", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /confo/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /get started free/i })).toBeVisible();

    // Unauthenticated navigation to a protected room redirects to /login with callbackUrl
    await page.goto("/room/test-room-id");
    await expect(page).toHaveURL(/\/login\?callbackUrl=%2Froom%2Ftest-room-id/);
    await expect(page.getByPlaceholder("Email")).toBeVisible();
  });

  test("rejects unauthenticated API mutations and exposes /api/health", async ({
    request,
  }) => {
    const roomRes = await request.post("/api/room", {
      data: { name: "Unauthorized Room", description: "Should fail" },
    });
    expect(roomRes.status()).toBe(401);

    const meetingRes = await request.post("/api/meeting", {
      data: { roomId: "room-1", instant: true },
    });
    expect(meetingRes.status()).toBe(401);

    const healthRes = await request.get("/api/health");
    expect([200, 503]).toContain(healthRes.status());
    const healthJson = await healthRes.json();
    expect(healthJson).toHaveProperty("dependencies.database.status");
  });

  test("supports full signup -> login -> room workspace navigation when DB is online", async ({
    page,
    request,
  }) => {
    const health = await request.get("/api/health");
    test.skip(health.status() !== 200, "Skipping DB-backed journey because MySQL is offline");

    const uniqueEmail = `e2e-${Date.now()}@example.com`;
    const password = "StrongPassword123!";

    await page.goto("/signup");
    await page.getByPlaceholder("Your name").fill("E2E Tester");
    await page.getByPlaceholder("Email").fill(uniqueEmail);
    await page.getByPlaceholder(/password/i).fill(password);
    await page.getByRole("button", { name: /register/i }).click();

    await expect(page).toHaveURL(/\/login/);

    await page.getByPlaceholder("Email").fill(uniqueEmail);
    await page.getByPlaceholder("Password").fill(password);
    await page.getByRole("button", { name: /^login$/i }).click();

    await expect(page).toHaveURL(/\/user\//);
    await expect(page.getByRole("heading", { name: /welcome, e2e tester/i })).toBeVisible();
  });
});
