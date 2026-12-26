import Preference, {
  DEFAULT_PREFERENCES,
  DEFAULT_USER_SETTINGS,
  PREFERENCE_OPTIONS,
  SUPPORTED_LOCALES,
  SUPPORTED_THEMES,
} from "../models/Preference.js";
import User from "../models/User.js";
import {
  unifiedPreferencesSchema,
  resetPreferencesSchema,
} from "../schemas/userSchema.js";
import { AppError, BadRequestError, NotFoundError, forwardError } from "../utils/error.js";

const REQUIRED_LEARNING_FIELDS = [
  "explanation_type",
  "learning_style",
  "teaching_pace",
  "example_type",
  "focus_area",
];

const validateLegacyLearningBody = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "All required fields must be provided" };
  }
  if ("user_id" in body) {
    return { ok: false, message: "user_id cannot be specified" };
  }
  const data = {};
  for (const field of REQUIRED_LEARNING_FIELDS) {
    const value = body[field];
    if (typeof value !== "string" || !value.trim()) {
      return { ok: false, message: "All required fields must be provided" };
    }
    data[field] = value.trim();
  }
  return { ok: true, data };
};

const getAuthenticatedUserId = (req, res, next) => {
  const userId = req.user?.id;
  if (!userId) {
    forwardError(
      next,
      res,
      new AppError("Not authorized", 401, "UNAUTHORIZED", [], "Authentication required"),
    );
    return null;
  }
  return userId;
};

const mergeUserSettings = (rawSettings = {}) => {
  const safe = rawSettings && typeof rawSettings === "object" ? rawSettings : {};
  const appearance = safe.appearance && typeof safe.appearance === "object" ? safe.appearance : {};
  const theme = SUPPORTED_THEMES.includes(appearance.theme)
    ? appearance.theme
    : DEFAULT_USER_SETTINGS.appearance.theme;
  const language = SUPPORTED_LOCALES.includes(appearance.language)
    ? appearance.language
    : DEFAULT_USER_SETTINGS.appearance.language;

  return {
    notifications: {
      ...DEFAULT_USER_SETTINGS.notifications,
      ...(safe.notifications && typeof safe.notifications === "object" ? safe.notifications : {}),
    },
    security: {
      ...DEFAULT_USER_SETTINGS.security,
      ...(safe.security && typeof safe.security === "object" ? safe.security : {}),
    },
    appearance: {
      ...DEFAULT_USER_SETTINGS.appearance,
      ...appearance,
      theme,
      language,
    },
  };
};

const pickLearningFields = (record) => ({
  explanation_type: record.explanation_type,
  learning_style: record.learning_style,
  teaching_pace: record.teaching_pace,
  example_type: record.example_type,
  focus_area: record.focus_area,
});

// @desc Get user preferences
// @route GET /api/preferences
export const getPreferences = async (req, res, next) => {
  try {
    const userId = getAuthenticatedUserId(req, res, next);
    if (!userId) return;

    const preferences = await Preference.findOne({ where: { user_id: userId } });

    if (!preferences) {
      return res.status(200).json(null);
    }

    res.status(200).json(preferences);
  } catch (error) {
    return forwardError(
      next,
      res,
      new AppError(
        "Internal Server Error",
        500,
        "INTERNAL_SERVER_ERROR",
        [],
        error?.message || "Preference lookup failed",
      ),
      error,
    );
  }
};

// @desc Create user preferences
// @route POST /api/preferences
export const createPreferences = async (req, res, next) => {
  try {
    const userId = getAuthenticatedUserId(req, res, next);
    if (!userId) return;

    const existing = await Preference.findOne({ where: { user_id: userId } });
    if (existing) {
      return forwardError(next, res, new BadRequestError("Preferences already exist"));
    }

    const parsed = validateLegacyLearningBody(req.body);
    if (!parsed.ok) {
      return forwardError(next, res, new BadRequestError(parsed.message));
    }

    const preferences = await Preference.create({
      user_id: userId,
      ...parsed.data,
    });

    res.status(201).json(preferences);
  } catch (error) {
    return forwardError(
      next,
      res,
      new AppError(
        "Internal Server Error",
        500,
        "INTERNAL_SERVER_ERROR",
        [],
        error?.message || "Preference creation failed",
      ),
      error,
    );
  }
};

// @desc Update user preferences
// @route PUT /api/preferences
export const updatePreferences = async (req, res, next) => {
  try {
    const userId = getAuthenticatedUserId(req, res, next);
    if (!userId) return;

    const preferences = await Preference.findOne({ where: { user_id: userId } });

    if (!preferences) {
      return forwardError(next, res, new NotFoundError("Preferences not found"));
    }

    const parsed = validateLegacyLearningBody(req.body);
    if (!parsed.ok) {
      return forwardError(next, res, new BadRequestError(parsed.message));
    }

    Object.assign(preferences, parsed.data);
    await preferences.save();

    res.status(200).json(preferences);
  } catch (error) {
    return forwardError(
      next,
      res,
      new AppError(
        "Internal Server Error",
        500,
        "INTERNAL_SERVER_ERROR",
        [],
        error?.message || "Preference update failed",
      ),
      error,
    );
  }
};

