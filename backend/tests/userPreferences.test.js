import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  learningPreferencesSchema,
  updateSettingsSchema,
  unifiedPreferencesSchema,
  resetPreferencesSchema,
} from "../schemas/userSchema.js";

const { default: Preference, DEFAULT_PREFERENCES, DEFAULT_USER_SETTINGS, SUPPORTED_THEMES, SUPPORTED_LOCALES } =
  await import("../models/Preference.js");
const { default: User } = await import("../models/User.js");
const {
  getPreferences,
  createPreferences,
  updatePreferences,
  getUnifiedPreferences,
  updateUnifiedPreferences,
  resetPreferences,
} = await import("../controllers/preferenceController.js");

const createMockRes = () => {
  const res = {
    statusCode: 200,
    body: undefined,
    headersSent: false,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      this.headersSent = true;
      return this;
    },
  };
  return res;
};

const createNext = () => {
  const calls = [];
  const next = (err) => calls.push(err);
  return { next, calls };
};

const VALID_LEARNING = {
  explanation_type: "detailed",
  learning_style: "real_world",
  teaching_pace: "fast",
  example_type: "technical",
  focus_area: "coding",
};

describe("user preferences schema & defaults", () => {
  it("exports documented defaults and supported options", () => {
    assert.deepEqual(DEFAULT_PREFERENCES, {
      explanation_type: "balanced",
      learning_style: "step_by_step",
      teaching_pace: "moderate",
      example_type: "real_life",
      focus_area: "concepts",
    });
    assert.equal(DEFAULT_USER_SETTINGS.appearance.theme, "auto");
    assert.equal(DEFAULT_USER_SETTINGS.appearance.language, "en");
    assert.ok(SUPPORTED_THEMES.includes("auto"));
    assert.ok(SUPPORTED_LOCALES.includes("ar"));
  });

  it("accepts valid learning preferences and rejects unknown or spoofed user_id", () => {
    assert.equal(learningPreferencesSchema.safeParse(VALID_LEARNING).success, true);

    const invalidEnum = learningPreferencesSchema.safeParse({
      ...VALID_LEARNING,
      teaching_pace: "warp_speed",
    });
    assert.equal(invalidEnum.success, false);

    const spoofedOwner = learningPreferencesSchema.safeParse({
      ...VALID_LEARNING,
      user_id: "other-user-id",
    });
    assert.equal(spoofedOwner.success, false);
  });

  it("validates settings theme and locale fields and rejects unsupported values", () => {
    assert.equal(
      updateSettingsSchema.safeParse({
        notifications: { emailNotifications: false, courseUpdates: true },
        appearance: { theme: "dark", language: "es" },
      }).success,
      true,
    );

    assert.equal(
      updateSettingsSchema.safeParse({ appearance: { theme: "neon" } }).success,
      false,
    );
    assert.equal(
      updateSettingsSchema.safeParse({ appearance: { language: "xx" } }).success,
      false,
    );
  });

  it("requires at least one section in unifiedPreferencesSchema", () => {
    assert.equal(unifiedPreferencesSchema.safeParse({}).success, false);
    assert.equal(
      unifiedPreferencesSchema.safeParse({ settings: { appearance: { theme: "auto" } } }).success,
      true,
    );
    assert.equal(resetPreferencesSchema.safeParse({ scope: "notifications" }).success, true);
    assert.equal(resetPreferencesSchema.safeParse({ scope: "invalid" }).success, false);
  });
});

