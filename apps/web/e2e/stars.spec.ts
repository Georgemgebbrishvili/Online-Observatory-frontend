import { expect, type Page, test } from "@playwright/test";

// ADR-114, against e2e/fake-platform.mjs: the observer named AST-LYR-0007 "Nino's Star"
// (71…01); AST-ORI-0002 was named on astroman.ge; AST-ORI-0003 is refused as just taken.
// A star named here is paid at the fake's sandbox checkout, which returns to its page.
test.use({ storageState: { cookies: [], origins: [] } });

const seeded = "71000000-0000-4000-8000-000000000001";

async function signIn(page: Page) {
  await page.goto("/en/sign-in");
  await page.locator('input[name="email"]').fill("observer@darkview.test");
  await page.locator('input[name="password"]').fill("correct horse battery");
  await page.locator('form button[type="submit"]').click();
  await expect(page).toHaveURL(/\/en\/app$/);
}

async function name(page: Page, code: string, answer: "Pay" | "Decline") {
  await page.goto(`/en/stars?star=${code}`);
  await expect(page.locator("[data-star-code]")).toHaveText(code);
  await page.getByLabel("Star name").fill("Dato's Star");
  await page.getByLabel("Dedicated to (optional)").fill("Dato");
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await expect(page).toHaveURL(/\/api\/payments\/[0-9a-f-]+\/sandbox-checkout$/);
  await page.getByRole("button", { name: answer }).click();
  await expect(page).toHaveURL(/\/en\/stars\/[0-9a-f-]+$/);
}

test("a stranger browses the sky, sees the price and a named star, and is asked to sign in", async ({
  page,
}) => {
  await page.goto("/en/stars");
  await expect(
    page.getByRole("heading", { level: 2, name: "Name a star" }),
  ).toBeVisible();
  await expect(page.getByRole("img", { name: /The stars of Orion/ })).toBeVisible();

  await page.getByLabel("Find a star by its code").fill("ast-ori-0001");
  await page.getByLabel("Find a star by its code").press("Enter");
  await expect(page.locator("[data-star-code]")).toHaveText("AST-ORI-0001");
  await expect(page.locator("[data-star-price]")).toHaveText(/GEL|₾/);
  await expect(
    page.getByRole("link", { name: "Sign in to name this star" }),
  ).toBeVisible();

  await page.getByLabel("Find a star by its code").fill("AST-ORI-0002");
  await page.getByLabel("Find a star by its code").press("Enter");
  await expect(page.locator("[data-star-taken]")).toContainText("Named “Tamari”.");

  await page.getByLabel("Constellation").selectOption("Lyr");
  await expect(page.getByRole("img", { name: /The stars of Lyra/ })).toBeVisible();
  await page.getByRole("button", { name: "Any free star" }).click();
  await expect(page.locator("[data-star-code]")).toHaveText(/^AST-LYR-\d{4}$/);

  await page.goto("/ka/stars");
  await expect(
    page.getByRole("heading", { level: 2, name: "დაარქვი სახელი ვარსკვლავს" }),
  ).toBeVisible();

  await page.goto(`/en/stars/${seeded}`);
  await expect(page).toHaveURL(/\/en\/sign-in$/);
});

test("the buyer opens the certificate of a named star, in both languages", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/en/stars");
  const row = page
    .locator('[data-star-row="REGISTERED"]')
    .filter({ hasText: "Nino's Star" });
  await row.getByRole("link", { name: "Open" }).click();
  await expect(page).toHaveURL(`/en/stars/${seeded}`);
  const certificate = page.locator(".stars-certificate");
  await expect(certificate).toContainText("Nino's Star");
  await expect(certificate).toContainText("For Nino");
  await expect(certificate).toContainText("AST-LYR-0007");
  await expect(certificate).toContainText("Lyra");
  await expect(page.getByRole("button", { name: "Print the certificate" })).toBeVisible();

  await page.goto(`/ka/stars/${seeded}`);
  await expect(page.locator(".stars-certificate")).toContainText("ეძღვნება: Nino");
  await expect(page.locator(".stars-certificate")).toContainText("ქნარი");
});

test("a star is named, paid, and its certificate is ready", async ({ page }) => {
  await signIn(page);
  await name(page, "AST-ORI-0010", "Pay");
  await expect(page.locator(".stars-certificate")).toContainText("Dato's Star");
  await expect(page.locator(".stars-certificate")).toContainText("AST-ORI-0010");

  await page.goto("/en/stars?star=AST-ORI-0010");
  await expect(page.locator("[data-star-taken]")).toContainText("Dato's Star");
});

test("a declined payment names nothing", async ({ page }) => {
  await signIn(page);
  await name(page, "AST-ORI-0011", "Decline");
  await expect(page.locator('[data-star="CANCELLED"]')).toContainText(
    "Payment declined, so the star was not named.",
  );
  await expect(page.locator(".stars-certificate")).toHaveCount(0);
});

test("a star taken a moment ago is refused, and marked taken", async ({ page }) => {
  await signIn(page);
  await page.goto("/en/stars?star=AST-ORI-0003");
  await page.getByLabel("Star name").fill("Too late");
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await expect(page.locator(".stars-chosen").getByRole("alert")).toHaveText(
    "Someone has just taken that star. Choose another.",
  );
  await expect(page.locator("[data-star-taken]")).toBeVisible();
});