// @desc Get unified preferences (learning + account settings + defaults)
// @route GET /api/preferences/unified
export const getUnifiedPreferences = async (req, res, next) => {
  try {
    const userId = getAuthenticatedUserId(req, res, next);
    if (!userId) return;

    const [user, preferenceRecord] = await Promise.all([
      User.findByPk(userId),
      Preference.findOne({ where: { user_id: userId } }),
    ]);

    if (!user) {
      return forwardError(next, res, new NotFoundError("User not found"));
    }

    res.status(200).json({
      learning: preferenceRecord ? pickLearningFields(preferenceRecord) : { ...DEFAULT_PREFERENCES },
      hasLearningPreferences: Boolean(preferenceRecord),
      settings: mergeUserSettings(user.settings),
      defaults: {
        learning: { ...DEFAULT_PREFERENCES },
        settings: DEFAULT_USER_SETTINGS,
      },
      options: {
        learning: PREFERENCE_OPTIONS,
        themes: SUPPORTED_THEMES,
        locales: SUPPORTED_LOCALES,
      },
    });
  } catch (error) {
    console.error("GET UNIFIED PREFERENCES ERROR:", error);
    return forwardError(
      next,
      res,
      new AppError(
        "Internal Server Error",
        500,
        "INTERNAL_SERVER_ERROR",
        [],
        error?.message || "Unified preference lookup failed",
      ),
    );
  }
};

// @desc Update unified preferences (learning and/or account settings)
// @route PUT /api/preferences/unified
export const updateUnifiedPreferences = async (req, res, next) => {
  try {
    const userId = getAuthenticatedUserId(req, res, next);
    if (!userId) return;

    const parsed = unifiedPreferencesSchema.safeParse(req.body);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      }));
      return forwardError(next, res, new BadRequestError("Invalid preference values", details));
    }

    const user = await User.findByPk(userId);
    if (!user) {
      return forwardError(next, res, new NotFoundError("User not found"));
    }

    const { learning, settings } = parsed.data;
    let preferenceRecord = await Preference.findOne({ where: { user_id: userId } });

    if (learning) {
      if (preferenceRecord) {
        Object.assign(preferenceRecord, learning);
        await preferenceRecord.save();
      } else {
        preferenceRecord = await Preference.create({
          user_id: userId,
          ...DEFAULT_PREFERENCES,
          ...learning,
        });
      }
    }

    if (settings) {
      const currentSettings = mergeUserSettings(user.settings);
      user.settings = {
        notifications: settings.notifications
          ? { ...currentSettings.notifications, ...settings.notifications }
          : currentSettings.notifications,
        security: settings.security
          ? { ...currentSettings.security, ...settings.security }
          : currentSettings.security,
        appearance: settings.appearance
          ? { ...currentSettings.appearance, ...settings.appearance }
          : currentSettings.appearance,
      };
      await user.save();
    }

    res.status(200).json({
      message: "Preferences updated successfully",
      learning: preferenceRecord ? pickLearningFields(preferenceRecord) : { ...DEFAULT_PREFERENCES },
      hasLearningPreferences: Boolean(preferenceRecord),
      settings: mergeUserSettings(user.settings),
    });
  } catch (error) {
    console.error("UPDATE UNIFIED PREFERENCES ERROR:", error);
    return forwardError(
      next,
      res,
      new AppError(
        "Internal Server Error",
        500,
        "INTERNAL_SERVER_ERROR",
        [],
        error?.message || "Unified preference update failed",
      ),
    );
  }
};

// @desc Reset preferences to documented defaults
// @route POST /api/preferences/reset
export const resetPreferences = async (req, res, next) => {
  try {
    const userId = getAuthenticatedUserId(req, res, next);
    if (!userId) return;

    const parsed = resetPreferencesSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      }));
      return forwardError(next, res, new BadRequestError("Invalid reset request", details));
    }

    const scope = parsed.data.scope || "all";
    const user = await User.findByPk(userId);
    if (!user) {
      return forwardError(next, res, new NotFoundError("User not found"));
    }

    let preferenceRecord = await Preference.findOne({ where: { user_id: userId } });

    if (scope === "all" || scope === "learning") {
      if (preferenceRecord) {
        Object.assign(preferenceRecord, DEFAULT_PREFERENCES);
        await preferenceRecord.save();
      } else {
        preferenceRecord = await Preference.create({
          user_id: userId,
          ...DEFAULT_PREFERENCES,
        });
      }
    }

    if (scope !== "learning") {
      const currentSettings = mergeUserSettings(user.settings);
      if (scope === "all") {
        user.settings = {
          notifications: { ...DEFAULT_USER_SETTINGS.notifications },
          security: { ...DEFAULT_USER_SETTINGS.security },
          appearance: { ...DEFAULT_USER_SETTINGS.appearance },
        };
      } else if (scope === "notifications") {
        user.settings = {
          ...currentSettings,
          notifications: { ...DEFAULT_USER_SETTINGS.notifications },
        };
      } else if (scope === "appearance") {
        user.settings = {
          ...currentSettings,
          appearance: {
            ...currentSettings.appearance,
            theme: DEFAULT_USER_SETTINGS.appearance.theme,
          },
        };
      } else if (scope === "language") {
        user.settings = {
          ...currentSettings,
          appearance: {
            ...currentSettings.appearance,
            language: DEFAULT_USER_SETTINGS.appearance.language,
          },
        };
      }
      await user.save();
    }

    res.status(200).json({
      message: "Preferences reset to defaults",
      learning: preferenceRecord ? pickLearningFields(preferenceRecord) : { ...DEFAULT_PREFERENCES },
      hasLearningPreferences: Boolean(preferenceRecord),
      settings: mergeUserSettings(user.settings),
    });
  } catch (error) {
    console.error("RESET PREFERENCES ERROR:", error);
    return forwardError(
      next,
      res,
      new AppError(
        "Internal Server Error",
        500,
        "INTERNAL_SERVER_ERROR",
        [],
        error?.message || "Preference reset failed",
      ),
    );
  }
};