describe("user preferences controller persistence & authorization", () => {
  const original = {
    prefFindOne: Preference.findOne,
    prefCreate: Preference.create,
    userFindByPk: User.findByPk,
  };

  let prefStore;
  let userStore;

  const makeUserRecord = (id, initialSettings = {}) => {
    const record = {
      id,
      settings: structuredClone(initialSettings),
      saved: false,
      async save() {
        this.saved = true;
        userStore.set(this.id, this);
        return this;
      },
    };
    return record;
  };

  const makePrefRecord = (data) => {
    const record = {
      ...data,
      saved: false,
      async save() {
        this.saved = true;
        prefStore.set(this.user_id, this);
        return this;
      },
    };
    return record;
  };

  beforeEach(() => {
    prefStore = new Map();
    userStore = new Map([
      [
        "user-a",
        makeUserRecord("user-a", {
          notifications: {
            emailNotifications: true,
            pushNotifications: false,
            courseUpdates: true,
            discussionReplies: true,
          },
          security: { twoFactorAuth: false, loginAlerts: true },
          appearance: { theme: "dark", language: "fr" },
        }),
      ],
      [
        "user-b",
        makeUserRecord("user-b", {
          notifications: {
            emailNotifications: false,
            pushNotifications: false,
            courseUpdates: false,
            discussionReplies: false,
          },
          security: { twoFactorAuth: true, loginAlerts: false },
          appearance: { theme: "light", language: "de" },
        }),
      ],
    ]);

    Preference.findOne = async ({ where }) => prefStore.get(where.user_id) || null;
    Preference.create = async (data) => {
      const record = makePrefRecord(data);
      prefStore.set(data.user_id, record);
      return record;
    };
    User.findByPk = async (id) => userStore.get(id) || null;
  });

  afterEach(() => {
    Preference.findOne = original.prefFindOne;
    Preference.create = original.prefCreate;
    User.findByPk = original.userFindByPk;
  });

  it("rejects unauthenticated requests with 401", async () => {
    const res = createMockRes();
    const { next, calls } = createNext();
    await getUnifiedPreferences({ user: null }, res, next);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].statusCode, 401);
  });

  it("creates, reads, and updates learning preferences scoped to req.user.id", async () => {
    // Initially null
    const getRes1 = createMockRes();
    await getPreferences({ user: { id: "user-a" } }, getRes1, createNext().next);
    assert.equal(getRes1.statusCode, 200);
    assert.equal(getRes1.body, null);

    // Create for user-a
    const postRes = createMockRes();
    await createPreferences(
      { user: { id: "user-a" }, body: VALID_LEARNING },
      postRes,
      createNext().next,
    );
    assert.equal(postRes.statusCode, 201);
    assert.equal(postRes.body.user_id, "user-a");
    assert.equal(prefStore.has("user-b"), false);

    // Update for user-a
    const putRes = createMockRes();
    await updatePreferences(
      {
        user: { id: "user-a" },
        body: { ...VALID_LEARNING, teaching_pace: "slow" },
      },
      putRes,
      createNext().next,
    );
    assert.equal(putRes.statusCode, 200);
    assert.equal(putRes.body.teaching_pace, "slow");
  });

  it("prevents cross-user preference updates when user_id is spoofed in body", async () => {
    prefStore.set(
      "user-b",
      makePrefRecord({ user_id: "user-b", ...DEFAULT_PREFERENCES }),
    );

    const res = createMockRes();
    const { next, calls } = createNext();
    await updateUnifiedPreferences(
      {
        user: { id: "user-a" },
        body: {
          learning: { ...VALID_LEARNING, user_id: "user-b" },
        },
      },
      res,
      next,
    );

    assert.equal(calls.length, 1);
    assert.equal(calls[0].statusCode, 400);
    // user-b preferences remain untouched
    assert.equal(prefStore.get("user-b").explanation_type, "balanced");
  });

  it("returns defaults in unified GET and merges partial updates in unified PUT", async () => {
    const getRes = createMockRes();
    await getUnifiedPreferences({ user: { id: "user-a" } }, getRes, createNext().next);

    assert.equal(getRes.statusCode, 200);
    assert.equal(getRes.body.hasLearningPreferences, false);
    assert.deepEqual(getRes.body.learning, DEFAULT_PREFERENCES);
    assert.equal(getRes.body.settings.appearance.theme, "dark");
    assert.equal(getRes.body.settings.appearance.language, "fr");

    const putRes = createMockRes();
    await updateUnifiedPreferences(
      {
        user: { id: "user-a" },
        body: {
          settings: {
            appearance: { theme: "auto" },
          },
        },
      },
      putRes,
      createNext().next,
    );

    assert.equal(putRes.statusCode, 200);
    assert.equal(putRes.body.settings.appearance.theme, "auto");
    // Unchanged fields preserved
    assert.equal(putRes.body.settings.appearance.language, "fr");
    assert.equal(putRes.body.settings.notifications.pushNotifications, false);
    // Other learner completely unaffected
    assert.equal(userStore.get("user-b").settings.appearance.theme, "light");
  });

  it("resets scoped preferences back to documented defaults without affecting other users", async () => {
    prefStore.set("user-a", makePrefRecord({ user_id: "user-a", ...VALID_LEARNING }));
    prefStore.set("user-b", makePrefRecord({ user_id: "user-b", ...VALID_LEARNING }));

    const res = createMockRes();
    await resetPreferences(
      { user: { id: "user-a" }, body: { scope: "appearance" } },
      res,
      createNext().next,
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.settings.appearance.theme, "auto");
    assert.equal(res.body.settings.appearance.language, "fr");
    assert.equal(res.body.learning.explanation_type, "detailed");

    const resetAllRes = createMockRes();
    await resetPreferences(
      { user: { id: "user-a" }, body: { scope: "all" } },
      resetAllRes,
      createNext().next,
    );
    assert.equal(resetAllRes.statusCode, 200);
    assert.deepEqual(resetAllRes.body.learning, DEFAULT_PREFERENCES);
    assert.deepEqual(resetAllRes.body.settings, DEFAULT_USER_SETTINGS);

    // user-b untouched
    assert.equal(prefStore.get("user-b").explanation_type, "detailed");
    assert.equal(userStore.get("user-b").settings.appearance.language, "de");
  });
});
